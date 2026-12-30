"""Autonomous mission engine for AKSHU AI V2.

A mission is a multi-step goal. The flow is:

1. Plan: one reasoning-model call turns the goal into a small list of steps.
2. Execute: each step runs a real tool (web search, page reader, document
   reader, memory, tasks, reminders, device actions, report writer, terminal).
3. Approval: steps that use a sensitive tool (terminal) pause with the status
   "awaiting_approval" until the user approves or rejects them.
4. Verify: after all steps, a reasoning-model call checks what really happened
   and writes the final answer. Failed steps are reported honestly.

All untrusted text (web pages, documents) is wrapped with safety.wrap_untrusted
before it goes back into the model.
"""
from __future__ import annotations

import asyncio
import json
import re
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy.ext.asyncio import AsyncSession

from . import llm
from .db import SessionLocal
from .device_actions import _run_one
from .models import FileRecord, Mission, Reminder, Task, User, now
from .persona import PERSONA, detect_language, language_instruction
from .safety import wrap_untrusted
from .services import (
    fetch_page_text,
    log_activity,
    relevant_chunks,
    save_memory,
    web_search,
)

VERSION = "2.0.0"

TOOLS = (
    "none",
    "web_search",
    "read_url",
    "read_document",
    "open_app",
    "open_url",
    "remember",
    "create_task",
    "create_reminder",
    "save_report",
    "terminal",
)
SENSITIVE_TOOLS = {"terminal"}
MAX_STEPS = 8

AGENT_LABELS = {
    "research": "Research Agent",
    "coding": "Coding Agent",
    "developer": "Developer Agent",
    "browser": "Browser Agent",
    "data": "Data Analyst Agent",
    "secretary": "Personal Secretary Agent",
    "file": "File Manager Agent",
    "security": "Security Agent",
    "automation": "Task Automation Agent",
}

PLANNER_PROMPT = """You are the mission planner for AKSHU AI, a personal AI agent on the user's own computer.
Turn the user's goal into a short, ordered plan of 1 to 8 steps. Each step uses ONE real tool.

Tools (use the exact name in "tool"):
- "none": think, write text, analyze or answer (no external action)
- "web_search": search the web. "input" = search query string
- "read_url": read one web page. "input" = full http(s) URL
- "read_document": read one uploaded document. "input" = file name or file id (number)
- "remember": save a fact to long-term memory. "input" = the fact text
- "create_task": create a task. "input" = task title
- "create_reminder": "input" = {"title": "...", "remind_at": "ISO datetime"}
- "save_report": save a Markdown report as a file. "input" = {"title": "...", "content": "full markdown"}
- "open_app": open a desktop app. "input" = one of: notepad, calculator, file explorer, paint, browser
- "open_url": open a website in the browser. "input" = http(s) URL
- "terminal": run one shell command on this computer. "input" = command string.
  This is sensitive: the user must approve it before it runs. Use it only when the goal clearly needs a local command.

Rules:
- Pick the matching "agent" for each step: research, coding, developer, browser, data, secretary, file, security or automation.
- Steps run in order, and later steps receive the results of earlier steps.
- Prefer "none" steps for writing, summarizing and analysis.
- For reports, make the last step "save_report" and write the full Markdown content in "content".
- Never invent a tool. Return ONLY valid JSON, no code fences:
  {"steps": [{"title": "...", "agent": "research", "tool": "web_search", "input": "..."}]}
"""

# Commands that can destroy data, change the system or start hidden scripts.
BLOCKED_COMMAND_PATTERNS = [
    r"\brm\s+-[a-z]*r[a-z]*f",
    r"\brm\s+-[a-z]*f[a-z]*r",
    r"\brm\s+-rf?\s+(/|~|\*)",
    r"\bdel\s+/[sqf]",
    r"\brd\s+/s",
    r"\brmdir\s+/s",
    r"\bformat\b",
    r"\bmkfs\b",
    r"\bdiskpart\b",
    r"\bshutdown\b",
    r"\brestart-computer\b",
    r"\breg\s+delete\b",
    r"\bregedit\b",
    r"\bbcdedit\b",
    r"\bvssadmin\b",
    r"\bcipher\s+/w",
    r"\bicacls\b",
    r"\btakeown\b",
    r"\bnet\s+user\b",
    r"\bnet\s+localgroup\b",
    r"\bchmod\s+-r\s+777",
    r"\bchown\s+-r\b",
    r"\bsudo\b",
    r"\bcurl\b[^|]*\|\s*(sh|bash|cmd|powershell)",
    r"\bwget\b[^|]*\|\s*(sh|bash)",
    r"\b(powershell|pwsh)\b[^\n]*\s-(enc|encodedcommand)\b",
    r"\binvoke-expression\b",
    r"\biex\b",
    r"\bpowershell\b[^\n]*downloadstring",
    r"\bpython\b[^\n]*\b(eval|exec)\b",
    r":\(\)\s*\{",
    r"\bkill\b\s+-9\s+1\b",
]


