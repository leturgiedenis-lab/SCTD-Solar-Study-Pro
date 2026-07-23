"""Application configuration loaded from environment variables."""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


PROJECT_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Runtime settings for the API and local development environment."""

    app_name: str = "SCTD Solar Study Pro"
    app_version: str = "0.1.0"
    database_url: str = f"sqlite:///{PROJECT_ROOT / 'database' / 'sctd_solar_study.db'}"
    frontend_dir: str = str(PROJECT_ROOT / "frontend")
    cors_origins: list[str] = ["http://localhost:8000", "http://127.0.0.1:8000"]

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


settings = Settings()