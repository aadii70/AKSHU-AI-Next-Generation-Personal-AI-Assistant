"""AKSHU AI desktop launcher.

Runs the AKSHU AI agent on this device only:
1. Starts the local server (127.0.0.1) that serves the UI and the device tools.
2. Opens it in a desktop app window (Edge or Chrome app mode), not a normal website tab.
3. When you close the window, the server stops.

Run:  backend\\.venv\\Scripts\\python.exe akshu_agent.py
Or double-click "AKSHU AI.bat" in the project folder.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PORT = int(os.environ.get("AKSHU_PORT", "8000"))
URL = f"http://127.0.0.1:{PORT}"
LOG = Path(os.environ.get("TEMP", str(ROOT))) / "akshu_agent.log"


def log(msg: str) -> None:
    line = f"[{time.strftime('%H:%M:%S')}] {msg}"
    print(line, flush=True)
    try:
        with LOG.open("a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def server_up() -> bool:
    try:
        with urllib.request.urlopen(URL + "/api/health", timeout=1) as r:
            return r.status == 200
    except Exception:
        return False


def start_server() -> None:
    backend = ROOT / "backend"
    os.chdir(backend)
    if str(backend) not in sys.path:
        sys.path.insert(0, str(backend))
    import uvicorn

    config = uvicorn.Config("app.main:app", host="127.0.0.1", port=PORT, log_level="warning")
    uvicorn.Server(config).run()


def find_app_browser() -> str | None:
    """Find Edge or Chrome, which can open the UI in a plain app window (no tabs, no address bar)."""
    candidates: list[Path] = []
    pf = os.environ.get("ProgramFiles", r"C:\Program Files")
    pf86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
    local = os.environ.get("LOCALAPPDATA", "")
    candidates += [
        Path(pf86) / "Microsoft/Edge/Application/msedge.exe",
        Path(pf) / "Microsoft/Edge/Application/msedge.exe",
        Path(pf) / "Google/Chrome/Application/chrome.exe",
        Path(pf86) / "Google/Chrome/Application/chrome.exe",
        Path(local) / "Google/Chrome/Application/chrome.exe",
    ]
    if sys.platform == "darwin":
        candidates += [
            Path("/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"),
            Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
        ]
    for c in candidates:
        if c.is_file():
            return str(c)
    for name in ("msedge", "google-chrome", "chromium", "chromium-browser", "microsoft-edge"):
        found = shutil.which(name)
        if found:
            return found
    return None


def ensure_ui() -> None:
    if (ROOT / "frontend" / "dist" / "index.html").is_file():
        return
    npm = shutil.which("npm")
    if not npm:
        log("frontend/dist is missing and npm was not found. Run: cd frontend && npm install && npm run build")
        raise SystemExit(1)
    log("Building the UI (first run)…")
    subprocess.run([npm, "run", "build"], cwd=ROOT / "frontend", check=True, shell=(sys.platform == "win32"))


def main() -> None:
    ensure_ui()

    if server_up():
        log(f"AKSHU AI is already running on {URL}")
    else:
        log("Starting AKSHU AI local server…")
        threading.Thread(target=start_server, daemon=True).start()
        for _ in range(60):
            if server_up():
                break
            time.sleep(0.5)
        else:
            log("Server did not start. Check backend/.env and the log above.")
            raise SystemExit(1)
        log(f"Server ready on {URL}")

    browser = find_app_browser()
    if not browser:
        log("No Edge/Chrome found. Opening in the default browser. Press Ctrl+C here to stop.")
        webbrowser.open(URL)
        try:
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            return

    profile = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "AKSHU AI" / "app-window"
    profile.mkdir(parents=True, exist_ok=True)
    args = [
        browser,
        f"--app={URL}",
        "--window-size=1440,920",
        "--window-position=60,40",
        f"--user-data-dir={profile}",
        "--no-first-run",
        "--no-default-browser-check",
    ]
    log("Opening the AKSHU AI device window…")
    proc = subprocess.Popen(args)
    try:
        proc.wait()
    except KeyboardInterrupt:
        try:
            proc.terminate()
        except Exception:
            pass
    log("Window closed. AKSHU AI stopped.")


if __name__ == "__main__":
    main()
