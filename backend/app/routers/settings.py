import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import get_settings
from ..db import get_db
from ..deps import get_current_user
from ..models import (
    ActivityLog, CalendarEvent, Conversation, EmailDraft, FileRecord, Memory, Message,
    Mission, Reminder, Task, User,
)
from ..services import log_activity

router = APIRouter(prefix="/api/settings", tags=["settings"])
app_settings = get_settings()

DEFAULT_PERMS = {"computer": False, "browser": False, "email_send": False, "file_delete": False}


class Permissions(BaseModel):
    computer: bool = False
    browser: bool = False
    email_send: bool = False
    file_delete: bool = False


class SettingsIn(BaseModel):
    name: str | None = None
    language: str | None = None
    voice_output: bool | None = None
    wake_word_enabled: bool | None = None
    wake_word: str | None = None
    permissions: Permissions | None = None


def _perms(user: User) -> dict:
    perms = dict(DEFAULT_PERMS)
    try:
        perms.update(json.loads(user.permissions or "{}"))
    except Exception:
        pass
    return perms


def _out(user: User) -> dict:
    return {
        "id": user.id,
        "email": user.email,
        "name": user.name,
        "language": user.language,
        "voice_output": user.voice_output,
        "wake_word_enabled": user.wake_word_enabled,
        "wake_word": user.wake_word,
        "permissions": _perms(user),
        "llm_configured": app_settings.llm_ready,
        "smtp_configured": bool(app_settings.SMTP_HOST and app_settings.SMTP_USER and app_settings.SMTP_PASSWORD),
    }


@router.get("")
async def get_my_settings(user: User = Depends(get_current_user)):
    return _out(user)


@router.patch("")
async def update_settings(body: SettingsIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    if body.name is not None:
        user.name = body.name.strip()[:120]
    if body.language is not None:
        if body.language not in ("en", "hi", "mr"):
            raise HTTPException(status_code=400, detail="Language must be en, hi or mr.")
        user.language = body.language
    if body.voice_output is not None:
        user.voice_output = body.voice_output
    if body.wake_word_enabled is not None:
        user.wake_word_enabled = body.wake_word_enabled
    if body.wake_word is not None:
        w = body.wake_word.strip().lower()[:60]
        if len(w) < 2:
            raise HTTPException(status_code=400, detail="Wake word is too short.")
        user.wake_word = w
    if body.permissions is not None:
        user.permissions = json.dumps(body.permissions.model_dump())
    await db.commit()
    await db.refresh(user)
    await log_activity(db, user.id, "settings", "Settings updated")
    return _out(user)


@router.delete("/data")
async def delete_all_data(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    for model in (Message, Conversation, Memory, Mission, Task, Reminder, CalendarEvent, FileRecord, EmailDraft, ActivityLog):
        await db.execute(delete(model).where(model.user_id == user.id))
    await db.commit()
    return {"ok": True}


@router.delete("/account")
async def delete_account(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    for model in (Message, Conversation, Memory, Mission, Task, Reminder, CalendarEvent, FileRecord, EmailDraft, ActivityLog):
        await db.execute(delete(model).where(model.user_id == user.id))
    await db.delete(user)
    await db.commit()
    return {"ok": True}
