from __future__ import annotations

import base64
import hashlib
import io
import json
import zipfile
from copy import deepcopy
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from pypdf import PdfReader, PdfWriter
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from backend.models import Projet
from backend.orchestrator.project_orchestrator_v1 import get_project_state_v1


PROJECT_ROOT = Path(__file__).resolve().parents[3]
DP_ROOT = PROJECT_ROOT / "database" / "dp_mairie_v1"
CERFA_TEMPLATE_PATH = Path(__file__).resolve().parent / "assets" / "cerfa_dp_officiel_v1.template.json"
CERFA_OFFICIAL_DIR = Path(__file__).resolve().parent / "assets" / "cerfa_officiel"
CERFA_OFFICIAL_PATH = CERFA_OFFICIAL_DIR / "cerfa_16702-03_officiel.pdf"
CERFA_METADATA_PATH = CERFA_OFFICIAL_DIR / "cerfa_16702-03_metadata.json"
DEBUG_REPORT_DIR = PROJECT_ROOT / "debug" / "dp_mairie_v1"
DEBUG_REPORT_PATH = DEBUG_REPORT_DIR / "cerfa_official_validation_report.md"
BLOCKING_STATUS_MISSING = "CERFA_OFFICIAL_TEMPLATE_MISSING"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _json_dump(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=True, indent=2), encoding="utf-8")


def _sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        while True:
            chunk = handle.read(65536)
            if not chunk:
                break
            digest.update(chunk)
    return digest.hexdigest().upper()


def _safe_slug(value: str) -> str:
    text = "".join(ch for ch in str(value or "") if ch.isalnum() or ch in {"-", "_"})
    return text or "project"


def _new_version_dir(project_reference: str) -> tuple[Path, int]:
    project_dir = DP_ROOT / _safe_slug(project_reference)
    project_dir.mkdir(parents=True, exist_ok=True)
    versions = [
        int(child.name[1:])
        for child in project_dir.iterdir()
        if child.is_dir() and child.name.startswith("V") and child.name[1:].isdigit()
    ]
    next_version = (max(versions) if versions else 0) + 1
    target = project_dir / f"V{next_version}"
    target.mkdir(parents=True, exist_ok=True)
    return target, next_version


def _get_nested(payload: dict[str, Any], *path: str) -> Any:
    current: Any = payload
    for key in path:
        if not isinstance(current, dict):
            return None
        current = current.get(key)
    return current


def _pick_first_non_empty(*values: Any) -> Any:
    for value in values:
        if value is None:
            continue
        if isinstance(value, str) and not value.strip():
            continue
        return value
    return None


def _as_float(value: Any) -> float | None:
    try:
        result = float(value)
    except Exception:
        return None
    if result != result:
        return None
    return result


def _as_int(value: Any) -> int | None:
    number = _as_float(value)
    if number is None:
        return None
    return int(round(number))


def _normalize_text(value: Any) -> str:
    return str(value or "").strip()


def _latest_digital_twin_snapshot(state: dict[str, Any]) -> dict[str, Any]:
    twin = state.get("digitalTwinElectricalV1") if isinstance(state.get("digitalTwinElectricalV1"), dict) else {}
    active_version = int(twin.get("activeVersion") or 0)
    versions = list(twin.get("versions") or [])
    for row in reversed(versions):
        if int(row.get("version") or 0) == active_version:
            snapshot = row.get("snapshot")
            if isinstance(snapshot, dict):
                return snapshot
    if versions:
        snapshot = versions[-1].get("snapshot")
        if isinstance(snapshot, dict):
            return snapshot
    return {}


def _extract_panel_count(state: dict[str, Any], snapshot: dict[str, Any]) -> int | None:
    candidates = [
        _get_nested(state, "quotation", "summary", "panelCount"),
        _get_nested(state, "quotation", "panelCount"),
        _get_nested(state, "layoutV41", "summary", "panelCount"),
        _get_nested(state, "calepinageV41", "summary", "panelCount"),
        _get_nested(snapshot, "summary", "panelCount"),
    ]
    for candidate in candidates:
        parsed = _as_int(candidate)
        if parsed is not None:
            return parsed

    quote_items = list(_get_nested(state, "quotation", "items") or _get_nested(state, "quotation", "lines") or [])
    total = 0
    found = False
    for item in quote_items:
        if not isinstance(item, dict):
            continue
        hay = f"{item.get('designation') or ''} {item.get('productName') or ''} {item.get('category') or ''}".lower()
        if "panne" not in hay and "panel" not in hay and "module" not in hay:
            continue
        qty = _as_int(item.get("quantity"))
        if qty is None:
            continue
        total += qty
        found = True
    return total if found else None