def check_command(command: str) -> str:
    """Return an error text when a shell command is not allowed, else ''."""
    cmd = (command or "").strip()
    if not cmd:
        return "Empty command."
    if len(cmd) > 500:
        return "Command is longer than 500 characters."
    low = cmd.lower()
    for pat in BLOCKED_COMMAND_PATTERNS:
        if re.search(pat, low):
            return "This command is blocked by the safety policy (it looks destructive or unsafe)."
    return ""


def _extract_json(raw: str):
    raw = (raw or "").strip()
    raw = raw.removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    try:
        return json.loads(raw)
    except Exception:
        pass
    match = re.search(r"\{.*\}", raw, re.DOTALL)
    if not match:
        return None
    try:
        return json.loads(match.group(0))
    except Exception:
        return None


def _clean_input(tool: str, value):
    if tool in ("create_reminder", "save_report"):
        if isinstance(value, dict):
            return value
        if isinstance(value, str):
            try:
                obj = json.loads(value)
                if isinstance(obj, dict):
                    return obj
            except Exception:
                pass
            return {"title": "", "content": value} if tool == "save_report" else {"title": value}
        return {}
    if isinstance(value, dict):
        return json.dumps(value, ensure_ascii=False)
    return str(value or "").strip()


def clean_plan(data) -> list[dict]:
    """Validate the planner output and give each step a stable id."""
    items = data.get("steps") if isinstance(data, dict) else data
    if not isinstance(items, list):
        return []
    steps: list[dict] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        tool = str(item.get("tool") or "none").strip().lower()
        if tool not in TOOLS:
            tool = "none"
        agent = str(item.get("agent") or "").strip().lower()
        if agent not in AGENT_LABELS:
            agent = _agent_for_tool(tool)
        steps.append({
            "id": f"s{len(steps) + 1}",
            "title": str(item.get("title") or item.get("input") or "Step")[:200],
            "agent": agent,
            "tool": tool,
            "input": _clean_input(tool, item.get("input")),
            "status": "pending",
            "result": "",
        })
        if len(steps) >= MAX_STEPS:
            break
    return steps


def _agent_for_tool(tool: str) -> str:
    return {
        "web_search": "research",
        "read_url": "browser",
        "read_document": "file",
        "remember": "secretary",
        "create_task": "automation",
        "create_reminder": "secretary",
        "save_report": "secretary",
        "open_app": "automation",
        "open_url": "browser",
        "terminal": "developer",
    }.get(tool, "assistant")


async def plan_goal(goal: str, language: str = "en") -> list[dict]:
    """Turn a goal into validated steps with one reasoning-model call."""
    messages = [
        {"role": "system", "content": PLANNER_PROMPT + "\nWrite step titles and inputs in the user's language."},
        {"role": "user", "content": f"{language_instruction(language)}\n\nGoal:\n{goal}"},
    ]
    raw = await llm.chat(messages, task="reasoning", temperature=0.2, max_tokens=1500)
    return clean_plan(_extract_json(raw))


def _slug(text: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "-", (text or "report").lower()).strip("-")
    return (s or "report")[:60]


def _parse_dt(value) -> datetime:
    if isinstance(value, str) and value.strip():
        try:
            dt = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt
        except Exception:
            pass
    return datetime.now(timezone.utc) + timedelta(hours=1)


