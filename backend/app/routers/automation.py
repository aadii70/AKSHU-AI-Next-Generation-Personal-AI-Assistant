import asyncio
import base64
import io
import json
import os
import platform
import subprocess
import sys
import urllib.parse
import webbrowser

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..deps import get_current_user
from ..models import User
from ..services import fetch_page_text, log_activity

router = APIRouter(prefix="/api/automation", tags=["automation"])

ALLOWED_APPS = {
    "notepad": {"windows": "notepad.exe", "darwin": "open -a TextEdit", "linux": "gedit"},
    "calculator": {"windows": "calc.exe", "darwin": "open -a Calculator", "linux": "gnome-calculator"},
    "file explorer": {"windows": "explorer.exe", "darwin": "open .", "linux": "xdg-open ."},
    "paint": {"windows": "mspaint.exe", "darwin": "open -a Preview", "linux": "krita"},
    "browser": {"windows": "msedge.exe", "darwin": "open -a Safari", "linux": "xdg-open"},
    "chrome": {"windows": "chrome.exe", "darwin": "open -a 'Google Chrome'", "linux": "google-chrome"},
    "command prompt": {"windows": "cmd.exe", "darwin": "open -a Terminal", "linux": "gnome-terminal"},
    "settings": {"windows": "ms-settings:", "darwin": "open x-apple.systempreferences:", "linux": "gnome-control-center"},
    "vscode": {"windows": "code", "darwin": "open -a 'Visual Studio Code'", "linux": "code"},
}


class OpenAppIn(BaseModel):
    app: str = Field(min_length=2, max_length=40)
    confirm: bool = False


class OpenUrlIn(BaseModel):
    url: str = Field(min_length=8, max_length=2000)
    confirm: bool = False


class TypeIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    confirm: bool = False


class FetchIn(BaseModel):
    url: str = Field(min_length=8, max_length=2000)


class ScreenshotIn(BaseModel):
    confirm: bool = False


def _perms(user: User) -> dict:
    try:
        return json.loads(user.permissions or "{}")
    except Exception:
        return {}


def _os_key() -> str:
    if sys.platform.startswith("win"):
        return "windows"
    if sys.platform == "darwin":
        return "darwin"
    return "linux"


def launch_app(app: str) -> None:
    """Start an allowed app on this computer. Raises on failure."""
    cmd = ALLOWED_APPS[app][_os_key()]
    if _os_key() == "windows":
        if cmd.endswith(":"):
            os.startfile(cmd)
        else:
            # "start" resolves apps through PATH and the Windows App Paths registry.
            subprocess.Popen(["cmd", "/c", "start", "", cmd], shell=False)
    else:
        subprocess.Popen(cmd.split(), shell=False)


def _require(perms: dict, key: str, confirm: bool, label: str) -> None:
    # Device actions run directly when the matching permission is on. The local
    # account has computer + browser allowed, so the agent acts without a
    # per-action confirm step. The confirm field stays optional for old clients.
    if not perms.get(key):
        raise HTTPException(status_code=403, detail=f"permission_required: enable '{label}' in Settings first.")


@router.get("/capabilities")
async def capabilities(user: User = Depends(get_current_user)):
    try:
        import pyautogui  # noqa: F401
        typing = True
    except Exception:
        typing = False
    try:
        import playwright  # noqa: F401
        browser = True
    except Exception:
        browser = False
    return {
        "os": platform.system(),
        "apps": list(ALLOWED_APPS.keys()),
        "typing_available": typing,
        "screenshot_available": typing,
        "playwright_available": browser,
        "permissions": _perms(user),
    }


