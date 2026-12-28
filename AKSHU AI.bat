@echo off
rem Start AKSHU AI as a desktop app on this device (no browser tab, no console window).
setlocal
set "ROOT=%~dp0"
if not exist "%ROOT%backend\.venv\Scripts\pythonw.exe" (
  echo AKSHU AI is not set up yet. Run the setup steps in README.md first.
  pause
  exit /b 1
)
start "" "%ROOT%backend\.venv\Scripts\pythonw.exe" "%ROOT%akshu_agent.py"
endlocal