def _extract_power_kwc(state: dict[str, Any], snapshot: dict[str, Any]) -> float | None:
    candidates = [
        _get_nested(state, "quotation", "summary", "powerKwc"),
        _get_nested(state, "quotation", "powerKwc"),
        _get_nested(state, "production", "powerKwc"),
        _get_nested(state, "digitalTwin", "powerKwc"),
        _get_nested(snapshot, "summary", "powerKwc"),
    ]
    for candidate in candidates:
        parsed = _as_float(candidate)
        if parsed is not None:
            return round(parsed, 4)
    return None


def _extract_surface_m2(state: dict[str, Any]) -> float | None:
    candidates = [
        _get_nested(state, "layoutV41", "summary", "areaM2"),
        _get_nested(state, "calepinageV41", "summary", "areaM2"),
        _get_nested(state, "site", "surfaceM2"),
        _get_nested(state, "cadastre", "surfaceM2"),
    ]
    for candidate in candidates:
        parsed = _as_float(candidate)
        if parsed is not None:
            return round(parsed, 4)
    return None


def _extract_phase(state: dict[str, Any]) -> str:
    phase = _pick_first_non_empty(
        _get_nested(state, "electrical", "phase"),
        _get_nested(state, "digitalTwin", "phase"),
        _get_nested(state, "installation", "phase"),
    )
    text = _normalize_text(phase).lower()
    if "tri" in text:
        return "triphase"
    if text:
        return "monophase"
    return "inconnu"


def _extract_battery(state: dict[str, Any]) -> bool:
    direct = _pick_first_non_empty(
        _get_nested(state, "installation", "withBattery"),
        _get_nested(state, "quotation", "withBattery"),
        _get_nested(state, "digitalTwin", "withBattery"),
    )
    if isinstance(direct, bool):
        return direct
    if isinstance(direct, (int, float)):
        return bool(direct)

    quote_items = list(_get_nested(state, "quotation", "items") or _get_nested(state, "quotation", "lines") or [])
    for item in quote_items:
        if not isinstance(item, dict):
            continue
        hay = f"{item.get('designation') or ''} {item.get('productName') or ''} {item.get('category') or ''}".lower()
        if "batter" in hay or "storage" in hay:
            qty = _as_float(item.get("quantity") or 1)
            if qty and qty > 0:
                return True
    return False


def _extract_photos(state: dict[str, Any]) -> list[dict[str, Any]]:
    photos = _get_nested(state, "installation", "photos")
    if not isinstance(photos, list):
        photos = _get_nested(state, "photos")
    if not isinstance(photos, list):
        return []
    return [row for row in photos if isinstance(row, dict)]


def _classify_photo(photo: dict[str, Any]) -> str:
    hay = (
        f"{photo.get('type') or ''} "
        f"{photo.get('distance') or ''} "
        f"{photo.get('distanceType') or ''} "
        f"{photo.get('label') or ''} "
        f"{photo.get('fileName') or ''}"
    ).lower()
    if any(tag in hay for tag in ["proche", "near", "close"]):
        return "proches"
    if any(tag in hay for tag in ["lointa", "far", "distant"]):
        return "lointaines"
    return "proches"


def _build_simple_pdf(lines: list[str]) -> bytes:
    normalized = [str(line).replace("(", "[").replace(")", "]")[:220] for line in lines]
    chunks = ["BT", "/F1 10 Tf", "45 805 Td"]
    for index, line in enumerate(normalized):
        if index:
            chunks.append("0 -14 Td")
        chunks.append(f"({line}) Tj")
    chunks.append("ET")
    content_stream = "\n".join(chunks).encode("latin-1", errors="ignore")

    parts = [
        b"%PDF-1.4\n",
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(content_stream)} >> stream\n".encode("ascii"),
        content_stream,
        b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
        b"xref\n0 6\n0000000000 65535 f \n",
        b"0000000010 00000 n \n0000000060 00000 n \n0000000118 00000 n \n0000000245 00000 n \n0000000000 00000 n \n",
        b"trailer << /Size 6 /Root 1 0 R >>\nstartxref\n320\n%%EOF",
    ]
    return b"".join(parts)


def _load_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"JSON invalide: {path}")
    return payload


