# pyrefly: ignore [missing-import]
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    PROJECT_NAME: str = "SilentGuard Backend"
    VERSION: str = "0.1.0"
    API_V1_STR: str = "/api"
    WHISPER_MODEL: str = "base"
    FRONTEND_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173"

settings = Settings()
