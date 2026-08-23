import json
from uuid import uuid4

from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.public_simulator_app import app as public_app
from backend.database import SessionLocal
from backend.models import Client, CrmClientProfile


def _email(tag: str) -> str:
    return f"{tag}-{uuid4().hex[:8]}@example.test"


def _phone() -> str:
    return f"06{uuid4().int % 90000000 + 10000000:08d}"


def _read_profile_by_client_id(client_id: str) -> dict:
    with SessionLocal() as db:
        client = db.execute(select(Client).where(Client.id == client_id)).scalar_one()
        profile = db.execute(select(CrmClientProfile).where(CrmClientProfile.client_id == client.id)).scalar_one()
        return json.loads(profile.validated_fields_json or "{}")


def test_public_simulator_prospect_persists_roof_coordinates() -> None:
    email = _email("roof-explicit")

    payload = {
        "firstName": "Jean",
        "lastName": "Toit",
        "phone": _phone(),
        "email": email,
        "address": "12 rue des Lilas 69003 Lyon",
        "postalCode": "69100",
        "city": "Villeurbanne",
        "latitude": 45.761,
        "longitude": 4.835,
        "roofLatitude": 45.76123,
        "roofLongitude": 4.83545,
        "roofAzimuthDegrees": 215,
        "roofOrientationLabel": "Sud-Ouest",
        "roofPitchDegrees": 30,
        "annualConsumptionKwh": 5500,
        "phasing": "mono",
        "roofType": "tuile",
        "batteryEnabled": False,
        "recommendedPowerKwc": 6,
        "panelCount": 12,
        "estimatedProductionKwhYear": 7200,
        "potentialAnnualSavingEur": 1400,
        "estimatedPriceTtc": 9990,
        "source": "simulateur-solaire",
    }

    with TestClient(public_app) as client:
        response = client.post("/api/simulator/prospect", json=payload)

    assert response.status_code == 201
    body = response.json()
    assert body.get("clientId")
    data = _read_profile_by_client_id(body["clientId"])
    assert data["latitude"] == 45.761
    assert data["longitude"] == 4.835
    assert data["postalCode"] == "69100"
    assert data["city"] == "Villeurbanne"
    assert data["roofLatitude"] == 45.76123
    assert data["roofLongitude"] == 4.83545
    assert data["roofAzimuth"] == 215
    assert data["roofOrientation"] == "Sud-Ouest"
    assert data["remoteSimulatorProspectId"] == body["clientId"]


def test_public_simulator_prospect_roof_coordinates_fallback_to_address() -> None:
    email = _email("roof-fallback")

    payload = {
        "firstName": "Alice",
        "lastName": "Fallback",
        "phone": _phone(),
        "email": email,
        "address": "3 avenue du Soleil 75012 Paris",
        "latitude": 48.8412,
        "longitude": 2.4014,
        "roofAzimuthDegrees": 180,
        "roofOrientationLabel": "Sud",
        "roofPitchDegrees": 30,
        "annualConsumptionKwh": 5000,
        "source": "simulateur-solaire",
    }

    with TestClient(public_app) as client:
        response = client.post("/api/simulator/prospect", json=payload)

    assert response.status_code == 201
    body = response.json()
    assert body.get("clientId")
    data = _read_profile_by_client_id(body["clientId"])
    assert data["latitude"] == 48.8412
    assert data["longitude"] == 2.4014
    assert data["roofLatitude"] == 48.8412
    assert data["roofLongitude"] == 2.4014
    assert data["remoteSimulatorProspectId"] == body["clientId"]