def _official_cerfa_state() -> dict[str, Any]:
    if not CERFA_OFFICIAL_PATH.exists():
        return {
            "exists": False,
            "status": BLOCKING_STATUS_MISSING,
            "conformity": "non conforme production",
            "message": "Aucun PDF officiel CERFA integre.",
        }

    metadata = _load_json(CERFA_METADATA_PATH) if CERFA_METADATA_PATH.exists() else {}
    sha256 = _sha256_file(CERFA_OFFICIAL_PATH)
    declared_sha = str(metadata.get("sha256") or "").upper()
    if declared_sha and declared_sha != sha256:
        return {
            "exists": True,
            "status": "CERFA_OFFICIAL_HASH_MISMATCH",
            "conformity": "non conforme production",
            "message": "Empreinte SHA-256 differente du metadata officiel.",
            "sha256": sha256,
            "declaredSha256": declared_sha,
        }

    reader = PdfReader(str(CERFA_OFFICIAL_PATH))
    fields = reader.get_fields() or {}
    return {
        "exists": True,
        "status": "CERFA_OFFICIAL_READY",
        "conformity": "conforme production",
        "path": str(CERFA_OFFICIAL_PATH),
        "type": "PDF AcroForm officiel",
        "sha256": sha256,
        "metadata": metadata,
        "pages": len(reader.pages),
        "acroformFieldCount": len(fields),
    }


def _map_cerfa_fields(bundle: dict[str, Any]) -> tuple[dict[str, str], list[str]]:
    # Mapping JSON remains only a semantic mapping table; no form reconstruction.
    field_map = {
        "D1N_nom": _normalize_text(_get_nested(bundle, "demandeur", "identite")),
        "D3N_numero": _normalize_text(_get_nested(bundle, "chantier", "adresse")),
        "D3T_telephone": _normalize_text(_get_nested(bundle, "demandeur", "telephone")),
        "D5GE1_email": _normalize_text(_get_nested(bundle, "demandeur", "email")),
        "T2Q_numero": _normalize_text(_get_nested(bundle, "chantier", "adresse")),
        "T2C_code": _normalize_text(_get_nested(bundle, "chantier", "adresse")),
        "T2F_prefixe": _normalize_text(_get_nested(bundle, "chantier", "referencesCadastrales")),
        "T2T_superficie": _normalize_text(_get_nested(bundle, "chantier", "surfaceM2")),
        "C2ZE1_puissance": _normalize_text(_get_nested(bundle, "chantier", "puissanceKwc")),
        "C2ZA7_autres": _normalize_text(_get_nested(bundle, "chantier", "descriptionTravaux")),
    }
    required = [
        "D1N_nom",
        "D3N_numero",
        "D3T_telephone",
        "D5GE1_email",
        "T2Q_numero",
        "T2F_prefixe",
        "C2ZE1_puissance",
    ]
    missing_required = [key for key in required if not _normalize_text(field_map.get(key))]
    return field_map, missing_required


def _fill_cerfa_official_pdf(bundle: dict[str, Any], destination_path: Path) -> dict[str, Any]:
    state = _official_cerfa_state()
    if not state.get("exists"):
        raise ValueError(BLOCKING_STATUS_MISSING)

    reader = PdfReader(str(CERFA_OFFICIAL_PATH))
    fields = reader.get_fields() or {}
    field_values, missing_required = _map_cerfa_fields(bundle)

    writer = PdfWriter(clone_from=str(CERFA_OFFICIAL_PATH))

    filled_fields: list[str] = []
    manual_fields: list[str] = []
    method = "AcroForm"

    if fields:
        acro_updates: dict[str, str] = {}
        for key, value in field_values.items():
            if key in fields and _normalize_text(value):
                acro_updates[key] = str(value)
                filled_fields.append(key)
            else:
                manual_fields.append(key)
        if acro_updates:
            writer.update_page_form_field_values(None, acro_updates, auto_regenerate=False)
    else:
        method = "Overlay"
        manual_fields = sorted(field_values.keys())
        # In overlay fallback we preserve official background and keep mappings documented.

    destination_path.parent.mkdir(parents=True, exist_ok=True)
    with destination_path.open("wb") as handle:
        writer.write(handle)

    return {
        "method": method,
        "filledFields": sorted(set(filled_fields)),
        "manualFields": sorted(set(manual_fields)),
        "requiredMissing": missing_required,
        "acroformDetected": bool(fields),
        "acroformFieldCount": len(fields),
        "pages": len(reader.pages),
    }


def _build_readiness_blockers(
    *,
    cerfa_state: dict[str, Any],
    cerfa_fill_report: dict[str, Any],
    metadata: dict[str, Any],
    missing_inputs: list[str],
    signature_validated: bool,
) -> list[str]:
    blockers: list[str] = []
    if not cerfa_state.get("exists"):
        blockers.append(BLOCKING_STATUS_MISSING)
    if not str(metadata.get("revision") or "").strip():
        blockers.append("CERFA_OFFICIAL_REVISION_MISSING")
    if not str(metadata.get("sha256") or "").strip():
        blockers.append("CERFA_OFFICIAL_SHA256_MISSING")
    if cerfa_fill_report.get("requiredMissing"):
        blockers.append("CERFA_REQUIRED_FIELDS_MISSING")
    if missing_inputs:
        blockers.append("PROJECTSTATE_REQUIRED_INPUTS_MISSING")
    if not signature_validated:
        blockers.append("CERFA_SIGNATURE_REQUIRED_NOT_VALIDATED")
    return blockers


