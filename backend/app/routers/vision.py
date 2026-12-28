from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from .. import llm
from ..db import get_db
from ..deps import get_current_user
from ..models import User
from ..persona import detect_language, language_instruction
from ..services import log_activity

router = APIRouter(prefix="/api/vision", tags=["vision"])

MAX_BYTES = 8 * 1024 * 1024
ALLOWED = {"image/png", "image/jpeg", "image/webp", "image/gif"}


@router.post("/analyze")
async def analyze(
    file: UploadFile = File(...),
    prompt: str = Form(default="Describe this image in detail. If it has text, extract it."),
    language: str = Form(default="auto"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="The image file is empty.")
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="Image is larger than 8 MB.")
    mime = file.content_type or "image/png"
    if mime not in ALLOWED:
        raise HTTPException(status_code=400, detail="Only PNG, JPEG, WEBP and GIF images are supported.")

    lang = language if language in ("en", "hi", "mr") else detect_language(prompt, fallback=user.language)
    if lang == "en" and prompt and any("\u0900" <= ch <= "\u097f" for ch in prompt):
        lang = detect_language(prompt, fallback=user.language)

    full_prompt = (
        "You are AKSHU AI, a vision assistant. "
        + language_instruction(lang)
        + " Answer clearly with Markdown. Do not invent details that are not visible.\n\nUser request: "
        + prompt
    )
    try:
        answer = await llm.vision(data, mime, full_prompt)
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except llm.LLMError as e:
        await log_activity(db, user.id, "vision", "Image analysis failed", str(e), "error")
        raise HTTPException(status_code=502, detail=str(e))

    await log_activity(db, user.id, "vision", "Image analyzed", file.filename or "image")
    return {"answer": answer, "language": lang, "filename": file.filename}
