# AKSHU AI V2.0

**Your Personal Intelligence. Your Digital Companion.**

A private, multilingual (English, Hindi, Marathi) personal AI agent that runs on your own device. It opens as a desktop app window (not a website) and works only on the computer where it is installed.

- **Frontend:** React 18 + TypeScript + Vite + Tailwind CSS + lucide-react (dark glassmorphism UI)
- **Backend:** FastAPI + SQLAlchemy async (SQLite by default, PostgreSQL supported) + JWT auth
- **AI:** multi-provider brain: any OpenAI-compatible endpoint (Groq, OpenAI, OpenRouter, local Ollama) as primary, plus optional Google Gemini and Anthropic Claude. **No key = no fake answers**; the API returns a clear 503 message.

---

## 1. What is new in V2.0

| V2 feature | Status | Where |
|---|---|---|
| Multi-model brain (OpenAI-compatible, Gemini, Claude) with model choice per task (chat / reasoning / code / vision) | Implemented. Live-tested on the primary provider (Groq). Gemini and Claude paths are written but need your keys to test | `backend/app/llm.py`, `backend/.env` |
| Autonomous Mission engine: planner, ordered step execution, tool use, verification | Implemented and live-tested | `backend/app/orchestrator.py`, Mission Control page |
| Sensitive-step approval gate (shell commands pause until you approve or reject) | Implemented and live-tested | Mission Control page, `POST /api/missions/{id}/approve` |
| Command safety policy (blocks `rm -rf`, `format`, `shutdown`, `reg delete`, encoded PowerShell scripts and similar) | Implemented and unit-tested | `backend/app/orchestrator.py` |
| Prompt-injection guard: web pages, search results and documents are wrapped as untrusted data and flagged instruction phrases are neutralised | Implemented and unit-tested; used by agents, file Q&A, knowledge search and missions | `backend/app/safety.py` |
| 10 agents: Personal Assistant, Research, Coding, Developer, Browser, Data Analyst, Personal Secretary, File Manager, Security, Task Automation | Implemented | AI Agents page |
| Whisper speech-to-text endpoint (`POST /api/voice/transcribe`, model `whisper-large-v3` on the provider) | Implemented. Needs a provider with a Whisper model (Groq has one) | `backend/app/routers/voice.py` |
| PPTX reading + personal knowledge base across all uploaded files (`POST /api/files/knowledge`) | Implemented (PPTX extraction unit-tested) | File Intelligence, `backend/app/services.py` |
| System performance stats (CPU, RAM, disk, app memory, provider and workspace counts) and agent activity monitor | Implemented | Mission Control page, `GET /api/system/stats` |
| Docker file + docker-compose (app + PostgreSQL with pgvector image) | Written, **not tested** (no Docker on the build machine) | `Dockerfile`, `docker-compose.yml` |
| Automated tests (28 offline tests: routing, safety, planning, command policy, PPTX, full mission flow with approval) | Passing | `backend/tests/test_v2.py` |

---

## 2. Put your avatar image in place

The app has a fixed avatar slot. Save your robotic female avatar image as:

```
frontend/public/avatar.png
```

Until you add it, the app shows a placeholder (`frontend/public/avatar-fallback.svg`) that says "Add your avatar image as public/avatar.png". The Avatar component only adds glow/animation around the image; it does not change the image.

---

## 3. Backend setup

```bash
cd backend
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt     # Windows
# source .venv/bin/activate && pip install -r requirements.txt  # macOS/Linux
```

Copy `.env.example` to `.env` and edit it:

| Variable | What it does |
|---|---|
| `LLM_API_KEY` | **Required for all AI features.** Your OpenAI-compatible API key. Stored only on the server. |
| `LLM_BASE_URL` | Endpoint base, default `https://api.openai.com/v1` (works with OpenRouter, Groq, Gemini OpenAI-compat, local Ollama, etc.) |
| `LLM_MODEL` / `VISION_MODEL` / `EMBEDDING_MODEL` | Model names for chat, image analysis and memory embeddings |
| `LLM_REASONING_MODEL` / `LLM_CODE_MODEL` | Optional. Models for planning/missions/research and coding. Empty = `LLM_MODEL` |
| `WHISPER_MODEL` | Speech-to-text model on the primary provider (default `whisper-large-v3`) |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional second provider (Google Gemini, OpenAI-compatible endpoint) |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_MODEL` | Optional third provider (Anthropic Claude, Messages API) |
| `TAVILY_API_KEY`, `BRAVE_API_KEY` | Optional web search API keys (Tavily or Brave). Strongly recommended: without a key, web search scrapes DuckDuckGo/Bing, and those pages now often return a captcha or empty results |
| `DATABASE_URL` | Default `sqlite+aiosqlite:///./akshu.db`. Or `postgresql+asyncpg://user:pass@host:5432/akshu` |
| `JWT_SECRET` | Long random string that signs login tokens |
| `ACCESS_TOKEN_MINUTES` | Login token lifetime (default 7 days) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Optional. Needed only to actually send email. Without them the Email Assistant only makes drafts. |
| `CORS_ORIGINS` | Allowed web origins (the Vite proxy makes this mostly unnecessary in dev) |

How the brain picks a model:

- **chat** -> `LLM_MODEL` on the primary provider; else Gemini; else Claude.
- **reasoning** (missions, research, data, security agents) -> `LLM_REASONING_MODEL` on the primary; else Claude; else Gemini.
- **code** (coding and developer agents) -> `LLM_CODE_MODEL` on the primary; else Claude; else Gemini.
- **vision** -> `VISION_MODEL` on the primary; else Gemini; else Claude.

Run the server:

```bash
cd backend
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Health check: <http://127.0.0.1:8000/api/health> — shows the version, providers and the model chosen for each task.

> `pyautogui` is in `requirements.txt` and enables "type text" and "take a screenshot" on the device. Optional: `pip install playwright && playwright install chromium` enables real headless browser reading; without Playwright, page reading falls back to plain HTTP fetch.

Run the tests:

```bash
cd backend
.venv/Scripts/python.exe -m pytest tests -q
```

---

## 4. Start the AI agent as a desktop app

Double-click **`AKSHU AI.bat`** in the project folder. Or run:

```bash
backend/.venv/Scripts/python.exe akshu_agent.py
```

The launcher starts one local server on `127.0.0.1` that serves the UI **and** all device tools. It opens a plain app window with Edge or Chrome app mode (no tabs, no address bar). When you close the window, the server stops. The server listens on `127.0.0.1` only, so other devices on your network cannot reach it. A log is written to `%TEMP%\akshu_agent.log`.

The local device account starts with **Computer control** and **Browser** allowed, so the agent can open apps, type text, take a screenshot and open sites on this device directly, without a per-action confirm step. You can ask for these in the chat itself, for example "open calculator", "open youtube.com" or "take a screenshot", in English, Hindi or Marathi. The chat agent plans the action with the LLM, runs it on this device, and tells you the real result. Email sending and file deleting stay off by default. You can change all of these in Settings.

## 5. Frontend setup (development only)

```bash
cd frontend
npm install
npm run dev
```

Open <http://127.0.0.1:5173>. Vite proxies `/api` (including WebSockets) to `http://127.0.0.1:8000`.

There is no login page. The app opens directly and uses one local account on this computer (`local@akshu.local`). The register/login API still exists for future multi-user use.

Production build: `npm run build` (output in `frontend/dist`).

---

## 6. Pages and what is real

| Page | What it does | Needs |
|---|---|---|
| Dashboard | Avatar, greeting, quick actions, recent chats, open tasks, AI status | — |
| AI Chat | Streaming chat (WebSocket), conversation history, markdown, voice reply, auto-memory ("Remember that…"), device actions ("open calculator", "take a screenshot") | LLM key |
| Voice Assistant | Speech input (en-IN / hi-IN / mr-IN), spoken replies, optional wake word | Browser speech support; TTS uses server `edge-tts` (needs internet) with browser voice fallback |
| Personal Memory | Add, edit, delete, search memories. Semantic search uses embeddings when a key is set; otherwise keyword match with simple stemming | — (LLM key improves search) |
| AI Vision | Upload an image and ask about it | LLM key (vision model) |
| Computer Control | Open allowed apps, open a URL, type text, take a screenshot of this screen, read a web page | Permission only (Computer and Browser are ON for the local device account; actions run directly) |
| Internet Search | Web search, AI research with cited sources, summarize a URL, compare options | Search: no key. AI modes: LLM key |
| File Intelligence | Upload PDF/DOCX/PPTX/TXT/CSV/XLSX/MD, auto-summary, ask questions about a file, delete | LLM key for summary/Q&A; delete needs permission + confirm |
| Task Automation | Tasks (status, priority, due date), reminders, AI daily plan | LLM key for daily plan |
| Calendar Assistant | Month calendar, add/delete events, upcoming list | — |
| Email Assistant | AI writes drafts, you edit, then send | LLM key for drafts; SMTP + permission + confirm to send |
| AI Agents | 10 agents: Personal Assistant, Research, Coding, Developer, Browser, Data Analyst, Personal Secretary, File Manager, Security, Task Automation | LLM key; Browser agent needs browser permission |
| Mission Control | Give one goal; AKSHU plans steps, runs real tools, pauses sensitive steps for your approval, verifies the result, shows system stats and agent activity | LLM key; terminal steps need your approval in the page; open app/URL need the matching permission |
| Activity History | Full log of actions with module filter, stats, clear log | — |
| Settings & Security | Profile, reply language, voice, wake word, permissions, data delete, account delete | — |

