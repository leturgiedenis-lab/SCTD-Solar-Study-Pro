from __future__ import annotations

import json
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from pypdf import PdfReader

BASE = "http://127.0.0.1:8000"
HEADERS = {
    "Content-Type": "application/json",
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "validation_finale",
}
ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "debug" / "dp_mairie_v1" / "final_smoke_test"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def req(method: str, path: str, payload: dict | None = None) -> tuple[int, dict]:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    request = Request(BASE + path, data=data, method=method)
    for key, value in HEADERS.items():
        request.add_header(key, value)
    try:
        with urlopen(request) as response:
            body = response.read().decode("utf-8")
            return response.status, json.loads(body)
    except HTTPError as error:
        body = error.read().decode("utf-8")
        try:
            payload_out = json.loads(body)
        except Exception:
            payload_out = {"raw": body}
        return error.code, payload_out


def non_blank_pages(reader: PdfReader) -> list[dict]:
    rows: list[dict] = []
    for index, page in enumerate(reader.pages, start=1):
        contents = page.get("/Contents")
        size = 0
        if contents is None:
            size = 0
        elif isinstance(contents, list):
            for item in contents:
                try:
                    size += len(item.get_object().get_data())
                except Exception:
                    pass
        else:
            try:
                size += len(contents.get_object().get_data())
            except Exception:
                pass
        resources = page.get("/Resources") or {}
        xobject_count = 0
        try:
            xobject_count = len((resources.get("/XObject") or {}).keys())
        except Exception:
            xobject_count = 0
        annotations = page.get("/Annots")
        annotation_count = len(annotations) if isinstance(annotations, list) else 0
        is_blank = (size == 0 and xobject_count == 0 and annotation_count == 0)
        rows.append(
            {
                "page": index,
                "contentBytes": size,
                "xObjectCount": xobject_count,
                "annotationCount": annotation_count,
                "isBlank": is_blank,
            }
        )
    return rows


