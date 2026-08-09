from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from typing import Any
from uuid import uuid4

from sqlalchemy.orm import Session

from backend.extensions.dp_mairie_v1.service_v1 import generate_dp_mairie_v1
from backend.extensions.single_line_diagram_v2.deliverables_integration_v1 import build_digital_twin_deliverables_v1
from backend.orchestrator.project_orchestrator_v1 import apply_project_state_patch_v1, get_project_state_v1

PREPARATION_DEPENDENCIES: dict[str, list[str]] = {
    "quote_updated": ["products", "panel_dimensions", "technical_docs", "digital_twin", "bom", "schematics", "dp_previews"],
    "layout_updated": ["gps", "geocoding", "cadastre", "digital_twin", "bom", "schematics", "dp_previews"],
    "product_sheet_updated": ["products", "panel_dimensions", "technical_docs", "dp_previews"],
    "geo_updated": ["gps", "geocoding", "cadastre", "dp_previews"],
}

PREPARATION_LABELS: dict[str, str] = {
    "gps": "GPS",
    "geocoding": "Geocodage",
    "cadastre": "Cadastre",
    "products": "Produits",
    "datasheets": "Fiches techniques",
    "product_photos": "Photos produits",
    "panel_dimensions": "Dimensions panneaux",
    "technical_docs": "Documents techniques",
    "digital_twin": "Digital Twin",
    "bom": "Nomenclature BOM",
    "schematics": "Schemas",
    "dp_previews": "Apercus DP",
}