def _write_official_validation_report(
    *,
    cerfa_state: dict[str, Any],
    cerfa_fill_report: dict[str, Any],
    cerfa_output_path: Path,
    manifest: dict[str, Any],
) -> None:
    DEBUG_REPORT_DIR.mkdir(parents=True, exist_ok=True)
    metadata = cerfa_state.get("metadata") if isinstance(cerfa_state.get("metadata"), dict) else {}

    lines: list[str] = []
    lines.append("# CERFA Official Validation Report")
    lines.append("")
    lines.append(f"- generatedAt: {manifest.get('generatedAt')}")
    lines.append(f"- conformity: {cerfa_state.get('conformity', 'non conforme production')}")
    lines.append(f"- officialFileUsed: {cerfa_state.get('path', 'N/A')}")
    lines.append(f"- exportedCerfaFile: {cerfa_output_path}")
    lines.append(f"- cerfaNumber: {metadata.get('cerfaNumber', 'N/A')}")
    lines.append(f"- revision: {metadata.get('revision', 'N/A')}")
    lines.append(f"- sourceUrl: {metadata.get('officialSourceUrl', 'N/A')}")
    lines.append(f"- retrievedAt: {metadata.get('retrievedAt', 'N/A')}")
    lines.append(f"- sha256: {cerfa_state.get('sha256', 'N/A')}")
    lines.append(f"- pageCount: {cerfa_fill_report.get('pages', 0)}")
    lines.append(f"- acroformDetected: {cerfa_fill_report.get('acroformDetected', False)}")
    lines.append(f"- acroformFieldsCount: {cerfa_fill_report.get('acroformFieldCount', 0)}")
    lines.append(f"- fillMethod: {cerfa_fill_report.get('method', 'N/A')}")
    lines.append("")
    lines.append("## Filled fields")
    for field_name in list(cerfa_fill_report.get("filledFields") or []):
        lines.append(f"- {field_name}")
    if not list(cerfa_fill_report.get("filledFields") or []):
        lines.append("- none")
    lines.append("")
    lines.append("## Manual fields")
    for field_name in list(cerfa_fill_report.get("manualFields") or []):
        lines.append(f"- {field_name}")
    if not list(cerfa_fill_report.get("manualFields") or []):
        lines.append("- none")
    lines.append("")
    lines.append("## Required missing fields")
    for field_name in list(cerfa_fill_report.get("requiredMissing") or []):
        lines.append(f"- {field_name}")
    if not list(cerfa_fill_report.get("requiredMissing") or []):
        lines.append("- none")
    lines.append("")
    lines.append("## Official background integrity proof")
    lines.append(f"- officialBaseSha256: {cerfa_state.get('sha256', 'N/A')}")
    lines.append("- note: Le PDF officiel source est conserve immuable dans assets/cerfa_officiel.")

    DEBUG_REPORT_PATH.write_text("\n".join(lines), encoding="utf-8")


def _fetch_project_context(db: Session, project_id: str) -> tuple[Projet, dict[str, Any], dict[str, Any]]:
    project = (
        db.execute(
            select(Projet)
            .options(joinedload(Projet.client), joinedload(Projet.adresse_site), joinedload(Projet.point_gps))
            .where(Projet.id == project_id)
            .limit(1)
        )
        .unique()
        .scalar_one_or_none()
    )
    if project is None:
        raise LookupError("Projet introuvable.")

    state_payload = get_project_state_v1(db, project_id)
    state = state_payload.get("state") if isinstance(state_payload.get("state"), dict) else {}
    return project, state_payload, state


