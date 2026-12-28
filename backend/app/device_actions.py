"""Device actions triggered from chat.

The user can ask in chat (English, Hindi or Marathi) to open an app, open a
website, type text or take a screenshot. One small LLM call plans the actions
as JSON, then this module runs them on this device with the same permission
checks and activity log as the Computer Control page.

No fake results: if the permission is off or the action fails, the real error
is returned and the assistant is told about it.
"""
from __future__ import annotations

import asyncio
import base64
import io
import json
import re
import subprocess
import urllib.parse
import webbrowser

from sqlalchemy.ext.asyncio import AsyncSession

from . import llm
from .models import User
from .routers.automation import ALLOWED_APPS, _os_key, _perms
from .services import log_activity

MAX_ACTIONS = 3

PLANNER_SYSTEM = """You are the action planner for AKSHU AI, a personal assistant on the user's own computer.
Decide if the user's latest message asks the assistant to DO something on this computer right now.

Available actions (JSON):
- {"action": "open_app", "app": "<name>"}  Allowed names: notepad, calculator, file explorer, paint, browser
- {"action": "open_url", "url": "https://..."}  Open a website in the default browser
- {"action": "type_text", "text": "..."}  Type text into the window that is active now. Use only when the user asks to type something.
- {"action": "screenshot"}  Take a picture of the screen and show it in the chat

Rules:
- The message can be in English, Hindi or Marathi.
- Plan an action only when the user clearly asks to do it now. Questions like "how do I open notepad" or normal talk are not actions.
- Use only the actions and app names above. Never invent another action.
- If the user says "open <site>" without http/https, add https:// to the URL.
- Return ONLY valid JSON, with no extra text: {"actions": [...]} or {"actions": []}.
"""

_VALID = {"open_app", "open_url", "type_text", "screenshot"}


def _extract_json(raw: str):
    raw = (raw or "").strip()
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


def _clean_actions(data) -> list[dict]:
    if isinstance(data, dict):
        items = data.get("actions", [])
    elif isinstance(data, list):
        items = data
    else:
        return []
    if not isinstance(items, list):
        return []
    out: list[dict] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        action = str(item.get("action") or "").strip()
        if action not in _VALID:
            continue
        clean: dict = {"action": action}
        if action == "open_app":
            clean["app"] = str(item.get("app") or "").strip().lower()[:40]
        elif action == "open_url":
            url = str(item.get("url") or "").strip()[:2000]
            if not re.match(r"^https?://", url, re.IGNORECASE):
                url = "https://" + url.lstrip("/")
            clean["url"] = url
        elif action == "type_text":
            text = str(item.get("text") or "")[:2000]
            if not text.strip():
                continue
            clean["text"] = text
        out.append(clean)
        if len(out) >= MAX_ACTIONS:
            break
    return out


async def plan_actions(text: str) -> list[dict]:
    """Ask the LLM to turn the chat message into a short list of device actions."""
    if not text or not text.strip():
        return []
    messages = [
        {"role": "system", "content": PLANNER_SYSTEM},
        {"role": "user", "content": text[:2000]},
    ]
    try:
        raw = await llm.chat(messages, temperature=0, max_tokens=300)
    except Exception:
        # Planning must never break normal chat. No plan means a normal reply.
        return []
    return _clean_actions(_extract_json(raw))


async def _run_one(db: AsyncSession, user: User, action: dict) -> dict:
    name = action.get("action")
    perms = _perms(user)

    def fail(msg: str) -> dict:
        return {"action": name, "ok": False, "message": msg}

    if name == "open_app":
        if not perms.get("computer"):
            return fail("Computer control is off in Settings.")
        app = action.get("app", "")
        if app not in ALLOWED_APPS:
            return fail(f"App not in the allowed list: {', '.join(ALLOWED_APPS)}.")
        cmd = ALLOWED_APPS[app][_os_key()]
        try:
            if _os_key() == "windows":
                subprocess.Popen(cmd, shell=False)
            else:
                subprocess.Popen(cmd.split(), shell=False)
        except Exception as e:
            await log_activity(db, user.id, "computer", "Open app failed", f"{app}: {e}", "error")
            return fail(f"Could not open {app}: {e}")
        await log_activity(db, user.id, "computer", "App opened", f"{app} (chat)")
        return {"action": name, "ok": True, "message": f"Opened {app}."}

    if name == "open_url":
        if not perms.get("browser"):
            return fail("Browser navigation is off in Settings.")
        url = action.get("url", "")
        if urllib.parse.urlparse(url).scheme not in ("http", "https"):
            return fail("Only http and https URLs are allowed.")
        try:
            await asyncio.to_thread(webbrowser.open, url)
        except Exception as e:
            await log_activity(db, user.id, "computer", "Open URL failed", f"{url}: {e}", "error")
            return fail(f"Could not open URL: {e}")
        await log_activity(db, user.id, "computer", "Website opened", f"{url} (chat)")
        return {"action": name, "ok": True, "message": f"Opened {url} in the default browser."}

    if name == "type_text":
        if not perms.get("computer"):
            return fail("Computer control is off in Settings.")
        try:
            import pyautogui
        except Exception:
            return fail("Typing needs pyautogui on the server.")
        text = action.get("text", "")
        try:
            await asyncio.sleep(1.0)
            await asyncio.to_thread(pyautogui.write, text, 0.01)
        except Exception as e:
            await log_activity(db, user.id, "computer", "Typing failed", str(e), "error")
            return fail(f"Typing failed: {e}")
        await log_activity(db, user.id, "computer", "Text typed", text[:100])
        return {"action": name, "ok": True, "message": "Typed the text in the active window."}

    if name == "screenshot":
        if not perms.get("computer"):
            return fail("Computer control is off in Settings.")
        try:
            import pyautogui
        except Exception:
            return fail("Screenshots need pyautogui on the server.")

        def _grab():
            shot = pyautogui.screenshot()
            shot.thumbnail((1280, 1280))
            buf = io.BytesIO()
            shot.convert("RGB").save(buf, "JPEG", quality=80)
            return buf.getvalue(), shot.size

        try:
            raw, size = await asyncio.to_thread(_grab)
        except Exception as e:
            await log_activity(db, user.id, "computer", "Screenshot failed", str(e), "error")
            return fail(f"Screenshot failed: {e}")
        await log_activity(db, user.id, "computer", "Screenshot taken", f"{size[0]}x{size[1]} (chat)")
        return {
            "action": name,
            "ok": True,
            "message": f"Took a screenshot of this device ({size[0]}×{size[1]}).",
            "width": size[0],
            "height": size[1],
            "image": "data:image/jpeg;base64," + base64.b64encode(raw).decode(),
        }

    return fail("Unknown action.")


async def execute_actions(db: AsyncSession, user: User, actions: list[dict]) -> list[dict]:
    results: list[dict] = []
    for action in actions:
        try:
            results.append(await _run_one(db, user, action))
        except Exception as e:
            results.append({"action": action.get("action", "action"), "ok": False, "message": f"Action failed: {e}"})
    return results


def context_note(results: list[dict]) -> str:
    """Text given to the assistant about the actions that really ran."""
    if not results:
        return ""
    lines = []
    for r in results:
        if r.get("ok"):
            lines.append(f"- {r['action']}: done. {r['message']}")
        else:
            lines.append(f"- {r['action']}: NOT done. Reason: {r['message']}")
    return (
        "Device actions you ran for the user's latest message on this computer (real results):\n"
        + "\n".join(lines)
        + "\nTell the user briefly what you did or why it failed. Do not claim any action that is not listed here."
    )
