from fastapi.testclient import TestClient
from uuid import uuid4

import backend.public_simulator_app as public_app
from backend.config import settings
from backend.database import SessionLocal
from backend.models import CrmClientProfile
from backend.simulator_sync_service import sync_remote_simulator_prospects


def _make_client(monkeypatch):
    monkeypatch.setattr(public_app, "init_db", lambda: None)
    return TestClient(public_app.app)


def test_internal_simulator_api_requires_bearer_auth(monkeypatch):
    monkeypatch.setattr(settings, "sctd_env", "production")
    monkeypatch.setattr(settings, "internal_api_token", "secret-token")

    with _make_client(monkeypatch) as client:
        no_token = client.get("/api/internal/simulator/prospects", follow_redirects=False)
        bad_token = client.get(
            "/api/internal/simulator/prospects",
            headers={"Authorization": "Bearer wrong-token"},
            follow_redirects=False,
        )
        good_token = client.get(
            "/api/internal/simulator/prospects",
            headers={"Authorization": "Bearer secret-token"},
            follow_redirects=False,
        )

    assert no_token.status_code == 401
    assert bad_token.status_code == 403
    assert good_token.status_code == 200
    payload = good_token.json()
    assert payload["ok"] is True
    assert "prospects" in payload


def test_internal_simulator_api_since_filter_and_no_secret(monkeypatch):
    monkeypatch.setattr(settings, "sctd_env", "production")
    monkeypatch.setattr(settings, "internal_api_token", "secret-token")

    unique_id = f"render-api-{uuid4().hex[:8]}"
    email = f"render-api-{uuid4().hex[:8]}@example.test"
    with SessionLocal() as db:
        sync_remote_simulator_prospects(
            db,
            {
                "prospects": [
                    {
                        "prospectId": unique_id,
                        "createdAt": "2026-08-09T10:00:00+00:00",
                        "updatedAt": "2026-08-09T12:00:00+00:00",
                        "firstName": "Render",
                        "lastName": "Prospect",
                        "phone": "0601020304",
                        "email": email,
                        "address": "1 rue test 31000 Toulouse",
                        "postalCode": "31000",
                        "city": "Toulouse",
                        "callbackRequested": False,
                        "status": "Nouveau",
                        "source": "simulateur-solaire",
                        "simulationSnapshot": {"powerKwc": 6},
                    }
                ]
            },
        )

    with _make_client(monkeypatch) as client:
        response = client.get(
            "/api/internal/simulator/prospects?since=2026-08-09T11:00:00Z",
            headers={"Authorization": "Bearer secret-token"},
            follow_redirects=False,
        )

    assert response.status_code == 200
    payload = response.json()
    assert payload["count"] >= 1
    assert any(item.get("prospectId") == unique_id for item in payload.get("prospects", []))
    first = next(item for item in payload["prospects"] if item.get("prospectId") == unique_id)
    assert "internal_api_token" not in str(payload).lower()
    assert "secret-token" not in str(payload)
    assert "simulationSnapshot" in first