async def _run_terminal(command: str) -> tuple[bool, str]:
    try:
        proc = await asyncio.create_subprocess_shell(
            command,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
    except Exception as e:
        return False, f"Could not start the command: {e}"
    try:
        out, err = await asyncio.wait_for(proc.communicate(), timeout=30)
    except asyncio.TimeoutError:
        try:
            proc.kill()
        except Exception:
            pass
        return False, "Command timed out after 30 seconds."
    text = (out or b"").decode("utf-8", "ignore").strip()
    err_text = (err or b"").decode("utf-8", "ignore").strip()
    combined = text
    if err_text:
        combined += ("\n" if combined else "") + "[stderr]\n" + err_text
    combined = combined[:4000] or "(no output)"
    return proc.returncode == 0, f"exit code {proc.returncode}\n{combined}"


async def _execute_step(db: AsyncSession, user: User, goal: str, lang: str, step: dict) -> tuple[bool, str]:
    tool = step["tool"]
    value = step.get("input")

    if tool == "none":
        result = await llm.chat(
            [
                {"role": "system", "content": PERSONA},
                {"role": "user", "content": f"{language_instruction(lang)}\nOverall mission goal:\n{goal}\n\nYour task now:\n{step['title']}\n{value if isinstance(value, str) else ''}"},
            ],
            task="reasoning",
            max_tokens=1500,
        )
        return True, result

    if tool == "web_search":
        results = await web_search(str(value), max_results=6)
        if not results:
            return False, "Web search returned no results."
        raw = "\n\n".join(f"[{i + 1}] {r['title']}\n{r['url']}\n{r['snippet']}" for i, r in enumerate(results))
        return True, wrap_untrusted("web search results", raw, 6000)

    if tool == "read_url":
        url = str(value).strip()
        if not url.startswith(("http://", "https://")):
            return False, "Only http and https URLs are allowed."
        title, text = await fetch_page_text(url, max_chars=7000)
        return True, f"Page: {title}\nURL: {url}\n\n" + wrap_untrusted("web page", text, 7000)

    if tool == "read_document":
        ref = str(value).strip()
        rec = None
        if ref.isdigit():
            rec = await db.get(FileRecord, int(ref))
            if rec and rec.user_id != user.id:
                rec = None
        if not rec:
            rows = (
                await db.execute(select_files(user.id))
            ).scalars().all()
            for f in rows:
                if f.filename.lower() == ref.lower() or ref.lower() in f.filename.lower():
                    rec = f
                    break
        if not rec:
            return False, f"No uploaded document matches '{ref}'."
        chunk = relevant_chunks(rec.extracted_text or "", goal, 7000)
        return True, f"Document: {rec.filename}\n\n" + wrap_untrusted("uploaded document", chunk, 7000)

    if tool == "open_app":
        res = await _run_one(db, user, {"action": "open_app", "app": str(value).strip().lower()})
        return bool(res.get("ok")), res.get("message", "")

    if tool == "open_url":
        res = await _run_one(db, user, {"action": "open_url", "url": str(value).strip()})
        return bool(res.get("ok")), res.get("message", "")

    if tool == "remember":
        content = value.get("content") if isinstance(value, dict) else value
        content = str(content or "").strip()
        if len(content) < 2:
            return False, "Nothing to remember."
        await save_memory(db, user.id, content[:1000], "mission", source="mission")
        return True, f"Saved to long-term memory: {content[:200]}"

    if tool == "create_task":
        title = value.get("title") if isinstance(value, dict) else value
        title = str(title or "").strip()
        if not title:
            return False, "Task title is empty."
        t = Task(user_id=user.id, title=title[:200], description=(value.get("description") if isinstance(value, dict) else "") or "Created by a mission")
        db.add(t)
        await db.commit()
        return True, f"Created task: {t.title}"

    if tool == "create_reminder":
        title = str((value.get("title") if isinstance(value, dict) else value) or "").strip()
        if not title:
            return False, "Reminder title is empty."
        remind_at = _parse_dt(value.get("remind_at") if isinstance(value, dict) else "")
        r = Reminder(user_id=user.id, title=title[:200], remind_at=remind_at)
        db.add(r)
        await db.commit()
        return True, f"Created reminder: {r.title} at {remind_at.isoformat()}"

    if tool == "save_report":
        title = str((value.get("title") if isinstance(value, dict) else "") or step["title"] or "Report").strip()
        content = str((value.get("content") if isinstance(value, dict) else value) or "").strip()
        if len(content) < 10:
            return False, "The report content is too short to save."
        filename = f"{_slug(title)}-{uuid.uuid4().hex[:6]}.md"
        rec = FileRecord(
            user_id=user.id,
            filename=filename,
            content_type="text/markdown",
            size=len(content.encode("utf-8")),
            extracted_text=content[:200_000],
            summary=content[:300],
        )
        db.add(rec)
        await db.commit()
        await db.refresh(rec)
        return True, f"Saved report as {filename} ({len(content)} chars)."

    if tool == "terminal":
        command = str(value).strip()
        blocked = check_command(command)
        if blocked:
            return False, blocked
        return await _run_terminal(command)

    return False, f"Unknown tool: {tool}"


def select_files(user_id: int):
    from sqlalchemy import select

    return select(FileRecord).where(FileRecord.user_id == user_id).order_by(FileRecord.id.desc())


async def _finalize(db: AsyncSession, user: User, mission: Mission, plan: list[dict]) -> None:
    done = [s for s in plan if s["status"] == "done"]
    failed = [s for s in plan if s["status"] == "failed"]
    skipped = [s for s in plan if s["status"] == "skipped"]
    if not done and not failed:
        mission.status = "cancelled"
        mission.result = "No steps completed."
    else:
        mission.status = "completed" if not failed and not skipped else ("partial" if done else "failed")
    mission.error = "; ".join(f"{s['id']} {s['title']}: {s.get('result', '')[:160]}" for s in failed)[:2000]

    lines: list[str] = []
    for s in plan:
        if s["status"] in ("done", "failed", "skipped"):
            lines.append(f"### {s['id']} [{s['status']}] {s['title']} ({AGENT_LABELS.get(s['agent'], s['agent'])} / {s['tool']})\n{(s.get('result') or '')[:2500]}")
    transcript = "\n\n".join(lines)[:14000]

    fallback = "\n\n".join(f"**{s['title']}**\n\n{s.get('result', '')}" for s in done)[:8000] or "The mission did not produce a result."
    try:
        answer = await llm.chat(
            [
                {"role": "system", "content": PERSONA},
                {
                    "role": "user",
                    "content": (
                        f"{language_instruction(mission.language)}\n"
                        "You are verifying a multi-step mission. Below are the real results of the steps that ran. "
                        "Write the final answer for the user in Markdown. Use only facts from the step results. "
                        "Do not claim any action that is not in the results. If a step failed or was skipped, say so clearly.\n\n"
                        f"Mission goal: {mission.goal}\n\nStep results:\n{transcript}"
                    ),
                },
            ],
            task="reasoning",
            max_tokens=2000,
        )
        mission.result = answer or fallback
    except Exception as e:
        mission.result = fallback + f"\n\n_(Verification model unavailable: {e})_"

    mission.plan = json.dumps(plan)
    mission.updated_at = now()
    await db.commit()
    status = "ok" if mission.status == "completed" else "error" if mission.status == "failed" else "ok"
    await log_activity(db, user.id, "mission", f"Mission {mission.status}", mission.goal[:120], status)


async def drive_mission(mission_id: int) -> None:
    """Plan (if needed), run steps in order, pause for approvals, then verify."""
    async with SessionLocal() as db:
        mission = await db.get(Mission, mission_id)
        if not mission or mission.status in ("cancelled", "completed", "partial", "failed"):
            return
        user = await db.get(User, mission.user_id)
        if not user:
            mission.status = "failed"
            mission.error = "User account not found."
            await db.commit()
            return
        lang = mission.language or "en"
        try:
            plan = json.loads(mission.plan or "[]")
        except Exception:
            plan = []

        if not plan:
            mission.status = "planning"
            await db.commit()
            try:
                plan = await plan_goal(mission.goal, lang)
            except Exception as e:
                mission.status = "failed"
                mission.error = f"Planning failed: {e}"
                mission.updated_at = now()
                await db.commit()
                return
            if not plan:
                mission.status = "failed"
                mission.error = "The planner did not return any valid steps."
                mission.updated_at = now()
                await db.commit()
                return
            mission.plan = json.dumps(plan)
            mission.status = "running"
            mission.updated_at = now()
            await db.commit()

        mission.status = "running"
        mission.updated_at = now()
        await db.commit()

        for step in plan:
            await db.refresh(mission)
            if mission.status == "cancelled":
                return
            if step["status"] in ("done", "skipped", "failed"):
                continue
            if step["tool"] in SENSITIVE_TOOLS and step["status"] != "approved":
                step["status"] = "awaiting_approval"
                mission.plan = json.dumps(plan)
                mission.status = "awaiting_approval"
                mission.updated_at = now()
                await db.commit()
                return

            step["status"] = "running"
            mission.plan = json.dumps(plan)
            await db.commit()
            try:
                ok, result = await _execute_step(db, user, mission.goal, lang, step)
            except Exception as e:
                ok, result = False, f"Error: {e}"
            step["status"] = "done" if ok else "failed"
            step["result"] = (result or "")[:6000]
            mission.plan = json.dumps(plan)
            mission.updated_at = now()
            await db.commit()
            await log_activity(
                db, user.id, "mission",
                f"Step {step['id']} {step['status']}",
                f"{step['title'][:100]} ({step['tool']})",
                "ok" if ok else "error",
            )

        await db.refresh(mission)
        if mission.status == "cancelled":
            return
        mission.status = "running"
        await db.commit()
        await _finalize(db, user, mission, plan)


def start_mission_task(mission_id: int, tasks: set[asyncio.Task]) -> None:
    """Run drive_mission in the background and keep a strong reference."""
    task = asyncio.create_task(drive_mission(mission_id))
    tasks.add(task)
    task.add_done_callback(tasks.discard)
