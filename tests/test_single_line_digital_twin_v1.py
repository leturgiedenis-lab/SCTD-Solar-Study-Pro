from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "pytest-user",
}


def _create_project(client: TestClient) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={"type_client": "PARTICULIER", "nom": "Twin", "prenom": "Digital", "email_principal": "twin@test.local"},
    )
    assert response.status_code == 201
    return response.json()["etudes"][0]["projet"]["id"]


def _patch_state(client: TestClient, project_id: str, changes: dict) -> None:
    response = client.patch(
        f"/api/internal/projects/{project_id}/state",
        headers=HEADERS,
        json={
            "sourceModule": "quotation",
            "eventType": "quotation.updated",
            "actor": "pytest-user",
            "changes": changes,
            "payload": {"origin": "pytest"},
        },
    )
    assert response.status_code == 200


def test_single_line_digital_twin_v1_flow() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client)

        _patch_state(
            client,
            project_id,
            {
                "quotation": {
                    "items": [
                        {
                            "id": "q-1",
                            "productReference": "PV-MOD-500",
                            "sku": "PV500",
                            "manufacturer": "SCTD",
                            "productName": "Panneau photovoltaïque 500W",
                            "powerWp": 500,
                        },
                        {
                            "id": "q-2",
                            "productReference": "INV-6K-HYB",
                            "sku": "INV6KH",
                            "manufacturer": "SCTD",
                            "productName": "Onduleur hybride 6kW",
                            "nominalPowerW": 6000,
                            "mpptCount": 2,
                            "phaseType": "Monophase",
                            "supportsBattery": True,
                        },
                    ]
                },
                "wattuneed": {
                    "orders": [
                        {
                            "orderReference": "WTN-100",
                            "items": [
                                {
                                    "supplierReference": "BAT-10K",
                                    "sku": "BAT10",
                                    "manufacturer": "SCTD",
                                    "productName": "Batterie lithium 10kWh",
                                    "powerW": 5000,
                                },
                                {
                                    "supplierReference": "COF-DC-01",
                                    "sku": "COFDC1",
                                    "manufacturer": "SCTD",
                                    "productName": "Coffret DC parafoudre",
                                },
                            ],
                        }
                    ]
                },
                "installation": {
                    "materialLines": [
                        {
                            "id": "i-1",
                            "reference": "COF-AC-01",
                            "sku": "COFAC1",
                            "brand": "SCTD",
                            "model": "Coffret AC 40A",
                        }
                    ]
                },
            },
        )

        build = client.get(
            f"/api/extensions/single-line-v2/projects/{project_id}/digital-twin?rebuild=true",
            headers=HEADERS,
        )
        assert build.status_code == 200
        build_payload = build.json()

        assert build_payload["projectId"] == project_id
        assert build_payload["graph"]["nodes"]
        assert build_payload["svg"].startswith("<svg")
        assert build_payload["principleSvg"].startswith("<svg")
        assert build_payload["topology"]["edgeCount"] >= 1
        assert build_payload["protections"]
        assert build_payload["billOfMaterial"]
        assert build_payload["consuel"]["mimeType"] == "application/json"
        assert "pdf" in build_payload["exports"]
        assert "consuel" in build_payload["exports"]
        assert "conformityReport" in build_payload

        first_equipment_id = build_payload["graph"]["nodes"][0]["uuid"]

        equipment = client.get(
            f"/api/extensions/single-line-v2/projects/{project_id}/equipment/{first_equipment_id}",
            headers=HEADERS,
        )
        assert equipment.status_code == 200
        assert equipment.json()["equipment"]["uuid"] == first_equipment_id

        explain = client.post(
            f"/api/extensions/single-line-v2/projects/{project_id}/ai/explain",
            headers=HEADERS,
            json={
                "actor": "pytest-user",
                "equipmentId": first_equipment_id,
                "question": "Pourquoi cette protection ?",
            },
        )
        assert explain.status_code == 200
        assert explain.json()["answer"]

        overrides = client.patch(
            f"/api/extensions/single-line-v2/projects/{project_id}/overrides",
            headers=HEADERS,
            json={
                "actor": "pytest-user",
                "overrides": {
                    first_equipment_id: {"manualLock": True}
                },
            },
        )
        assert overrides.status_code == 200
        assert first_equipment_id in overrides.json()["overrideKeys"]
