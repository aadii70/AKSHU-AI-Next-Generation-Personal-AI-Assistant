import asyncio
import json
import smtplib
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import llm
from ..config import get_settings
from ..db import get_db
from ..deps import get_current_user
from ..models import CalendarEvent, EmailDraft, Reminder, Task, User
from ..persona import detect_language, language_instruction
from ..services import log_activity

router = APIRouter(prefix="/api/productivity", tags=["productivity"])
settings = get_settings()


# ---------- Tasks ----------
class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=2000)
    status: str = Field(default="pending", pattern="^(pending|in_progress|done)$")
    priority: str = Field(default="medium", pattern="^(low|medium|high)$")
    due_at: datetime | None = None


class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    status: str | None = Field(default=None, pattern="^(pending|in_progress|done)$")
    priority: str | None = Field(default=None, pattern="^(low|medium|high)$")
    due_at: datetime | None = None


def _task_out(t: Task) -> dict:
    return {"id": t.id, "title": t.title, "description": t.description, "status": t.status, "priority": t.priority, "due_at": t.due_at, "created_at": t.created_at}


@router.get("/tasks")
async def list_tasks(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Task).where(Task.user_id == user.id).order_by(Task.status, Task.id.desc()))).scalars().all()
    return [_task_out(t) for t in rows]


