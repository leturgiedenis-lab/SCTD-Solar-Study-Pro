import json
from datetime import datetime

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker

from backend.database import Base
from backend.models import Client, CrmClientProfile, SimulatorDeletedProspectV1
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
                    "roofLatitude": 48.85661,
                    "roofLongitude": 2.35221,
                    "roofAzimuth": 180,
                    "roofOrientation": "Sud",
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
        assert payload["roofLatitude"] == 48.85661
        assert payload["roofLongitude"] == 2.35221
        assert payload["roofAzimuth"] == 180
        assert payload["roofOrientation"] == "Sud"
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


def test_sync_fallbacks_roof_coordinates_from_top_level_payload() -> None:
    db = _make_session()
    try:
        payload = {
            "prospects": [
                {
                    "prospectId": "render-prospect-roof-fallback",
                    "createdAt": "2026-08-09T10:00:00+00:00",
                    "updatedAt": "2026-08-09T10:00:00+00:00",
                    "firstName": "Roof",
                    "lastName": "Fallback",
                    "phone": "0600112233",
                    "email": "roof-fallback@example.com",
                    "address": "10 rue du Toit 75011 Paris",
                    "roofLatitude": 48.86001,
                    "roofLongitude": 2.38001,
                    "source": "simulateur-solaire",
                    "simulationSnapshot": {
                        "powerKwc": 6,
                        "production": 7000,
                        "latitude": 48.8599,
                        "longitude": 2.3799,
                    },
                }
            ]
        }

        result = sync_remote_simulator_prospects(db, payload)
        assert result["created"] == 1

        client = db.execute(select(Client).where(Client.email_principal == "roof-fallback@example.com")).scalar_one()
        profile = db.execute(select(CrmClientProfile).where(CrmClientProfile.client_id == client.id)).scalar_one()
        data = json.loads(profile.validated_fields_json or "{}")
        assert data["latitude"] == 48.8599
        assert data["longitude"] == 2.3799
        assert data["roofLatitude"] == 48.86001
        assert data["roofLongitude"] == 2.38001
        assert data["remoteSimulatorProspectId"] == "render-prospect-roof-fallback"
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


def test_sync_imports_distinct_remote_ids_even_when_contact_data_matches() -> None:
    db = _make_session()
    try:
        first_payload = {
            "prospects": [{
                "prospectId": "render-duplicate-contact-a",
                "createdAt": "2026-08-12T09:50:25+00:00",
                "updatedAt": "2026-08-12T09:50:25+00:00",
                "firstName": "Jean",
                "lastName": "Test",
                "phone": "0600000000",
                "email": "same-contact@example.test",
                "address": "1 rue du Test 75001 Paris",
                "postalCode": "75001",
                "city": "Paris",
                "callbackRequested": False,
                "status": "Nouveau",
                "source": "simulateur-solaire",
                "simulationSnapshot": {"roofType": "tuile", "annualConsumption": 10000, "phasing": "mono"},
            }]
        }
        second_payload = {
            "prospects": [{
                "prospectId": "render-duplicate-contact-b",
                "createdAt": "2026-08-12T09:55:00+00:00",
                "updatedAt": "2026-08-12T09:55:00+00:00",
                "firstName": "Jean",
                "lastName": "Test 2",
                "phone": "0600000000",
                "email": "same-contact@example.test",
                "address": "2 rue du Test 75001 Paris",
                "postalCode": "75001",
                "city": "Paris",
                "callbackRequested": False,
                "status": "Nouveau",
                "source": "simulateur-solaire",
                "simulationSnapshot": {"roofType": "tuile", "annualConsumption": 12000, "phasing": "mono"},
            }]
        }

        first_result = sync_remote_simulator_prospects(db, first_payload)
        second_result = sync_remote_simulator_prospects(db, second_payload)

        assert first_result["created"] == 1
        assert second_result["created"] == 1
        assert db.execute(select(Client)).scalars().all().__len__() == 2
    finally:
        db.close()


