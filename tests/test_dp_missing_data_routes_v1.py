from __future__ import annotations

from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update",
    "X-SCTD-User-Id": "pytest-dp-missing-routes",
}


def _create_project(client: TestClient, label: str) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={
            "type_client": "PARTICULIER",
            "nom": f"DPMISS-{label}",
            "prenom": "Route",
            "email_principal": f"dp-missing-routes-{label}@test.local",
            "telephone_principal": "0102030405",
        },
    )
    assert response.status_code == 201
    return response.json()["etudes"][0]["projet"]["id"]


def _patch_state(client: TestClient, project_id: str, changes: dict) -> None:
    response = client.patch(
        f"/api/internal/projects/{project_id}/state",
        headers=HEADERS,
        json={
            "sourceModule": "dpMairieV1",
            "eventType": "dp.mairie.inputs.seeded",
            "actor": "pytest-dp-missing-routes",
            "changes": changes,
            "payload": {"scope": "missing-data-routes"},
        },
    )
    assert response.status_code == 200


def _payload(project_id: str, code: str, editor_type: str, values: dict) -> dict:
    return {
        "missingItemCode": code,
        "editorType": editor_type,
        "dpProjectId": project_id,
        "projectId": project_id,
        "clientId": "",
        "quoteId": "",
        "layoutId": "",
        "source": "pytest",
        "actor": "pytest-dp-missing-routes",
        "modifiedAt": "2026-08-01T00:00:00Z",
        "values": values,
    }


def test_dp_missing_data_routes_patch_matrix() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "matrix")
        _patch_state(
            client,
            project_id,
            {
                "crm": {"client": {"name": "Route Test"}},
                "site": {"address": {"line1": "", "postalCode": "", "city": ""}},
                "gps": {"latitude": None, "longitude": None},
                "quotation": {"summary": {}},
            },
        )

        rows = [
            ("declarantAddress", "address_declarant", {"street": "1 Rue Test", "postalCode": "75001", "city": "Paris", "country": "France"}),
            ("siteAddress", "address_site", {"street": "2 Rue Chantier", "postalCode": "75002", "city": "Paris", "country": "France"}),
            ("gps", "gps_map", {"latitude": 48.8566, "longitude": 2.3522}),
            ("parcel", "parcel_selector", {"section": "AB", "number": "123", "surface": 120.0, "geometry": []}),
            ("quote", "quote_selector", {"quoteId": "Q-TEST-01", "quoteVersion": 1}),
            ("layout", "layout_selector", {"layoutId": "LAY-TEST-01", "layoutVersion": 1}),
            ("panelSpecs", "panel_specs", {"panelCount": 12, "panelWidth": 1.134, "panelHeight": 2.278}),
            ("panelDatasheet", "datasheet", {"documentName": "datasheet-panel.pdf"}),
            ("cerfaField", "cerfa_field", {"fieldName": "Nature des travaux", "fieldValue": "Pose de panneaux"}),
            ("study", "study_selector", {"studyVersion": "V1"}),
            ("schema", "schema_selector", {"source": "digitalTwin", "version": "latest"}),
            ("material", "material_selector", {"inverter": "INV-TEST", "battery": "BAT-TEST"}),
        ]

        for missing_code, editor_type, values in rows:
            response = client.patch(
                f"/api/extensions/dp-mairie-v1/projects/{project_id}/missing-data/{missing_code}",
                headers=HEADERS,
                json=_payload(project_id, missing_code, editor_type, values),
            )
            assert response.status_code == 200, response.text
            body = response.json()
            assert body["ok"] is True
            assert body["projectId"] == project_id
            assert body["missingItemCode"] == missing_code
            assert isinstance(body.get("checklist"), dict)


