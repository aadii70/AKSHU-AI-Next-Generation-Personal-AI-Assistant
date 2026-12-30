from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from .. import llm
from ..db import get_db
from ..deps import get_current_user
from ..models import User
from ..services import log_activity

router = APIRouter(prefix="/api/voice", tags=["voice"])

VOICES = {
    "en": "en-IN-NeerjaNeural",
    "hi": "hi-IN-SwaraNeural",
    "mr": "mr-IN-AarohiNeural",
}


class TTSIn(BaseModel):
    text: str = Field(min_length=1, max_length=5000)
    language: str = Field(default="en", pattern="^(en|hi|mr)$")


@router.get("/voices")
async def voices():
    return {"voices": VOICES}


@router.post("/tts")
async def tts(body: TTSIn, user: User = Depends(get_current_user)):
    """Server-side neural text-to-speech using edge-tts (needs internet)."""
    try:
        import edge_tts
    except ImportError:
        raise HTTPException(status_code=503, detail="Server text-to-speech is not installed. The browser voice will be used instead.")
    voice = VOICES[body.language]
    try:
        communicate = edge_tts.Communicate(body.text[:5000], voice)
        audio = bytearray()
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                audio.extend(chunk["data"])
        if not audio:
            raise RuntimeError("No audio returned")
    except Exception as e:
        raise HTTPException(status_code=502, detail=f"Text-to-speech failed: {e}")
    return Response(content=bytes(audio), media_type="audio/mpeg")


@router.post("/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    language: str = Form(default="auto"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Speech-to-text with Whisper on the AI provider (Groq or OpenAI)."""
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="The recording is empty.")
    if len(data) > 25 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="The recording is larger than 25 MB.")
    lang = language if language in ("en", "hi", "mr") else ""
    try:
        text = await llm.transcribe(data, file.filename or "speech.webm", lang)
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except llm.LLMError as e:
        raise HTTPException(status_code=502, detail=str(e))
    if not text:
        raise HTTPException(status_code=422, detail="No speech was recognized in this recording.")
    await log_activity(db, user.id, "voice", "Speech transcribed", text[:120])
    return {"text": text}
