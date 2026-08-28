"""Application configuration loaded from environment variables."""

from pathlib import Path

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict


PROJECT_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Runtime settings for the API and local development environment."""

    app_name: str = "SCTD Solar Study Pro"
    app_version: str = "0.1.0"
    # "development" (local) | "production" (Render) — contrôle l'accès aux routes internes
    sctd_env: str = "development"
    database_url: str = f"sqlite:///{PROJECT_ROOT / 'database' / 'sctd_solar_study.db'}"
    frontend_dir: str = str(PROJECT_ROOT / "frontend")
    cors_origins: list[str] = ["http://localhost:8000", "http://127.0.0.1:8000"]
    # En production Render, surcharger avec le domaine réel : CORS_ORIGINS=["https://simulateur.sctd.fr"]
    frontend_base_url: str = "http://127.0.0.1:8000"
    public_simulator_url: str = "https://sctd-simulateur.onrender.com/simulateur"
    document_public_base_url: str = "http://127.0.0.1:8000"
    pdf_server_url: str = "http://127.0.0.1:4174"
    google_maps_api_key: str = ""
    brevo_api_key: str = ""
    brevo_email_enabled: bool = False
    brevo_sms_enabled: bool = False
    brevo_sender_email: str = ""
    brevo_sender_name: str = "SCTD INDUSTRIES"
    brevo_sms_sender: str = "SCTD"
    brevo_study_copy_email_enabled: bool = False
    brevo_study_copy_email: str = ""
    outbound_communication_mode: str = "test"
    outbound_test_email: str = ""
    outbound_test_phone: str = ""
    supabase_project_url: str = ""
    supabase_publishable_key: str = ""
    supabase_secret_key: str = ""
    supabase_framer_webhook_secret: str = ""
    google_client_id: str = ""
    google_client_secret: str = ""
    google_redirect_uri: str = ""
    google_token_encryption_key: str = ""
    google_drive_documents_folder_id: str = ""
    google_drive_shared_drive_id: str = ""
    google_drive_client_id: str = ""
    google_drive_client_secret: str = ""
    google_drive_refresh_token: str = ""
    google_drive_redirect_uri: str = "http://127.0.0.1:8000/api/products/v1/resources/google-drive/callback"
    google_drive_sync_interval_minutes: int = 30
    google_prospects_sheet_id: str = ""
    google_prospects_sheet_name: str = ""
    google_prospects_sheet_gid: str = "673607502"
    google_prospects_sync_enabled: bool = True
    google_prospects_service_account_file: str = ""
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
    # Token secret pour l'API interne serveur-à-serveur (SCTD local → Render)
    internal_api_token: str = Field(
        default="",
        validation_alias=AliasChoices("SCTD_INTERNAL_SYNC_TOKEN", "INTERNAL_API_TOKEN"),
    )
    simulator_sync_url: str = Field(
        default="",
        validation_alias=AliasChoices("SCTD_SIMULATOR_SYNC_URL"),
    )

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


settings = Settings()