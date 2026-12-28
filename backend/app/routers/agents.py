import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import llm
from ..db import get_db
from ..deps import get_current_user
from ..models import FileRecord, User
from ..persona import PERSONA, detect_language, language_instruction
from ..services import fetch_page_text, log_activity, relevant_chunks, web_search

router = APIRouter(prefix="/api/agents", tags=["agents"])

AGENTS = {
    "assistant": {
        "name": "Personal Assistant",
        "description": "Plans your day, answers questions and helps with decisions.",
        "prompt": "You are the Personal Assistant Agent. Be warm, organised and practical. Give clear next steps.",
        "permission": None,
    },
    "research": {
        "name": "Research Agent",
        "description": "Searches the web, reads sources and writes a cited report.",
        "prompt": "You are the Research Agent. Use only the provided search results and cite them as [n]. Be structured and honest about gaps.",
        "permission": None,
    },
    "coding": {
        "name": "Coding Agent",
        "description": "Writes, reviews and explains code with runnable examples.",
        "prompt": "You are the Coding Agent. Write correct, secure code with fenced code blocks and a short explanation. Ask for missing details only when needed.",
        "permission": None,
    },
    "file": {
        "name": "File Analysis Agent",
        "description": "Reads your uploaded documents and extracts answers.",
        "prompt": "You are the File Analysis Agent. Answer only from the provided document excerpts. Quote key facts and say when data is missing.",
        "permission": None,
    },
    "browser": {
        "name": "Browser Agent",
        "description": "Reads a web page you choose and reports what it says.",
        "prompt": "You are the Browser Agent. Summarize and answer from the provided page text only. Mention the page title and URL.",
        "permission": "browser",
        "needs_url": True,
    },
    "productivity": {
        "name": "Productivity Agent",
        "description": "Turns goals into tasks, reminders and a schedule.",
        "prompt": "You are the Productivity Agent. Create an actionable plan with priorities and time blocks. End with a JSON block {\"tasks\":[..],\"reminders\":[..]} listing suggested items (reminders as ISO datetime when possible).",
        "permission": None,
    },
}


class AgentRunIn(BaseModel):
    agent: str
    task: str = Field(min_length=2, max_length=4000)
    file_id: int | None = None
    url: str | None = None
    language: str = Field(default="auto", pattern="^(auto|en|hi|mr)$")


def _agent_out(key: str, a: dict) -> dict:
    return {"id": key, "name": a["name"], "description": a["description"], "needs_url": bool(a.get("needs_url")), "needs_file": key == "file", "permission": a.get("permission")}


@router.get("")
async def list_agents():
    return [_agent_out(k, a) for k, a in AGENTS.items()]


@router.post("/run")
async def run_agent(body: AgentRunIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    if body.agent not in AGENTS:
        raise HTTPException(status_code=404, detail="Unknown agent")
    agent = AGENTS[body.agent]
    perms = json.loads(user.permissions or "{}")
    if agent.get("permission") and not perms.get(agent["permission"]):
        raise HTTPException(status_code=403, detail="permission_required: enable 'Browser navigation' in Settings to use the Browser Agent.")

    lang = body.language if body.language in ("en", "hi", "mr") else detect_language(body.task, fallback=user.language)
    actions: list[str] = []
    context = ""
    sources: list[dict] = []

    if body.agent == "research":
        actions.append(f"Searched the web for: {body.task}")
        results = await web_search(body.task, max_results=6)
        if not results:
            raise HTTPException(status_code=502, detail="Web search returned no results.")
        sources = results
        context = "Search results:\n" + "\n\n".join(f"[{i + 1}] {r['title']}\n{r['url']}\n{r['snippet']}" for i, r in enumerate(results))
        actions.append(f"Read {len(results)} sources")

    if body.agent == "file":
        if not body.file_id:
            raise HTTPException(status_code=400, detail="Choose an uploaded file for the File Analysis Agent.")
        rec = await db.get(FileRecord, body.file_id)
        if not rec or rec.user_id != user.id:
            raise HTTPException(status_code=404, detail="File not found")
        context = relevant_chunks(rec.extracted_text or "", body.task, 9000)
        actions.append(f"Read uploaded file: {rec.filename}")

    if body.agent == "browser":
        if not body.url:
            raise HTTPException(status_code=400, detail="Give a URL for the Browser Agent.")
        if not body.url.startswith(("http://", "https://")):
            raise HTTPException(status_code=400, detail="Only http and https URLs are allowed.")
        try:
            title, text = await fetch_page_text(body.url, max_chars=9000)
        except Exception as e:
            raise HTTPException(status_code=502, detail=f"Could not read the page: {e}")
        context = f"Page title: {title}\nURL: {body.url}\n\n{text}"
        actions.append(f"Read web page: {body.url}")
        sources = [{"title": title, "url": body.url, "snippet": text[:200]}]
        if body.agent == "browser":
            try:
                await log_activity(db, user.id, "agent", "Browser Agent read a page", body.url)
            except Exception:
                pass

    system = PERSONA + "\n\nYou are acting as the " + agent["name"] + " inside AKSHU AI.\n" + agent["prompt"] + "\n" + language_instruction(lang)
    messages = [{"role": "system", "content": system}]
    user_content = body.task + (("\n\n---\n" + context) if context else "")
    messages.append({"role": "user", "content": user_content})

    actions.append("Asked the language model for the answer")
    try:
        answer = await llm.chat(messages, max_tokens=2000)
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except llm.LLMError as e:
        await log_activity(db, user.id, "agent", f"{agent['name']} failed", str(e), "error")
        raise HTTPException(status_code=502, detail=str(e))

    await log_activity(db, user.id, "agent", f"{agent['name']} ran", body.task[:120])
    return {
        "agent": agent["name"],
        "answer": answer,
        "actions": actions,
        "sources": sources,
        "language": lang,
    }