def test_sync_imports_same_render_id_when_installation_sites_differ() -> None:
    db = _make_session()
    try:
        rows = []
        for index, address in enumerate([
            "1 rue du Site A 74000 Annecy",
            "2 avenue du Site B 74200 Thonon-les-Bains",
            "3 chemin du Site C 74100 Annemasse",
        ], start=1):
            rows.append({
                "prospectId": "render-remi-bourgeois",
                "createdAt": f"2026-08-20T10:0{index}:00+00:00",
                "updatedAt": f"2026-08-20T10:0{index}:00+00:00",
                "firstName": "Rémi",
                "lastName": "BOURGEOIS",
                "phone": "0600000000",
                "email": "remi.bourgeois@example.test",
                "address": address,
                "callbackRequested": True,
                "status": "Nouveau",
                "source": "simulateur-solaire",
                "simulationSnapshot": {
                    "address": address,
                    "roofLatitude": 45.0 + index,
                    "roofLongitude": 6.0 + index,
                    "powerKwc": 6 + index,
                    "annualConsumption": 5000 + index,
                },
            })

        first_result = sync_remote_simulator_prospects(db, _remote_payload_many(rows))
        assert first_result["created"] == 3
        assert db.execute(select(Client)).scalars().all().__len__() == 3

        remote_ids = []
        for profile in db.execute(select(CrmClientProfile)).scalars().all():
            data = json.loads(profile.validated_fields_json or "{}")
            remote_ids.append(data.get("remoteSimulatorProspectId"))
        assert len(set(remote_ids)) == 3
        assert all(str(remote_id).startswith("render-remi-bourgeois::site:") for remote_id in remote_ids)

        replay = sync_remote_simulator_prospects(db, _remote_payload_many(rows))
        assert replay["created"] == 0
        assert replay["unchanged"] == 3
        assert db.execute(select(Client)).scalars().all().__len__() == 3
    finally:
        db.close()


def test_sync_migrates_existing_unsuffixed_render_id_to_site_scoped_rows() -> None:
    db = _make_session()
    try:
        first_site = {
            "prospectId": "render-remi-existing",
            "createdAt": "2026-08-20T10:01:00+00:00",
            "updatedAt": "2026-08-20T10:01:00+00:00",
            "firstName": "Rémi",
            "lastName": "BOURGEOIS",
            "phone": "0600000000",
            "email": "remi.bourgeois@example.test",
            "address": "1 rue du Site A 74000 Annecy",
            "callbackRequested": True,
            "status": "Nouveau",
            "source": "simulateur-solaire",
            "simulationSnapshot": {"address": "1 rue du Site A 74000 Annecy", "roofLatitude": 45.1, "roofLongitude": 6.1},
        }
        initial = sync_remote_simulator_prospects(db, _remote_payload_many([first_site]))
        assert initial["created"] == 1

        rows = [
            first_site,
            {**first_site, "updatedAt": "2026-08-20T10:02:00+00:00", "address": "2 rue du Site B 74200 Thonon-les-Bains", "simulationSnapshot": {"address": "2 rue du Site B 74200 Thonon-les-Bains", "roofLatitude": 45.2, "roofLongitude": 6.2}},
            {**first_site, "updatedAt": "2026-08-20T10:03:00+00:00", "address": "3 chemin du Site C 74100 Annemasse", "simulationSnapshot": {"address": "3 chemin du Site C 74100 Annemasse", "roofLatitude": 45.3, "roofLongitude": 6.3}},
        ]
        replay = sync_remote_simulator_prospects(db, _remote_payload_many(rows))

        assert replay["created"] == 2
        assert db.execute(select(Client)).scalars().all().__len__() == 3
    finally:
        db.close()


def test_sync_imports_row_when_remote_id_missing_in_payload() -> None:
    db = _make_session()
    try:
        payload = {
            "prospects": [{
                "createdAt": "2026-08-12T09:50:25+00:00",
                "updatedAt": "2026-08-12T09:50:25+00:00",
                "firstName": "Sans",
                "lastName": "RemoteId",
                "phone": "0699999999",
                "email": "without-remote-id@example.test",
                "address": "15 rue sans remote 75015 Paris",
                "postalCode": "75015",
                "city": "Paris",
                "callbackRequested": False,
                "status": "Nouveau",
                "source": "simulateur-solaire",
                "simulationSnapshot": {"roofType": "ardoise", "annualConsumption": 11000, "phasing": "tri"},
            }]
        }

        result = sync_remote_simulator_prospects(db, payload)
        assert result["created"] == 1
        assert result["imported"] == 1
        assert db.execute(select(Client)).scalars().all().__len__() == 1
    finally:
        db.close()


def _remote_payload_many(rows: list[dict]) -> dict:
    return {"prospects": rows}


def test_sync_ignores_remote_id_marked_deleted_tombstone() -> None:
    db = _make_session()
    try:
        first = sync_remote_simulator_prospects(db, _remote_payload("2026-08-09T10:00:00+00:00"))
        assert first["imported"] == 1

        db.add(
            SimulatorDeletedProspectV1(
                remote_prospect_id="render-prospect-1",
                local_client_id=db.execute(select(Client).limit(1)).scalar_one().id,
                deleted_source="test",
            )
        )
        db.commit()

        db.query(CrmClientProfile).delete()
        db.query(Client).delete()
        db.commit()

        replay = sync_remote_simulator_prospects(db, _remote_payload("2026-08-09T10:30:00+00:00", price=12990))
        assert replay["imported"] == 0
        assert replay["created"] == 0
        assert replay["ignored_deleted"] == 1
        assert db.execute(select(Client)).scalars().all().__len__() == 0
    finally:
        db.close()


