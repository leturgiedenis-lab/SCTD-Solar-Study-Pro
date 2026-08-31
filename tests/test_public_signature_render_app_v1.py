from __future__ import annotations

from fastapi.testclient import TestClient

from backend.config import settings
from backend.public_simulator_app import app, _is_internal_api


def test_public_simulator_app_serves_signature_html_in_production(monkeypatch) -> None:
    monkeypatch.setattr(settings, "sctd_env", "production")
    with TestClient(app) as client:
        response = client.get("/signature/test-token")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert "Signature SCTD INDUSTRIES" in response.text
    assert "/api/signature/public/" in response.text


def test_public_simulator_app_allows_only_public_signature_api_prefix() -> None:
    assert _is_internal_api("/api/signature/public/test-token") is False
    assert _is_internal_api("/api/signature/public/test-token/documents/doc-id") is False
    assert _is_internal_api("/api/internal/signature/preflight") is False
    assert _is_internal_api("/api/signature/packages") is True
    assert _is_internal_api("/api/signature/requests") is True


def test_public_simulator_internal_signature_preflight_requires_bearer(monkeypatch) -> None:
    monkeypatch.setattr(settings, "sctd_env", "production")
    monkeypatch.setattr(settings, "internal_api_token", "secret-token")
    with TestClient(app) as client:
        missing = client.get("/api/internal/signature/preflight")
        valid = client.get("/api/internal/signature/preflight", headers={"Authorization": "Bearer secret-token"})
    assert missing.status_code == 401
    assert valid.status_code == 200
    assert valid.json()["tokenCreated"] is False