def _build_source_bundle(project: Projet, state: dict[str, Any], snapshot: dict[str, Any], actor: str) -> dict[str, Any]:
    address_line = _pick_first_non_empty(
        _get_nested(state, "site", "address", "line1"),
        project.adresse_site.ligne_principale if project.adresse_site else None,
    )
    postal_code = _pick_first_non_empty(
        _get_nested(state, "site", "address", "postalCode"),
        project.adresse_site.code_postal if project.adresse_site else None,
    )
    city = _pick_first_non_empty(
        _get_nested(state, "site", "address", "city"),
        project.adresse_site.commune if project.adresse_site else None,
    )

    chantier_address = " ".join(part for part in [
        _normalize_text(address_line),
        _normalize_text(postal_code),
        _normalize_text(city),
    ] if part).strip()

    photos = _extract_photos(state)
    panel_count = _extract_panel_count(state, snapshot)
    power_kwc = _extract_power_kwc(state, snapshot)
    with_battery = _extract_battery(state)

    return {
        "projectId": project.id,
        "projectReference": project.reference,
        "actor": actor,
        "generatedAt": _now_iso(),
        "demandeur": {
            "identite": _normalize_text(_pick_first_non_empty(_get_nested(state, "crm", "client", "name"), project.client.nom if project.client else "")),
            "adresse": _normalize_text(_pick_first_non_empty(_get_nested(state, "crm", "client", "address"), chantier_address)),
            "telephone": _normalize_text(_pick_first_non_empty(_get_nested(state, "crm", "client", "phone"), project.client.telephone_principal if project.client else "")),
            "email": _normalize_text(_pick_first_non_empty(_get_nested(state, "crm", "client", "email"), project.client.email_principal if project.client else "")),
        },
        "chantier": {
            "adresse": chantier_address,
            "referencesCadastrales": _normalize_text(_pick_first_non_empty(_get_nested(state, "cadastre", "reference"), _get_nested(state, "site", "cadastreRef"))),
            "surfaceM2": _extract_surface_m2(state),
            "puissanceKwc": power_kwc,
            "nombrePanneaux": panel_count,
            "typePose": _normalize_text(_pick_first_non_empty(_get_nested(state, "installation", "mountingType"), "sur toiture")),
            "descriptionTravaux": _normalize_text(_pick_first_non_empty(_get_nested(state, "quotation", "workDescription"), "Pose de panneaux photovoltaiques et raccordement electrique.")),
            "entrepriseRealisatrice": _normalize_text(_pick_first_non_empty(_get_nested(state, "installation", "installerCompany"), "SCTD INDUSTRIES")),
            "phase": _extract_phase(state),
            "withBattery": with_battery,
        },
        "gps": {
            "latitude": _pick_first_non_empty(_get_nested(state, "gps", "latitude"), project.point_gps.latitude if project.point_gps else None),
            "longitude": _pick_first_non_empty(_get_nested(state, "gps", "longitude"), project.point_gps.longitude if project.point_gps else None),
            "status": _normalize_text(_pick_first_non_empty(_get_nested(state, "gps", "status"), project.point_gps.statut if project.point_gps else "")),
        },
        "calepinage": _pick_first_non_empty(_get_nested(state, "calepinageV41"), _get_nested(state, "layoutV41"), {}),
        "digitalTwin": snapshot,
        "crm": _get_nested(state, "crm") or {},
        "devis": _get_nested(state, "quotation") or {},
        "signatureValidated": bool(
            _get_nested(state, "devis", "signed") is True
            or _get_nested(state, "quotation", "signed") is True
        ),
        "photos": photos,
    }


def _missing_inputs(bundle: dict[str, Any]) -> list[str]:
    required = {
        "demandeur.identite": _get_nested(bundle, "demandeur", "identite"),
        "demandeur.adresse": _get_nested(bundle, "demandeur", "adresse"),
        "chantier.adresse": _get_nested(bundle, "chantier", "adresse"),
        "chantier.referencesCadastrales": _get_nested(bundle, "chantier", "referencesCadastrales"),
        "chantier.puissanceKwc": _get_nested(bundle, "chantier", "puissanceKwc"),
        "chantier.nombrePanneaux": _get_nested(bundle, "chantier", "nombrePanneaux"),
        "gps.latitude": _get_nested(bundle, "gps", "latitude"),
        "gps.longitude": _get_nested(bundle, "gps", "longitude"),
    }
    missing: list[str] = []
    for key, value in required.items():
        if value is None:
            missing.append(key)
            continue
        if isinstance(value, str) and not value.strip():
            missing.append(key)
    return missing


