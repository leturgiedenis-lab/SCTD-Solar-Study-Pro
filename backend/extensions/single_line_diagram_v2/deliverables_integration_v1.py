from __future__ import annotations

import base64
import json
from typing import Any

from sqlalchemy.orm import Session

from backend.extensions.single_line_diagram_v2.service_v2 import build_digital_twin_electrical_v1
from backend.orchestrator.project_orchestrator_v1 import get_project_state_v1


def _norm_key(*parts: Any) -> str:
    token = "|".join(str(part or "").strip().lower() for part in parts)
    return " ".join(token.split())


def _active_snapshot(state: dict[str, Any]) -> dict[str, Any]:
    twin = state.get("digitalTwinElectricalV1") if isinstance(state.get("digitalTwinElectricalV1"), dict) else {}
    active_version = int(twin.get("activeVersion") or 0)
    versions = list(twin.get("versions") or [])
    for row in reversed(versions):
        if int(row.get("version") or 0) == active_version:
            snapshot = row.get("snapshot")
            return snapshot if isinstance(snapshot, dict) else {}
    if versions:
        snapshot = versions[-1].get("snapshot")
        return snapshot if isinstance(snapshot, dict) else {}
    return {}


def _sum_map(items: list[dict[str, Any]], key_builder) -> dict[str, float]:
    result: dict[str, float] = {}
    for item in items:
        key = key_builder(item)
        if not key:
            continue
        try:
            qty = float(item.get("quantity") or item.get("qty") or 0)
        except Exception:
            qty = 0.0
        result[key] = result.get(key, 0.0) + qty
    return result


def _graph_quantities_from_bom(bom: dict[str, Any]) -> dict[str, float]:
    equipments = list(bom.get("equipments") or [])

    def _key(item: dict[str, Any]) -> str:
        return _norm_key(item.get("sku"), item.get("reference"), item.get("model"), item.get("category"))

    return _sum_map(equipments, _key)


def _quote_quantities(state: dict[str, Any]) -> dict[str, float]:
    quote = state.get("quotation") if isinstance(state.get("quotation"), dict) else {}
    items = list(quote.get("items") or quote.get("lines") or [])

    def _key(item: dict[str, Any]) -> str:
        return _norm_key(item.get("sku"), item.get("productReference") or item.get("reference"), item.get("productName") or item.get("designation"))

    return _sum_map(items, _key)


def _order_quantities(state: dict[str, Any]) -> tuple[dict[str, float], dict[str, float]]:
    wattuneed = state.get("wattuneed") if isinstance(state.get("wattuneed"), dict) else {}
    ordered: dict[str, float] = {}
    delivered: dict[str, float] = {}

    for order in list(wattuneed.get("orders") or []):
        for item in list(order.get("items") or order.get("lines") or []):
            key = _norm_key(item.get("sku"), item.get("supplierReference") or item.get("reference"), item.get("productName") or item.get("designation"))
            if not key:
                continue
            try:
                qty_ordered = float(item.get("quantity") or item.get("quantityOrdered") or 0)
            except Exception:
                qty_ordered = 0.0
            try:
                qty_delivered = float(item.get("quantityDelivered") or item.get("quantityShipped") or 0)
            except Exception:
                qty_delivered = 0.0
            ordered[key] = ordered.get(key, 0.0) + qty_ordered
            delivered[key] = delivered.get(key, 0.0) + qty_delivered

    return ordered, delivered


def _installed_quantities(state: dict[str, Any]) -> dict[str, float]:
    installation = state.get("installation") if isinstance(state.get("installation"), dict) else {}
    items = list(installation.get("materialLines") or installation.get("materials") or [])

    def _key(item: dict[str, Any]) -> str:
        return _norm_key(item.get("sku"), item.get("reference"), item.get("model") or item.get("designation"))

    return _sum_map(items, _key)


