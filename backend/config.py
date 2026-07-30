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
    frontend_base_url: str = "http://127.0.0.1:8000"
    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = ""
    google_token_encryption_key: str = ""
    google_expected_account_email: str = "contact@sctd.fr"
    google_authorization_session_hours: int = 5
    gmail_import_dir: str = str(PROJECT_ROOT / "database" / "gmail_imports")
    microsoft_client_id: str = ""
    microsoft_client_secret: str = ""
    microsoft_tenant_id: str = "common"
    microsoft_redirect_uri: str = "http://127.0.0.1:8000/api/integrations/microsoft/callback"
    microsoft_token_encryption_key: str = ""
    microsoft_authorization_session_hours: int = 5
    wattuneed_login_url: str = "https://www.wattuneed.com/fr/connexion"
    wattuneed_session_encryption_key: str = "SCTD_LOCAL_WATTUNEED_SESSION_KEY_CHANGE_ME"
    wattuneed_storage_dir: str = str(PROJECT_ROOT / "database" / "wattuneed")

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


settings = Settings()