from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from ..deps import get_current_user
from ..models import User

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