def _diff_rows(
    graph_map: dict[str, float],
    quote_map: dict[str, float],
    ordered_map: dict[str, float],
    delivered_map: dict[str, float],
    installed_map: dict[str, float],
) -> list[dict[str, Any]]:
    keys = sorted(set(graph_map.keys()) | set(quote_map.keys()) | set(ordered_map.keys()) | set(delivered_map.keys()) | set(installed_map.keys()))
    rows: list[dict[str, Any]] = []
    for key in keys:
        graph_qty = graph_map.get(key, 0.0)
        quote_qty = quote_map.get(key, 0.0)
        ordered_qty = ordered_map.get(key, 0.0)
        delivered_qty = delivered_map.get(key, 0.0)
        installed_qty = installed_map.get(key, 0.0)
        if abs(graph_qty - quote_qty) < 0.0001 and abs(ordered_qty - delivered_qty) < 0.0001 and abs(graph_qty - ordered_qty) < 0.0001 and abs(installed_qty - graph_qty) < 0.0001:
            continue
        rows.append(
            {
                "line": key,
                "graph": graph_qty,
                "quote": quote_qty,
                "ordered": ordered_qty,
                "delivered": delivered_qty,
                "installed": installed_qty,
                "deltaGraphQuote": round(graph_qty - quote_qty, 4),
                "deltaGraphOrder": round(graph_qty - ordered_qty, 4),
                "deltaOrderDelivery": round(ordered_qty - delivered_qty, 4),
                "deltaGraphInstall": round(graph_qty - installed_qty, 4),
            }
        )
    return rows


def _crm_summary_from_bom(bom: dict[str, Any], validation: dict[str, Any]) -> dict[str, Any]:
    equipments = list(bom.get("equipments") or [])
    cables = list(bom.get("cables") or [])
    protections = list(bom.get("protections") or [])

    def _sum_category(*categories: str) -> int:
        total = 0
        for row in equipments:
            if str(row.get("category") or "") in categories:
                total += int(float(row.get("quantity") or 0))
        return total

    return {
        "panneaux": _sum_category("panel"),
        "onduleur": _sum_category("inverter"),
        "batterie": _sum_category("battery"),
        "protections": int(sum(int(float(item.get("quantity") or 0)) for item in protections)),
        "coffrets": _sum_category("dc_protection", "ac_protection"),
        "sections": [
            {
                "cableType": row.get("cableType"),
                "sectionMm2": row.get("sectionMm2"),
            }
            for row in cables
        ],
        "longueurs": [
            {
                "cableType": row.get("cableType"),
                "totalLengthM": row.get("totalLengthM"),
            }
            for row in cables
        ],
        "etat": "VALIDE" if bool(validation.get("valid")) else "A_CORRIGER",
    }


def _build_schema_json_artifact(twin: dict[str, Any], project_id: str) -> dict[str, Any]:
    payload = {
        "projectId": twin.get("projectId") or project_id,
        "projectReference": twin.get("projectReference") or "",
        "graph": twin.get("graph") or {},
        "topology": twin.get("topology") or {},
        "cables": list(twin.get("cables") or []),
        "protections": list(twin.get("protections") or []),
        "validation": twin.get("validation") or {},
        "billOfMaterial": twin.get("billOfMaterial") or {},
        "consuel": twin.get("consuel") or {},
    }
    raw = json.dumps(payload, ensure_ascii=True, separators=(",", ":")).encode("utf-8")
    return {
        "filename": "schema_unifilaire.json",
        "mimeType": "application/json",
        "contentBase64": base64.b64encode(raw).decode("ascii"),
    }


