from fastapi.testclient import TestClient
from uuid import uuid4
import json

from backend.public_simulator_app import app as public_app
from backend.app import app as local_app
from backend.database import SessionLocal
from backend.models import Client, CrmClientProfile, SimulatorDeletedProspectV1
from backend.simulator_sync_service import sync_remote_simulator_prospects


def _reset_simulator_rows() -> None:
    with SessionLocal() as db:
        profiles = db.query(CrmClientProfile).filter(CrmClientProfile.lead_origin == "simulateur-solaire").all()
        for profile in profiles:
            db.delete(profile)
        db.commit()


def test_public_internal_route_requires_token(monkeypatch):
    monkeypatch.setattr("backend.public_simulator_app.init_db", lambda: None)
    monkeypatch.setattr("backend.config.settings.internal_api_token", "secret-sync-token")

    with TestClient(public_app) as client:
        no_token = client.get("/api/internal/simulator/prospects")
        bad_token = client.get(
            "/api/internal/simulator/prospects",
            headers={"Authorization": "Bearer invalid-token"},
        )

    assert no_token.status_code == 401
    assert bad_token.status_code == 403


def test_sync_remote_simulator_prospects_imports_and_deduplicates():
    _reset_simulator_rows()
    email = f"alice-{uuid4().hex[:8]}@example.test"
    phone = f"06{uuid4().int % 90000000 + 10000000:08d}"
    payload = {
        "prospects": [
            {
                "prospectId": "render-prospect-1",
                "createdAt": "2026-08-09T10:00:00+00:00",
                "updatedAt": "2026-08-09T10:00:00+00:00",
                "firstName": "Alice",
                "lastName": "Martin",
                "phone": phone,
                "email": email,
                "address": "1 rue du Soleil 75001 Paris",
                "postalCode": "75001",
                "city": "Paris",
                "callbackRequested": True,
                "status": "À rappeler",
                "source": "simulateur-solaire",
                "simulationSnapshot": {
                    "powerKwc": 6,
                    "panelCount": 12,
                    "production": 7200,
                    "saving": 1440,
                    "price": 9990,
                    "orientation": "Sud",
                    "azimuth": 180,
                    "pitch": 30,
                    "electricalPhase": "mono",
                    "batteryRequired": True,
                    "roofType": "tuile",
                    "annualConsumption": 6500,
                    "latitude": 48.8566,
                    "longitude": 2.3522,
                },
                "utmSource": "google",
                "utmCampaign": "ete",
                "utmMedium": "cpc",
                "utmContent": "annonce-a",
            }
        ]
    }

    with SessionLocal() as db:
        first = sync_remote_simulator_prospects(db, payload)
        second = sync_remote_simulator_prospects(db, payload)
        rows = db.query(Client, CrmClientProfile).join(CrmClientProfile, CrmClientProfile.client_id == Client.id).filter(
            CrmClientProfile.lead_origin == "simulateur-solaire"
        ).all()

    assert first["imported"] == 1
    assert first["updated"] == 0
    assert first["unchanged"] == 0
    assert second["imported"] == 0
    assert second["updated"] == 0
    assert second["unchanged"] == 1
    assert len(rows) == 1
    client, profile = rows[0]
    assert client.prenom == "Alice"
    assert client.nom == "Martin"
    assert client.email_principal == email
    assert client.telephone_principal == phone
    assert "render-prospect-1" in (profile.validated_fields_json or "")


def test_local_sync_endpoint_uses_remote_payload(monkeypatch):
    _reset_simulator_rows()
    email = f"bob-{uuid4().hex[:8]}@example.test"
    phone = f"06{uuid4().int % 90000000 + 10000000:08d}"

    async def fake_fetch_remote_simulator_prospects(since=None, limit=200):
        return {
            "prospects": [
                {
                    "prospectId": "render-prospect-2",
                    "createdAt": "2026-08-09T11:00:00+00:00",
                    "updatedAt": "2026-08-09T11:05:00+00:00",
                    "firstName": "Bob",
                    "lastName": "Durand",
                    "phone": phone,
                    "email": email,
                    "address": "2 rue des Toits 33000 Bordeaux",
                    "postalCode": "33000",
                    "city": "Bordeaux",
                    "callbackRequested": False,
                    "status": "Nouveau",
                    "source": "simulateur-solaire",
                    "simulationSnapshot": {
                        "powerKwc": 9,
                        "panelCount": 18,
                        "production": 10500,
                        "saving": 2100,
                        "price": 14990,
                        "orientation": "Sud-Ouest",
                        "azimuth": 220,
                        "pitch": 25,
                        "electricalPhase": "tri",
                        "batteryRequired": False,
                        "roofType": "ardoise",
                        "annualConsumption": 9000,
                        "latitude": 44.8378,
                        "longitude": -0.5792,
                    },
                }
            ]
        }

    monkeypatch.setattr("backend.routes.fetch_remote_simulator_prospects", fake_fetch_remote_simulator_prospects)

    with TestClient(local_app) as client:
        response = client.post("/api/crm/simulator/sync")
        list_response = client.get("/api/simulator/prospects")

    assert response.status_code == 200
    body = response.json()
    assert body["created"] == 1
    assert body["updated"] == 0
    assert body["ignored_deleted"] == 0
    assert body["fetched"] >= 1
    assert "rows" in body
    assert list_response.status_code == 200
    rows = list_response.json()["rows"]
    assert any(row.get("email") == email for row in rows)
    assert any(row.get("phone") == phone for row in rows)


