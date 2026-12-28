"""Shared services: activity log, memory search, web search, file text extraction."""
import csv
import io
import json
import math
import re
from urllib.parse import parse_qs, unquote, urlparse

import httpx
from bs4 import BeautifulSoup
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from . import llm
from .models import ActivityLog, Memory

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"


async def log_activity(db: AsyncSession, user_id: int, module: str, action: str, detail: str = "", status: str = "ok") -> None:
    db.add(ActivityLog(user_id=user_id, module=module, action=action, detail=detail[:2000], status=status))
    await db.commit()


# ---------------- Memory ----------------

def _cosine(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    return dot / (na * nb) if na and nb else 0.0


def _keywords(text: str) -> set[str]:
    return {w for w in re.findall(r"[\w\u0900-\u097F]+", text.lower()) if len(w) > 2}


def _keyword_score(query: str, content: str) -> float:
    q = _keywords(query)
    if not q:
        return 0.0
    c = _keywords(content)
    hits = 0
    for qw in q:
        # simple stem match: meet / meets / meeting / meetings
        if any(cw == qw or (len(qw) >= 3 and len(cw) >= 3 and (cw.startswith(qw[:4]) and qw.startswith(cw[:4]))) for cw in c):
            hits += 1
    return hits / len(q)


async def save_memory(db: AsyncSession, user_id: int, content: str, category: str = "general", source: str = "user") -> Memory:
    vec = await llm.embed(content)
    mem = Memory(
        user_id=user_id,
        content=content.strip(),
        category=category,
        source=source,
        embedding=json.dumps(vec) if vec else "",
    )
    db.add(mem)
    await db.commit()
    await db.refresh(mem)
    return mem


async def search_memories(db: AsyncSession, user_id: int, query: str, limit: int = 5) -> list[Memory]:
    """Semantic search with embeddings; falls back to keyword overlap."""
    rows = (await db.execute(select(Memory).where(Memory.user_id == user_id))).scalars().all()
    if not rows:
        return []
    qvec = await llm.embed(query)
    scored: list[tuple[float, Memory]] = []
    for m in rows:
        score = _keyword_score(query, m.content)
        if qvec and m.embedding:
            try:
                score = max(score, _cosine(qvec, json.loads(m.embedding)))
            except Exception:
                pass
        scored.append((score, m))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [m for s, m in scored if s > 0.15][:limit]


# ---------------- Web ----------------

async def web_search(query: str, max_results: int = 6) -> list[dict]:
    """Search DuckDuckGo HTML endpoint. Returns [{title, url, snippet}]."""
    results: list[dict] = []
    headers = {"User-Agent": USER_AGENT, "Accept-Language": "en-US,en;q=0.9"}
    try:
        async with httpx.AsyncClient(timeout=20, follow_redirects=True, headers=headers) as client:
            resp = await client.post("https://html.duckduckgo.com/html/", data={"q": query})
            soup = BeautifulSoup(resp.text, "html.parser")
            for res in soup.select(".result"):
                a = res.select_one(".result__a")
                if not a:
                    continue
                href = a.get("href", "")
                if "uddg=" in href:
                    href = unquote(parse_qs(urlparse(href).query).get("uddg", [href])[0])
                snippet_el = res.select_one(".result__snippet")
                results.append({
                    "title": a.get_text(" ", strip=True),
                    "url": href,
                    "snippet": snippet_el.get_text(" ", strip=True) if snippet_el else "",
                })
                if len(results) >= max_results:
                    break
    except Exception:
        results = []
    if not results:
        # Fallback: DuckDuckGo Instant Answer API
        try:
            async with httpx.AsyncClient(timeout=15, headers=headers) as client:
                r = await client.get("https://api.duckduckgo.com/", params={"q": query, "format": "json", "no_html": 1})
            data = r.json()
            if data.get("AbstractText"):
                results.append({"title": data.get("Heading") or query, "url": data.get("AbstractURL") or "", "snippet": data["AbstractText"]})
            for topic in data.get("RelatedTopics", [])[:max_results]:
                if isinstance(topic, dict) and topic.get("Text"):
                    results.append({"title": topic["Text"][:80], "url": topic.get("FirstURL", ""), "snippet": topic["Text"]})
        except Exception:
            pass
    return results


async def fetch_page_text(url: str, max_chars: int = 6000) -> tuple[str, str]:
    """Fetch a web page and return (title, readable_text)."""
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        raise ValueError("Only http and https URLs are supported.")
    headers = {"User-Agent": USER_AGENT}
    async with httpx.AsyncClient(timeout=25, follow_redirects=True, headers=headers) as client:
        resp = await client.get(url)
    resp.raise_for_status()
    soup = BeautifulSoup(resp.text, "html.parser")
    for tag in soup(["script", "style", "noscript", "svg", "header", "footer", "nav", "aside"]):
        tag.decompose()
    title = soup.title.get_text(strip=True) if soup.title else parsed.netloc
    text = re.sub(r"\n{3,}", "\n\n", soup.get_text("\n", strip=True))
    return title, text[:max_chars]


# ---------------- File text extraction ----------------

def extract_text(filename: str, data: bytes) -> str:
    ext = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
    if ext in ("txt", "md", "json", "log"):
        return data.decode("utf-8", "ignore")
    if ext == "csv":
        text = data.decode("utf-8-sig", "ignore")
        rows = list(csv.reader(io.StringIO(text)))
        preview = [" | ".join(r) for r in rows[:400]]
        return "\n".join(preview)
    if ext == "pdf":
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(data))
        return "\n".join((p.extract_text() or "") for p in reader.pages)
    if ext == "docx":
        from docx import Document

        doc = Document(io.BytesIO(data))
        parts = [p.text for p in doc.paragraphs]
        for table in doc.tables:
            for row in table.rows:
                parts.append(" | ".join(c.text for c in row.cells))
        return "\n".join(parts)
    if ext in ("xlsx", "xlsm"):
        from openpyxl import load_workbook

        wb = load_workbook(io.BytesIO(data), read_only=True, data_only=True)
        lines: list[str] = []
        for ws in wb.worksheets:
            lines.append(f"## Sheet: {ws.title}")
            for i, row in enumerate(ws.iter_rows(values_only=True)):
                if i > 500:
                    lines.append("... (truncated)")
                    break
                if any(v is not None for v in row):
                    lines.append(" | ".join("" if v is None else str(v) for v in row))
        return "\n".join(lines)
    raise ValueError(f"Unsupported file type: .{ext}. Supported: PDF, DOCX, TXT, CSV, XLSX.")


def relevant_chunks(text: str, question: str, max_chars: int = 9000) -> str:
    """Pick the most relevant parts of a long document for a question."""
    if len(text) <= max_chars:
        return text
    chunks = [text[i : i + 1200] for i in range(0, len(text), 1200)]
    q = _keywords(question)
    ranked = sorted(chunks, key=lambda c: len(q & _keywords(c)), reverse=True)
    out: list[str] = []
    used = 0
    for c in ranked:
        if used + len(c) > max_chars:
            break
        out.append(c)
        used += len(c)
    return "\n---\n".join(out)