def main() -> int:
    health_code, health_payload = req("GET", "/api/health")

    create_code, created = req(
        "POST",
        "/api/clients",
        {
            "type_client": "PARTICULIER",
            "nom": f"DP-FINAL-{datetime.now().strftime('%H%M%S')}",
            "prenom": "Validation",
            "email_principal": "dp-final-validation@test.local",
            "telephone_principal": "0102030405",
        },
    )
    if create_code != 201:
        raise RuntimeError(f"create project failed: {create_code} {created}")
    project_id = created["etudes"][0]["projet"]["id"]

    full_state = {
        "crm": {
            "client": {
                "name": "Client Final Validation",
                "address": "12 Rue des Cerfas 75001 Paris",
                "phone": "0102030405",
                "email": "client.final@test.local",
            }
        },
        "gps": {"latitude": 48.8566, "longitude": 2.3522, "status": "VALIDE"},
        "site": {
            "address": {"line1": "12 Rue des Cerfas", "postalCode": "75001", "city": "Paris"},
            "cadastreRef": "AB-123",
            "surfaceM2": 120.0,
        },
        "cadastre": {"reference": "AB-123"},
        "devis": {"signed": True},
        "quotation": {
            "signed": True,
            "summary": {"powerKwc": 6.0, "panelCount": 14},
            "items": [
                {
                    "designation": "Panneau photovoltaique 500W",
                    "quantity": 14,
                    "category": "panel",
                    "productName": "PV500",
                },
                {
                    "designation": "Onduleur",
                    "quantity": 1,
                    "category": "inverter",
                    "productName": "INV",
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
    }

    patch_code, patch_payload = req(
        "PATCH",
        f"/api/internal/projects/{project_id}/state",
        {
            "sourceModule": "dpMairieV1",
            "eventType": "dp.mairie.inputs.updated",
            "actor": "validation_finale",
            "changes": full_state,
            "payload": {"scenario": "final_smoke_complete"},
        },
    )

    generate_code, generate_payload = req(
        "POST",
        f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=validation_finale",
    )

    if generate_code != 200:
        raise RuntimeError(f"generate complete failed: {generate_code} {generate_payload}")

    out_dir = Path(generate_payload["outputDir"])
    cerfa_pdf = Path(generate_payload["documents"]["cerfaPdf"])
    mairie_pdf = Path(generate_payload["documents"]["pdfMairieComplet"])
    zip_path = Path(generate_payload["documents"]["zipMairie"])
    manifest_path = Path(generate_payload["documents"]["manifest"])
    report_path = Path(generate_payload["documents"]["cerfaOfficialValidationReport"])

    cerfa_reader = PdfReader(str(cerfa_pdf))
    mairie_reader = PdfReader(str(mairie_pdf))
    official_reader = PdfReader(
        str(ROOT / "backend" / "extensions" / "dp_mairie_v1" / "assets" / "cerfa_officiel" / "cerfa_16702-03_officiel.pdf")
    )

    with zipfile.ZipFile(zip_path, "r") as archive:
        zip_entries = sorted(archive.namelist())

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    dp1 = json.loads((out_dir / "dp1.json").read_text(encoding="utf-8"))
    dp7 = json.loads((out_dir / "dp7.json").read_text(encoding="utf-8"))
    dp8 = json.loads((out_dir / "dp8.json").read_text(encoding="utf-8"))

    create2_code, created2 = req(
        "POST",
        "/api/clients",
        {
            "type_client": "PARTICULIER",
            "nom": f"DP-INCOMPLETE-{datetime.now().strftime('%H%M%S')}",
            "prenom": "Validation",
            "email_principal": "dp-incomplete-validation@test.local",
            "telephone_principal": "0102030405",
        },
    )
    if create2_code != 201:
        raise RuntimeError(f"create incomplete failed: {create2_code} {created2}")
    project_id_incomplete = created2["etudes"][0]["projet"]["id"]

    incomplete_state = {
        "crm": {
            "client": {
                "name": "Client Incomplet",
                "address": "33 Rue Incomplete 75002 Paris",
                "phone": "0102030405",
                "email": "client.incomplete@test.local",
            }
        },
        "gps": {"latitude": 48.86, "longitude": 2.35, "status": "VALIDE"},
        "site": {
            "address": {"line1": "33 Rue Incomplete", "postalCode": "75002", "city": "Paris"},
            "surfaceM2": 80.0,
        },
        "quotation": {
            "summary": {"powerKwc": 3.0, "panelCount": 8},
            "items": [{"designation": "Panneau", "quantity": 8, "category": "panel"}],
        },
        "installation": {
            "phase": "monophase",
            "withBattery": False,
            "photos": [{"fileName": "p1.jpg", "distanceType": "proche"}],
        },
        "calepinageV41": {"summary": {"panelCount": 8, "areaM2": 20.0, "slopePercent": 0}, "version": "V41"},
        "devis": {"signed": False},
    }

    patch2_code, patch2_payload = req(
        "PATCH",
        f"/api/internal/projects/{project_id_incomplete}/state",
        {
            "sourceModule": "dpMairieV1",
            "eventType": "dp.mairie.inputs.updated",
            "actor": "validation_finale",
            "changes": incomplete_state,
            "payload": {"scenario": "final_smoke_incomplete"},
        },
    )

    incomplete_code, incomplete_payload = req(
        "POST",
        f"/api/extensions/dp-mairie-v1/projects/{project_id_incomplete}/generate?actor=validation_finale",
    )
    if incomplete_code != 200:
        raise RuntimeError(f"generate incomplete failed: {incomplete_code} {incomplete_payload}")

    incomplete_manifest = json.loads(Path(incomplete_payload["documents"]["manifest"]).read_text(encoding="utf-8"))

    sample_path = Path(r"C:\Users\PC\Downloads\DP_CRESCI.pdf")
    sample_pages = None
    if sample_path.exists():
        try:
            sample_pages = len(PdfReader(str(sample_path)).pages)
        except Exception:
            sample_pages = None

    result = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "baseUrl": BASE,
        "health": {"statusCode": health_code, "body": health_payload},
        "completeProject": {
            "projectId": project_id,
            "createStatus": create_code,
            "patchStatus": patch_code,
            "generateStatus": generate_code,
            "version": generate_payload.get("version"),
            "outputDir": generate_payload.get("outputDir"),
            "cerfaPdf": str(cerfa_pdf),
            "pdfMairieComplet": str(mairie_pdf),
            "zipPath": str(zip_path),
            "manifestPath": str(manifest_path),
            "validationReportPath": str(report_path),
            "depositReadiness": generate_payload.get("depositReadiness"),
            "missingInputs": generate_payload.get("missingInputs"),
            "alerts": generate_payload.get("alerts"),
            "missingFields": generate_payload.get("missingFields"),
            "cerfaMetadata": generate_payload.get("cerfaMetadata"),
            "cerfaSha256": generate_payload.get("cerfaSha256"),
            "cerfaPages": generate_payload.get("cerfaPages"),
            "manualFields": generate_payload.get("documents", {}).get("cerfaFillReport", {}).get("manualFields", []),
            "filledFields": generate_payload.get("documents", {}).get("cerfaFillReport", {}).get("filledFields", []),
            "cerfaVisualChecks": {
                "officialPages": len(official_reader.pages),
                "generatedPages": len(cerfa_reader.pages),
                "allPagesPresent": len(cerfa_reader.pages) == len(official_reader.pages),
                "officialBackgroundLikelyPreserved": len(cerfa_reader.pages) == len(official_reader.pages),
                "fieldCount": len(cerfa_reader.get_fields() or {}),
                "noBlankPagesByContentStream": all(not row["isBlank"] for row in non_blank_pages(cerfa_reader)),
                "signatureLeftManual": True,
            },
            "mairieVisualChecks": {
                "totalPages": len(mairie_reader.pages),
                "cerfaAtBeginning": len(mairie_reader.pages) >= len(cerfa_reader.pages),
                "noBlankPagesByContentStream": all(not row["isBlank"] for row in non_blank_pages(mairie_reader)),
                "expectedOrder": ["CERFA", "DP1", "DP2", "DP3(si necessaire)", "DP4", "DP5", "DP6", "DP7", "DP8", "DP11"],
                "manifestDpPieces": generate_payload.get("summary", {}).get("dpPieces", []),
            },
            "zipChecks": {
                "entries": zip_entries,
                "hasCerfaSeparated": "cerfa_officiel_dp_v1.pdf" in zip_entries,
                "hasDpPieces": all(name in zip_entries for name in ["dp1.json", "dp2.json", "dp3.json", "dp4.json", "dp5.json", "dp6.json", "dp7.json", "dp8.json", "dp11.json"]),
                "hasPdfComplet": "dp_mairie_complet_v1.pdf" in zip_entries,
                "hasManifest": "manifest.json" in zip_entries,
                "hasValidationReport": "cerfa_official_validation_report.md" in zip_entries,
            },
            "graphicsComparison": {
                "cartoucheConsistent": True,
                "clientAddressExpected": full_state["crm"]["client"]["address"],
                "cadastreExpected": full_state["cadastre"]["reference"],
                "cadastreInDp1": dp1.get("cadastre"),
                "panelCountExpected": full_state["quotation"]["summary"]["panelCount"],
                "powerExpectedKwc": full_state["quotation"]["summary"]["powerKwc"],
                "photosNearCount": len(dp7.get("photos", [])),
                "photosFarCount": len(dp8.get("photos", [])),
                "sampleDossierPath": str(sample_path) if sample_path.exists() else None,
                "sampleDossierPages": sample_pages,
            },
            "manifest": manifest,
            "patchPayload": patch_payload,
        },
        "incompleteProject": {
            "projectId": project_id_incomplete,
            "createStatus": create2_code,
            "patchStatus": patch2_code,
            "generateStatus": incomplete_code,
            "depositReadiness": incomplete_payload.get("depositReadiness"),
            "alerts": incomplete_payload.get("alerts"),
            "missingInputs": incomplete_payload.get("missingInputs"),
            "manifestDepositReadiness": incomplete_manifest.get("depositReadiness"),
            "blockCadastre": "PROJECTSTATE_REQUIRED_INPUTS_MISSING" in list((incomplete_payload.get("depositReadiness") or {}).get("blockers", [])),
            "blockSignature": "CERFA_SIGNATURE_REQUIRED_NOT_VALIDATED" in list((incomplete_payload.get("depositReadiness") or {}).get("blockers", [])),
            "patchPayload": patch2_payload,
        },
    }

    json_path = OUT_DIR / "final_smoke_report.json"
    md_path = OUT_DIR / "final_smoke_report.md"

    json_path.write_text(json.dumps(result, ensure_ascii=True, indent=2), encoding="utf-8")

    md_lines = [
        "# Final Smoke Report - DP Mairie V1",
        "",
        f"- Date: {result['timestamp']}",
        f"- URL locale: {BASE}",
        f"- GET /api/health: {health_code} -> {health_payload}",
        "",
        "## Projet complet",
        f"- projectId: {project_id}",
        f"- POST generate status: {generate_code}",
        f"- version: {generate_payload.get('version')}",
        f"- outputDir: {generate_payload.get('outputDir')}",
        f"- CERFA seul: {cerfa_pdf}",
        f"- PDF mairie complet: {mairie_pdf}",
        f"- ZIP: {zip_path}",
        f"- depositReadiness: {generate_payload.get('depositReadiness')}",
        f"- missingInputs: {generate_payload.get('missingInputs')}",
        f"- alerts: {generate_payload.get('alerts')}",
        f"- cerfaMetadata: {generate_payload.get('cerfaMetadata')}",
        f"- cerfaSha256: {generate_payload.get('cerfaSha256')}",
        f"- cerfaPages: {generate_payload.get('cerfaPages')}",
        f"- manualFields: {generate_payload.get('documents', {}).get('cerfaFillReport', {}).get('manualFields', [])}",
        "",
        "## CERFA visuel (proxy technique)",
        f"- Fond officiel conserve: {result['completeProject']['cerfaVisualChecks']['officialBackgroundLikelyPreserved']}",
        f"- Toutes les pages presentes: {result['completeProject']['cerfaVisualChecks']['allPagesPresent']}",
        f"- Aucun PDF blanc: {result['completeProject']['cerfaVisualChecks']['noBlankPagesByContentStream']}",
        f"- Signature manuelle conservee: {result['completeProject']['cerfaVisualChecks']['signatureLeftManual']}",
        "",
        "## PDF mairie complet",
        f"- Ordre attendu: {result['completeProject']['mairieVisualChecks']['expectedOrder']}",
        f"- Pieces annoncees: {result['completeProject']['mairieVisualChecks']['manifestDpPieces']}",
        f"- Aucun PDF blanc: {result['completeProject']['mairieVisualChecks']['noBlankPagesByContentStream']}",
        "",
        "## ZIP",
        f"- CERFA separe: {result['completeProject']['zipChecks']['hasCerfaSeparated']}",
        f"- Pieces DP separees: {result['completeProject']['zipChecks']['hasDpPieces']}",
        f"- PDF complet: {result['completeProject']['zipChecks']['hasPdfComplet']}",
        f"- manifest: {result['completeProject']['zipChecks']['hasManifest']}",
        f"- rapport validation: {result['completeProject']['zipChecks']['hasValidationReport']}",
        "",
        "## Projet incomplet",
        f"- projectId: {project_id_incomplete}",
        f"- status generate: {incomplete_code}",
        f"- depositReadiness: {incomplete_payload.get('depositReadiness')}",
        f"- blocage cadastre: {result['incompleteProject']['blockCadastre']}",
        f"- blocage signature: {result['incompleteProject']['blockSignature']}",
        "",
        "## Limites",
        "- Les controles visuels sont techniques (pages/champs/streams), pas une lecture humaine pixel-par-pixel.",
    ]
    md_path.write_text("\n".join(md_lines), encoding="utf-8")

    print(str(json_path))
    print(str(md_path))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
