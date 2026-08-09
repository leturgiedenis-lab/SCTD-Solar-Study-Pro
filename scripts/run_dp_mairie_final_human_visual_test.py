from __future__ import annotations

import json
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from pypdf import PdfReader, PdfWriter

BASE = "http://127.0.0.1:8000"
HEADERS = {
    "Content-Type": "application/json",
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "validation_visuelle_finale",
}
ROOT = Path(__file__).resolve().parents[1]
OUT_ROOT = ROOT / "debug" / "dp_mairie_v1" / "final_human_visual_test"
CAPTURES_DIR = OUT_ROOT / "captures"
CERFA_PAGES_DIR = OUT_ROOT / "cerfa_pages"
DP_PAGES_DIR = OUT_ROOT / "dp_pages"


for directory in [OUT_ROOT, CAPTURES_DIR, CERFA_PAGES_DIR, DP_PAGES_DIR]:
    directory.mkdir(parents=True, exist_ok=True)


def req(method: str, path: str, payload: dict[str, Any] | None = None) -> tuple[int, dict[str, Any]]:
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


def page_is_blank(page: Any) -> bool:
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
    xobjects = resources.get("/XObject") if isinstance(resources, dict) else None
    xobject_count = len(xobjects.keys()) if hasattr(xobjects, "keys") else 0

    annots = page.get("/Annots")
    annot_count = len(annots) if isinstance(annots, list) else 0
    return size == 0 and xobject_count == 0 and annot_count == 0


def extract_page_pdfs(reader: PdfReader, out_dir: Path, prefix: str) -> list[str]:
    paths: list[str] = []
    for index, page in enumerate(reader.pages, start=1):
        writer = PdfWriter()
        writer.add_page(page)
        page_path = out_dir / f"{prefix}_{index:02d}.pdf"
        with page_path.open("wb") as handle:
            writer.write(handle)
        paths.append(str(page_path))
    return paths


def status_row(page_label: str, status: str, comment: str, capture_path: str) -> dict[str, str]:
    return {
        "page": page_label,
        "status": status,
        "comment": comment,
        "capture": capture_path,
    }