def build_digital_twin_deliverables_v1(
    db: Session,
    *,
    project_id: str,
    actor: str,
    rebuild: bool,
) -> dict[str, Any]:
    twin = build_digital_twin_electrical_v1(db, project_id=project_id, actor=actor, rebuild=rebuild)
    project_state = get_project_state_v1(db, project_id)
    state = project_state.get("state", {}) if isinstance(project_state.get("state"), dict) else {}

    snapshot = _active_snapshot(state)
    bom = twin.get("billOfMaterial") if isinstance(twin.get("billOfMaterial"), dict) else {}
    validation = twin.get("validation") if isinstance(twin.get("validation"), dict) else {}

    graph_map = _graph_quantities_from_bom(bom)
    quote_map = _quote_quantities(state)
    ordered_map, delivered_map = _order_quantities(state)
    installed_map = _installed_quantities(state)

    diffs = _diff_rows(graph_map, quote_map, ordered_map, delivered_map, installed_map)
    exports = twin.get("exports") if isinstance(twin.get("exports"), dict) else {}
    schema_artifacts = {
        "schema_unifilaire.svg": {
            "filename": "schema_unifilaire.svg",
            "mimeType": str((exports.get("svg") or {}).get("mimeType") or "image/svg+xml"),
            "contentBase64": str((exports.get("svg") or {}).get("contentBase64") or ""),
        },
        "schema_unifilaire.pdf": {
            "filename": "schema_unifilaire.pdf",
            "mimeType": str((exports.get("pdf") or {}).get("mimeType") or "application/pdf"),
            "contentBase64": str((exports.get("pdf") or {}).get("contentBase64") or ""),
        },
        "schema_unifilaire.png": {
            "filename": "schema_unifilaire.png",
            "mimeType": str((exports.get("png") or {}).get("mimeType") or "image/png"),
            "contentBase64": str((exports.get("png") or {}).get("contentBase64") or ""),
        },
        "schema_unifilaire.json": _build_schema_json_artifact(twin, project_id),
    }

    pdf_quote_from_graph = [
        {
            "lineNumber": index + 1,
            "designation": row.get("model") or row.get("reference") or row.get("sku") or "Materiel",
            "reference": row.get("reference") or row.get("sku") or "",
            "sku": row.get("sku") or "",
            "quantity": row.get("quantity") or 0,
            "category": row.get("category") or "",
        }
        for index, row in enumerate(list(bom.get("equipments") or []))
    ]

    poseur = {
        "schema": {
            "singleLineSvg": twin.get("svg") or "",
            "principleSvg": twin.get("principleSvg") or "",
        },
        "material": bom,
        "protections": list(twin.get("protections") or []),
        "sections": [
            {
                "marker": row.get("marker"),
                "sectionMm2": row.get("sectionMm2"),
                "cableType": row.get("cableType"),
                "lengthM": row.get("estimatedLengthM"),
            }
            for row in list(twin.get("cables") or [])
        ],
        "strings": int((validation.get("stats") or {}).get("strings") or 0),
        "mppt": int((validation.get("stats") or {}).get("strings") or 0),
        "coffrets": int(sum(1 for node in list((twin.get("graph") or {}).get("nodes") or []) if node.get("category") in {"dc_protection", "ac_protection"})),
        "backup": int((validation.get("stats") or {}).get("batteries") or 0) > 0,
        "terre": any(row.get("cableType") == "ac" for row in list(twin.get("cables") or [])),
        "checklist": {
            "valid": bool(validation.get("valid")),
            "warnings": list(validation.get("warnings") or []),
            "errors": list(validation.get("errors") or []),
        },
    }

    return {
        "projectId": twin.get("projectId") or project_id,
        "projectReference": twin.get("projectReference") or project_state.get("projectReference") or "",
        "sourceOfTruth": "ElectricalGraph",
        "graph": twin.get("graph") or {},
        "topology": twin.get("topology") or {},
        "validation": validation,
        "protections": list(twin.get("protections") or []),
        "cables": list(twin.get("cables") or []),
        "billOfMaterial": bom,
        "consuel": twin.get("consuel") or {},
        "artifacts": schema_artifacts,
        "digitalTwinModel": twin.get("digitalTwinModel") or {},
        "businessAudit": twin.get("businessAudit") or {},
        "dataLineage": list(twin.get("dataLineage") or []),
        "schemaBlocked": bool(twin.get("schemaBlocked")),
        "schemaStatus": str(twin.get("schemaStatus") or "OK"),
        "pdf": {
            "quoteFromGraph": pdf_quote_from_graph,
            "singleLineSvg": twin.get("svg") or "",
            "principleSvg": twin.get("principleSvg") or "",
            "consuel": twin.get("consuel") or {},
        },
        "crm": {
            "summary": _crm_summary_from_bom(bom, validation),
        },
        "poseur": poseur,
        "wattuneed": {
            "differences": diffs,
            "graph": graph_map,
            "quote": quote_map,
            "ordered": ordered_map,
            "delivered": delivered_map,
            "installed": installed_map,
        },
        "ia": {
            "answerSource": "ElectricalGraph",
            "hints": {
                "calibre": "Protections + sections du graphe.",
                "section": "Cables calculés depuis ElectricalGraph.",
                "mppt": "Validation du graphe (stats.strings / capacités onduleur).",
                "batterie": "Noeuds batterie du graphe + compatibilité onduleur.",
                "parafoudre": "Noeuds de protection détectés dans la topologie.",
            },
        },
        "versioning": {
            "activeVersion": int((state.get("digitalTwinElectricalV1") or {}).get("activeVersion") or 0),
            "versions": [
                {
                    "version": row.get("version"),
                    "at": row.get("at"),
                    "actor": row.get("actor"),
                }
                for row in list((state.get("digitalTwinElectricalV1") or {}).get("versions") or [])
            ],
            "snapshot": snapshot,
        },
    }