def test_local_sync_endpoint_render_error_keeps_local_data(monkeypatch):
    _reset_simulator_rows()
    email = f"render-error-{uuid4().hex[:8]}@example.test"

    with SessionLocal() as db:
        sync_remote_simulator_prospects(
            db,
            {
                "prospects": [
                    {
                        "prospectId": "render-existing-1",
                        "createdAt": "2026-08-09T09:00:00+00:00",
                        "updatedAt": "2026-08-09T09:00:00+00:00",
                        "firstName": "Render",
                        "lastName": "Stable",
                        "phone": "0609090909",
                        "email": email,
                        "address": "3 rue locale 31000 Toulouse",
                        "postalCode": "31000",
                        "city": "Toulouse",
                        "callbackRequested": False,
                        "status": "Nouveau",
                        "source": "simulateur-solaire",
                        "simulationSnapshot": {"powerKwc": 3},
                    }
                ]
            },
        )

    async def failing_fetch(*args, **kwargs):
        raise RuntimeError("SCTD_SIMULATOR_SYNC_URL non configurée.")

    monkeypatch.setattr("backend.routes.fetch_remote_simulator_prospects", failing_fetch)

    with TestClient(local_app) as client:
        response = client.post("/api/crm/simulator/sync")
        list_response = client.get("/api/simulator/prospects")

    assert response.status_code == 503
    rows = list_response.json().get("rows", [])
    assert any(row.get("email") == email for row in rows)


def test_simulator_delete_creates_tombstone_and_blocks_reimport(monkeypatch):
    _reset_simulator_rows()
    remote_id = f"render-prospect-delete-{uuid4().hex[:8]}"
    email = f"delete-test-{uuid4().hex[:8]}@example.test"
    phone = f"06{uuid4().int % 90000000 + 10000000:08d}"

    row = {
        "prospectId": remote_id,
        "createdAt": "2026-08-09T10:00:00+00:00",
        "updatedAt": "2026-08-09T10:00:00+00:00",
        "firstName": "Delete",
        "lastName": "Me",
        "phone": phone,
        "email": email,
        "address": "1 rue delete",
        "postalCode": "75001",
        "city": "Paris",
        "callbackRequested": False,
        "status": "Nouveau",
        "source": "simulateur-solaire",
        "simulationSnapshot": {"powerKwc": 6},
    }

    with SessionLocal() as db:
        sync_remote_simulator_prospects(db, {"prospects": [row]})
        candidates = db.query(CrmClientProfile).filter(CrmClientProfile.lead_origin == "simulateur-solaire").all()
        target_client_id = None
        for profile in candidates:
            data = json.loads(profile.validated_fields_json or "{}") if profile.validated_fields_json else {}
            if str(data.get("remoteSimulatorProspectId") or "").strip() == remote_id:
                target_client_id = profile.client_id
                break
        assert target_client_id is not None

    async def fake_fetch_remote(*args, **kwargs):
        return {"prospects": [row]}

    monkeypatch.setattr("backend.routes.fetch_remote_simulator_prospects", fake_fetch_remote)

    with TestClient(local_app) as client:
        delete_response = client.delete(f"/api/simulator/prospect/{target_client_id}")
        assert delete_response.status_code == 200

        delete_response_2 = client.delete(f"/api/simulator/prospect/{target_client_id}")
        assert delete_response_2.status_code == 200

        sync_response = client.post("/api/crm/simulator/sync")
        assert sync_response.status_code == 200
        body = sync_response.json()
        assert body.get("created") == 0
        assert body.get("ignored_deleted") == 1

        list_response = client.get("/api/simulator/prospects")
        assert list_response.status_code == 200
        rows = list_response.json().get("rows", [])
        assert all((r.get("email") or "") != email for r in rows)

    with SessionLocal() as db:
        tombstones = db.query(SimulatorDeletedProspectV1).filter(
            SimulatorDeletedProspectV1.remote_prospect_id == remote_id
        ).all()
        assert len(tombstones) == 1


def test_non_simulator_prospect_delete_route_unchanged():
    with TestClient(local_app) as client:
        response = client.delete("/api/prospects/non-sim-123")
    assert response.status_code in (403, 404, 502)
