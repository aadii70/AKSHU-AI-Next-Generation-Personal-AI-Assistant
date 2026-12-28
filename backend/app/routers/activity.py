from fastapi import APIRouter, Depends, Query
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..deps import get_current_user
from ..models import ActivityLog, Memory, Task, User

router = APIRouter(prefix="/api/activity", tags=["activity"])


def _out(a: ActivityLog) -> dict:
    return {"id": a.id, "module": a.module, "action": a.action, "detail": a.detail, "status": a.status, "created_at": a.created_at}


@router.get("")
async def list_activity(
    module: str | None = Query(default=None, max_length=40),
    limit: int = Query(default=100, ge=1, le=500),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    q = select(ActivityLog).where(ActivityLog.user_id == user.id)
    if module:
        q = q.where(ActivityLog.module == module)
    rows = (await db.execute(q.order_by(ActivityLog.id.desc()).limit(limit))).scalars().all()
    return [_out(a) for a in rows]


@router.get("/stats")
async def stats(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    total = (await db.execute(select(func.count(ActivityLog.id)).where(ActivityLog.user_id == user.id))).scalar() or 0
    memories = (await db.execute(select(func.count(Memory.id)).where(Memory.user_id == user.id))).scalar() or 0
    tasks = (await db.execute(select(func.count(Task.id)).where(Task.user_id == user.id, Task.status != "done"))).scalar() or 0
    errors = (await db.execute(select(func.count(ActivityLog.id)).where(ActivityLog.user_id == user.id, ActivityLog.status == "error"))).scalar() or 0
    return {"activities": total, "memories": memories, "open_tasks": tasks, "errors": errors}


@router.delete("")
async def clear_activity(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await db.execute(delete(ActivityLog).where(ActivityLog.user_id == user.id))
    await db.commit()
    return {"ok": True}
