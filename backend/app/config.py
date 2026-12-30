from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    # Primary provider: any OpenAI-compatible endpoint (Groq, OpenAI, OpenRouter, local Ollama)
    LLM_API_KEY: str = ""
    LLM_BASE_URL: str = "https://api.openai.com/v1"
    LLM_MODEL: str = "gpt-4o-mini"
    VISION_MODEL: str = "gpt-4o-mini"
    EMBEDDING_MODEL: str = "text-embedding-3-small"

    # V2: automatic model selection per task on the primary provider
    LLM_REASONING_MODEL: str = ""  # planning, missions, research (empty = LLM_MODEL)
    LLM_CODE_MODEL: str = ""  # coding tasks (empty = LLM_MODEL)
    WHISPER_MODEL: str = "whisper-large-v3"

    # V2: extra providers (optional). When keys are set, the brain picks them by task.
    GEMINI_API_KEY: str = ""
    GEMINI_MODEL: str = "gemini-2.0-flash"
    ANTHROPIC_API_KEY: str = ""
    ANTHROPIC_MODEL: str = "claude-3-5-haiku-latest"

    # V2: optional web search API keys (Tavily or Brave). Without them the app
    # falls back to scraping DuckDuckGo, which can be blocked by captcha.
    TAVILY_API_KEY: str = ""
    BRAVE_API_KEY: str = ""

    DATABASE_URL: str = "sqlite+aiosqlite:///./akshu.db"
    JWT_SECRET: str = "dev-secret-change-me"
    ACCESS_TOKEN_MINUTES: int = 60 * 24 * 7

    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USER: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""

    CORS_ORIGINS: str = "http://127.0.0.1:5173,http://localhost:5173"

    @property
    def llm_ready(self) -> bool:
        return bool(self.LLM_API_KEY or self.GEMINI_API_KEY or self.ANTHROPIC_API_KEY)

    @property
    def reasoning_model(self) -> str:
        return self.LLM_REASONING_MODEL or self.LLM_MODEL

    @property
    def code_model(self) -> str:
        return self.LLM_CODE_MODEL or self.LLM_MODEL

    @property
    def cors_list(self) -> list[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()
