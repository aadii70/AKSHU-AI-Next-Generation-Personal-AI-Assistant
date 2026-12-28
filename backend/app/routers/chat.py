import json
import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import device_actions, llm
from ..db import SessionLocal, get_db
from ..deps import get_current_user
from ..models import Conversation, Message, User
from ..persona import build_chat_messages, detect_language
from ..security import decode_token
from ..services import log_activity, save_memory, search_memories

router = APIRouter(prefix="/api/chat", tags=["chat"])

REMEMBER_RE = re.compile(
    r"^\s*(?:please\s+)?(?:remember(?:\s+that)?|yaad\s+rakho|याद\s+रखो|याद\s+रखना|लक्षात\s+ठेवा|लक्षात\s+ठेव|remember\s+ki)[\s:,]+(.+)",
    re.IGNORECASE | re.DOTALL,
)


class ChatIn(BaseModel):
    conversation_id: int | None = None
    message: str = Field(min_length=1, max_length=12000)
    language: str = Field(default="auto", pattern="^(auto|en|hi|mr)$")


class RenameIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)


def _conv_out(c: Conversation) -> dict:
    return {"id": c.id, "title": c.title, "language": c.language, "created_at": c.created_at, "updated_at": c.updated_at}


def _msg_out(m: Message) -> dict:
    return {"id": m.id, "conversation_id": m.conversation_id, "role": m.role, "content": m.content, "language": m.language, "created_at": m.created_at}


async def _get_conversation(db: AsyncSession, user_id: int, conversation_id: int) -> Conversation:
    conv = await db.get(Conversation, conversation_id)
    if not conv or conv.user_id != user_id:
        raise HTTPException(status_code=404, detail="Conversation not found")
    return conv


async def _history(db: AsyncSession, conversation_id: int, limit: int = 20) -> list[dict]:
    rows = (
        await db.execute(
            select(Message).where(Message.conversation_id == conversation_id).order_by(Message.id.desc()).limit(limit)
        )
    ).scalars().all()
    return [{"role": m.role, "content": m.content} for m in reversed(rows)]


def _resolve_language(requested: str, text: str, conv: Conversation | None, user: User) -> str:
    if requested != "auto":
        return requested
    detected = detect_language(text, fallback=(conv.language if conv else user.language))
    if detected == "en" and re.search(r"[A-Za-z]", text):
        return "en"
    return detected


