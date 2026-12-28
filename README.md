# AKSHU AI

**Your Personal Intelligence. Your Digital Companion.**

A private, multilingual (English, Hindi, Marathi) personal AI agent that runs on your own device. It opens as a desktop app window (not a website) and works only on the computer where it is installed.

- **Frontend:** React 18 + TypeScript + Vite + Tailwind CSS + lucide-react (dark glassmorphism UI)
- **Backend:** FastAPI + SQLAlchemy async (SQLite by default, PostgreSQL supported) + JWT auth
- **AI:** any OpenAI-compatible REST endpoint (chat, vision, embeddings). **No key = no fake answers**; the API returns a clear 503 message.

---

## 1. Put your avatar image in place

The app has a fixed avatar slot. Save your robotic female avatar image as:

```
frontend/public/avatar.png
```

Until you add it, the app shows a placeholder (`frontend/public/avatar-fallback.svg`) that says "Add your avatar image as public/avatar.png". The Avatar component only adds glow/animation around the image; it does not change the image.

---

## 2. Backend setup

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
| `DATABASE_URL` | Default `sqlite+aiosqlite:///./akshu.db`. Or `postgresql+asyncpg://user:pass@host:5432/akshu` |
| `JWT_SECRET` | Long random string that signs login tokens |
| `ACCESS_TOKEN_MINUTES` | Login token lifetime (default 7 days) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | Optional. Needed only to actually send email. Without them the Email Assistant only makes drafts. |
| `CORS_ORIGINS` | Allowed web origins (the Vite proxy makes this mostly unnecessary in dev) |

Run the server:

```bash
cd backend
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Health check: <http://127.0.0.1:8000/api/health> — shows `llm_configured` true/false.

> `pyautogui` is in `requirements.txt` and enables "type text" and "take a screenshot" on the device. Optional: `pip install playwright && playwright install chromium` enables real headless browser reading; without Playwright, page reading falls back to plain HTTP fetch.

---

## 3. Start the AI agent as a desktop app

Double-click **`AKSHU AI.bat`** in the project folder. Or run:

```bash
backend/.venv/Scripts/python.exe akshu_agent.py
```

The launcher starts one local server on `127.0.0.1` that serves the UI **and** all device tools. It opens a plain app window with Edge or Chrome app mode (no tabs, no address bar). When you close the window, the server stops. The server listens on `127.0.0.1` only, so other devices on your network cannot reach it. A log is written to `%TEMP%\akshu_agent.log`.

The local device account starts with **Computer control** and **Browser** allowed, so the agent can open apps, type text, take a screenshot and open sites on this device directly, without a per-action confirm step. You can ask for these in the chat itself, for example "open calculator", "open youtube.com" or "take a screenshot", in English, Hindi or Marathi. The chat agent plans the action with the LLM, runs it on this device, and tells you the real result. Email sending and file deleting stay off by default. You can change all of these in Settings.

## 4. Frontend setup (development only)

```bash
cd frontend
npm install
npm run dev
```

Open <http://127.0.0.1:5173>. Vite proxies `/api` (including WebSockets) to `http://127.0.0.1:8000`.

There is no login page. The app opens directly and uses one local account on this computer (`local@akshu.local`). The register/login API still exists for future multi-user use.

Production build: `npm run build` (output in `frontend/dist`).

---

## 5. Pages and what is real

| Page | What it does | Needs |
|---|---|---|
| Dashboard | Avatar, greeting, quick actions, recent chats, open tasks, AI status | — |
| AI Chat | Streaming chat (WebSocket), conversation history, markdown, voice reply, auto-memory ("Remember that…") | LLM key |
| Voice Assistant | Speech input (en-IN / hi-IN / mr-IN), spoken replies, optional wake word | Browser speech support; TTS uses server `edge-tts` (needs internet) with browser voice fallback |
| Personal Memory | Add, edit, delete, search memories. Semantic search uses embeddings when a key is set; otherwise keyword match with simple stemming | — (LLM key improves search) |
| AI Vision | Upload an image and ask about it | LLM key (vision model) |
| Computer Control | Open allowed apps, open a URL, type text, take a screenshot of this screen, read a web page; the chat agent can also trigger open app, open URL, type text and screenshot when asked in chat | Permission only (Computer and Browser are ON for the local device account; actions run directly) |
| Internet Search | Web search, AI research with cited sources, summarize a URL, compare options | Search: no key. AI modes: LLM key |
| File Intelligence | Upload PDF/DOCX/TXT/CSV/XLSX/MD, auto-summary, ask questions about a file, delete | LLM key for summary/Q&A; delete needs permission + confirm |
| Task Automation | Tasks (status, priority, due date), reminders, AI daily plan | LLM key for daily plan |
| Calendar Assistant | Month calendar, add/delete events, upcoming list | — |
| Email Assistant | AI writes drafts, you edit, then send | LLM key for drafts; SMTP + permission + confirm to send |
| AI Agents | 6 agents: Personal Assistant, Research, Coding, File Analysis, Browser, Productivity | LLM key; Browser agent needs browser permission |
| Activity History | Full log of actions with module filter, stats, clear log | — |
| Settings & Security | Profile, reply language, voice, wake word, permissions (all OFF by default), data delete, account delete | — |

### Security model

- API keys live only in `backend/.env` on the server. They are never sent to the browser.
- Passwords are hashed with PBKDF2-HMAC-SHA256. Login uses signed JWT tokens.
- All user data is scoped to the logged-in user.
- The server binds to `127.0.0.1` only. It is not reachable from other devices.
- For the single local device account, computer control and browser are ON. Email sending and file deleting are OFF. Computer actions run directly when the permission is on; `confirm=true` is still accepted but no longer required for them. The chat agent runs the same actions (open app, open URL, type text, screenshot) when your chat message asks for them; it never runs an action that is not in that short allowed list, and every action is logged. Email sending and file deleting still need the permission **and** `confirm=true`.
- Every sensitive action is written to Activity History.

---

## 6. Honest status

Tested with a live server and SQLite (50 automated API checks passed): auth, settings, memories, tasks, reminders, events, file upload/read/delete, permissions, activity log, account/data deletion, web search, server TTS, and that all AI routes return a clear 503 when no key is set.

**Not yet tested live (needs your API key):** chat streaming, vision, research/compare/summarize AI answers, file summary and Q&A, daily plan, email drafts, agent runs. These are implemented against the OpenAI-compatible REST API but have not been run against a real provider yet.

**Not tested in a browser UI:** pages were built and the production build succeeds, but the screens were not clicked through.

### Known limits

- Memory embeddings are stored as JSON text in the database, with cosine similarity computed in Python. It works on SQLite and PostgreSQL. A native `pgvector` column is not implemented.
- `edge-tts` is a Microsoft Edge online voice; if Microsoft blocks it or the machine is offline, the app falls back to the browser voice.
- Web search scrapes DuckDuckGo's HTML page and can be rate-limited.
- Wake word and speech-to-text use the browser Web Speech API (Chrome/Edge work best).