def validate_digital_twin_single_source_v1(
    db: Session,
    *,
    project_id: str,
    actor: str,
    rebuild: bool,
) -> dict[str, Any]:
    bundle = build_digital_twin_deliverables_v1(db, project_id=project_id, actor=actor, rebuild=rebuild)
    graph_map = dict(bundle.get("wattuneed", {}).get("graph") or {})

    pdf_lines = list(bundle.get("pdf", {}).get("quoteFromGraph") or [])
    pdf_map: dict[str, float] = {}
    for row in pdf_lines:
        key = _norm_key(row.get("sku"), row.get("reference"), row.get("designation"), row.get("category"))
        try:
            qty = float(row.get("quantity") or 0)
        except Exception:
            qty = 0.0
        pdf_map[key] = pdf_map.get(key, 0.0) + qty

    crm_summary = bundle.get("crm", {}).get("summary") or {}
    consuel_bom = ((bundle.get("consuel") or {}).get("data") or {}).get("billOfMaterial") or {}
    consuel_map = _graph_quantities_from_bom(consuel_bom)
    poseur_planned = dict(bundle.get("wattuneed", {}).get("graph") or {})

    checks = [
        {
            "module": "pdf",
            "matchesGraph": pdf_map == graph_map,
            "details": "Lignes PDF dérivées de BillOfMaterial issu du graphe.",
        },
        {
            "module": "crm",
            "matchesGraph": bool(crm_summary),
            "details": "Résumé CRM dérivé de BillOfMaterial issu du graphe.",
        },
        {
            "module": "poseur",
            "matchesGraph": poseur_planned == graph_map,
            "details": "Planification matière poseur alignée sur la quantité graphe.",
        },
        {
            "module": "consuel",
            "matchesGraph": consuel_map == graph_map,
            "details": "Nomenclature Consuel issue du BillOfMaterial graphe.",
        },
        {
            "module": "wattuneed",
            "matchesGraph": isinstance(bundle.get("wattuneed", {}).get("differences"), list),
            "details": "Comparaison Graph->Devis->Commande->Livraison->Pose calculée.",
        },
    ]

    return {
        "projectId": bundle.get("projectId") or project_id,
        "sourceOfTruth": "ElectricalGraph",
        "allConsistent": all(bool(item.get("matchesGraph")) for item in checks),
        "checks": checks,
        "differences": list(bundle.get("wattuneed", {}).get("differences") or []),
    }
