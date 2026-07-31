from __future__ import annotations

import json
from pathlib import Path

from pypdf import PdfReader

import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.extensions.dp_mairie_v1 import service_v1


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "pytest-user",
}


def _create_project(client: TestClient, label: str) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={
            "type_client": "PARTICULIER",
            "nom": f"DP-{label}",
            "prenom": "Mairie",
            "email_principal": f"dp-{label}@test.local",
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
            "actor": "pytest-user",
            "changes": changes,
            "payload": {"scenario": "test"},
        },
    )
    assert response.status_code == 200


def _seed_minimal_dp_state(client: TestClient, project_id: str, *, signed: bool = False) -> None:
    _patch_state(
        client,
        project_id,
        {
            "crm": {
                "client": {
                    "name": "Client DP Test",
                    "address": "1 Rue Exemple 75001 Paris",
                    "phone": "0102030405",
                    "email": "client.dp@test.local",
                }
            },
            "gps": {"latitude": 48.8566, "longitude": 2.3522, "status": "VALIDE"},
            "site": {
                "address": {
                    "line1": "1 Rue Exemple",
                    "postalCode": "75001",
                    "city": "Paris",
                },
                "cadastreRef": "AB-123",
                "surfaceM2": 120.0,
            },
            "devis": {"signed": signed},
            "quotation": {
                "summary": {
                    "powerKwc": 6.0,
                    "panelCount": 14,
                },
                "items": [
                    {
                        "designation": "Panneau photovoltaïque 500W",
                        "quantity": 14,
                        "category": "panel",
                    },
                    {
                        "designation": "Onduleur",
                        "quantity": 1,
                        "category": "inverter",
                    },
                ],
                "workDescription": "Pose panneaux et raccordement.",
            },
            "installation": {
                "withBattery": False,
                "phase": "monophase",
                "mountingType": "surimposition",
                "installerCompany": "SCTD INDUSTRIES",
                "photos": [
                    {"fileName": "photo-proche-1.jpg", "distanceType": "proche"},
                    {"fileName": "photo-lointaine-1.jpg", "distanceType": "lointaine"},
                ],
            },
            "calepinageV41": {
                "summary": {"panelCount": 14, "areaM2": 42.5, "slopePercent": 25},
                "version": "V41",
            },
        },
    )


@pytest.mark.parametrize(
    ("power_kwc", "with_battery", "phase"),
    [
        (6.0, False, "monophase"),
        (6.0, True, "monophase"),
        (6.0, False, "triphase"),
        (9.0, True, "triphase"),
        (9.0, False, "monophase"),
        (9.0, True, "monophase"),
    ],
)
def test_dp_mairie_v1_generate_complete_bundle(power_kwc: float, with_battery: bool, phase: str) -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, f"{power_kwc}-{phase}-{int(with_battery)}")

        _patch_state(
            client,
            project_id,
            {
                "crm": {
                    "client": {
                        "name": "Client DP Test",
                        "address": "1 Rue Exemple 75001 Paris",
                        "phone": "0102030405",
                        "email": "client.dp@test.local",
                    }
                },
                "gps": {"latitude": 48.8566, "longitude": 2.3522, "status": "VALIDE"},
                "site": {
                    "address": {
                        "line1": "1 Rue Exemple",
                        "postalCode": "75001",
                        "city": "Paris",
                    },
                    "cadastreRef": "AB-123",
                    "surfaceM2": 120.0,
                },
                "quotation": {
                    "summary": {
                        "powerKwc": power_kwc,
                        "panelCount": 14 if power_kwc <= 6.0 else 20,
                    },
                    "items": [
                        {
                            "designation": "Panneau photovoltaïque 500W",
                            "quantity": 14 if power_kwc <= 6.0 else 20,
                            "category": "panel",
                        },
                        {
                            "designation": "Batterie Li-Ion" if with_battery else "Onduleur",
                            "quantity": 1,
                            "category": "battery" if with_battery else "inverter",
                        },
                    ],
                    "workDescription": "Pose panneaux et raccordement.",
                },
                "installation": {
                    "withBattery": with_battery,
                    "phase": phase,
                    "mountingType": "surimposition",
                    "installerCompany": "SCTD INDUSTRIES",
                    "photos": [
                        {"fileName": "photo-proche-1.jpg", "distanceType": "proche"},
                        {"fileName": "photo-lointaine-1.jpg", "distanceType": "lointaine"},
                    ],
                },
                "calepinageV41": {
                    "summary": {"panelCount": 14 if power_kwc <= 6.0 else 20, "areaM2": 42.5, "slopePercent": 25},
                    "version": "V41",
                },
            },
        )

        response = client.post(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-user",
            headers=HEADERS,
        )
        assert response.status_code == 200
        payload = response.json()

        assert payload["ok"] is True
        assert payload["summary"]["cerfaGenerated"] is True
        assert payload["summary"]["pdfMairieComplet"] is True
        assert payload["summary"]["zipMairie"] is True
        assert payload["summary"]["cerfaSeul"] is True
        assert payload["summary"]["dpPieces"] == ["DP1", "DP2", "DP3", "DP4", "DP5", "DP6", "DP7", "DP8", "DP11"]

        docs = payload["documents"]
        assert Path(docs["cerfaJson"]).exists()
        assert Path(docs["cerfaPdf"]).exists()
        assert Path(docs["pdfMairieComplet"]).exists()
        assert Path(docs["zipMairie"]).exists()

        assert len(str(docs["cerfaPdfBase64"])) > 50
        assert len(str(docs["pdfMairieCompletBase64"])) > 50
        assert len(str(docs["zipMairieBase64"])) > 50


