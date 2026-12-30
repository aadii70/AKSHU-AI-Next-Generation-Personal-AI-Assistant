import platform
import time

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import llm
from ..db import get_db
from ..deps import get_current_user
from ..models import FileRecord, Memory, Mission, Task, User
from ..orchestrator import VERSION

router = APIRouter(prefix="/api/system", tags=["system"])
_started = time.time()

try:
    import psutil
except Exception:  # pragma: no cover
    psutil = None


@router.get("/stats")
async def system_stats(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Live system performance plus AI provider and workspace counters."""
    data: dict = {
        "version": VERSION,
        "platform": platform.system(),
        "uptime_seconds": int(time.time() - _started),
        "providers": llm.providers_status(),
    }
    if psutil is not None:
        vm = psutil.virtual_memory()
        du = psutil.disk_usage(".")
        try:
            rss = psutil.Process().memory_info().rss
        except Exception:
            rss = 0
        data["cpu_percent"] = round(psutil.cpu_percent(interval=None), 1)
        data["memory"] = {
            "percent": round(vm.percent, 1),
            "used_mb": int(vm.used / (1024 * 1024)),
            "total_mb": int(vm.total / (1024 * 1024)),
        }
        data["disk"] = {
            "percent": round(du.percent, 1),
            "used_gb": round(du.used / (1024 ** 3), 1),
            "total_gb": round(du.total / (1024 ** 3), 1),
        }
        data["process_memory_mb"] = int(rss / (1024 * 1024))
    else:
        data["cpu_percent"] = 0
        data["memory"] = {"percent": 0, "used_mb": 0, "total_mb": 0}
        data["disk"] = {"percent": 0, "used_gb": 0, "total_gb": 0}
        data["process_memory_mb"] = 0

    async def count(model, *where):
        return int((await db.execute(select(func.count()).select_from(model).where(model.user_id == user.id, *where))).scalar() or 0)

    data["counts"] = {
        "missions": await count(Mission),
        "missions_active": await count(Mission, Mission.status.in_(("planning", "running", "awaiting_approval"))),
        "memories": await count(Memory),
        "tasks_open": await count(Task, Task.status != "done"),
        "files": await count(FileRecord),
    }
    return data
