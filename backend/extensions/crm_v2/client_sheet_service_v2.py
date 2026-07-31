from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from backend.orchestrator.project_orchestrator_v1 import apply_project_state_patch_v1, get_project_state_v1

CLIENT_SHEET_V2_TABS: list[dict[str, str]] = [
    {"key": "crm", "label": "Informations client"},
    {"key": "study", "label": "Étude"},
    {"key": "quotation", "label": "Devis"},
    {"key": "wattuneed", "label": "Commande Wattuneed"},
    {"key": "material", "label": "Matériel"},
    {"key": "installation", "label": "Dossier poseur"},
    {"key": "planning", "label": "Planning"},
    {"key": "photos", "label": "Photos"},
    {"key": "billing", "label": "Facturation"},
    {"key": "payments", "label": "Paiements"},
    {"key": "sav", "label": "SAV"},
    {"key": "documents", "label": "Documents"},
    {"key": "emails", "label": "E-mails"},
    {"key": "history", "label": "Historique"},
    {"key": "assistantIa", "label": "Assistant IA"},
]

TAB_TO_STATE_KEY: dict[str, str] = {
    "crm": "crm",
    "study": "study",
    "quotation": "quotation",
    "wattuneed": "wattuneed",
    "material": "material",
    "installation": "installation",
    "planning": "planning",
    "photos": "installation",
    "billing": "billing",
    "payments": "payments",
    "sav": "sav",
    "documents": "documents",
    "emails": "documents",
    "history": "metadata",
    "assistantIa": "assistantIa",
}

TAB_TO_EVENT_V1: dict[str, str] = {
    "crm": "client.updated",
    "study": "study.updated",
    "quotation": "quotation.sent",
    "wattuneed": "wattuneed.synced",
    "material": "material.received",
    "installation": "installation.scheduled",
    "planning": "planning.created",
    "photos": "installation.done",
    "billing": "billing.invoice.created",
    "payments": "payment.received",
    "sav": "sav.ticket.created",
    "documents": "documents.updated",
    "emails": "emails.synced",
    "history": "timeline.updated",
    "assistantIa": "assistant.synced",
}


def _tab_keys() -> set[str]:
    return {item["key"] for item in CLIENT_SHEET_V2_TABS}


def get_client_sheet_v2(db: Session, project_id: str) -> dict[str, Any]:
    payload = get_project_state_v1(db, project_id)
    state = payload.get("state", {})

    tabs_data: dict[str, Any] = {}
    for tab in CLIENT_SHEET_V2_TABS:
        key = tab["key"]
        state_key = TAB_TO_STATE_KEY[key]
        if key == "photos":
            tabs_data[key] = {"photos": state.get("installation", {}).get("photos", [])}
        elif key == "emails":
            tabs_data[key] = {"emails": state.get("documents", {}).get("emails", [])}
        elif key == "history":
            tabs_data[key] = {"metadata": state.get("metadata", {})}
        else:
            tabs_data[key] = state.get(state_key, {})

    return {
        "projectId": payload["projectId"],
        "projectReference": payload["projectReference"],
        "version": payload["version"],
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
    if tab_key == "photos":
        patch = {"installation": {"photos": payload.get("photos", [])}}
    elif tab_key == "emails":
        patch = {"documents": {"emails": payload.get("emails", [])}}
    elif tab_key == "history":
        patch = {"metadata": payload}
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
