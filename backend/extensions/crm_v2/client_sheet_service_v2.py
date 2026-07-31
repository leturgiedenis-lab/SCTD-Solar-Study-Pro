from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy.orm import Session

from backend.orchestrator.project_orchestrator_v1 import apply_project_state_patch_v1, get_project_state_v1

CLIENT_SHEET_V2_TABS: list[dict[str, str]] = [
    {"key": "client", "label": "Client"},
    {"key": "study", "label": "Étude"},
    {"key": "layout", "label": "Calepinage"},
    {"key": "quotation", "label": "Devis"},
    {"key": "singleLine", "label": "Schéma unifilaire"},
    {"key": "wattuneed", "label": "Commande Wattuneed"},
    {"key": "material", "label": "Matériel"},
    {"key": "installer", "label": "Dossier poseur"},
    {"key": "planning", "label": "Planning"},
    {"key": "billing", "label": "Facturation"},
    {"key": "payments", "label": "Paiements"},
    {"key": "sav", "label": "SAV"},
    {"key": "documents", "label": "Documents"},
    {"key": "history", "label": "Historique"},
    {"key": "assistantIa", "label": "Assistant IA"},
]

TAB_TO_STATE_KEY: dict[str, str] = {
    "client": "crm",
    "study": "study",
    "layout": "layout",
    "quotation": "quotation",
    "singleLine": "digitalTwinElectricalV1",
    "wattuneed": "wattuneed",
    "material": "material",
    "installer": "installation",
    "planning": "planning",
    "billing": "billing",
    "payments": "payments",
    "sav": "sav",
    "documents": "documents",
    "history": "metadata",
    "assistantIa": "assistantIa",
}

TAB_TO_EVENT_V1: dict[str, str] = {
    "client": "client.updated",
    "study": "study.updated",
    "layout": "layout.updated",
    "quotation": "quotation.sent",
    "singleLine": "single-line-v2.rebuilt",
    "wattuneed": "wattuneed.synced",
    "material": "material.received",
    "installer": "installation.scheduled",
    "planning": "planning.created",
    "billing": "billing.invoice.created",
    "payments": "payment.received",
    "sav": "sav.ticket.created",
    "documents": "documents.updated",
    "history": "timeline.updated",
    "assistantIa": "assistant.synced",
}


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _build_header_v2(state: dict[str, Any], project_reference: str) -> dict[str, Any]:
    crm = state.get("crm", {}) if isinstance(state.get("crm"), dict) else {}
    metadata = state.get("metadata", {}) if isinstance(state.get("metadata"), dict) else {}
    full_name = str(crm.get("fullName") or "").strip()
    if not full_name:
        full_name = " ".join([str(crm.get("firstName") or "").strip(), str(crm.get("lastName") or "").strip()]).strip()

    alert_tokens: list[str] = []
    if state.get("sav"):
        alert_tokens.append("SAV")
    if state.get("payments"):
        alert_tokens.append("Paiements")
    if state.get("wattuneed"):
        alert_tokens.append("Fournisseur")

    return {
        "photo": crm.get("photo") or "",
        "firstName": crm.get("firstName") or crm.get("prenom") or "",
        "lastName": crm.get("lastName") or crm.get("nom") or "",
        "fullName": full_name or "Client",
        "reference": project_reference,
        "salesOwner": crm.get("salesOwner") or crm.get("responsible") or "",
        "status": metadata.get("projectStatus") or crm.get("status") or "BROUILLON",
        "createdAt": metadata.get("createdAt") or "",
        "lastActivity": metadata.get("updatedAt") or _iso_now(),
        "alerts": alert_tokens,
        "progression": metadata.get("progression") or 0,
    }


def _build_sidebar_v2(state: dict[str, Any], header: dict[str, Any]) -> dict[str, Any]:
    payments = state.get("payments", {}) if isinstance(state.get("payments"), dict) else {}
    tasks = state.get("planning", {}) if isinstance(state.get("planning"), dict) else {}
    sav = state.get("sav", {}) if isinstance(state.get("sav"), dict) else {}

    notif = []
    if sav:
        notif.append("SAV ouvert")
    if payments:
        notif.append("Paiements à suivre")

    return {
        "status": header.get("status") or "BROUILLON",
        "alerts": header.get("alerts") or [],
        "tasks": tasks.get("tasks") or [],
        "notifications": notif,
        "synchronization": "ProjectState -> EventBus -> CRM/PDF/Planning/Facturation/Paiements/SAV",
        "lastBackup": state.get("metadata", {}).get("lastBackup") if isinstance(state.get("metadata"), dict) else None,
    }


