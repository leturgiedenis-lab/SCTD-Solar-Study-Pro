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
    assert _is_internal_api("/api/signature/packages") is True
    assert _is_internal_api("/api/signature/requests") is True
