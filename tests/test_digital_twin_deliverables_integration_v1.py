from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "integration-twin-v1-tester",
}


def _create_project(client: TestClient) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={
            "type_client": "PARTICULIER",
            "nom": "Twin",
            "prenom": "Integration",
            "email_principal": "integration-twin-v1@test.local",
        },
    )
    assert response.status_code == 201
    return response.json()["etudes"][0]["projet"]["id"]


def _patch_state(client: TestClient, project_id: str) -> None:
    payload = {
        "sourceModule": "quotation",
        "eventType": "quotation.updated",
        "actor": "integration-twin-v1-tester",
        "changes": {
            "quotation": {
                "items": [
                    {
                        "id": "q-1",
                        "productReference": "PV-MOD-500",
                        "sku": "PV500",
                        "manufacturer": "SCTD",
                        "productName": "Panneau photovoltaïque 500W",
                        "quantity": 2,
                        "powerWp": 500,
                    },
                    {
                        "id": "q-2",
                        "productReference": "STR-1",
                        "sku": "STR1",
                        "manufacturer": "SCTD",
                        "productName": "String PV 1",
                        "quantity": 1,
                    },
                    {
                        "id": "q-3",
                        "productReference": "INV-6K-HYB",
                        "sku": "INV6KH",
                        "manufacturer": "SCTD",
                        "productName": "Onduleur hybride 6kW",
                        "quantity": 1,
                        "nominalPowerW": 6000,
                        "mpptCount": 2,
                        "phaseType": "Monophase",
                        "supportsBattery": True,
                    },
                    {
                        "id": "q-4",
                        "productReference": "COF-DC-01",
                        "sku": "COFDC1",
                        "manufacturer": "SCTD",
                        "productName": "Coffret DC parafoudre",
                        "quantity": 1,
                    },
                    {
                        "id": "q-5",
                        "productReference": "COF-AC-01",
                        "sku": "COFAC1",
                        "manufacturer": "SCTD",
                        "productName": "Coffret AC 40A",
                        "quantity": 1,
                    },
                ]
            },
            "wattuneed": {
                "orders": [
                    {
                        "orderReference": "WTN-100",
                        "items": [
                            {
                                "supplierReference": "PV-MOD-500",
                                "sku": "PV500",
                                "manufacturer": "SCTD",
                                "productName": "Panneau photovoltaïque 500W",
                                "quantity": 2,
                                "quantityDelivered": 2,
                            },
                            {
                                "supplierReference": "INV-6K-HYB",
                                "sku": "INV6KH",
                                "manufacturer": "SCTD",
                                "productName": "Onduleur hybride 6kW",
                                "quantity": 1,
                                "quantityDelivered": 1,
                            },
                        ],
                    }
                ]
            },
            "installation": {
                "materialLines": [
                    {"reference": "PV-MOD-500", "sku": "PV500", "model": "Panneau photovoltaïque 500W", "quantity": 2},
                    {"reference": "INV-6K-HYB", "sku": "INV6KH", "model": "Onduleur hybride 6kW", "quantity": 1},
                ]
            },
        },
        "payload": {"origin": "pytest"},
    }
    response = client.patch(f"/api/internal/projects/{project_id}/state", headers=HEADERS, json=payload)
    assert response.status_code == 200


def test_deliverables_integration_reads_only_graph() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client)
        _patch_state(client, project_id)

        response = client.get(
            f"/api/extensions/single-line-v2/projects/{project_id}/deliverables-integration?rebuild=true",
            headers=HEADERS,
        )
        assert response.status_code == 200
        body = response.json()

        assert body["sourceOfTruth"] == "ElectricalGraph"
        assert body["graph"]["nodes"]
        assert body["pdf"]["quoteFromGraph"]
        assert body["crm"]["summary"]["panneaux"] >= 1
        assert "sections" in body["crm"]["summary"]
        assert "checklist" in body["poseur"]
        assert "differences" in body["wattuneed"]
        assert body["consuel"]["mimeType"] == "application/json"


def test_single_source_validation_and_crm_material_tab() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client)
        _patch_state(client, project_id)

        build = client.get(
            f"/api/extensions/single-line-v2/projects/{project_id}/digital-twin?rebuild=true",
            headers=HEADERS,
        )
        assert build.status_code == 200

        validation = client.get(
            f"/api/extensions/single-line-v2/projects/{project_id}/single-source-validation",
            headers=HEADERS,
        )
        assert validation.status_code == 200
        validation_body = validation.json()
        assert validation_body["sourceOfTruth"] == "ElectricalGraph"
        assert isinstance(validation_body["checks"], list)
        assert len(validation_body["checks"]) >= 5

        sheet = client.get(
            f"/api/extensions/crm-v2/projects/{project_id}/client-sheet",
            headers=HEADERS,
        )
        assert sheet.status_code == 200
        sheet_body = sheet.json()
        material = (sheet_body.get("data") or {}).get("material") or {}
        assert material.get("source") == "BillOfMaterial"
        assert "panneaux" in material
        assert "sections" in material