STATUS_PENDING = "PENDING"
STATUS_RUNNING = "RUNNING"
STATUS_DONE = "DONE"
STATUS_BLOCKED = "BLOCKED"
STATUS_FAILED = "FAILED"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _hash_payload(payload: Any) -> str:
    raw = json.dumps(payload, ensure_ascii=True, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _normalize_text(value: Any) -> str:
    return str(value or "").strip().lower()


def _normalize_quote_status(value: Any) -> str:
    token = _normalize_text(value)
    if token in {"validated", "valide", "signed", "signe", "accepted", "accepte"}:
        return "validated"
    if token in {"cancelled", "canceled", "annule", "supprime"}:
        return "cancelled"
    return "draft"


def _extract_selected_quote(state: dict[str, Any]) -> dict[str, Any]:
    quotation = state.get("quotation") if isinstance(state.get("quotation"), dict) else {}
    saved_quotes = list(quotation.get("savedQuotes") or []) if isinstance(quotation.get("savedQuotes"), list) else []
    selected_id = str(quotation.get("activeQuoteId") or quotation.get("selectedQuoteId") or quotation.get("quoteId") or "").strip()
    selected_version = int(quotation.get("activeQuoteVersion") or quotation.get("selectedQuoteVersion") or quotation.get("quoteVersion") or 0)

    if selected_id:
        for row in saved_quotes:
            if not isinstance(row, dict):
                continue
            row_id = str(row.get("quoteId") or row.get("id") or "").strip()
            row_version = int(row.get("quoteVersion") or row.get("version") or 0)
            if row_id == selected_id and (selected_version == 0 or row_version == selected_version):
                return row

    if isinstance(quotation, dict) and quotation.get("quoteId"):
        return quotation

    return saved_quotes[0] if saved_quotes else {}


def _compute_fingerprints(state: dict[str, Any]) -> dict[str, str]:
    quote = _extract_selected_quote(state)
    quote_items = list(quote.get("items") or []) if isinstance(quote.get("items"), list) else []
    quote_summary = quote.get("summary") if isinstance(quote.get("summary"), dict) else {}

    calep = state.get("calepinageV41") if isinstance(state.get("calepinageV41"), dict) else {}
    site = state.get("site") if isinstance(state.get("site"), dict) else {}
    site_address = site.get("address") if isinstance(site.get("address"), dict) else {}
    gps = state.get("gps") if isinstance(state.get("gps"), dict) else {}
    docs = list(state.get("documents") or []) if isinstance(state.get("documents"), list) else []

    quote_fp = _hash_payload(
        {
            "quoteId": quote.get("quoteId") or quote.get("id"),
            "quoteVersion": quote.get("quoteVersion") or quote.get("version"),
            "status": _normalize_quote_status(quote.get("status") or quote.get("statusRaw") or quote.get("state")),
            "panelCount": quote_summary.get("panelCount") or quote.get("panelCount"),
            "powerKwc": quote_summary.get("powerKwc") or quote.get("powerKwc"),
            "items": [
                {
                    "designation": row.get("designation"),
                    "quantity": row.get("quantity"),
                    "selectedProductId": row.get("selectedProductId") or row.get("productId"),
                    "category": row.get("category") or row.get("productFamily"),
                }
                for row in quote_items
                if isinstance(row, dict)
            ],
        }
    )

    layout_fp = _hash_payload(
        {
            "layoutId": calep.get("layoutId") or calep.get("id"),
            "version": calep.get("version"),
            "summary": calep.get("summary") if isinstance(calep.get("summary"), dict) else {},
            "roofCount": len(calep.get("roofs") or []) if isinstance(calep.get("roofs"), list) else 0,
            "panelCount": len(calep.get("panels") or []) if isinstance(calep.get("panels"), list) else 0,
        }
    )

    docs_fp = _hash_payload(
        [
            {
                "name": row.get("name") or row.get("title"),
                "type": row.get("type"),
                "source": row.get("source"),
                "updatedAt": row.get("updatedAt") or row.get("linkedAt"),
            }
            for row in docs
            if isinstance(row, dict)
        ]
    )

    geo_fp = _hash_payload(
        {
            "line1": site_address.get("line1"),
            "postalCode": site_address.get("postalCode"),
            "city": site_address.get("city"),
            "latitude": gps.get("latitude"),
            "longitude": gps.get("longitude"),
        }
    )

    return {
        "quote": quote_fp,
        "layout": layout_fp,
        "documents": docs_fp,
        "geo": geo_fp,
    }


def _detect_changes(previous: dict[str, str], current: dict[str, str], force: bool) -> list[str]:
    if force:
        return ["quote_updated", "layout_updated", "product_sheet_updated", "geo_updated"]
    if not previous:
        return ["quote_updated", "layout_updated", "product_sheet_updated", "geo_updated"]

    changes: list[str] = []
    if previous.get("quote") != current.get("quote"):
        changes.append("quote_updated")
    if previous.get("layout") != current.get("layout"):
        changes.append("layout_updated")
    if previous.get("documents") != current.get("documents"):
        changes.append("product_sheet_updated")
    if previous.get("geo") != current.get("geo"):
        changes.append("geo_updated")
    return changes


def _default_items() -> dict[str, dict[str, Any]]:
    return {
        key: {
            "key": key,
            "label": label,
            "status": STATUS_PENDING,
            "updatedAt": None,
            "details": "",
        }
        for key, label in PREPARATION_LABELS.items()
    }


def _set_item(items: dict[str, dict[str, Any]], key: str, status: str, details: str = "") -> None:
    row = items.get(key) if isinstance(items.get(key), dict) else {"key": key, "label": PREPARATION_LABELS.get(key, key)}
    row["status"] = status
    row["updatedAt"] = _now_iso()
    row["details"] = str(details or "")
    items[key] = row


def _collect_target_items(changes: list[str]) -> set[str]:
    targets: set[str] = set()
    for change in changes:
        for key in PREPARATION_DEPENDENCIES.get(change, []):
            targets.add(key)
    if not targets:
        targets = set(PREPARATION_LABELS.keys())
    return targets


def run_predictive_dp_preparation_v1(
    db: Session,
    *,
    project_id: str,
    actor: str = "dp-predictive",
    reason: str = "quote-validated",
    force: bool = False,
) -> dict[str, Any]:
    payload = get_project_state_v1(db, project_id)
    state = payload.get("state") if isinstance(payload.get("state"), dict) else {}
    dp = state.get("dpMairieV1") if isinstance(state.get("dpMairieV1"), dict) else {}
    previous = dp.get("predictivePreparation") if isinstance(dp.get("predictivePreparation"), dict) else {}

    previous_fingerprints = previous.get("fingerprints") if isinstance(previous.get("fingerprints"), dict) else {}
    current_fingerprints = _compute_fingerprints(state)
    detected_changes = _detect_changes(previous_fingerprints, current_fingerprints, force)
    targets = _collect_target_items(detected_changes)

    merged_items = _default_items()
    for row in list(previous.get("items") or []):
        if not isinstance(row, dict):
            continue
        key = str(row.get("key") or "").strip()
        if key and key in merged_items:
            merged_items[key] = {
                **merged_items[key],
                "status": str(row.get("status") or STATUS_PENDING),
                "updatedAt": row.get("updatedAt"),
                "details": str(row.get("details") or ""),
            }

    task_id = uuid4().hex
    started_at = _now_iso()
    running_payload = {
        "taskId": task_id,
        "status": "RUNNING",
        "reason": reason,
        "changedDependencies": detected_changes,
        "dependencyTable": PREPARATION_DEPENDENCIES,
        "fingerprints": current_fingerprints,
        "items": list(merged_items.values()),
        "startedAt": started_at,
        "updatedAt": started_at,
        "completedAt": None,
        "dossierReady": False,
        "message": "Preparation en cours...",
    }

    apply_project_state_patch_v1(
        db,
        project_id=project_id,
        source_module="dpMairieV1",
        event_type="dp.mairie.predictive.prepare.started",
        actor=actor,
        changes={"dpMairieV1": {"predictivePreparation": running_payload}},
        payload={"reason": reason, "taskId": task_id},
    )

    recomputed_items: list[str] = []
    quote = _extract_selected_quote(state)
    quote_summary = quote.get("summary") if isinstance(quote.get("summary"), dict) else {}
    docs = list(state.get("documents") or []) if isinstance(state.get("documents"), list) else []
    photos = list(state.get("photos") or []) if isinstance(state.get("photos"), list) else []
    installation = state.get("installation") if isinstance(state.get("installation"), dict) else {}
    if isinstance(installation.get("photos"), list):
        photos += list(installation.get("photos") or [])
    cadastre = state.get("cadastre") if isinstance(state.get("cadastre"), dict) else {}
    site = state.get("site") if isinstance(state.get("site"), dict) else {}
    site_address = site.get("address") if isinstance(site.get("address"), dict) else {}
    gps = state.get("gps") if isinstance(state.get("gps"), dict) else {}
    calep = state.get("calepinageV41") if isinstance(state.get("calepinageV41"), dict) else {}

    def _is_target(key: str) -> bool:
        return key in targets or force

    if _is_target("gps"):
        recomputed_items.append("gps")
        lat = gps.get("latitude")
        lon = gps.get("longitude")
        if lat is not None and lon is not None:
            _set_item(merged_items, "gps", STATUS_DONE, "Coordonnees disponibles")
        else:
            _set_item(merged_items, "gps", STATUS_BLOCKED, "Coordonnees manquantes")

    if _is_target("geocoding"):
        recomputed_items.append("geocoding")
        has_address = bool(str(site_address.get("line1") or "").strip()) and bool(str(site_address.get("postalCode") or "").strip()) and bool(str(site_address.get("city") or "").strip())
        if has_address:
            _set_item(merged_items, "geocoding", STATUS_DONE, "Adresse geocodee")
        else:
            _set_item(merged_items, "geocoding", STATUS_BLOCKED, "Adresse chantier incomplete")

    if _is_target("cadastre"):
        recomputed_items.append("cadastre")
        selected_parcel = cadastre.get("selectedParcel") if isinstance(cadastre.get("selectedParcel"), dict) else {}
        if str(selected_parcel.get("section") or "").strip() and str(selected_parcel.get("number") or "").strip():
            _set_item(merged_items, "cadastre", STATUS_DONE, "Parcelle disponible")
        else:
            _set_item(merged_items, "cadastre", STATUS_BLOCKED, "Parcelle non disponible")

    if _is_target("products"):
        recomputed_items.append("products")
        quote_items = list(quote.get("items") or []) if isinstance(quote.get("items"), list) else []
        if quote_items:
            _set_item(merged_items, "products", STATUS_DONE, f"{len(quote_items)} ligne(s) produit")
        else:
            _set_item(merged_items, "products", STATUS_BLOCKED, "Aucun produit devis")

    if _is_target("datasheets"):
        recomputed_items.append("datasheets")
        has_datasheet = any(
            isinstance(row, dict)
            and (
                "datasheet" in _normalize_text(row.get("type"))
                or "fiche" in _normalize_text(row.get("name") or row.get("title"))
            )
            for row in docs
        )
        if has_datasheet:
            _set_item(merged_items, "datasheets", STATUS_DONE, "Fiche technique detectee")
        else:
            _set_item(merged_items, "datasheets", STATUS_BLOCKED, "Fiche technique manquante")

    if _is_target("product_photos"):
        recomputed_items.append("product_photos")
        if photos:
            _set_item(merged_items, "product_photos", STATUS_DONE, f"{len(photos)} photo(s)")
        else:
            _set_item(merged_items, "product_photos", STATUS_BLOCKED, "Photos non disponibles")

    if _is_target("panel_dimensions"):
        recomputed_items.append("panel_dimensions")
        width = quote_summary.get("panelWidthM") or quote_summary.get("panelWidth")
        height = quote_summary.get("panelHeightM") or quote_summary.get("panelHeight")
        resolved = dp.get("resolvedTechnicalData") if isinstance(dp.get("resolvedTechnicalData"), dict) else {}
        resolved_dims = resolved.get("panelDimensions") if isinstance(resolved.get("panelDimensions"), dict) else {}
        if (width and height) or (resolved_dims.get("panelWidthM") and resolved_dims.get("panelHeightM")):
            _set_item(merged_items, "panel_dimensions", STATUS_DONE, "Dimensions panneaux disponibles")
        else:
            _set_item(merged_items, "panel_dimensions", STATUS_BLOCKED, "Dimensions panneaux manquantes")

    if _is_target("technical_docs"):
        recomputed_items.append("technical_docs")
        if docs:
            _set_item(merged_items, "technical_docs", STATUS_DONE, f"{len(docs)} document(s)")
        else:
            _set_item(merged_items, "technical_docs", STATUS_BLOCKED, "Documents techniques manquants")

    should_rebuild_twin = force or any(change in {"quote_updated", "layout_updated", "product_sheet_updated"} for change in detected_changes)
    twin_payload: dict[str, Any] = {}
    twin_error = ""
    if should_rebuild_twin or _is_target("digital_twin") or _is_target("bom") or _is_target("schematics"):
        try:
            twin_payload = build_digital_twin_deliverables_v1(db, project_id=project_id, actor=actor, rebuild=bool(should_rebuild_twin))
        except Exception as error:  # pragma: no cover - runtime variability
            twin_error = str(error)

    if _is_target("digital_twin"):
        recomputed_items.append("digital_twin")
        if twin_payload.get("digitalTwin"):
            _set_item(merged_items, "digital_twin", STATUS_DONE, "Digital Twin prepare")
        else:
            _set_item(merged_items, "digital_twin", STATUS_BLOCKED, twin_error or "Digital Twin indisponible")

    if _is_target("bom"):
        recomputed_items.append("bom")
        bom_payload = twin_payload.get("billOfMaterial") if isinstance(twin_payload.get("billOfMaterial"), dict) else {}
        bom_items = list(bom_payload.get("items") or []) if isinstance(bom_payload.get("items"), list) else []
        if bom_items:
            _set_item(merged_items, "bom", STATUS_DONE, f"{len(bom_items)} ligne(s) BOM")
        else:
            _set_item(merged_items, "bom", STATUS_BLOCKED, twin_error or "BOM indisponible")

    if _is_target("schematics"):
        recomputed_items.append("schematics")
        single_line = bool(twin_payload.get("singleLineSvg"))
        principle = bool(twin_payload.get("principleSvg"))
        if single_line and principle:
            _set_item(merged_items, "schematics", STATUS_DONE, "Schemas prepares")
        else:
            _set_item(merged_items, "schematics", STATUS_BLOCKED, twin_error or "Schemas incomplets")

    if _is_target("dp_previews"):
        recomputed_items.append("dp_previews")
        has_quote = bool(quote.get("quoteId") or quote.get("id") or quote_summary.get("panelCount"))
        has_layout = bool(calep.get("layoutId") or calep.get("id"))
        has_geo = gps.get("latitude") is not None and gps.get("longitude") is not None
        has_parcel = isinstance(cadastre.get("selectedParcel"), dict)
        prerequisites_ok = has_quote and has_layout and has_geo and has_parcel
        if prerequisites_ok:
            try:
                generation = generate_dp_mairie_v1(db, project_id=project_id, actor=actor)
                if generation.get("ok") is True:
                    _set_item(merged_items, "dp_previews", STATUS_DONE, "Apercus DP prepares")
                else:
                    _set_item(merged_items, "dp_previews", STATUS_BLOCKED, "Generation DP incomplete")
            except Exception as error:  # pragma: no cover - runtime variability
                _set_item(merged_items, "dp_previews", STATUS_BLOCKED, str(error))
        else:
            _set_item(merged_items, "dp_previews", STATUS_BLOCKED, "Prerequis DP incomplets")

    ordered_items = [merged_items[key] for key in PREPARATION_LABELS.keys()]
    done_count = sum(1 for row in ordered_items if row.get("status") == STATUS_DONE)
    total_count = len(ordered_items)
    dossier_ready = done_count == total_count

    if dossier_ready:
        global_status = "COMPLETED"
        message = "Dossier DP pret"
    elif done_count > 0:
        global_status = "PARTIAL"
        message = "Preparation terminee (partielle)."
    else:
        global_status = "BLOCKED"
        message = "Preparation bloquee."

    final_payload = {
        "taskId": task_id,
        "status": global_status,
        "reason": reason,
        "changedDependencies": detected_changes,
        "dependencyTable": PREPARATION_DEPENDENCIES,
        "fingerprints": current_fingerprints,
        "items": ordered_items,
        "recomputedItems": sorted(set(recomputed_items)),
        "startedAt": started_at,
        "updatedAt": _now_iso(),
        "completedAt": _now_iso(),
        "dossierReady": dossier_ready,
        "message": message,
    }

    apply_project_state_patch_v1(
        db,
        project_id=project_id,
        source_module="dpMairieV1",
        event_type="dp.mairie.predictive.prepare.finished",
        actor=actor,
        changes={"dpMairieV1": {"predictivePreparation": final_payload}},
        payload={"reason": reason, "taskId": task_id, "status": global_status},
    )

    return {
        "ok": True,
        "projectId": project_id,
        "preparation": final_payload,
    }