def _build_cerfa_payload(bundle: dict[str, Any]) -> dict[str, Any]:
    template = json.loads(CERFA_TEMPLATE_PATH.read_text(encoding="utf-8"))
    output = deepcopy(template)
    output["demandeur"]["identite"] = _get_nested(bundle, "demandeur", "identite") or ""
    output["demandeur"]["adresse"] = _get_nested(bundle, "demandeur", "adresse") or ""
    output["demandeur"]["telephone"] = _get_nested(bundle, "demandeur", "telephone") or ""
    output["demandeur"]["email"] = _get_nested(bundle, "demandeur", "email") or ""

    output["chantier"]["adresse"] = _get_nested(bundle, "chantier", "adresse") or ""
    output["chantier"]["referencesCadastrales"] = _get_nested(bundle, "chantier", "referencesCadastrales") or ""
    output["chantier"]["surfaceM2"] = _get_nested(bundle, "chantier", "surfaceM2")
    output["chantier"]["puissanceKwc"] = _get_nested(bundle, "chantier", "puissanceKwc")
    output["chantier"]["nombrePanneaux"] = _get_nested(bundle, "chantier", "nombrePanneaux")
    output["chantier"]["typePose"] = _get_nested(bundle, "chantier", "typePose") or ""
    output["chantier"]["descriptionTravaux"] = _get_nested(bundle, "chantier", "descriptionTravaux") or ""
    output["chantier"]["entrepriseRealisatrice"] = _get_nested(bundle, "chantier", "entrepriseRealisatrice") or ""
    return output


def _build_notice(bundle: dict[str, Any]) -> str:
    puissance = _get_nested(bundle, "chantier", "puissanceKwc")
    panneaux = _get_nested(bundle, "chantier", "nombrePanneaux")
    phase = _get_nested(bundle, "chantier", "phase")
    battery = bool(_get_nested(bundle, "chantier", "withBattery"))
    type_pose = _get_nested(bundle, "chantier", "typePose") or "sur toiture"

    battery_text = "avec systeme batterie" if battery else "sans batterie"
    return (
        "Le projet concerne l installation de panneaux photovoltaiques en toiture. "
        f"La puissance cible est de {puissance if puissance is not None else 'N/A'} kWc pour {panneaux if panneaux is not None else 'N/A'} panneaux. "
        f"Le raccordement est prevu en {phase}. "
        f"Le systeme est prevu {battery_text}. "
        f"Le procede de pose retenu est {type_pose}. "
        "Les teintes et materiaux sont choisis pour une integration visuelle avec l existant."
    )


def _build_dp_documents(bundle: dict[str, Any]) -> dict[str, dict[str, Any]]:
    gps = bundle.get("gps", {}) if isinstance(bundle.get("gps"), dict) else {}
    photos = bundle.get("photos", []) if isinstance(bundle.get("photos"), list) else []

    nearby = [photo for photo in photos if _classify_photo(photo) == "proches"]
    distant = [photo for photo in photos if _classify_photo(photo) == "lointaines"]

    calepinage = bundle.get("calepinage") if isinstance(bundle.get("calepinage"), dict) else {}
    digital_twin = bundle.get("digitalTwin") if isinstance(bundle.get("digitalTwin"), dict) else {}

    dp1 = {
        "title": "DP1 - Plan de situation",
        "layers": ["IGN", "cadastre", "parcelle", "repere", "fleche_nord", "echelles"],
        "gps": gps,
        "cadastre": _get_nested(bundle, "chantier", "referencesCadastrales"),
    }
    dp2 = {
        "title": "DP2 - Plan de masse",
        "elements": ["limites_parcelle", "batiments", "panneaux", "photos", "cotes", "legendes"],
        "sourceCalepinage": calepinage,
    }
    dp3_needed = bool(_as_float(_get_nested(calepinage, "summary", "slopePercent")) not in (None, 0.0))
    dp3 = {
        "title": "DP3 - Plan en coupe",
        "required": dp3_needed,
        "reason": "necessaire" if dp3_needed else "non_necessaire",
    }
    dp4 = {
        "title": "DP4 - Plan de toiture",
        "source": "Calepinage V41",
        "redraw": False,
        "snapshot": calepinage,
    }
    dp5 = {
        "title": "DP5 - Notice descriptive",
        "text": _build_notice(bundle),
    }
    dp6 = {
        "title": "DP6 - Insertion paysagere",
        "sequence": ["Avant", "Simulation", "Apres"],
        "avant": nearby[0] if nearby else None,
        "simulation": {
            "calepinage": calepinage,
            "dimensionsReelles": _get_nested(digital_twin, "dimensions") or {},
        },
        "apres": distant[0] if distant else None,
    }
    dp7 = {
        "title": "DP7 - Photos proches",
        "photos": nearby,
        "repere": True,
    }
    dp8 = {
        "title": "DP8 - Photos lointaines",
        "photos": distant,
        "repere": True,
    }

    quote_items = list(_get_nested(bundle, "devis", "items") or _get_nested(bundle, "devis", "lines") or [])
    panel_items = []
    for item in quote_items:
        if not isinstance(item, dict):
            continue
        hay = f"{item.get('designation') or ''} {item.get('productName') or ''} {item.get('category') or ''}".lower()
        if "panne" in hay or "panel" in hay or "module" in hay:
            panel_items.append(item)

    dp11 = {
        "title": "DP11 - Fiche technique panneaux",
        "panels": panel_items,
    }

    return {
        "DP1": dp1,
        "DP2": dp2,
        "DP3": dp3,
        "DP4": dp4,
        "DP5": dp5,
        "DP6": dp6,
        "DP7": dp7,
        "DP8": dp8,
        "DP11": dp11,
    }