def test_dp_mairie_v1_versioning_v1_v2() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "versioning")

        _patch_state(
            client,
            project_id,
            {
                "crm": {"client": {"name": "Client Version"}},
                "gps": {"latitude": 48.85, "longitude": 2.35, "status": "VALIDE"},
                "quotation": {"summary": {"powerKwc": 6.0, "panelCount": 12}},
                "installation": {"phase": "monophase", "withBattery": False},
                "calepinageV41": {"summary": {"areaM2": 30.0, "panelCount": 12}},
            },
        )

        first = client.post(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-user",
            headers=HEADERS,
        )
        assert first.status_code == 200
        assert first.json()["version"] == "V1"

        second = client.post(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-user",
            headers=HEADERS,
        )
        assert second.status_code == 200
        assert second.json()["version"] == "V2"


def test_dp_mairie_v1_official_cerfa_hash_and_metadata() -> None:
    assert service_v1.CERFA_OFFICIAL_PATH.exists()
    assert service_v1.CERFA_METADATA_PATH.exists()

    metadata = json.loads(service_v1.CERFA_METADATA_PATH.read_text(encoding="utf-8"))
    digest = service_v1._sha256_file(service_v1.CERFA_OFFICIAL_PATH)

    assert metadata["cerfaNumber"] == "16702"
    assert metadata["revision"] == "03"
    assert metadata["sha256"] == digest


def test_dp_mairie_v1_acroform_fill_and_report_created() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "cerfa-report")
        _seed_minimal_dp_state(client, project_id, signed=False)

        response = client.post(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-user",
            headers=HEADERS,
        )
        assert response.status_code == 200
        payload = response.json()

        assert payload["summary"]["cerfaOfficial"] is True
        assert payload["summary"]["conformity"] == "conforme production"
        assert payload["documents"]["cerfaFillReport"]["method"] == "AcroForm"
        assert payload["documents"]["cerfaFillReport"]["acroformDetected"] is True
        assert payload["documents"]["cerfaFillReport"]["acroformFieldCount"] > 0

        manifest = json.loads(Path(payload["documents"]["manifest"]).read_text(encoding="utf-8"))
        assert manifest["depositReadiness"]["status"] == "BLOCKED"
        assert "CERFA_SIGNATURE_REQUIRED_NOT_VALIDATED" in manifest["depositReadiness"]["blockers"]

        report_path = Path(payload["documents"]["cerfaOfficialValidationReport"])
        assert report_path.exists()
        report_text = report_path.read_text(encoding="utf-8")
        assert "CERFA Official Validation Report" in report_text
        assert "fillMethod: AcroForm" in report_text


def test_dp_mairie_v1_ready_to_deposit_when_signed() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "cerfa-ready")
        _seed_minimal_dp_state(client, project_id, signed=True)

        response = client.post(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-user",
            headers=HEADERS,
        )
        assert response.status_code == 200
        payload = response.json()
        manifest = json.loads(Path(payload["documents"]["manifest"]).read_text(encoding="utf-8"))

        assert manifest["depositReadiness"]["readyToDeposit"] is True
        assert manifest["depositReadiness"]["blockers"] == []


def test_dp_mairie_v1_missing_official_template_is_blocking(monkeypatch: pytest.MonkeyPatch) -> None:
    missing_path = service_v1.CERFA_OFFICIAL_DIR / "missing-official.pdf"
    monkeypatch.setattr(service_v1, "CERFA_OFFICIAL_PATH", missing_path)

    with TestClient(app) as client:
        project_id = _create_project(client, "cerfa-missing")
        _seed_minimal_dp_state(client, project_id, signed=True)

        response = client.post(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-user",
            headers=HEADERS,
        )
        assert response.status_code == 400
        assert response.json()["detail"] == service_v1.BLOCKING_STATUS_MISSING


def test_dp_mairie_v1_merged_pdf_includes_official_pages() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client, "cerfa-merge")
        _seed_minimal_dp_state(client, project_id, signed=True)

        response = client.post(
            f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=pytest-user",
            headers=HEADERS,
        )
        assert response.status_code == 200
        payload = response.json()

        cerfa_reader = PdfReader(payload["documents"]["cerfaPdf"])
        merged_reader = PdfReader(payload["documents"]["pdfMairieComplet"])
        official_reader = PdfReader(str(service_v1.CERFA_OFFICIAL_PATH))

        assert len(cerfa_reader.pages) == len(official_reader.pages)
        assert len(merged_reader.pages) > len(cerfa_reader.pages)