@router.get("/conversations")
async def list_conversations(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (
        await db.execute(select(Conversation).where(Conversation.user_id == user.id).order_by(Conversation.updated_at.desc()).limit(100))
    ).scalars().all()
    return [_conv_out(c) for c in rows]


@router.post("/conversations")
async def create_conversation(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    conv = Conversation(user_id=user.id, language=user.language)
    db.add(conv)
    await db.commit()
    await db.refresh(conv)
    return _conv_out(conv)


@router.get("/conversations/{conversation_id}/messages")
async def get_messages(conversation_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await _get_conversation(db, user.id, conversation_id)
    rows = (
        await db.execute(select(Message).where(Message.conversation_id == conversation_id).order_by(Message.id))
    ).scalars().all()
    return [_msg_out(m) for m in rows]


@router.patch("/conversations/{conversation_id}")
async def rename_conversation(conversation_id: int, body: RenameIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    conv = await _get_conversation(db, user.id, conversation_id)
    conv.title = body.title.strip()
    await db.commit()
    return _conv_out(conv)


@router.delete("/conversations/{conversation_id}")
async def delete_conversation(conversation_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    conv = await _get_conversation(db, user.id, conversation_id)
    await db.execute(delete(Message).where(Message.conversation_id == conv.id))
    await db.delete(conv)
    await db.commit()
    return {"ok": True}


@router.post("/message")
async def chat_once(body: ChatIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Non-streaming chat for simple clients."""
    conv = await _get_conversation(db, user.id, body.conversation_id) if body.conversation_id else None
    if conv is None:
        conv = Conversation(user_id=user.id, language=user.language)
        db.add(conv)
        await db.commit()
        await db.refresh(conv)
    text = body.message.strip()
    lang = _resolve_language(body.language, text, conv, user)
    if conv.title == "New conversation":
        conv.title = text[:60]
    conv.language = lang
    conv.updated_at = datetime.now(timezone.utc)

    mem_match = REMEMBER_RE.match(text)
    saved_memory = None
    if mem_match:
        mem = await save_memory(db, user.id, mem_match.group(1).strip(), category="preference", source="chat")
        saved_memory = {"id": mem.id, "content": mem.content}

    history = await _history(db, conv.id)
    user_msg = Message(conversation_id=conv.id, user_id=user.id, role="user", content=text, language=lang)
    db.add(user_msg)
    await db.commit()

    mems = await search_memories(db, user.id, text)
    # Let the chat agent run device actions (open app, open URL, type, screenshot).
    planned = await device_actions.plan_actions(text)
    results = await device_actions.execute_actions(db, user, planned)
    extra = device_actions.context_note(results)
    messages = build_chat_messages(user.name, history + [{"role": "user", "content": text}], [m.content for m in mems], lang, extra_context=extra)
    try:
        answer = await llm.chat(messages)
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except llm.LLMError as e:
        await log_activity(db, user.id, "chat", "Chat failed", str(e), "error")
        raise HTTPException(status_code=502, detail=str(e))

    ai_msg = Message(conversation_id=conv.id, user_id=user.id, role="assistant", content=answer, language=lang)
    db.add(ai_msg)
    await db.commit()
    await db.refresh(ai_msg)
    await log_activity(db, user.id, "chat", "Chat message", f"conversation #{conv.id}")
    return {
        "conversation_id": conv.id,
        "title": conv.title,
        "language": lang,
        "message": _msg_out(ai_msg),
        "saved_memory": saved_memory,
        "actions": [{k: v for k, v in r.items() if k != "image"} for r in results],
    }


@router.websocket("/ws")
async def chat_ws(ws: WebSocket, token: str = Query(default="")):
    """Streaming chat over WebSocket.

    Client sends: {"type":"chat","conversation_id":1|null,"message":"...","language":"auto|en|hi|mr"}
    Server sends: {"type":"start",...}, {"type":"token","content":"..."}, {"type":"memory_saved",...},
                  {"type":"done","conversation_id":..,"message_id":..,"title":..,"language":..}
                  or {"type":"error","message":"..."}
    """
    user_id = decode_token(token)
    if user_id is None:
        await ws.close(code=4401)
        return
    await ws.accept()

    async with SessionLocal() as db:
        user = await db.get(User, user_id)
        if user is None:
            await ws.close(code=4401)
            return
        try:
            while True:
                raw = await ws.receive_text()
                try:
                    data = json.loads(raw)
                except Exception:
                    await ws.send_json({"type": "error", "message": "Invalid JSON."})
                    continue
                if data.get("type") != "chat":
                    await ws.send_json({"type": "error", "message": "Unknown message type."})
                    continue

                text = str(data.get("message") or "").strip()
                if not text:
                    await ws.send_json({"type": "error", "message": "Message is empty."})
                    continue
                if len(text) > 12000:
                    await ws.send_json({"type": "error", "message": "Message is too long."})
                    continue

                requested_lang = data.get("language") or "auto"
                if requested_lang not in ("auto", "en", "hi", "mr"):
                    requested_lang = "auto"

                conv: Conversation | None = None
                if data.get("conversation_id"):
                    conv = await db.get(Conversation, int(data["conversation_id"]))
                    if conv and conv.user_id != user.id:
                        conv = None
                if conv is None:
                    conv = Conversation(user_id=user.id, language=user.language)
                    db.add(conv)
                    await db.commit()
                    await db.refresh(conv)

                lang = _resolve_language(requested_lang, text, conv, user)
                if conv.title == "New conversation":
                    conv.title = text[:60]
                conv.language = lang
                conv.updated_at = datetime.now(timezone.utc)

                mem_match = REMEMBER_RE.match(text)
                if mem_match:
                    mem = await save_memory(db, user.id, mem_match.group(1).strip(), category="preference", source="chat")
                    await ws.send_json({"type": "memory_saved", "memory": {"id": mem.id, "content": mem.content}})

                history = await _history(db, conv.id)
                user_msg = Message(conversation_id=conv.id, user_id=user.id, role="user", content=text, language=lang)
                db.add(user_msg)
                await db.commit()

                mems = await search_memories(db, user.id, text)
                # Let the chat agent run device actions (open app, open URL, type, screenshot).
                planned = await device_actions.plan_actions(text)
                results = await device_actions.execute_actions(db, user, planned)
                for r in results:
                    await ws.send_json({"type": "action", "action": r})
                extra = device_actions.context_note(results)
                messages = build_chat_messages(
                    user.name,
                    history + [{"role": "user", "content": text}],
                    [m.content for m in mems],
                    lang,
                    extra_context=extra,
                )
                await ws.send_json({"type": "start", "conversation_id": conv.id, "title": conv.title, "language": lang})

                full = ""
                try:
                    async for delta in llm.stream_chat(messages):
                        full += delta
                        await ws.send_json({"type": "token", "content": delta})
                except llm.LLMNotConfigured as e:
                    await ws.send_json({"type": "error", "message": str(e)})
                    continue
                except llm.LLMError as e:
                    await log_activity(db, user.id, "chat", "Chat stream failed", str(e), "error")
                    await ws.send_json({"type": "error", "message": str(e)})
                    continue

                if not full.strip():
                    await ws.send_json({"type": "error", "message": "The AI provider returned an empty response."})
                    continue

                ai_msg = Message(conversation_id=conv.id, user_id=user.id, role="assistant", content=full, language=lang)
                db.add(ai_msg)
                await db.commit()
                await db.refresh(ai_msg)
                await log_activity(db, user.id, "chat", "Chat message", f"conversation #{conv.id}")
                await ws.send_json({
                    "type": "done",
                    "conversation_id": conv.id,
                    "message_id": ai_msg.id,
                    "title": conv.title,
                    "language": lang,
                })
        except WebSocketDisconnect:
            return
        except Exception as e:  # keep the socket alive on unexpected errors
            try:
                await ws.send_json({"type": "error", "message": f"Server error: {e}"})
            except Exception:
                pass
