from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from .. import llm
from ..db import get_db
from ..deps import get_current_user
from ..models import User
from ..persona import detect_language, language_instruction
from ..services import fetch_page_text, log_activity, web_search

router = APIRouter(prefix="/api/search", tags=["search"])


class SearchIn(BaseModel):
    query: str = Field(min_length=2, max_length=500)


class ResearchIn(BaseModel):
    query: str = Field(min_length=2, max_length=1000)
    language: str = Field(default="auto", pattern="^(auto|en|hi|mr)$")


class SummarizeIn(BaseModel):
    url: str = Field(min_length=8, max_length=2000)
    language: str = Field(default="auto", pattern="^(auto|en|hi|mr)$")


class CompareIn(BaseModel):
    query: str = Field(min_length=2, max_length=1000)
    language: str = Field(default="auto", pattern="^(auto|en|hi|mr)$")


def _lang(requested: str, text: str, user: User) -> str:
    if requested in ("en", "hi", "mr"):
        return requested
    return detect_language(text, fallback=user.language)


@router.post("")
async def search(body: SearchIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    results = await web_search(body.query)
    await log_activity(db, user.id, "search", "Web search", body.query)
    return {"query": body.query, "results": results}


@router.post("/research")
async def research(body: ResearchIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    results = await web_search(body.query, max_results=6)
    if not results:
        raise HTTPException(status_code=502, detail="Web search returned no results. Check the internet connection.")
    lang = _lang(body.language, body.query, user)
    sources_text = "\n\n".join(
        f"[{i + 1}] {r['title']}\nURL: {r['url']}\n{r['snippet']}" for i, r in enumerate(results)
    )
    prompt = (
        "You are AKSHU AI, a research assistant. "
        + language_instruction(lang)
        + " Use ONLY the search results below. Write a clear, well-structured summary in Markdown. "
        "Cite sources with [n] numbers that match the list. If the results are thin, say so.\n\n"
        + f"Question: {body.query}\n\nSearch results:\n{sources_text}"
    )
    try:
        answer = await llm.chat([{"role": "user", "content": prompt}])
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except llm.LLMError as e:
        raise HTTPException(status_code=502, detail=str(e))
    await log_activity(db, user.id, "search", "Research", body.query)
    return {"query": body.query, "answer": answer, "language": lang, "sources": results}


@router.post("/summarize")
async def summarize(body: SummarizeIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    try:
        title, text = await fetch_page_text(body.url)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Could not load the page: {e}")
    if not text.strip():
        raise HTTPException(status_code=422, detail="No readable text found on this page.")
    lang = _lang(body.language, "", user)
    prompt = (
        "You are AKSHU AI. " + language_instruction(lang)
        + " Summarize the webpage below in Markdown with a short overview and the key points.\n\n"
        + f"Title: {title}\nURL: {body.url}\n\n{text}"
    )
    try:
        answer = await llm.chat([{"role": "user", "content": prompt}])
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except llm.LLMError as e:
        raise HTTPException(status_code=502, detail=str(e))
    await log_activity(db, user.id, "search", "Page summary", body.url)
    return {"title": title, "url": body.url, "answer": answer, "language": lang}


@router.post("/compare")
async def compare(body: CompareIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    results = await web_search(body.query, max_results=6)
    if not results:
        raise HTTPException(status_code=502, detail="Web search returned no results.")
    lang = _lang(body.language, body.query, user)
    sources_text = "\n\n".join(f"[{i + 1}] {r['title']} ({r['url']})\n{r['snippet']}" for i, r in enumerate(results))
    prompt = (
        "You are AKSHU AI. " + language_instruction(lang)
        + " Compare the options or viewpoints in the search results below. Use a Markdown table plus a short recommendation. "
        "Cite sources as [n].\n\n"
        + f"Topic: {body.query}\n\n{sources_text}"
    )
    try:
        answer = await llm.chat([{"role": "user", "content": prompt}])
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except llm.LLMError as e:
        raise HTTPException(status_code=502, detail=str(e))
    await log_activity(db, user.id, "search", "Comparison", body.query)
    return {"query": body.query, "answer": answer, "language": lang, "sources": results}
