import json
import secrets

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..deps import get_current_user
from ..models import User
from ..security import create_access_token, hash_password, verify_password
from ..services import log_activity

router = APIRouter(prefix="/api/auth", tags=["auth"])


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(default="", max_length=120)
    language: str = Field(default="en", pattern="^(en|hi|mr)$")


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    id: int
    email: str
    name: str
    language: str

    class Config:
        from_attributes = True


def _user_dict(u: User) -> dict:
    return {"id": u.id, "email": u.email, "name": u.name, "language": u.language}


@router.post("/register")
async def register(body: RegisterIn, db: AsyncSession = Depends(get_db)):
    existing = (await db.execute(select(User).where(User.email == body.email.lower()))).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")
    user = User(
        email=body.email.lower(),
        name=body.name.strip() or body.email.split("@")[0],
        hashed_password=hash_password(body.password),
        language=body.language,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    await log_activity(db, user.id, "auth", "Account created", user.email)
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": _user_dict(user)}


@router.post("/login")
async def login(body: LoginIn, db: AsyncSession = Depends(get_db)):
    user = (await db.execute(select(User).where(User.email == body.email.lower()))).scalar_one_or_none()
    if not user or not verify_password(body.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Wrong email or password.")
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": _user_dict(user)}


LOCAL_EMAIL = "local@akshu.local"


@router.post("/guest")
async def guest_login(db: AsyncSession = Depends(get_db)):
    """Local single-user mode: open the app without a login page."""
    user = (await db.execute(select(User).where(User.email == LOCAL_EMAIL))).scalar_one_or_none()
    if not user:
        # The local device account starts with device control allowed.
        # Every action still needs the confirm checkbox on the page.
        user = User(
            email=LOCAL_EMAIL,
            name="Akshu User",
            hashed_password=hash_password(secrets.token_urlsafe(32)),
            language="en",
            permissions=json.dumps({"computer": True, "browser": True, "email_send": False, "file_delete": False}),
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)
        await log_activity(db, user.id, "auth", "Local workspace created")
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": _user_dict(user)}


@router.get("/me")
async def me(user: User = Depends(get_current_user)):
    return _user_dict(user)