def _tab_keys() -> set[str]:
    return {item["key"] for item in CLIENT_SHEET_V2_TABS}


def _active_twin_snapshot_v1(state: dict[str, Any]) -> dict[str, Any]:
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


def _material_tab_from_bom_v1(state: dict[str, Any]) -> dict[str, Any]:
    snapshot = _active_twin_snapshot_v1(state)
    bom = snapshot.get("billOfMaterial") if isinstance(snapshot.get("billOfMaterial"), dict) else {}
    validation = snapshot.get("validation") if isinstance(snapshot.get("validation"), dict) else {}
    if not bom:
        return state.get("material", {}) if isinstance(state.get("material"), dict) else {}

    equipments = list(bom.get("equipments") or [])
    cables = list(bom.get("cables") or [])
    protections = list(bom.get("protections") or [])

    def _sum_category(*categories: str) -> int:
        total = 0
        for row in equipments:
            if str(row.get("category") or "") in categories:
                try:
                    total += int(float(row.get("quantity") or 0))
                except Exception:
                    continue
        return total

    return {
        "source": "BillOfMaterial",
        "panneaux": _sum_category("panel"),
        "onduleur": _sum_category("inverter"),
        "batterie": _sum_category("battery"),
        "protections": int(sum(int(float(row.get("quantity") or 0)) for row in protections)),
        "coffrets": _sum_category("dc_protection", "ac_protection"),
        "sections": [
            {
                "cableType": row.get("cableType"),
                "sectionMm2": row.get("sectionMm2"),
                "totalLengthM": row.get("totalLengthM"),
            }
            for row in cables
        ],
        "etat": "VALIDE" if bool(validation.get("valid")) else "A_CORRIGER",
        "billOfMaterial": bom,
    }


def get_client_sheet_v2(db: Session, project_id: str) -> dict[str, Any]:
    payload = get_project_state_v1(db, project_id)
    state = payload.get("state", {})
    header = _build_header_v2(state, payload.get("projectReference") or "")
    sidebar = _build_sidebar_v2(state, header)

    tabs_data: dict[str, Any] = {}
    for tab in CLIENT_SHEET_V2_TABS:
        key = tab["key"]
        state_key = TAB_TO_STATE_KEY[key]
        if key == "singleLine":
            tabs_data[key] = state.get("digitalTwinElectricalV1", {})
        elif key == "client":
            tabs_data[key] = state.get("crm", {})
        elif key == "layout":
            tabs_data[key] = state.get("layout", {})
        elif key == "material":
            tabs_data[key] = _material_tab_from_bom_v1(state)
        elif key == "installer":
            tabs_data[key] = state.get("installation", {})
        elif key == "history":
            tabs_data[key] = {"metadata": state.get("metadata", {})}
        else:
            tabs_data[key] = state.get(state_key, {})

    return {
        "projectId": payload["projectId"],
        "projectReference": payload["projectReference"],
        "version": payload["version"],
        "header": header,
        "sidebar": sidebar,
        "tabs": CLIENT_SHEET_V2_TABS,
        "data": tabs_data,
    }


def patch_client_sheet_tab_v2(
    db: Session,
    *,
    project_id: str,
    tab_key: str,
    actor: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    if tab_key not in _tab_keys():
        raise ValueError("Onglet inconnu pour la fiche client V2.")

    state_key = TAB_TO_STATE_KEY[tab_key]
    event_type = TAB_TO_EVENT_V1.get(tab_key, "crm.synced")

    # Adapter writes into existing ProjectState V1 keys to avoid any structure break.
    if tab_key == "history":
        patch = {"metadata": payload}
    elif tab_key == "singleLine":
        patch = {"digitalTwinElectricalV1": payload}
    elif tab_key == "installer":
        patch = {"installation": payload}
    elif tab_key == "client":
        patch = {"crm": payload}
    elif tab_key == "layout":
        patch = {"layout": payload}
    else:
        patch = {state_key: payload}

    result = apply_project_state_patch_v1(
        db,
        project_id=project_id,
        source_module="crm_v2",
        event_type=event_type,
        actor=actor,
        changes=patch,
        payload={"tabKey": tab_key, "origin": "client-sheet-v2"},
    )
    return {
        "projectId": result["projectId"],
        "version": result["version"],
        "eventType": result["eventType"],
        "tabKey": tab_key,
        "actions": result.get("actions", []),
    }
