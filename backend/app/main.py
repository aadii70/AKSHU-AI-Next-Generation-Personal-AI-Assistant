from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import llm
from .config import get_settings
from .db import init_db
from .routers import activity, agents, auth, automation, chat, files, memories, missions, productivity, search, settings, system, vision, voice

app_settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    yield


APP_VERSION = "2.0.0"

app = FastAPI(title="AKSHU AI API", version=APP_VERSION, lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=app_settings.cors_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

for r in (auth, chat, memories, voice, vision, search, files, productivity, automation, agents, missions, system, activity, settings):
    app.include_router(r.router)


@app.exception_handler(llm.LLMNotConfigured)
async def llm_not_configured_handler(request: Request, exc: llm.LLMNotConfigured):
    return JSONResponse(status_code=503, content={"detail": str(exc)})


@app.exception_handler(llm.LLMError)
async def llm_error_handler(request: Request, exc: llm.LLMError):
    return JSONResponse(status_code=502, content={"detail": str(exc)})


@app.get("/api/health")
async def health():
    providers = llm.providers_status()
    return {
        "status": "ok",
        "app": "AKSHU AI",
        "version": APP_VERSION,
        "llm_configured": app_settings.llm_ready,
        "models": providers["models"],
        "providers": providers,
    }


# Serve the built desktop UI from the same server, so the app runs as one local process.
FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if (FRONTEND_DIST / "index.html").is_file():
    if (FRONTEND_DIST / "assets").is_dir():
        app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}")
    async def serve_ui(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")
        target = (FRONTEND_DIST / full_path).resolve()
        if full_path and target.is_file() and FRONTEND_DIST.resolve() in target.parents:
            return FileResponse(target)
        return FileResponse(FRONTEND_DIST / "index.html")
