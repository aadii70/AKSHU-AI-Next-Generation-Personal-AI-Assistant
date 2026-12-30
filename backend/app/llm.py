"""LLM access layer for AKSHU AI V2.

Supports three providers:
- Any OpenAI-compatible endpoint (Groq, OpenAI, OpenRouter, local Ollama) - primary
- Google Gemini (OpenAI-compatible endpoint)
- Anthropic Claude (Messages API)

Model selection per task:
- "chat": normal conversation (primary LLM_MODEL)
- "reasoning": planning, missions, research (Claude when only Anthropic is keyed,
  else primary LLM_REASONING_MODEL or LLM_MODEL)
- "code": coding tasks (primary LLM_CODE_MODEL or LLM_MODEL)
- "vision": image analysis (primary VISION_MODEL)

No fake responses: when no key is configured, LLMNotConfigured is raised and the
API returns HTTP 503 with a clear message.
"""
import base64
import json
from collections.abc import AsyncIterator

import httpx

from .config import get_settings

settings = get_settings()

GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai"
ANTHROPIC_BASE_URL = "https://api.anthropic.com/v1"
ANTHROPIC_VERSION = "2023-06-01"
TASKS = ("chat", "reasoning", "code", "vision")


class LLMNotConfigured(RuntimeError):
    pass


class LLMError(RuntimeError):
    pass


def providers_status() -> dict:
    """Which providers are configured and which model each task uses."""
    return {
        "primary": bool(settings.LLM_API_KEY),
        "gemini": bool(settings.GEMINI_API_KEY),
        "anthropic": bool(settings.ANTHROPIC_API_KEY),
        "models": {
            "chat": _resolve("chat")[1],
            "reasoning": _resolve("reasoning")[1],
            "code": _resolve("code")[1],
            "vision": _resolve("vision")[1] if settings.llm_ready else "",
        },
    }


def _resolve(task: str = "chat", model: str | None = None) -> tuple[str, str, str, str]:
    """Pick (provider, model, base_url, api_key) for a task. Raises if no key."""
    task = task if task in TASKS else "chat"
    primary = {
        "provider": "openai",
        "base_url": settings.LLM_BASE_URL,
        "key": settings.LLM_API_KEY,
    }
    gemini = {"provider": "gemini", "base_url": GEMINI_BASE_URL, "key": settings.GEMINI_API_KEY}
    anthropic = {"provider": "anthropic", "base_url": ANTHROPIC_BASE_URL, "key": settings.ANTHROPIC_API_KEY}

    if model:
        chosen = primary if settings.LLM_API_KEY else (gemini if settings.GEMINI_API_KEY else anthropic)
        return chosen["provider"], model, chosen["base_url"], chosen["key"]

    if task == "reasoning":
        if primary["key"]:
            return "openai", settings.reasoning_model, primary["base_url"], primary["key"]
        if anthropic["key"]:
            return "anthropic", settings.ANTHROPIC_MODEL, anthropic["base_url"], anthropic["key"]
        if gemini["key"]:
            return "gemini", settings.GEMINI_MODEL, gemini["base_url"], gemini["key"]
    elif task == "code":
        if primary["key"]:
            return "openai", settings.code_model, primary["base_url"], primary["key"]
        if anthropic["key"]:
            return "anthropic", settings.ANTHROPIC_MODEL, anthropic["base_url"], anthropic["key"]
        if gemini["key"]:
            return "gemini", settings.GEMINI_MODEL, gemini["base_url"], gemini["key"]
    elif task == "vision":
        if primary["key"]:
            return "openai", settings.VISION_MODEL, primary["base_url"], primary["key"]
        if gemini["key"]:
            return "gemini", settings.GEMINI_MODEL, gemini["base_url"], gemini["key"]
        if anthropic["key"]:
            return "anthropic", settings.ANTHROPIC_MODEL, anthropic["base_url"], anthropic["key"]
    else:
        if primary["key"]:
            return "openai", settings.LLM_MODEL, primary["base_url"], primary["key"]
        if gemini["key"]:
            return "gemini", settings.GEMINI_MODEL, gemini["base_url"], gemini["key"]
        if anthropic["key"]:
            return "anthropic", settings.ANTHROPIC_MODEL, anthropic["base_url"], anthropic["key"]

    raise LLMNotConfigured(
        "No AI provider key is set. Add LLM_API_KEY (or GEMINI_API_KEY / ANTHROPIC_API_KEY) to backend/.env and restart the server."
    )


def _check_error(resp: httpx.Response) -> None:
    if resp.status_code >= 400:
        detail = resp.text[:400]
        try:
            err = resp.json().get("error", {})
            detail = err.get("message") or detail
        except Exception:
            pass
        raise LLMError(f"AI provider error ({resp.status_code}): {detail}")


def _openai_headers(key: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}


