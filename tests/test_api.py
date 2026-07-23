from fastapi.testclient import TestClient

from backend.app import app


def test_create_client_returns_project_and_empty_gps() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/clients",
            json={"type_client": "PARTICULIER", "nom": "API", "prenom": "Test"},
        )

    assert response.status_code == 201
    body = response.json()
    assert body["etudes"][0]["projet"]["statut"] == "BROUILLON"
    assert body["etudes"][0]["projet"]["point_gps"]["statut"] == "NON_RENSEIGNE"
    assert body["etudes"][0]["projet"]["point_gps"]["latitude"] is None


def test_invalid_client_returns_explicit_validation_error() -> None:
    with TestClient(app) as client:
        response = client.post(
            "/api/clients",
            json={"type_client": "PARTICULIER", "nom": "", "prenom": "Test"},
        )

    assert response.status_code == 422