def test_sync_repeat_does_not_restore_deleted_and_imports_new_remote() -> None:
    db = _make_session()
    try:
        rows = [
            {
                "prospectId": "render-A",
                "createdAt": "2026-08-09T10:00:00+00:00",
                "updatedAt": "2026-08-09T10:00:00+00:00",
                "firstName": "Test",
                "lastName": "A",
                "phone": "0600010001",
                "email": "a@example.test",
                "address": "1 rue A",
                "postalCode": "75001",
                "city": "Paris",
                "callbackRequested": False,
                "status": "Nouveau",
                "source": "simulateur-solaire",
                "simulationSnapshot": {"powerKwc": 6, "annualConsumption": 5000},
            },
            {
                "prospectId": "render-B",
                "createdAt": "2026-08-09T10:05:00+00:00",
                "updatedAt": "2026-08-09T10:05:00+00:00",
                "firstName": "Vrai",
                "lastName": "Client",
                "phone": "0600010002",
                "email": "b@example.test",
                "address": "2 rue B",
                "postalCode": "33000",
                "city": "Bordeaux",
                "callbackRequested": True,
                "status": "À rappeler",
                "source": "simulateur-solaire",
                "simulationSnapshot": {"powerKwc": 9, "annualConsumption": 9000},
            },
        ]

        first = sync_remote_simulator_prospects(db, _remote_payload_many(rows))
        assert first["created"] == 2

        client_a = db.execute(select(Client).where(Client.email_principal == "a@example.test")).scalar_one()
        db.add(
            SimulatorDeletedProspectV1(
                remote_prospect_id="render-A",
                local_client_id=client_a.id,
                deleted_source="test",
            )
        )
        db.commit()
        profile_a = db.execute(select(CrmClientProfile).where(CrmClientProfile.client_id == client_a.id)).scalar_one()
        db.delete(profile_a)
        client_a.email_principal = None
        client_a.telephone_principal = None
        db.commit()

        second = sync_remote_simulator_prospects(db, _remote_payload_many(rows))
        assert second["ignored_deleted"] == 1
        assert second["created"] == 0

        existing_b = db.execute(select(Client).where(Client.email_principal == "b@example.test")).scalars().all()
        assert len(existing_b) == 1

        new_row = {
            "prospectId": "render-C",
            "createdAt": "2026-08-09T11:00:00+00:00",
            "updatedAt": "2026-08-09T11:00:00+00:00",
            "firstName": "Vrai",
            "lastName": "Nouveau",
            "phone": "0600010003",
            "email": "c@example.test",
            "address": "3 rue C",
            "postalCode": "69000",
            "city": "Lyon",
            "callbackRequested": False,
            "status": "Nouveau",
            "source": "simulateur-solaire",
            "simulationSnapshot": {"powerKwc": 3, "annualConsumption": 3200},
        }
        third = sync_remote_simulator_prospects(db, _remote_payload_many(rows + [new_row]))
        assert third["ignored_deleted"] == 1
        assert third["created"] == 1

        for _ in range(10):
            replay = sync_remote_simulator_prospects(db, _remote_payload_many(rows + [new_row]))
            assert replay["ignored_deleted"] == 1
            assert replay["created"] == 0

        count_a = db.execute(select(Client).where(Client.email_principal == "a@example.test")).scalars().all()
        count_b = db.execute(select(Client).where(Client.email_principal == "b@example.test")).scalars().all()
        count_c = db.execute(select(Client).where(Client.email_principal == "c@example.test")).scalars().all()
        assert len(count_a) == 0
        assert len(count_b) == 1
        assert len(count_c) == 1
    finally:
        db.close()


def test_sync_restores_deleted_remote_when_resubmitted_after_tombstone() -> None:
    db = _make_session()
    try:
        first = sync_remote_simulator_prospects(db, _remote_payload("2026-08-09T10:00:00+00:00"))
        assert first["created"] == 1

        client = db.execute(select(Client).limit(1)).scalar_one()
        db.add(
            SimulatorDeletedProspectV1(
                remote_prospect_id="render-prospect-1",
                local_client_id=client.id,
                deleted_source="test",
                deleted_at=datetime.fromisoformat("2026-08-09T10:30:00+00:00"),
            )
        )
        db.commit()

        db.query(CrmClientProfile).delete()
        db.query(Client).delete()
        db.commit()

        replay = sync_remote_simulator_prospects(db, _remote_payload("2026-08-09T11:00:00+00:00", price=12990))
        assert replay["ignored_deleted"] == 0
        assert replay["created"] == 1
        assert db.execute(select(Client)).scalars().all().__len__() == 1

        tombstones = db.query(SimulatorDeletedProspectV1).filter(
            SimulatorDeletedProspectV1.remote_prospect_id == "render-prospect-1"
        ).all()
        assert len(tombstones) == 0
    finally:
        db.close()