@router.post("/open-app")
async def open_app(body: OpenAppIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    perms = _perms(user)
    _require(perms, "computer", body.confirm, "Computer control")
    app = body.app.strip().lower()
    if app not in ALLOWED_APPS:
        raise HTTPException(status_code=400, detail=f"App not in the allowed list: {', '.join(ALLOWED_APPS)}")
    try:
        launch_app(app)
    except Exception as e:
        await log_activity(db, user.id, "computer", "Open app failed", f"{app}: {e}", "error")
        raise HTTPException(status_code=500, detail=f"Could not open {app}: {e}")
    await log_activity(db, user.id, "computer", "App opened", app)
    return {"ok": True, "message": f"Opened {app}."}


@router.post("/open-url")
async def open_url(body: OpenUrlIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    perms = _perms(user)
    _require(perms, "browser", body.confirm, "Browser navigation")
    parsed = urllib.parse.urlparse(body.url)
    if parsed.scheme not in ("http", "https"):
        raise HTTPException(status_code=400, detail="Only http and https URLs are allowed.")
    try:
        # Opens in the default browser of the machine that runs the server
        await asyncio.to_thread(webbrowser.open, body.url)
    except Exception as e:
        await log_activity(db, user.id, "computer", "Open URL failed", f"{body.url}: {e}", "error")
        raise HTTPException(status_code=500, detail=f"Could not open URL: {e}")
    await log_activity(db, user.id, "computer", "Website opened", body.url)
    return {"ok": True, "message": f"Opened {body.url} in the default browser."}


@router.post("/type")
async def type_text(body: TypeIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    perms = _perms(user)
    _require(perms, "computer", body.confirm, "Computer control")
    try:
        import pyautogui
    except Exception:
        raise HTTPException(status_code=503, detail="Typing needs pyautogui on the server. Install it with: pip install pyautogui")
    try:
        await asyncio.sleep(1.0)  # time to focus the target window
        pyautogui.write(body.text, interval=0.01)
    except Exception as e:
        await log_activity(db, user.id, "computer", "Typing failed", str(e), "error")
        raise HTTPException(status_code=500, detail=f"Typing failed: {e}")
    await log_activity(db, user.id, "computer", "Text typed", body.text[:100])
    return {"ok": True, "message": "Text typed in the active window."}


@router.post("/screenshot")
async def screenshot(body: ScreenshotIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Take a picture of this device's screen and return it as a small JPEG."""
    perms = _perms(user)
    _require(perms, "computer", body.confirm, "Computer control")
    try:
        import pyautogui
    except Exception:
        raise HTTPException(status_code=503, detail="Screenshots need pyautogui on the server. Install it with: pip install pyautogui")
    try:
        def _grab():
            shot = pyautogui.screenshot()
            shot.thumbnail((1280, 1280))
            buf = io.BytesIO()
            shot.convert("RGB").save(buf, "JPEG", quality=80)
            return buf.getvalue(), shot.size

        raw, size = await asyncio.to_thread(_grab)
    except Exception as e:
        await log_activity(db, user.id, "computer", "Screenshot failed", str(e), "error")
        raise HTTPException(status_code=500, detail=f"Screenshot failed: {e}")
    await log_activity(db, user.id, "computer", "Screenshot taken", f"{size[0]}x{size[1]}")
    return {
        "ok": True,
        "message": "Screenshot taken from this device.",
        "width": size[0],
        "height": size[1],
        "image": "data:image/jpeg;base64," + base64.b64encode(raw).decode(),
    }


@router.post("/browser/fetch")
async def browser_fetch(body: FetchIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Read a web page with the browser automation permission. Uses Playwright when installed, else HTTP."""
    perms = _perms(user)
    if not perms.get("browser"):
        raise HTTPException(status_code=403, detail="permission_required: enable 'Browser navigation' in Settings first.")
    if urllib.parse.urlparse(body.url).scheme not in ("http", "https"):
        raise HTTPException(status_code=400, detail="Only http and https URLs are allowed.")
    title, text = "", ""
    used = "http"
    try:
        import playwright  # noqa: F401
        from playwright.async_api import async_playwright

        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            page = await browser.new_page()
            await page.goto(body.url, timeout=30000, wait_until="domcontentloaded")
            title = await page.title()
            text = await page.inner_text("body")
            await browser.close()
        used = "playwright"
    except ImportError:
        title, text = await fetch_page_text(body.url, max_chars=8000)
    except Exception:
        title, text = await fetch_page_text(body.url, max_chars=8000)
    text = (text or "").strip()[:8000]
    if not text:
        raise HTTPException(status_code=422, detail="No readable text found on this page.")
    await log_activity(db, user.id, "computer", "Page read", f"{body.url} ({used})")
    return {"title": title, "url": body.url, "text": text, "engine": used}
