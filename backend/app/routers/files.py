import json

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .. import llm
from ..db import get_db
from ..deps import get_current_user
from ..models import FileRecord, User
from ..persona import PERSONA, detect_language, language_instruction
from ..safety import wrap_untrusted
from ..services import extract_text, log_activity, relevant_chunks, search_knowledge

router = APIRouter(prefix="/api/files", tags=["files"])

MAX_BYTES = 15 * 1024 * 1024
ALLOWED_EXT = {"pdf", "docx", "pptx", "txt", "csv", "xlsx", "xlsm", "md"}


class AskIn(BaseModel):
    question: str = Field(min_length=2, max_length=1000)
    language: str = Field(default="auto", pattern="^(auto|en|hi|mr)$")


class SummaryIn(BaseModel):
    language: str = Field(default="auto", pattern="^(auto|en|hi|mr)$")


class KnowledgeIn(BaseModel):
    query: str = Field(min_length=2, max_length=1000)
    language: str = Field(default="auto", pattern="^(auto|en|hi|mr)$")


def _out(f: FileRecord, include_text: bool = False) -> dict:
    d = {
        "id": f.id,
        "filename": f.filename,
        "content_type": f.content_type,
        "size": f.size,
        "summary": f.summary,
        "chars": len(f.extracted_text or ""),
        "created_at": f.created_at,
    }
    if include_text:
        d["text_preview"] = (f.extracted_text or "")[:3000]
    return d


async def _get_file(db: AsyncSession, user_id: int, file_id: int) -> FileRecord:
    rec = await db.get(FileRecord, file_id)
    if not rec or rec.user_id != user_id:
        raise HTTPException(status_code=404, detail="File not found")
    return rec


def _lang(requested: str, text: str, user: User) -> str:
    if requested in ("en", "hi", "mr"):
        return requested
    return detect_language(text, fallback=user.language)


@router.get("")
async def list_files(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(FileRecord).where(FileRecord.user_id == user.id).order_by(FileRecord.id.desc()))).scalars().all()
    return [_out(r) for r in rows]


@router.post("/upload")
async def upload(file: UploadFile = File(...), user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    filename = file.filename or "file"
    ext = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
    if ext not in ALLOWED_EXT:
        raise HTTPException(status_code=400, detail=f"Unsupported file type .{ext}. Supported: PDF, DOCX, PPTX, TXT, CSV, XLSX, MD.")
    data = await file.read()
    if not data:
        raise HTTPException(status_code=400, detail="The file is empty.")
    if len(data) > MAX_BYTES:
        raise HTTPException(status_code=413, detail="File is larger than 15 MB.")
    try:
        text = extract_text(filename, data)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"Could not read this file: {e}")
    if not text.strip():
        raise HTTPException(status_code=422, detail="No readable text was found in this file.")

    rec = FileRecord(
        user_id=user.id,
        filename=filename,
        content_type=file.content_type or "",
        size=len(data),
        extracted_text=text[:200_000],
    )
    db.add(rec)
    await db.commit()
    await db.refresh(rec)

    # Auto summary when the LLM is configured
    try:
        rec.summary = await llm.chat([
            {"role": "user", "content": "Summarize this document in 5-8 clear bullet points. Keep the same language as the document.\n\n" + text[:12000]}
        ], max_tokens=600)
        await db.commit()
        await db.refresh(rec)
    except llm.LLMNotConfigured:
        rec.summary = ""
    except llm.LLMError:
        rec.summary = ""

    await log_activity(db, user.id, "files", "File uploaded", f"{filename} ({len(text)} chars)")
    return _out(rec, include_text=True)


@router.post("/knowledge")
async def knowledge_search(body: KnowledgeIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    """Answer a question from all uploaded documents (personal knowledge base)."""
    hits = await search_knowledge(db, user.id, body.query)
    if not hits:
        raise HTTPException(status_code=404, detail="Upload documents in File Intelligence first. Then ask questions across all of them here.")
    lang = _lang(body.language, body.query, user)
    context = "\n\n".join(
        f"Document: {h['filename']}\n" + wrap_untrusted(f"document {h['filename']}", h["text"], 3000) for h in hits
    )
    prompt = (
        "You are AKSHU AI. " + language_instruction(lang)
        + " Answer the question using ONLY the knowledge base excerpts below. Cite the file names. If the answer is not in the documents, say so clearly.\n\n"
        + context
        + f"\n\nQuestion: {body.query}"
    )
    try:
        answer = await llm.chat([
            {"role": "system", "content": PERSONA},
            {"role": "user", "content": prompt},
        ], max_tokens=1500)
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except llm.LLMError as e:
        raise HTTPException(status_code=502, detail=str(e))
    await log_activity(db, user.id, "files", "Knowledge search", body.query[:120])
    return {"answer": answer, "language": lang, "sources": [h["filename"] for h in hits]}


@router.get("/{file_id}")
async def get_file(file_id: int, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rec = await _get_file(db, user.id, file_id)
    return _out(rec, include_text=True)


@router.post("/{file_id}/summarize")
async def summarize(file_id: int, body: SummaryIn = SummaryIn(), user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rec = await _get_file(db, user.id, file_id)
    lang = _lang(body.language, "", user)
    text = relevant_chunks(rec.extracted_text or "", "summary key points", 9000)
    try:
        answer = await llm.chat([
            {"role": "user", "content": "You are AKSHU AI. " + language_instruction(lang) + f" Summarize this document ({rec.filename}) with a short overview and key points in Markdown.\n\n{text}"}
        ], max_tokens=900)
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except llm.LLMError as e:
        raise HTTPException(status_code=502, detail=str(e))
    rec.summary = answer
    await db.commit()
    await log_activity(db, user.id, "files", "File summarized", rec.filename)
    return {"summary": answer, "language": lang}


@router.post("/{file_id}/ask")
async def ask(file_id: int, body: AskIn, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rec = await _get_file(db, user.id, file_id)
    lang = _lang(body.language, body.question, user)
    context = wrap_untrusted(f"document {rec.filename}", relevant_chunks(rec.extracted_text or "", body.question, 9000), 9000)
    prompt = (
        "You are AKSHU AI. " + language_instruction(lang)
        + " Answer the question using ONLY the document below. If the answer is not in the document, say so clearly.\n\n"
        + f"Document: {rec.filename}\n{context}\n\nQuestion: {body.question}"
    )
    try:
        answer = await llm.chat([{"role": "user", "content": prompt}])
    except llm.LLMNotConfigured as e:
        raise HTTPException(status_code=503, detail=str(e))
    except llm.LLMError as e:
        raise HTTPException(status_code=502, detail=str(e))
    await log_activity(db, user.id, "files", "Question about file", f"{rec.filename}: {body.question[:80]}")
    return {"answer": answer, "language": lang}


@router.delete("/{file_id}")
async def delete_file(file_id: int, confirm: bool = False, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    perms = json.loads(user.permissions or "{}")
    if not confirm or not perms.get("file_delete"):
        raise HTTPException(status_code=403, detail="permission_required: enable file delete permission in Settings and confirm.")
    rec = await _get_file(db, user.id, file_id)
    await db.delete(rec)
    await db.commit()
    await log_activity(db, user.id, "files", "File deleted", rec.filename)
    return {"ok": True}