def test_dp_predictive_preparation_route_tracks_dependencies_incrementally() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "predictive")
        _patch_state(
            client,
            project_id,
            {
                "crm": {"client": {"name": "Predictive Test", "address": "1 Rue Test 75001 Paris"}},
                "site": {"address": {"line1": "1 Rue Test", "postalCode": "75001", "city": "Paris"}},
                "gps": {"latitude": 48.8566, "longitude": 2.3522},
                "cadastre": {"selectedParcel": {"section": "AB", "number": "123"}},
                "quotation": {
                    "activeQuoteId": "Q-PRED-1",
                    "activeQuoteVersion": 1,
                    "savedQuotes": [
                        {
                            "quoteId": "Q-PRED-1",
                            "quoteVersion": 1,
                            "status": "validated",
                            "summary": {"panelCount": 12, "powerKwc": 6.0},
                            "items": [{"designation": "Panneau 500W", "quantity": 12, "category": "panel"}],
                        }
                    ],
                },
                "calepinageV41": {"layoutId": "LAY-PRED-1", "version": 1, "summary": {"panelCount": 12}},
            },
        )

        first = client.post(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/prepare?actor=pytest-dp-missing-routes",
            headers=HEADERS,
            json={"reason": "test-initial"},
        )
        assert first.status_code == 200, first.text
        first_body = first.json()
        assert first_body.get("ok") is True
        prep = first_body.get("preparation") or {}
        assert isinstance(prep.get("dependencyTable"), dict)
        assert isinstance(prep.get("items"), list)
        assert "quote_updated" in set(prep.get("changedDependencies") or [])

        _patch_state(
            client,
            project_id,
            {
                "quotation": {
                    "activeQuoteId": "Q-PRED-1",
                    "activeQuoteVersion": 2,
                    "savedQuotes": [
                        {
                            "quoteId": "Q-PRED-1",
                            "quoteVersion": 2,
                            "status": "validated",
                            "summary": {"panelCount": 14, "powerKwc": 7.0},
                            "items": [{"designation": "Panneau 500W", "quantity": 14, "category": "panel"}],
                        }
                    ],
                }
            },
        )

        second = client.post(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/prepare?actor=pytest-dp-missing-routes",
            headers=HEADERS,
            json={"reason": "test-quote-change"},
        )
        assert second.status_code == 200, second.text
        second_body = second.json()
        prep2 = second_body.get("preparation") or {}
        changed = set(prep2.get("changedDependencies") or [])
        recomputed = set(prep2.get("recomputedItems") or [])

        assert "quote_updated" in changed
        assert recomputed.intersection({"products", "panel_dimensions", "technical_docs", "digital_twin", "bom", "schematics", "dp_previews"})


def test_dp_predictive_preparation_route_rejects_get_and_accepts_post() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "prepare-method")
        _patch_state(
            client,
            project_id,
            {
                "crm": {"client": {"name": "Prepare Method Test", "address": "1 Rue Test 75001 Paris"}},
                "site": {"address": {"line1": "1 Rue Test", "postalCode": "75001", "city": "Paris"}},
                "gps": {"latitude": 48.8566, "longitude": 2.3522},
                "cadastre": {"selectedParcel": {"section": "AB", "number": "123"}},
                "quotation": {
                    "activeQuoteId": "Q-PREP-1",
                    "activeQuoteVersion": 1,
                    "savedQuotes": [
                        {
                            "quoteId": "Q-PREP-1",
                            "quoteVersion": 1,
                            "status": "validated",
                            "summary": {"panelCount": 12, "powerKwc": 6.0},
                            "items": [{"designation": "Panneau 500W", "quantity": 12, "category": "panel"}],
                        }
                    ],
                },
                "calepinageV41": {"layoutId": "LAY-PREP-1", "version": 1, "summary": {"panelCount": 12}},
            },
        )

        get_response = client.get(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/prepare?actor=pytest-dp-missing-routes",
            headers=HEADERS,
        )
        assert get_response.status_code == 405, get_response.text

        post_response = client.post(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/prepare?actor=pytest-dp-missing-routes",
            headers=HEADERS,
            json={"reason": "test-method-check", "mode": "silent"},
        )
        assert post_response.status_code == 200, post_response.text
        body = post_response.json()
        assert body.get("ok") is True
        assert body.get("projectId") == project_id
        assert isinstance(body.get("preparation"), dict)