@router.post("/tasks")
async def create_task(body: TaskIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    t = Task(user_id=user.id, **body.model_dump())
    db.add(t)
    await db.commit()
    await db.refresh(t)
    await log_activity(db, user.id, "productivity", "Task created", t.title)
    return _task_out(t)


@router.put("/tasks/{task_id}")
async def update_task(task_id: int, body: TaskUpdate, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    t = await db.get(Task, task_id)
    if not t or t.user_id != user.id:
        raise HTTPException(status_code=404, detail="Task not found")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(t, k, v)
    await db.commit()
    await db.refresh(t)
    return _task_out(t)


@router.delete("/tasks/{task_id}")
async def delete_task(task_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    t = await db.get(Task, task_id)
    if not t or t.user_id != user.id:
        raise HTTPException(status_code=404, detail="Task not found")
    await db.delete(t)
    await db.commit()
    return {"ok": True}


# ---------- Reminders ----------
class ReminderIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    remind_at: datetime


class ReminderUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    remind_at: datetime | None = None
    done: bool | None = None


def _rem_out(r: Reminder) -> dict:
    return {"id": r.id, "title": r.title, "remind_at": r.remind_at, "done": r.done, "created_at": r.created_at}


@router.get("/reminders")
async def list_reminders(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Reminder).where(Reminder.user_id == user.id).order_by(Reminder.remind_at))).scalars().all()
    return [_rem_out(r) for r in rows]


@router.post("/reminders")
async def create_reminder(body: ReminderIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    r = Reminder(user_id=user.id, **body.model_dump())
    db.add(r)
    await db.commit()
    await db.refresh(r)
    await log_activity(db, user.id, "productivity", "Reminder created", r.title)
    return _rem_out(r)


@router.put("/reminders/{reminder_id}")
async def update_reminder(reminder_id: int, body: ReminderUpdate, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    r = await db.get(Reminder, reminder_id)
    if not r or r.user_id != user.id:
        raise HTTPException(status_code=404, detail="Reminder not found")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(r, k, v)
    await db.commit()
    await db.refresh(r)
    return _rem_out(r)


@router.delete("/reminders/{reminder_id}")
async def delete_reminder(reminder_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    r = await db.get(Reminder, reminder_id)
    if not r or r.user_id != user.id:
        raise HTTPException(status_code=404, detail="Reminder not found")
    await db.delete(r)
    await db.commit()
    return {"ok": True}


# ---------- Calendar ----------
class EventIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=2000)
    location: str = Field(default="", max_length=200)
    start_at: datetime
    end_at: datetime | None = None


class EventUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=2000)
    location: str | None = Field(default=None, max_length=200)
    start_at: datetime | None = None
    end_at: datetime | None = None


def _ev_out(e: CalendarEvent) -> dict:
    return {"id": e.id, "title": e.title, "description": e.description, "location": e.location, "start_at": e.start_at, "end_at": e.end_at}


@router.get("/events")
async def list_events(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(CalendarEvent).where(CalendarEvent.user_id == user.id).order_by(CalendarEvent.start_at))).scalars().all()
    return [_ev_out(e) for e in rows]


@router.post("/events")
async def create_event(body: EventIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    e = CalendarEvent(user_id=user.id, **body.model_dump())
    db.add(e)
    await db.commit()
    await db.refresh(e)
    await log_activity(db, user.id, "calendar", "Event created", e.title)
    return _ev_out(e)


@router.put("/events/{event_id}")
async def update_event(event_id: int, body: EventUpdate, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    e = await db.get(CalendarEvent, event_id)
    if not e or e.user_id != user.id:
        raise HTTPException(status_code=404, detail="Event not found")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(e, k, v)
    await db.commit()
    await db.refresh(e)
    return _ev_out(e)


@router.delete("/events/{event_id}")
async def delete_event(event_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    e = await db.get(CalendarEvent, event_id)
    if not e or e.user_id != user.id:
        raise HTTPException(status_code=404, detail="Event not found")
    await db.delete(e)
    await db.commit()
    return {"ok": True}


# ---------- Daily summary ----------
@router.get("/summary")
async def daily_summary(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    now = datetime.now(timezone.utc)
    tasks = (await db.execute(select(Task).where(Task.user_id == user.id, Task.status != "done"))).scalars().all()
    rems = (await db.execute(select(Reminder).where(Reminder.user_id == user.id, Reminder.done == False))).scalars().all()  # noqa: E712
    events = (await db.execute(select(CalendarEvent).where(CalendarEvent.user_id == user.id))).scalars().all()
    upcoming_events = [e for e in events if _as_utc(e.start_at) >= now - timedelta(hours=1)][:8]
    data = {
        "open_tasks": [{"title": t.title, "priority": t.priority, "due_at": t.due_at} for t in tasks[:15]],
        "pending_reminders": [{"title": r.title, "remind_at": r.remind_at} for r in rems[:15]],
        "upcoming_events": [{"title": e.title, "start_at": e.start_at, "location": e.location} for e in upcoming_events],
    }
    try:
        answer = await llm.chat([
            {"role": "user", "content": "You are AKSHU AI. " + language_instruction(user.language)
             + " Write a short, friendly daily plan summary from this data (tasks, reminders, events). Use Markdown with headings and bullets. Suggest the top 3 priorities.\n\n"
             + json.dumps(data, default=str)}
        ])
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except llm.LLMError as e:
        raise HTTPException(status_code=502, detail=str(e))
    await log_activity(db, user.id, "productivity", "Daily summary generated")
    return {"summary": answer, "language": user.language, "counts": {"tasks": len(tasks), "reminders": len(rems), "events": len(upcoming_events)}}


def _as_utc(dt: datetime) -> datetime:
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


# ---------- Email ----------
class DraftIn(BaseModel):
    instruction: str = Field(min_length=2, max_length=3000)
    to: str = Field(default="", max_length=255)
    subject: str = Field(default="", max_length=255)
    language: str = Field(default="auto", pattern="^(auto|en|hi|mr)$")
    tone: str = Field(default="professional", max_length=40)


class DraftUpdate(BaseModel):
    to: str | None = Field(default=None, max_length=255)
    subject: str | None = Field(default=None, max_length=255)
    body: str | None = Field(default=None, max_length=20000)


class SendIn(BaseModel):
    confirm: bool = False


def _draft_out(d: EmailDraft) -> dict:
    return {"id": d.id, "to": d.to_addr, "subject": d.subject, "body": d.body, "status": d.status, "created_at": d.created_at}


@router.get("/emails")
async def list_drafts(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(EmailDraft).where(EmailDraft.user_id == user.id).order_by(EmailDraft.id.desc()))).scalars().all()
    return [_draft_out(d) for d in rows]


@router.post("/emails/draft")
async def make_draft(body: DraftIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    lang = body.language if body.language in ("en", "hi", "mr") else detect_language(body.instruction, fallback=user.language)
    prompt = (
        "You are AKSHU AI, an email assistant. " + language_instruction(lang)
        + f" Write an email in a {body.tone} tone. Return ONLY valid JSON with keys 'subject' and 'body'. No code fences.\n"
        + f"Recipient: {body.to or '(not given)'}\nRequested subject: {body.subject or '(auto)'}\nInstruction: {body.instruction}"
    )
    try:
        raw = await llm.chat([{"role": "user", "content": prompt}], temperature=0.5)
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except llm.LLMError as e:
        raise HTTPException(status_code=502, detail=str(e))
    subject, text = body.subject, raw.strip()
    try:
        cleaned = raw.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
        obj = json.loads(cleaned)
        subject = body.subject or str(obj.get("subject", "")).strip()
        text = str(obj.get("body", "")).strip() or raw
    except Exception:
        pass
    d = EmailDraft(user_id=user.id, to_addr=body.to, subject=subject, body=text)
    db.add(d)
    await db.commit()
    await db.refresh(d)
    await log_activity(db, user.id, "email", "Email draft created", subject)
    return _draft_out(d)


@router.put("/emails/{draft_id}")
async def update_draft(draft_id: int, body: DraftUpdate, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    d = await db.get(EmailDraft, draft_id)
    if not d or d.user_id != user.id:
        raise HTTPException(status_code=404, detail="Draft not found")
    for k, v in body.model_dump(exclude_unset=True).items():
        if k == "to":
            d.to_addr = v or ""
        elif v is not None:
            setattr(d, k, v)
    await db.commit()
    await db.refresh(d)
    return _draft_out(d)


@router.delete("/emails/{draft_id}")
async def delete_draft(draft_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    d = await db.get(EmailDraft, draft_id)
    if not d or d.user_id != user.id:
        raise HTTPException(status_code=404, detail="Draft not found")
    await db.delete(d)
    await db.commit()
    return {"ok": True}


@router.post("/emails/{draft_id}/send")
async def send_draft(draft_id: int, body: SendIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    d = await db.get(EmailDraft, draft_id)
    if not d or d.user_id != user.id:
        raise HTTPException(status_code=404, detail="Draft not found")
    perms = json.loads(user.permissions or "{}")
    if not body.confirm:
        raise HTTPException(status_code=403, detail="permission_required: confirm sending this email first.")
    if not perms.get("email_send"):
        raise HTTPException(status_code=403, detail="permission_required: enable 'Send emails' in Settings first.")
    if not d.to_addr or "@" not in d.to_addr:
        raise HTTPException(status_code=400, detail="Add a valid recipient email address.")
    if not (settings.SMTP_HOST and settings.SMTP_USER and settings.SMTP_PASSWORD):
        raise HTTPException(status_code=503, detail="Email sending is not configured on the server. Set SMTP_HOST, SMTP_USER and SMTP_PASSWORD in backend/.env.")

    msg = EmailMessage()
    msg["From"] = settings.SMTP_FROM or settings.SMTP_USER
    msg["To"] = d.to_addr
    msg["Subject"] = d.subject or "(no subject)"
    msg.set_content(d.body)

    def _send():
        with smtplib.SMTP(settings.SMTP_HOST, settings.SMTP_PORT, timeout=30) as server:
            server.starttls()
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD)
            server.send_message(msg)

    try:
        await asyncio.to_thread(_send)
    except Exception as e:
        await log_activity(db, user.id, "email", "Email send failed", str(e), "error")
        raise HTTPException(status_code=502, detail=f"Email could not be sent: {e}")
    d.status = "sent"
    await db.commit()
    await log_activity(db, user.id, "email", "Email sent", f"To {d.to_addr}: {d.subject}")
    return _draft_out(d)