def _anthropic_messages(messages: list[dict]) -> tuple[str, list[dict]]:
    """Convert OpenAI-style messages to Anthropic Messages API format."""
    system_parts: list[str] = []
    out: list[dict] = []
    for m in messages:
        role = m.get("role")
        content = m.get("content")
        if role == "system":
            if isinstance(content, str):
                system_parts.append(content)
            continue
        if isinstance(content, list):
            blocks = []
            for part in content:
                if not isinstance(part, dict):
                    continue
                if part.get("type") == "text":
                    blocks.append({"type": "text", "text": str(part.get("text", ""))[:20000]})
                elif part.get("type") == "image_url":
                    url = str((part.get("image_url") or {}).get("url", ""))
                    if url.startswith("data:") and ";base64," in url:
                        mime, b64 = url[5:].split(";base64,", 1)
                        blocks.append({"type": "image", "source": {"type": "base64", "media_type": mime, "data": b64}})
            content = blocks
        out.append({"role": "assistant" if role == "assistant" else "user", "content": content or ""})
    if not out:
        out = [{"role": "user", "content": "Hello"}]
    return "\n\n".join(system_parts), out


async def _chat_anthropic(messages: list[dict], model: str, base_url: str, key: str, temperature: float, max_tokens: int) -> str:
    system, converted = _anthropic_messages(messages)
    payload: dict = {"model": model, "max_tokens": max_tokens, "temperature": temperature, "messages": converted}
    if system:
        payload["system"] = system
    headers = {"x-api-key": key, "anthropic-version": ANTHROPIC_VERSION, "Content-Type": "application/json"}
    async with httpx.AsyncClient(timeout=90) as client:
        resp = await client.post(base_url.rstrip("/") + "/messages", headers=headers, json=payload)
    _check_error(resp)
    data = resp.json()
    return "".join(b.get("text", "") for b in data.get("content", []) if b.get("type") == "text")


async def chat(
    messages: list[dict],
    model: str | None = None,
    temperature: float = 0.7,
    max_tokens: int = 1500,
    task: str = "chat",
) -> str:
    provider, chosen_model, base_url, key = _resolve(task, model)
    if provider == "anthropic":
        return await _chat_anthropic(messages, chosen_model, base_url, key, temperature, max_tokens)
    payload = {
        "model": chosen_model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    async with httpx.AsyncClient(timeout=90) as client:
        resp = await client.post(base_url.rstrip("/") + "/chat/completions", headers=_openai_headers(key), json=payload)
    _check_error(resp)
    data = resp.json()
    return data["choices"][0]["message"]["content"] or ""


async def stream_chat(messages: list[dict], temperature: float = 0.7, max_tokens: int = 1500) -> AsyncIterator[str]:
    provider, chosen_model, base_url, key = _resolve("chat")
    if provider != "openai":
        # Anthropic/Gemini path: return the full answer in one piece.
        yield await chat(messages, temperature=temperature, max_tokens=max_tokens, task="chat")
        return
    payload = {
        "model": chosen_model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "stream": True,
    }
    headers = _openai_headers(key)
    async with httpx.AsyncClient(timeout=httpx.Timeout(120, connect=15)) as client:
        async with client.stream("POST", base_url.rstrip("/") + "/chat/completions", headers=headers, json=payload) as resp:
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
    return await chat(messages, task="vision", max_tokens=1600)


async def embed(text: str) -> list[float] | None:
    """Return an embedding, or None when no key/endpoint is available."""
    if not settings.LLM_API_KEY:
        return None
    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await client.post(
                settings.LLM_BASE_URL.rstrip("/") + "/embeddings",
                headers=_openai_headers(settings.LLM_API_KEY),
                json={"model": settings.EMBEDDING_MODEL, "input": text[:8000]},
            )
        if resp.status_code >= 400:
            return None
        return resp.json()["data"][0]["embedding"]
    except Exception:
        return None


async def transcribe(audio: bytes, filename: str = "speech.webm", language: str = "") -> str:
    """Speech-to-text with Whisper on the primary OpenAI-compatible provider."""
    if not settings.LLM_API_KEY:
        raise LLMNotConfigured("Speech-to-text needs LLM_API_KEY on an OpenAI-compatible provider (for example Groq or OpenAI).")
    data: dict[str, str] = {"model": settings.WHISPER_MODEL}
    if language in ("en", "hi", "mr"):
        data["language"] = language
    files = {"file": (filename, audio, "application/octet-stream")}
    headers = {"Authorization": f"Bearer {settings.LLM_API_KEY}"}
    async with httpx.AsyncClient(timeout=120) as client:
        resp = await client.post(settings.LLM_BASE_URL.rstrip("/") + "/audio/transcriptions", headers=headers, data=data, files=files)
    _check_error(resp)
    try:
        return (resp.json().get("text") or "").strip()
    except Exception:
        return resp.text.strip()
