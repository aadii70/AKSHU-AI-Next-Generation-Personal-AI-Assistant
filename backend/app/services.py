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
from .config import get_settings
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

async def _tavily_search(query: str, max_results: int, key: str) -> list[dict]:
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            resp = await client.post(
                "https://api.tavily.com/search",
                headers={"Authorization": f"Bearer {key}"},
                json={"api_key": key, "query": query, "max_results": max_results},
            )
        if resp.status_code >= 400:
            return []
        return [
            {"title": r.get("title", ""), "url": r.get("url", ""), "snippet": r.get("content", "")}
            for r in resp.json().get("results", [])
            if r.get("url")
        ][:max_results]
    except Exception:
        return []


async def _brave_search(query: str, max_results: int, key: str) -> list[dict]:
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            resp = await client.get(
                "https://api.search.brave.com/res/v1/web/search",
                headers={"X-Subscription-Token": key, "Accept": "application/json"},
                params={"q": query, "count": max_results},
            )
        if resp.status_code >= 400:
            return []
        return [
            {"title": r.get("title", ""), "url": r.get("url", ""), "snippet": r.get("description", "")}
            for r in resp.json().get("web", {}).get("results", [])
            if r.get("url")
        ][:max_results]
    except Exception:
        return []


async def web_search(query: str, max_results: int = 6) -> list[dict]:
    """Search the web. Returns [{title, url, snippet}].

    Uses Tavily or Brave when their API key is set. Otherwise scrapes
    DuckDuckGo (with a Bing fallback), which can be blocked by captcha.
    """
    cfg = get_settings()
    if cfg.TAVILY_API_KEY:
        found = await _tavily_search(query, max_results, cfg.TAVILY_API_KEY)
        if found:
            return found
    if cfg.BRAVE_API_KEY:
        found = await _brave_search(query, max_results, cfg.BRAVE_API_KEY)
        if found:
            return found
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
        results = await _bing_search(query, max_results, headers)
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


async def _bing_search(query: str, max_results: int = 6, headers: dict | None = None) -> list[dict]:
    """Fallback web search using Bing's HTML results page."""
    results: list[dict] = []
    try:
        async with httpx.AsyncClient(
            timeout=20,
            follow_redirects=True,
            headers=headers or {"User-Agent": USER_AGENT, "Accept-Language": "en-US,en;q=0.9"},
        ) as client:
            resp = await client.get("https://www.bing.com/search", params={"q": query, "count": max_results})
        soup = BeautifulSoup(resp.text, "html.parser")
        for li in soup.select("li.b_algo"):
            a = li.select_one("h2 a")
            href = a.get("href", "") if a else ""
            if not a or not href.startswith(("http://", "https://")):
                continue
            p = li.select_one(".b_caption p") or li.select_one("p")
            results.append({
                "title": a.get_text(" ", strip=True),
                "url": href,
                "snippet": p.get_text(" ", strip=True) if p else "",
            })
            if len(results) >= max_results:
                break
    except Exception:
        results = []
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
    if ext == "pptx":
        from pptx import Presentation

        prs = Presentation(io.BytesIO(data))
        lines = []
        for i, slide in enumerate(prs.slides, 1):
            parts: list[str] = []
            for shape in slide.shapes:
                if getattr(shape, "has_text_frame", False):
                    txt = shape.text_frame.text.strip()
                    if txt:
                        parts.append(txt)
                if getattr(shape, "has_table", False):
                    for row in shape.table.rows:
                        parts.append(" | ".join(c.text for c in row.cells))
            if parts:
                lines.append(f"## Slide {i}\n" + "\n".join(parts))
        return "\n\n".join(lines)
    raise ValueError(f"Unsupported file type: .{ext}. Supported: PDF, DOCX, PPTX, TXT, CSV, XLSX, MD.")


async def search_knowledge(db: AsyncSession, user_id: int, query: str, max_files: int = 4, max_chars: int = 9000) -> list[dict]:
    """Search all uploaded documents of a user. Returns [{id, filename, text}] ranked by relevance."""
    from .models import FileRecord

    rows = (await db.execute(select(FileRecord).where(FileRecord.user_id == user_id).order_by(FileRecord.id.desc()))).scalars().all()
    if not rows:
        return []
    q = _keywords(query)
    scored: list[tuple[float, FileRecord]] = []
    for f in rows:
        text = f.extracted_text or ""
        if not text.strip():
            continue
        score = len(q & _keywords(f.filename + " " + text[:30000])) if q else 0
        scored.append((float(score), f))
    scored.sort(key=lambda x: x[0], reverse=True)
    out: list[dict] = []
    used = 0
    for _, f in scored[:max_files]:
        chunk = relevant_chunks(f.extracted_text or "", query, min(2500, max(500, max_chars - used)))
        if not chunk.strip():
            continue
        out.append({"id": f.id, "filename": f.filename, "text": chunk})
        used += len(chunk)
        if used >= max_chars:
            break
    return out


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
