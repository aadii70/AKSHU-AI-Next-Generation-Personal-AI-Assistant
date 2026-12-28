"""LLM access layer. Uses any OpenAI-compatible REST endpoint.

No fake responses: when no API key is configured, LLMNotConfigured is raised
and the API returns HTTP 503 with a clear message.
"""
import base64
import json
from collections.abc import AsyncIterator

import httpx

from .config import get_settings

settings = get_settings()


class LLMNotConfigured(RuntimeError):
    pass


class LLMError(RuntimeError):
    pass


def _headers() -> dict[str, str]:
    if not settings.LLM_API_KEY:
        raise LLMNotConfigured(
            "LLM_API_KEY is not set. Add your OpenAI-compatible API key to backend/.env and restart the server."
        )
    return {"Authorization": f"Bearer {settings.LLM_API_KEY}", "Content-Type": "application/json"}


def _url(path: str) -> str:
    return settings.LLM_BASE_URL.rstrip("/") + path


def _check_error(resp: httpx.Response) -> None:
    if resp.status_code >= 400:
        detail = resp.text[:400]
        try:
            err = resp.json().get("error", {})
            detail = err.get("message") or detail
        except Exception:
            pass
        raise LLMError(f"AI provider error ({resp.status_code}): {detail}")


async def chat(messages: list[dict], model: str | None = None, temperature: float = 0.7, max_tokens: int = 1500) -> str:
    payload = {
        "model": model or settings.LLM_MODEL,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    async with httpx.AsyncClient(timeout=90) as client:
        resp = await client.post(_url("/chat/completions"), headers=_headers(), json=payload)
    _check_error(resp)
    data = resp.json()
    return data["choices"][0]["message"]["content"] or ""


async def stream_chat(messages: list[dict], temperature: float = 0.7, max_tokens: int = 1500) -> AsyncIterator[str]:
    payload = {
        "model": settings.LLM_MODEL,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "stream": True,
    }
    headers = _headers()
    async with httpx.AsyncClient(timeout=httpx.Timeout(120, connect=15)) as client:
        async with client.stream("POST", _url("/chat/completions"), headers=headers, json=payload) as resp:
            if resp.status_code >= 400:
                body = (await resp.aread()).decode("utf-8", "ignore")
                raise LLMError(f"AI provider error ({resp.status_code}): {body[:400]}")
            async for line in resp.aiter_lines():
                if not line or not line.startswith("data:"):
                    continue
                chunk = line[5:].strip()
                if chunk == "[DONE]":
                    break
                try:
                    obj = json.loads(chunk)
                    delta = obj["choices"][0]["delta"].get("content")
                except Exception:
                    continue
                if delta:
                    yield delta


async def vision(image_bytes: bytes, mime: str, prompt: str) -> str:
    b64 = base64.b64encode(image_bytes).decode()
    messages = [
        {
            "role": "user",
            "content": [
                {"type": "text", "text": prompt},
                {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}},
            ],
        }
    ]
    return await chat(messages, model=settings.VISION_MODEL, max_tokens=1600)


async def embed(text: str) -> list[float] | None:
    """Return an embedding, or None when no key/endpoint is available."""
    if not settings.LLM_API_KEY:
        return None
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(
                _url("/embeddings"),
                headers=_headers(),
                json={"model": settings.EMBEDDING_MODEL, "input": text[:8000]},
            )
        if resp.status_code >= 400:
            return None
        return resp.json()["data"][0]["embedding"]
    except Exception:
        return None
