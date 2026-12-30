import asyncio
import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..config import get_settings
from ..db import get_db
from ..deps import get_current_user
from ..models import Mission, User, now
from ..orchestrator import VERSION, start_mission_task
from ..persona import detect_language
from ..services import log_activity

router = APIRouter(prefix="/api/missions", tags=["missions"])
settings = get_settings()

_tasks: set[asyncio.Task] = set()


class MissionIn(BaseModel):
    goal: str = Field(min_length=5, max_length=3000)
    language: str = Field(default="auto", pattern="^(auto|en|hi|mr)$")


class ApprovalIn(BaseModel):
    step_id: str = Field(min_length=1, max_length=20)
    approved: bool = False


def _out(m: Mission) -> dict:
    try:
        plan = json.loads(m.plan or "[]")
    except Exception:
        plan = []
    return {
        "id": m.id,
        "goal": m.goal,
        "language": m.language,
        "status": m.status,
        "plan": plan,
        "result": m.result,
        "error": m.error,
        "created_at": m.created_at,
        "updated_at": m.updated_at,
    }


async def _get(db: AsyncSession, user_id: int, mission_id: int) -> Mission:
    m = await db.get(Mission, mission_id)
    if not m or m.user_id != user_id:
        raise HTTPException(status_code=404, detail="Mission not found")
    return m


@router.get("")
async def list_missions(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Mission).where(Mission.user_id == user.id).order_by(Mission.id.desc()).limit(50))).scalars().all()
    return [_out(m) for m in rows]


@router.post("")
async def create_mission(body: MissionIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    if not settings.llm_ready:
        raise HTTPException(status_code=503, detail="No AI provider key is set. Add LLM_API_KEY (or GEMINI_API_KEY / ANTHROPIC_API_KEY) to backend/.env.")
    lang = body.language if body.language in ("en", "hi", "mr") else detect_language(body.goal, fallback=user.language)
    m = Mission(user_id=user.id, goal=body.goal.strip(), language=lang, status="planning", plan="[]")
    db.add(m)
    await db.commit()
    await db.refresh(m)
    await log_activity(db, user.id, "mission", "Mission started", m.goal[:120])
    start_mission_task(m.id, _tasks)
    return _out(m)


@router.get("/{mission_id}")
async def get_mission(mission_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    return _out(await _get(db, user.id, mission_id))


@router.post("/{mission_id}/approve")
async def approve_step(mission_id: int, body: ApprovalIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    m = await _get(db, user.id, mission_id)
    if m.status != "awaiting_approval":
        raise HTTPException(status_code=409, detail=f"Mission is not waiting for approval (status: {m.status}).")
    try:
        plan = json.loads(m.plan or "[]")
    except Exception:
        plan = []
    step = next((s for s in plan if s.get("id") == body.step_id), None)
    if not step or step.get("status") != "awaiting_approval":
        raise HTTPException(status_code=404, detail="No step with this id is waiting for approval.")
    step["status"] = "approved" if body.approved else "skipped"
    if not body.approved:
        step["result"] = "Rejected by the user."
    m.plan = json.dumps(plan)
    m.status = "running"
    m.updated_at = now()
    await db.commit()
    await log_activity(db, user.id, "mission", f"Step {body.step_id} {'approved' if body.approved else 'rejected'}", step.get("title", "")[:120])
    start_mission_task(m.id, _tasks)
    return _out(m)


@router.post("/{mission_id}/cancel")
async def cancel_mission(mission_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    m = await _get(db, user.id, mission_id)
    if m.status in ("completed", "partial", "failed", "cancelled"):
        raise HTTPException(status_code=409, detail=f"Mission already finished (status: {m.status}).")
    m.status = "cancelled"
    m.updated_at = now()
    await db.commit()
    await log_activity(db, user.id, "mission", "Mission cancelled", m.goal[:120])
    return _out(m)


@router.delete("/{mission_id}")
async def delete_mission(mission_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    m = await _get(db, user.id, mission_id)
    if m.status in ("planning", "running", "awaiting_approval"):
        m.status = "cancelled"
    await db.delete(m)
    await db.commit()
    return {"ok": True}
