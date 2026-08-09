from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "pytest-dp-scenarios",
}


def _create_project(client: TestClient, label: str) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={
            "type_client": "PARTICULIER",
            "nom": f"DPSCEN-{label}",
            "prenom": "Test",
            "email_principal": f"dp-scen-{label}@test.local",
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
            "eventType": "dp.mairie.inputs.updated",
            "actor": "pytest-dp-scenarios",
            "changes": changes,
            "payload": {"scenario": "matrix"},
        },
    )
    assert response.status_code == 200


BASE_STATE = {
    "crm": {"client": {"name": "Scenario Test", "address": "1 Rue Test 75001 Paris"}},
    "gps": {"latitude": 48.8566, "longitude": 2.3522, "status": "VALIDE"},
    "site": {"address": {"line1": "1 Rue Test", "postalCode": "75001", "city": "Paris"}},
    "cadastre": {
        "validated": True,
        "selectedParcel": {
            "section": "AB",
            "number": "123",
            "surface": 120.0,
            "geometry": {"polygon": [{"x": 2.3515, "y": 48.8562}, {"x": 2.3527, "y": 48.8562}, {"x": 2.3527, "y": 48.8570}, {"x": 2.3515, "y": 48.8570}]},
        },
    },
    "dpMairieV1": {"geoValidation": {"gpsValidated": True, "cadastralValidated": True}, "visualValidation": {"dp1": True, "dp2": True, "dp4": True}},
    "installation": {"phase": "monophase", "withBattery": False, "photos": [{"fileName": "p1.jpg", "distanceType": "proche"}, {"fileName": "p2.jpg", "distanceType": "lointaine"}]},
    "calepinageV41": {
        "summary": {"panelCount": 12, "areaM2": 30.0, "slopePercent": 25},
        "layoutId": "layout-scen-v1",
        "version": 1,
        "roofs": [{"id": "roof-1", "points": [{"x": 2.3518, "y": 48.8564}, {"x": 2.3524, "y": 48.8564}, {"x": 2.3524, "y": 48.8568}, {"x": 2.3518, "y": 48.8568}]}],
        "panels": [{"center": {"x": 2.3520, "y": 48.8565}, "orientation": "portrait"}],
    },
}


def _collect_all_blockers(payload: dict) -> set[str]:
    blockers = set(payload.get("depositReadiness", {}).get("blockers", []))
    piece_statuses = payload.get("dpPiecesStatus", {})
    if isinstance(piece_statuses, dict):
        for status in piece_statuses.values():
            if isinstance(status, dict):
                blockers.update(status.get("blockers", []) or [])
    return blockers


@pytest.mark.parametrize(
    ("scenario", "quote_summary", "installation_patch", "calepinage_patch", "expected_any_blockers"),
    [
        ("A_6kwc_no_battery_monophase", {"powerKwc": 6.0, "panelCount": 12}, {"withBattery": False, "phase": "monophase"}, {}, None),
        ("B_6kwc_with_battery_monophase", {"powerKwc": 6.0, "panelCount": 12}, {"withBattery": True, "phase": "monophase"}, {}, None),
        ("C_9kwc_no_battery_triphase", {"powerKwc": 9.0, "panelCount": 18}, {"withBattery": False, "phase": "triphase"}, {}, None),
        ("D_9kwc_with_battery_triphase", {"powerKwc": 9.0, "panelCount": 18}, {"withBattery": True, "phase": "triphase"}, {}, None),
        (
            "E_incomplete_project",
            {"powerKwc": 6.0, "panelCount": 12},
            {"withBattery": False, "phase": "monophase"},
            {"summary": {"panelCount": 0}},
            ["DP4_PANEL_COUNT_MISMATCH", "DP_LAYOUT_MISSING"],
        ),
        ("F_multi_roof", {"powerKwc": 6.0, "panelCount": 12}, {"withBattery": False, "phase": "monophase"}, {"roofs": [{"id": "r1", "points": [{"x": 2.3518, "y": 48.8564}, {"x": 2.3520, "y": 48.8564}, {"x": 2.3520, "y": 48.8566}, {"x": 2.3518, "y": 48.8566}]}, {"id": "r2", "points": [{"x": 2.3521, "y": 48.8564}, {"x": 2.3523, "y": 48.8564}, {"x": 2.3523, "y": 48.8566}, {"x": 2.3521, "y": 48.8566}]}]}, None),
        ("G_missing_photos", {"powerKwc": 6.0, "panelCount": 12}, {"photos": []}, {}, None),
        ("H_missing_datasheet", {"powerKwc": 6.0, "panelCount": 12}, {}, {}, ["DP11_DATASHEET_MISSING", "DP11_PRODUCT_MISMATCH"]),
        ("I_quote_modified_after_dp", {"powerKwc": 6.0, "panelCount": 12}, {}, {}, None),
        ("J_layout_modified_after_dp", {"powerKwc": 6.0, "panelCount": 12}, {}, {"version": 2}, None),
    ],
)
def test_dp_mairie_scenarios_matrix(
    scenario: str,
    quote_summary: dict,
    installation_patch: dict,
    calepinage_patch: dict,
    expected_any_blockers: list[str] | None,
) -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, scenario)

        state = dict(BASE_STATE)
        state["quotation"] = {
            "summary": quote_summary,
            "items": [{"designation": "Panneau", "quantity": quote_summary.get("panelCount", 0), "category": "panel"}],
        }
        install = dict(BASE_STATE["installation"])
        install.update(installation_patch)
        state["installation"] = install
        calep = dict(BASE_STATE["calepinageV41"])
        calep.update(calepinage_patch)
        state["calepinageV41"] = calep

        _patch_state(client, project_id, state)

        first = client.post(f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-dp-scenarios", headers=HEADERS)
        assert first.status_code == 200
        payload = first.json()

        blockers = _collect_all_blockers(payload)
        if expected_any_blockers:
            assert any(
                (candidate in blockers) or any(candidate in blocker for blocker in blockers)
                for candidate in expected_any_blockers
            )

        if scenario == "I_quote_modified_after_dp":
            _patch_state(client, project_id, {"quotation": {"summary": {"powerKwc": 7.2, "panelCount": 14}}})
            second = client.post(f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-dp-scenarios", headers=HEADERS)
            assert second.status_code == 200
            assert second.json()["version"] == "V2"

        if scenario == "J_layout_modified_after_dp":
            second = client.post(f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-dp-scenarios", headers=HEADERS)
            assert second.status_code == 200
            assert second.json()["version"] == "V2"