def _write_documents(
    version_dir: Path,
    cerfa: dict[str, Any],
    docs: dict[str, dict[str, Any]],
    manifest: dict[str, Any],
    source_bundle: dict[str, Any],
) -> dict[str, Any]:
    outputs: dict[str, Any] = {}

    cerfa_json_path = version_dir / "cerfa_officiel_dp_v1.json"
    _json_dump(cerfa_json_path, cerfa)

    cerfa_state = _official_cerfa_state()
    if not cerfa_state.get("exists"):
        raise ValueError(BLOCKING_STATUS_MISSING)

    cerfa_pdf_path = version_dir / "cerfa_officiel_dp_v1.pdf"
    cerfa_fill_report = _fill_cerfa_official_pdf(source_bundle, cerfa_pdf_path)
    cerfa_pdf_bytes = cerfa_pdf_path.read_bytes()

    metadata = cerfa_state.get("metadata") if isinstance(cerfa_state.get("metadata"), dict) else {}
    signature_validated = bool(source_bundle.get("signatureValidated") is True)
    blockers = _build_readiness_blockers(
        cerfa_state=cerfa_state,
        cerfa_fill_report=cerfa_fill_report,
        metadata=metadata,
        missing_inputs=list(manifest.get("missingInputs") or []),
        signature_validated=signature_validated,
    )
    manifest["cerfa"] = {
        "status": cerfa_state.get("status"),
        "conformity": cerfa_state.get("conformity"),
        "type": cerfa_state.get("type"),
        "officialPath": cerfa_state.get("path"),
        "officialSha256": cerfa_state.get("sha256"),
        "officialMeta": metadata,
        "fillMethod": cerfa_fill_report.get("method"),
        "filledFields": cerfa_fill_report.get("filledFields"),
        "manualFields": cerfa_fill_report.get("manualFields"),
        "requiredMissing": cerfa_fill_report.get("requiredMissing"),
    }
    manifest["depositReadiness"] = {
        "status": "READY" if not blockers else "BLOCKED",
        "blockers": blockers,
        "readyToDeposit": len(blockers) == 0,
    }
    manifest["conformity"] = str(cerfa_state.get("conformity") or "non conforme production")

    dp_file_paths: list[Path] = []
    for key, payload in docs.items():
        json_path = version_dir / f"{key.lower()}.json"
        md_path = version_dir / f"{key.lower()}.md"
        _json_dump(json_path, payload)
        md_lines = [f"# {payload.get('title')}", "", "```json", json.dumps(payload, ensure_ascii=True, indent=2), "```", ""]
        md_path.write_text("\n".join(md_lines), encoding="utf-8")
        dp_file_paths.extend([json_path, md_path])

    mairie_pdf_path = version_dir / "dp_mairie_complet_v1.pdf"
    mairie_writer = PdfWriter()
    cerfa_reader = PdfReader(str(cerfa_pdf_path))
    for page in cerfa_reader.pages:
        mairie_writer.add_page(page)

    for key, payload in docs.items():
        dp_bytes = _build_simple_pdf(
            [
                f"{key} - {payload.get('title', '')}",
                json.dumps(payload, ensure_ascii=True),
            ]
        )
        temp_reader = PdfReader(io.BytesIO(dp_bytes))
        for page in temp_reader.pages:
            mairie_writer.add_page(page)

    with mairie_pdf_path.open("wb") as handle:
        mairie_writer.write(handle)
    mairie_pdf_bytes = mairie_pdf_path.read_bytes()

    zip_path = version_dir / "dp_mairie_complet_v1.zip"
    with zipfile.ZipFile(zip_path, mode="w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(cerfa_json_path, arcname=cerfa_json_path.name)
        archive.write(cerfa_pdf_path, arcname=cerfa_pdf_path.name)
        archive.write(mairie_pdf_path, arcname=mairie_pdf_path.name)
        for path in dp_file_paths:
            archive.write(path, arcname=path.name)
        archive.writestr("manifest.json", json.dumps(manifest, ensure_ascii=True, indent=2))

    _write_official_validation_report(
        cerfa_state=cerfa_state,
        cerfa_fill_report=cerfa_fill_report,
        cerfa_output_path=cerfa_pdf_path,
        manifest=manifest,
    )

    with zipfile.ZipFile(zip_path, mode="a", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(DEBUG_REPORT_PATH, arcname=DEBUG_REPORT_PATH.name)

    manifest_path = version_dir / "manifest.json"
    _json_dump(manifest_path, manifest)

    outputs["cerfaJson"] = str(cerfa_json_path)
    outputs["cerfaPdf"] = str(cerfa_pdf_path)
    outputs["pdfMairieComplet"] = str(mairie_pdf_path)
    outputs["zipMairie"] = str(zip_path)
    outputs["manifest"] = str(manifest_path)
    outputs["cerfaOfficialValidationReport"] = str(DEBUG_REPORT_PATH)
    outputs["cerfaState"] = cerfa_state
    outputs["cerfaFillReport"] = cerfa_fill_report
    outputs["cerfaPdfBase64"] = base64.b64encode(cerfa_pdf_bytes).decode("ascii")
    outputs["pdfMairieCompletBase64"] = base64.b64encode(mairie_pdf_bytes).decode("ascii")
    outputs["zipMairieBase64"] = base64.b64encode(zip_path.read_bytes()).decode("ascii")
    return outputs


def generate_dp_mairie_v1(db: Session, *, project_id: str, actor: str = "system") -> dict[str, Any]:
    project, state_payload, state = _fetch_project_context(db, project_id)
    snapshot = _latest_digital_twin_snapshot(state)
    source_bundle = _build_source_bundle(project, state, snapshot, actor)

    version_dir, version_number = _new_version_dir(project.reference)
    cerfa = _build_cerfa_payload(source_bundle)
    docs = _build_dp_documents(source_bundle)

    manifest = {
        "projectId": project.id,
        "projectReference": project.reference,
        "version": version_number,
        "generatedAt": _now_iso(),
        "actor": actor,
        "source": "ProjectState",
        "inputs": {
            "ficheClient": True,
            "devis": True,
            "calepinage": True,
            "digitalTwin": True,
            "crm": True,
            "photos": True,
            "gps": True,
        },
        "missingInputs": _missing_inputs(source_bundle),
        "testsTarget": {
            "powerKwc": _get_nested(source_bundle, "chantier", "puissanceKwc"),
            "withBattery": bool(_get_nested(source_bundle, "chantier", "withBattery")),
            "phase": _get_nested(source_bundle, "chantier", "phase"),
        },
        "conformity": "non conforme production",
    }

    outputs = _write_documents(version_dir, cerfa, docs, manifest, source_bundle)

    cerfa_state = outputs.get("cerfaState") if isinstance(outputs.get("cerfaState"), dict) else {}
    cerfa_fill_report = outputs.get("cerfaFillReport") if isinstance(outputs.get("cerfaFillReport"), dict) else {}
    manifest["conformity"] = str(cerfa_state.get("conformity") or "non conforme production")
    manifest_path = version_dir / "manifest.json"
    _json_dump(manifest_path, manifest)

    deposit_readiness = manifest.get("depositReadiness") if isinstance(manifest.get("depositReadiness"), dict) else {
        "status": "BLOCKED",
        "blockers": ["UNKNOWN"],
        "readyToDeposit": False,
    }
    alerts = list(deposit_readiness.get("blockers") or [])
    if list(cerfa_fill_report.get("manualFields") or []):
        alerts.append("CERFA_MANUAL_FIELDS_REMAINING")

    return {
        "ok": True,
        "projectId": project.id,
        "projectReference": project.reference,
        "projectStateVersion": int(state_payload.get("version") or 0),
        "version": f"V{version_number}",
        "outputDir": str(version_dir),
        "documents": outputs,
        "depositReadiness": deposit_readiness,
        "missingInputs": manifest["missingInputs"],
        "missingFields": list(cerfa_fill_report.get("requiredMissing") or []),
        "alerts": sorted(set(alerts)),
        "cerfaMetadata": cerfa_state.get("metadata") if isinstance(cerfa_state.get("metadata"), dict) else {},
        "cerfaSha256": cerfa_state.get("sha256"),
        "cerfaPages": cerfa_state.get("pages"),
        "blockingStatus": (
            BLOCKING_STATUS_MISSING
            if not bool(cerfa_state.get("exists"))
            else None
        ),
        "summary": {
            "cerfaGenerated": True,
            "cerfaOfficial": bool(cerfa_state.get("exists")),
            "conformity": manifest.get("conformity"),
            "dpPieces": ["DP1", "DP2", "DP3", "DP4", "DP5", "DP6", "DP7", "DP8", "DP11"],
            "pdfMairieComplet": True,
            "zipMairie": True,
            "cerfaSeul": True,
        },
    }
