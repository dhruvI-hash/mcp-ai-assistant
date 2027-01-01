from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")

    openai_api_key: str = ""
    openai_model: str = "gpt-6.1-terra"
    groq_api_key: str = ""
    groq_llm_model: str = "openai/gpt-oss-120b"
    require_approval: bool = True
    max_steps: int = 15
    approval_timeout: float = 300