### Mission tools

A mission plan can use these real tools: web search, read a web page, read an uploaded document, open an allowed app, open a website, save a memory, create a task, create a reminder, save a Markdown report (stored as a file), run a shell command (approval required, safety policy applies) and plain reasoning.

### Security model

- API keys live only in `backend/.env` on the server. They are never sent to the browser.
- Passwords are hashed with PBKDF2-HMAC-SHA256. Login uses signed JWT tokens.
- All user data is scoped to the logged-in user.
- The server binds to `127.0.0.1` only. It is not reachable from other devices.
- For the single local device account, computer control and browser are ON. Email sending and file deleting are OFF. Computer actions run directly when the permission is on; `confirm=true` is still accepted but no longer required for them. Email sending and file deleting still need the permission **and** `confirm=true`.
- Untrusted text from the web and from uploaded files is wrapped as data with clear markers, and known injection phrases (English, Hindi, Marathi) are neutralised before the model sees them.
- Mission shell commands need explicit approval in Mission Control. Dangerous commands are always blocked, even after approval.
- Every sensitive action is written to Activity History.

---

## 7. Honest status

**Tested live with a real AI provider (Groq) and SQLite:**

- Chat replies and streaming, research with web search, file summary and Q&A, multi-step missions (plan -> steps -> verification), approval gate for a shell step, system stats, knowledge search.
- 28 offline automated tests pass (`backend/tests/test_v2.py`).

**Implemented but not tested live:**

- Gemini and Anthropic provider paths (need `GEMINI_API_KEY` / `ANTHROPIC_API_KEY`).
- Whisper transcription endpoint (needs audio from a real microphone; Groq `whisper-large-v3` is the intended model).
- Docker image and docker-compose (no Docker on the build machine).
- Mission Control page and the new agent list were built (production build passes) but the screens were not clicked through in a browser.

### Known limits

- Memory embeddings are stored as JSON text in the database, with cosine similarity computed in Python. It works on SQLite and PostgreSQL. A native `pgvector` column is not used yet (the compose file only provides the pgvector-ready database image).
- Mission planning and execution are hand-written async code, not the LangGraph library. There is a single sequential execution path with approval pauses and final verification.
- Speech-to-text uses the Whisper API on the provider; there is no local Whisper model. Voice input in the UI uses the browser Web Speech API (Chrome/Edge work best).
- Computer control uses PyAutoGUI with a short allowed-app list. Playwright is optional for reading pages.
- `edge-tts` is a Microsoft Edge online voice; if Microsoft blocks it or the machine is offline, the app falls back to the browser voice.
- Web search scrapes DuckDuckGo's HTML page with a Bing fallback, and can be rate-limited or blocked by captcha (seen on the build machine: DuckDuckGo returned an empty anti-bot page). Set `TAVILY_API_KEY` or `BRAVE_API_KEY` for reliable search.
- The UI is a dark theme only. There is no light theme switch yet.

### Roadmap (not built yet)

- Biometric unlock (Windows Hello / fingerprint) for the local account.
- Full database encryption at rest and encrypted backups.
- Native `pgvector` columns and real vector indexes.
- LangGraph-based graph missions with parallel branches.
- Dedicated agent activity monitor with live per-agent timelines and a performance dashboard with history.
- Light theme switch.
- Local Whisper model and local neural TTS.
- Playwright-powered full browser agent.
