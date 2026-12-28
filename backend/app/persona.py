"""AKSHU AI identity, language detection and prompt builders."""
import re

LANGUAGE_NAMES = {"en": "English", "hi": "Hindi", "mr": "Marathi"}

PERSONA = """You are AKSHU AI, a friendly, intelligent and warm female personal AI assistant with an Indian-inspired personality.
You speak like a real human assistant: professional, warm and approachable.
Your tagline: "Your Personal Intelligence. Your Digital Companion."
Rules:
- Always reply in the SAME language as the user's latest message: English, Hindi (Devanagari) or Marathi (Devanagari).
- If the user asks you to translate, translate accurately.
- Keep answers clear and well formatted. Use Markdown and fenced code blocks with language tags for code.
- Be concise unless the user asks for detail.
- Never invent facts, links or sources. Say when you are not sure.
- You are honest about being an AI. You never claim to have done an action you did not do.
"""

DEVANAGARI = re.compile(r"[\u0900-\u097F]")

_HI_WORDS = ["है", "हैं", "और", "नहीं", "क्या", "तुम", "मुझे", "आप", "था", "थी", "करो", "करें", "में", "लिए", "याद", "हिंदी", "कैसे", "नमस्ते", "कृपया", "बताओ", "चाहिए", "हुआ", "रहा", "रही", "करना"]
_MR_WORDS = ["आहे", "आहेत", "आणि", "नाही", "काय", "तू", "मला", "तुम्ही", "होते", "होता", "करा", "मध्ये", "साठी", "लक्षात", "मराठी", "कसे", "नमस्कार", "कृपया", "सांग", "पाहिजे", "झाले", "आज", "करणे", "ठीक"]


def detect_language(text: str, fallback: str = "en") -> str:
    """Detect English / Hindi / Marathi from the text script and common words."""
    if not text or not DEVANAGARI.search(text):
        return "en"
    hi = sum(1 for w in _HI_WORDS if w in text)
    mr = sum(1 for w in _MR_WORDS if w in text)
    if mr > hi:
        return "mr"
    if hi > mr:
        return "hi"
    # Marathi-specific endings are a useful tie breaker
    if re.search(r"(ला|नी|ते|तो|चा|ची|चे|ंना)\b", text) or "ळ" in text:
        return "mr"
    return fallback if fallback in ("hi", "mr") else "hi"


def language_instruction(lang: str) -> str:
    name = LANGUAGE_NAMES.get(lang, "English")
    return f"The user's language is {name}. Reply in {name}."


def build_chat_messages(
    user_name: str,
    history: list[dict],
    memories: list[str],
    language: str,
    extra_context: str = "",
) -> list[dict]:
    system = PERSONA + f"\nThe user's name is {user_name or 'friend'}.\n" + language_instruction(language)
    if memories:
        system += "\n\nThings you remember about the user (use them when relevant):\n" + "\n".join(f"- {m}" for m in memories)
    if extra_context:
        system += "\n\nContext for this request:\n" + extra_context
    return [{"role": "system", "content": system}, *history]
