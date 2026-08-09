import json

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker

from backend.database import Base
from backend.models import Client, CrmClientProfile
from backend.simulator_sync_service import get_last_simulator_sync_at, sync_remote_simulator_prospects


def _make_session() -> Session:
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    local_session = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    return local_session()


def _remote_payload(updated_at: str, price: int = 11990) -> dict:
    return {
        "prospects": [
            {
                "prospectId": "render-prospect-1",
                "createdAt": "2026-08-09T10:00:00+00:00",
                "updatedAt": updated_at,
                "firstName": "Alice",
                "lastName": "Martin",
                "phone": "0600000000",
                "email": "alice@example.com",
                "address": "1 rue du Test 75001 Paris",
                "postalCode": "75001",
                "city": "Paris",
                "callbackRequested": True,
                "status": "À rappeler",
                "source": "simulateur-solaire",
                "simulationSnapshot": {
                    "powerKwc": 6,
                    "panelCount": 12,
                    "production": 7200,
                    "saving": 1400,
                    "price": price,
                    "orientation": "Sud",
                    "azimuth": 180,
                    "pitch": 30,
                    "electricalPhase": "mono",
                    "batteryRequired": True,
                    "roofType": "tuile",
                    "annualConsumption": 5500,
                    "latitude": 48.8566,
                    "longitude": 2.3522,
                },
                "utmSource": "google",
                "utmCampaign": "ete-2026",
                "utmMedium": "cpc",
                "utmContent": "annonce-a",
            }
        ]
    }


def test_sync_remote_simulator_prospects_imports_and_deduplicates() -> None:
    db = _make_session()
    try:
        first = sync_remote_simulator_prospects(db, _remote_payload("2026-08-09T10:00:00+00:00"))
        assert first["imported"] == 1
        assert first["created"] == 1
        assert first["updated"] == 0
        assert first["unchanged"] == 0

        client = db.execute(select(Client).limit(1)).scalar_one()
        profile = db.execute(select(CrmClientProfile).where(CrmClientProfile.client_id == client.id)).scalar_one()
        payload = json.loads(profile.validated_fields_json or "{}")
        assert payload["remoteSimulatorProspectId"] == "render-prospect-1"
        assert payload["priceTtc"] == 11990
        assert payload["callbackRequested"] is True
        assert len(payload["simulations"]) == 1
        assert client.email_principal == "alice@example.com"
        assert client.telephone_principal == "0600000000"

        second = sync_remote_simulator_prospects(db, _remote_payload("2026-08-09T10:00:00+00:00"))
        assert second["imported"] == 0
        assert second["updated"] == 0
        assert second["unchanged"] == 1
        assert db.execute(select(Client)).scalars().all().__len__() == 1

        third = sync_remote_simulator_prospects(db, _remote_payload("2026-08-09T11:00:00+00:00", price=12490))
        assert third["imported"] == 0
        assert third["updated"] == 1

        profile = db.execute(select(CrmClientProfile).where(CrmClientProfile.client_id == client.id)).scalar_one()
        payload = json.loads(profile.validated_fields_json or "{}")
        assert payload["priceTtc"] == 12490
        assert len(payload["simulations"]) == 2
        assert get_last_simulator_sync_at(db) == "2026-08-09T11:00:00+00:00"
    finally:
        db.close()


def test_sync_keeps_local_sans_suite_status() -> None:
    db = _make_session()
    try:
        initial = sync_remote_simulator_prospects(db, _remote_payload("2026-08-09T10:00:00+00:00"))
        assert initial["imported"] == 1

        client = db.execute(select(Client).limit(1)).scalar_one()
        profile = db.execute(select(CrmClientProfile).where(CrmClientProfile.client_id == client.id)).scalar_one()
        profile.workflow_status = "Sans suite"
        db.commit()

        sync_remote_simulator_prospects(db, _remote_payload("2026-08-09T11:00:00+00:00", price=12990))
        profile = db.execute(select(CrmClientProfile).where(CrmClientProfile.client_id == client.id)).scalar_one()
        assert profile.workflow_status == "Sans suite"
    finally:
        db.close()