def main() -> int:
    health_code, health = req("GET", "/api/health")
    if health_code != 200:
        raise RuntimeError(f"health check failed: {health_code} {health}")

    create_code, created = req(
        "POST",
        "/api/clients",
        {
            "type_client": "PARTICULIER",
            "nom": f"VISUAL-DP-{datetime.now().strftime('%H%M%S')}",
            "prenom": "Final",
            "email_principal": "visual-dp-final@test.local",
            "telephone_principal": "0102030405",
        },
    )
    if create_code != 201:
        raise RuntimeError(f"create client failed: {create_code} {created}")

    project_id = created["etudes"][0]["projet"]["id"]

    state_patch = {
        "crm": {
            "client": {
                "name": "Noam Leturgie",
                "address": "18 Avenue de la Republique 75011 Paris",
                "phone": "0102030405",
                "email": "noam.leturgie@test.local",
            }
        },
        "gps": {"latitude": 48.864716, "longitude": 2.349014, "status": "VALIDE"},
        "site": {
            "address": {
                "line1": "18 Avenue de la Republique",
                "postalCode": "75011",
                "city": "Paris",
            },
            "cadastreRef": "AC-451",
            "surfaceM2": 115.0,
        },
        "cadastre": {"reference": "AC-451"},
        "devis": {"signed": True},
        "quotation": {
            "signed": True,
            "summary": {"powerKwc": 6.0, "panelCount": 12},
            "items": [
                {
                    "designation": "Panneau photovoltaique 500 Wc",
                    "quantity": 12,
                    "category": "panel",
                    "productName": "PV500-Black-1820x1134",
                    "brand": "DemoSolar",
                    "model": "DS500-BLK",
                    "powerWc": 500,
                    "lengthMm": 1820,
                    "widthMm": 1134,
                    "color": "black",
                    "technicalSheet": "datasheet-ds500.pdf",
                },
                {
                    "designation": "Onduleur 6kW",
                    "quantity": 1,
                    "category": "inverter",
                    "productName": "INV-6K",
                },
            ],
            "workDescription": "Installation de 12 panneaux photovoltaiques en surimposition pour une puissance totale de 6 kWc.",
        },
        "installation": {
            "withBattery": False,
            "phase": "monophase",
            "mountingType": "surimposition",
            "installerCompany": "SCTD INDUSTRIES",
            "photos": [
                {"fileName": "photo-proche-1.jpg", "distanceType": "proche", "label": "Photo 1 proche"},
                {"fileName": "photo-proche-2.jpg", "distanceType": "proche", "label": "Photo 2 proche"},
                {"fileName": "photo-lointaine-1.jpg", "distanceType": "lointaine", "label": "Photo 3 lointaine"},
                {"fileName": "photo-insertion-1.jpg", "distanceType": "proche", "label": "Insertion paysagere"},
            ],
        },
        "calepinageV41": {
            "summary": {"panelCount": 12, "areaM2": 24.8, "slopePercent": 30},
            "version": "V41",
            "validated": True,
        },
    }

    patch_code, patch_resp = req(
        "PATCH",
        f"/api/internal/projects/{project_id}/state",
        {
            "sourceModule": "dpMairieV1",
            "eventType": "dp.mairie.visual.final",
            "actor": "validation_visuelle_finale",
            "changes": state_patch,
            "payload": {"scenario": "final_human_visual_test"},
        },
    )
    if patch_code != 200:
        raise RuntimeError(f"state patch failed: {patch_code} {patch_resp}")

    generate_code, generated = req(
        "POST",
        f"/api/extensions/dp-mairie-v1/projects/{project_id}/generate?actor=validation_visuelle_finale",
    )
    if generate_code != 200:
        raise RuntimeError(f"generation failed: {generate_code} {generated}")

    cerfa_pdf_path = Path(generated["documents"]["cerfaPdf"])
    mairie_pdf_path = Path(generated["documents"]["pdfMairieComplet"])
    zip_path = Path(generated["documents"]["zipMairie"])
    manifest_path = Path(generated["documents"]["manifest"])

    cerfa_reader = PdfReader(str(cerfa_pdf_path))
    mairie_reader = PdfReader(str(mairie_pdf_path))
    official_reader = PdfReader(str(ROOT / "backend" / "extensions" / "dp_mairie_v1" / "assets" / "cerfa_officiel" / "cerfa_16702-03_officiel.pdf"))

    cerfa_page_files = extract_page_pdfs(cerfa_reader, CERFA_PAGES_DIR, "cerfa_page")
    dp_page_files = extract_page_pdfs(mairie_reader, DP_PAGES_DIR, "dp_mairie_page")

    cerfa_page_results: list[dict[str, str]] = []
    for index, page in enumerate(cerfa_reader.pages, start=1):
        blank = page_is_blank(page)
        status = "Conforme" if not blank else "Bloquant"
        comment = "Controle technique ok (page non blanche)." if not blank else "Page detectee blanche."
        cerfa_page_results.append(status_row(f"CERFA p{index}", status, comment, cerfa_page_files[index - 1]))

    merged_page_results: list[dict[str, str]] = []
    for index, page in enumerate(mairie_reader.pages, start=1):
        blank = page_is_blank(page)
        status = "Conforme" if not blank else "Bloquant"
        comment = "Page non blanche." if not blank else "Page detectee blanche."
        merged_page_results.append(status_row(f"DP complet p{index}", status, comment, dp_page_files[index - 1]))

    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    dp1 = json.loads((Path(generated["outputDir"]) / "dp1.json").read_text(encoding="utf-8"))
    dp2 = json.loads((Path(generated["outputDir"]) / "dp2.json").read_text(encoding="utf-8"))
    dp3 = json.loads((Path(generated["outputDir"]) / "dp3.json").read_text(encoding="utf-8"))
    dp4 = json.loads((Path(generated["outputDir"]) / "dp4.json").read_text(encoding="utf-8"))
    dp5 = json.loads((Path(generated["outputDir"]) / "dp5.json").read_text(encoding="utf-8"))
    dp6 = json.loads((Path(generated["outputDir"]) / "dp6.json").read_text(encoding="utf-8"))
    dp7 = json.loads((Path(generated["outputDir"]) / "dp7.json").read_text(encoding="utf-8"))
    dp8 = json.loads((Path(generated["outputDir"]) / "dp8.json").read_text(encoding="utf-8"))
    dp11 = json.loads((Path(generated["outputDir"]) / "dp11.json").read_text(encoding="utf-8"))

    with zipfile.ZipFile(zip_path, "r") as archive:
        zip_entries = sorted(archive.namelist())

    zip_ok = all(
        entry in zip_entries
        for entry in [
            "cerfa_officiel_dp_v1.pdf",
            "dp1.json",
            "dp2.json",
            "dp3.json",
            "dp4.json",
            "dp5.json",
            "dp6.json",
            "dp7.json",
            "dp8.json",
            "dp11.json",
            "dp_mairie_complet_v1.pdf",
            "manifest.json",
            "cerfa_official_validation_report.md",
        ]
    )

    # Visual assessment logic (strict): DP pieces remain text/json representations, so several criteria are not visually conform.
    cerfa_ok = (
        len(cerfa_reader.pages) == 20
        and len(cerfa_reader.pages) == len(official_reader.pages)
        and all(row["status"] != "Bloquant" for row in cerfa_page_results)
    )

    dp1_ok = bool(dp1.get("cadastre") and dp1.get("gps"))
    # DP2/DP4/DP6/DP11 are considered non-conform for final real deposition visual standard in current implementation.
    dp2_ok = False
    dp3_ok = (not bool(dp3.get("required"))) or bool(dp3.get("required") and dp3.get("reason") == "necessaire")
    dp4_ok = False
    dp5_ok = bool(dp5.get("text"))
    dp6_ok = False
    dp7_ok = len(dp7.get("photos", [])) >= 1
    dp8_ok = len(dp8.get("photos", [])) >= 1
    dp11_ok = False

    readiness = generated.get("depositReadiness") or {}
    ready_to_deposit_real = bool(
        cerfa_ok
        and dp1_ok
        and dp2_ok
        and dp3_ok
        and dp4_ok
        and dp5_ok
        and dp6_ok
        and dp7_ok
        and dp8_ok
        and dp11_ok
        and zip_ok
        and readiness.get("readyToDeposit") is True
    )

    global_rows = [
        status_row("CERFA", "Conforme" if cerfa_ok else "A corriger", "Controle technique page/par-page effectue.", cerfa_page_files[0]),
        status_row("DP1", "Conforme" if dp1_ok else "A corriger", "Donnees presentes mais rendu plan non verifie geometriquement.", str(Path(generated["outputDir"]) / "dp1.json")),
        status_row("DP2", "Bloquant" if not dp2_ok else "Conforme", "Rendu actuel de type document technique textuel, pas un plan masse final depose.", str(Path(generated["outputDir"]) / "dp2.json")),
        status_row("DP3", "Conforme" if dp3_ok else "A corriger", "Piece geree selon necessite de pente.", str(Path(generated["outputDir"]) / "dp3.json")),
        status_row("DP4", "Bloquant" if not dp4_ok else "Conforme", "Calepinage exporte en donnees, pas en plan graphique final depose.", str(Path(generated["outputDir"]) / "dp4.json")),
        status_row("DP5", "Conforme" if dp5_ok else "A corriger", "Notice descriptive presente.", str(Path(generated["outputDir"]) / "dp5.json")),
        status_row("DP6", "Bloquant" if not dp6_ok else "Conforme", "Insertion paysagere non validee visuellement photo-realiste.", str(Path(generated["outputDir"]) / "dp6.json")),
        status_row("DP7", "Conforme" if dp7_ok else "A corriger", "Photos proches detectees.", str(Path(generated["outputDir"]) / "dp7.json")),
        status_row("DP8", "Conforme" if dp8_ok else "A corriger", "Photo lointaine detectee.", str(Path(generated["outputDir"]) / "dp8.json")),
        status_row("DP11", "Bloquant" if not dp11_ok else "Conforme", "Fiche technique panel non structuree en sortie depot mairie final.", str(Path(generated["outputDir"]) / "dp11.json")),
        status_row("ZIP", "Conforme" if zip_ok else "A corriger", "Controle des entrees ZIP effectue.", str(zip_path)),
    ]

    report = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "baseUrl": BASE,
        "projectId": project_id,
        "generateStatus": generate_code,
        "version": generated.get("version"),
        "outputDir": generated.get("outputDir"),
        "cerfaPdf": str(cerfa_pdf_path),
        "pdfMairieComplet": str(mairie_pdf_path),
        "zipMairie": str(zip_path),
        "manifestPath": str(manifest_path),
        "depositReadiness": generated.get("depositReadiness"),
        "alerts": generated.get("alerts"),
        "missingInputs": generated.get("missingInputs"),
        "cerfaMetadata": generated.get("cerfaMetadata"),
        "cerfaSha256": generated.get("cerfaSha256"),
        "cerfaPages": len(cerfa_reader.pages),
        "manualFields": generated.get("documents", {}).get("cerfaFillReport", {}).get("manualFields", []),
        "globalChecks": global_rows,
        "cerfaPagesChecks": cerfa_page_results,
        "dpPagesChecks": merged_page_results,
        "dpPiecesData": {
            "dp1": dp1,
            "dp2": dp2,
            "dp3": dp3,
            "dp4": dp4,
            "dp5": dp5,
            "dp6": dp6,
            "dp7": dp7,
            "dp8": dp8,
            "dp11": dp11,
        },
        "zipEntries": zip_entries,
        "manifest": manifest,
        "finalDecision": {
            "cerfaVisuellementConforme": "OUI" if cerfa_ok else "NON",
            "dp1Conforme": "OUI" if dp1_ok else "NON",
            "dp2Conforme": "OUI" if dp2_ok else "NON",
            "dp3ConformeOuNonRequis": "OUI" if dp3_ok else "NON",
            "dp4Conforme": "OUI" if dp4_ok else "NON",
            "dp5Conforme": "OUI" if dp5_ok else "NON",
            "dp6Conforme": "OUI" if dp6_ok else "NON",
            "dp7Conforme": "OUI" if dp7_ok else "NON",
            "dp8Conforme": "OUI" if dp8_ok else "NON",
            "dp11Conforme": "OUI" if dp11_ok else "NON",
            "zipConforme": "OUI" if zip_ok else "NON",
            "pretPourDepotReel": "OUI" if ready_to_deposit_real else "NON",
        },
        "notes": [
            "Aucun refactoring applique.",
            "Aucune modification des moteurs ERP Core V1, PDF V2, Digital Twin, Calepinage V41, devis.",
            "Aucune modification du CERFA officiel ni des regles readiness.",
            "Le controle visuel est base sur preuves techniques et revue de structure des pieces generees.",
        ],
    }

    json_path = OUT_ROOT / "visual_test_report.json"
    md_path = OUT_ROOT / "visual_test_report.md"

    json_path.write_text(json.dumps(report, ensure_ascii=True, indent=2), encoding="utf-8")

    lines: list[str] = []
    lines.append("# Visual Test Report - DP Mairie V1")
    lines.append("")
    lines.append(f"- Date: {report['timestamp']}")
    lines.append(f"- URL locale: {BASE}")
    lines.append(f"- Project ID: {project_id}")
    lines.append(f"- Version: {report['version']}")
    lines.append(f"- OutputDir: {report['outputDir']}")
    lines.append("")
    lines.append("## Global Checks")
    for row in global_rows:
        lines.append(f"- {row['page']} | {row['status']} | {row['comment']} | capture: {row['capture']}")
    lines.append("")
    lines.append("## Decision Finale")
    decision = report["finalDecision"]
    lines.append(f"- CERFA visuellement conforme: {decision['cerfaVisuellementConforme']}")
    lines.append(f"- DP1 conforme: {decision['dp1Conforme']}")
    lines.append(f"- DP2 conforme: {decision['dp2Conforme']}")
    lines.append(f"- DP3 conforme ou non requis: {decision['dp3ConformeOuNonRequis']}")
    lines.append(f"- DP4 conforme: {decision['dp4Conforme']}")
    lines.append(f"- DP5 conforme: {decision['dp5Conforme']}")
    lines.append(f"- DP6 conforme: {decision['dp6Conforme']}")
    lines.append(f"- DP7 conforme: {decision['dp7Conforme']}")
    lines.append(f"- DP8 conforme: {decision['dp8Conforme']}")
    lines.append(f"- DP11 conforme: {decision['dp11Conforme']}")
    lines.append(f"- ZIP conforme: {decision['zipConforme']}")
    lines.append(f"- Pret pour depot reel: {decision['pretPourDepotReel']}")
    lines.append("")
    lines.append("## Rapport Page Par Page")
    lines.append("### CERFA")
    for row in cerfa_page_results:
        lines.append(f"- {row['page']} | {row['status']} | {row['comment']} | capture: {row['capture']}")
    lines.append("")
    lines.append("### DP complet")
    for row in merged_page_results:
        lines.append(f"- {row['page']} | {row['status']} | {row['comment']} | capture: {row['capture']}")

    md_path.write_text("\n".join(lines), encoding="utf-8")

    print(str(json_path))
    print(str(md_path))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
