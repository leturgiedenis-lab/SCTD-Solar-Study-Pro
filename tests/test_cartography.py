from uuid import uuid4

from fastapi.testclient import TestClient

from backend.app import app


def create_project(client: TestClient) -> str:
	response = client.post(
		"/api/clients",
		json={
			"type_client": "PARTICULIER",
			"nom": f"Cartographie-{uuid4().hex}",
			"prenom": "Test",
		},
	)
	assert response.status_code == 201
	return response.json()["etudes"][0]["projet"]["id"]


def test_gps_correction_then_explicit_validation() -> None:
	with TestClient(app) as client:
		project_id = create_project(client)

		correction = client.put(
			f"/api/projets/{project_id}/gps/correction",
			json={"latitude": 47.2184, "longitude": -1.5536},
		)
		assert correction.status_code == 200
		assert correction.json()["point_gps"]["statut"] == "NON_VALIDE"

		validation = client.post(f"/api/projets/{project_id}/gps/validation")
		assert validation.status_code == 200
		assert validation.json()["point_gps"]["statut"] == "VALIDE"
		assert validation.json()["point_gps"]["date_validation"] is not None


def test_gps_coordinates_are_bounded() -> None:
	with TestClient(app) as client:
		project_id = create_project(client)
		response = client.put(
			f"/api/projets/{project_id}/gps/correction",
			json={"latitude": 91, "longitude": 181},
		)

	assert response.status_code == 422


def test_project_keeps_one_gps_after_correction() -> None:
	with TestClient(app) as client:
		project_id = create_project(client)
		first = client.put(
			f"/api/projets/{project_id}/gps/correction",
			json={"latitude": 45, "longitude": 3},
		)
		second = client.put(
			f"/api/projets/{project_id}/gps/correction",
			json={"latitude": 46, "longitude": 4},
		)

	assert first.json()["point_gps"]["id"] == second.json()["point_gps"]["id"]