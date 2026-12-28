from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..deps import get_current_user
from ..models import Memory, User
from ..services import log_activity, save_memory, search_memories

router = APIRouter(prefix="/api/memories", tags=["memories"])


class MemoryIn(BaseModel):
    content: str = Field(min_length=2, max_length=1000)
    category: str = Field(default="general", max_length=40)


class MemoryUpdate(BaseModel):
    content: str | None = Field(default=None, min_length=2, max_length=1000)
    category: str | None = Field(default=None, max_length=40)


def _out(m: Memory) -> dict:
    return {"id": m.id, "content": m.content, "category": m.category, "source": m.source, "created_at": m.created_at}


@router.get("")
async def list_memories(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(Memory).where(Memory.user_id == user.id).order_by(Memory.id.desc()))).scalars().all()
    return [_out(m) for m in rows]


@router.get("/search")
async def search(q: str = Query(min_length=1, max_length=500), user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = await search_memories(db, user.id, q, limit=10)
    return [_out(m) for m in rows]


@router.post("")
async def create_memory(body: MemoryIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    mem = await save_memory(db, user.id, body.content, body.category, "user")
    await log_activity(db, user.id, "memory", "Memory saved", body.content[:120])
    return _out(mem)


@router.put("/{memory_id}")
async def update_memory(memory_id: int, body: MemoryUpdate, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    mem = await db.get(Memory, memory_id)
    if not mem or mem.user_id != user.id:
        raise HTTPException(status_code=404, detail="Memory not found")
    if body.content is not None:
        mem.content = body.content.strip()
    if body.category is not None:
        mem.category = body.category
    await db.commit()
    await db.refresh(mem)
    return _out(mem)


@router.delete("/{memory_id}")
async def delete_memory(memory_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    mem = await db.get(Memory, memory_id)
    if not mem or mem.user_id != user.id:
        raise HTTPException(status_code=404, detail="Memory not found")
    await db.delete(mem)
    await db.commit()
    await log_activity(db, user.id, "memory", "Memory deleted", mem.content[:120])
    return {"ok": True}


@router.delete("")
async def delete_all_memories(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await db.execute(delete(Memory).where(Memory.user_id == user.id))
    await db.commit()
    await log_activity(db, user.id, "memory", "All memories deleted")
    return {"ok": True}
