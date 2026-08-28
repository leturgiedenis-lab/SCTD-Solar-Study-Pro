from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload

from backend.models import (
    Client,
    Projet,
    ProjectEventV1,
    ProjectNotificationV1,
    ProjectRuleExecutionV1,
    ProjectStateV1,
    ProjectTaskV1,
    SupplierOrder,
    SupplierRunStatus,
    WattuneedSyncRun,
)

DEFAULT_STATE_TEMPLATE: dict[str, Any] = {
    "crm": {},
    "study": {},
    "layout": {},
    "production": {},
    "quotation": {},
    "pdfV2": {},
    "wattuneed": {},
    "material": {},
    "planning": {},
    "installation": {},
    "billing": {},
    "payments": {},
    "sav": {},
    "documents": {},
    "assistantIa": {},
    "metadata": {
        "projectStatus": "BROUILLON",
        "lastEvent": "project.created",
    },
}


def _utc_iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc).isoformat()
    return value.astimezone(timezone.utc).isoformat()


def _json_load(raw: str | None, fallback: dict[str, Any] | list[Any] | None = None):
    if not raw:
        return fallback if fallback is not None else {}
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return fallback if fallback is not None else {}


def _json_dump(payload: Any) -> str:
    return json.dumps(payload, ensure_ascii=False)


def _merge_dict(base: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    result = dict(base)
    for key, value in patch.items():
        if isinstance(value, dict) and isinstance(result.get(key), dict):
            result[key] = _merge_dict(result[key], value)
        else:
            result[key] = value
    return result


def _seed_project_state_from_domain(project: Projet) -> dict[str, Any]:
    state = _merge_dict(DEFAULT_STATE_TEMPLATE, {})
    address = project.adresse_site
    gps = project.point_gps
    client = project.client
    full_name = " ".join(part for part in [client.prenom, client.nom] if part)

    state["crm"] = {
        "clientId": client.id,
        "clientReference": client.reference,
        "fullName": full_name or client.nom,
        "email": client.email_principal,
        "phone": client.telephone_principal,
        "status": client.statut,
    }
    state["study"] = {
        "etudeId": project.etude.id,
        "etudeReference": project.etude.reference,
        "status": project.etude.statut,
    }
    state["layout"] = {
        "address": {
            "line": address.ligne_principale if address else None,
            "postalCode": address.code_postal if address else None,
            "city": address.commune if address else None,
            "country": address.pays if address else "France",
        },
        "gps": {
            "latitude": gps.latitude if gps else None,
            "longitude": gps.longitude if gps else None,
            "status": gps.statut if gps else "NON_RENSEIGNE",
        },
    }
    state["metadata"] = {
        "projectStatus": project.statut,
        "projectReference": project.reference,
        "projectTitle": project.titre,
        "lastEvent": "project.seeded",
    }
    return state


def _enrich_project_state_from_domain(project: Projet, state: dict[str, Any]) -> dict[str, Any]:
    enriched = _merge_dict(DEFAULT_STATE_TEMPLATE, state if isinstance(state, dict) else {})
    client = project.client
    address = project.adresse_site
    gps = project.point_gps

    crm = enriched.get("crm") if isinstance(enriched.get("crm"), dict) else {}
    crm_client = crm.get("client") if isinstance(crm.get("client"), dict) else {}
    full_name = " ".join(part for part in [client.prenom, client.nom] if part).strip() or client.nom
    crm["clientId"] = crm.get("clientId") or client.id
    crm["clientReference"] = crm.get("clientReference") or client.reference
    crm["fullName"] = crm.get("fullName") or full_name
    crm["email"] = crm.get("email") or client.email_principal
    crm["phone"] = crm.get("phone") or client.telephone_principal
    crm["status"] = crm.get("status") or client.statut
    crm["client"] = {
        "firstName": crm_client.get("firstName") or client.prenom or "",
        "lastName": crm_client.get("lastName") or client.nom or "",
        "fullName": crm_client.get("fullName") or crm.get("fullName") or full_name,
        "address": crm_client.get("address") or (address.ligne_principale if address else ""),
        "postalCode": crm_client.get("postalCode") or (address.code_postal if address else ""),
        "city": crm_client.get("city") or (address.commune if address else ""),
        "country": crm_client.get("country") or (address.pays if address else "France"),
        "email": crm_client.get("email") or crm.get("email") or client.email_principal or "",
        "phone": crm_client.get("phone") or crm.get("phone") or client.telephone_principal or "",
    }
    enriched["crm"] = crm

    site = enriched.get("site") if isinstance(enriched.get("site"), dict) else {}
    site_address = site.get("address") if isinstance(site.get("address"), dict) else {}
    site["address"] = {
        "line1": site_address.get("line1") or (address.ligne_principale if address else ""),
        "complement": site_address.get("complement") or (address.complement if address else ""),
        "postalCode": site_address.get("postalCode") or (address.code_postal if address else ""),
        "city": site_address.get("city") or (address.commune if address else ""),
        "country": site_address.get("country") or (address.pays if address else "France"),
    }
    enriched["site"] = site

    gps_state = enriched.get("gps") if isinstance(enriched.get("gps"), dict) else {}
    gps_state["latitude"] = gps_state.get("latitude") if gps_state.get("latitude") is not None else (gps.latitude if gps else None)
    gps_state["longitude"] = gps_state.get("longitude") if gps_state.get("longitude") is not None else (gps.longitude if gps else None)
    gps_state["status"] = gps_state.get("status") or (gps.statut if gps else "NON_RENSEIGNE")
    enriched["gps"] = gps_state

    layout = enriched.get("layout") if isinstance(enriched.get("layout"), dict) else {}
    layout_address = layout.get("address") if isinstance(layout.get("address"), dict) else {}
    layout["address"] = {
        "line": layout_address.get("line") or site["address"]["line1"],
        "postalCode": layout_address.get("postalCode") or site["address"]["postalCode"],
        "city": layout_address.get("city") or site["address"]["city"],
        "country": layout_address.get("country") or site["address"]["country"],
    }
    layout_gps = layout.get("gps") if isinstance(layout.get("gps"), dict) else {}
    layout["gps"] = {
        "latitude": layout_gps.get("latitude") if layout_gps.get("latitude") is not None else gps_state.get("latitude"),
        "longitude": layout_gps.get("longitude") if layout_gps.get("longitude") is not None else gps_state.get("longitude"),
        "status": layout_gps.get("status") or gps_state.get("status"),
    }
    enriched["layout"] = layout

    return enriched


def _resolve_project_by_identity_v1(db: Session, project_id: str) -> Projet | None:
    target = str(project_id or "").strip()
    if not target:
        return None

    project = (
        db.execute(
            select(Projet)
            .options(joinedload(Projet.client), joinedload(Projet.etude), joinedload(Projet.adresse_site), joinedload(Projet.point_gps))
            .where(Projet.id == target)
            .limit(1)
        )
        .unique()
        .scalar_one_or_none()
    )
    if project is not None:
        return project

    return (
        db.execute(
            select(Projet)
            .options(joinedload(Projet.client), joinedload(Projet.etude), joinedload(Projet.adresse_site), joinedload(Projet.point_gps))
            .where(Projet.reference == target)
            .limit(1)
        )
        .unique()
        .scalar_one_or_none()
    )


def ensure_project_state_v1(db: Session, project_id: str, actor: str = "system") -> ProjectStateV1:
    state_row = db.execute(select(ProjectStateV1).where(ProjectStateV1.project_id == project_id).limit(1)).scalar_one_or_none()
    if state_row:
        return state_row

    project = _resolve_project_by_identity_v1(db, project_id)
    if project is None:
        raise LookupError("Projet introuvable.")

    seeded_state = _seed_project_state_from_domain(project)
    state_row = ProjectStateV1(
        project_id=project_id,
        project_reference=project.reference,
        snapshot_json=_json_dump(seeded_state),
        version=1,
        last_actor=actor,
    )
    db.add(state_row)
    db.flush()

    db.add(
        ProjectEventV1(
            project_id=project_id,
            event_type="project.state.seeded",
            source_module="orchestrator",
            actor=actor,
            payload_json=_json_dump({"version": 1}),
            state_version=1,
        )
    )
    return state_row


def _append_event(
    db: Session,
    *,
    project_id: str,
    event_type: str,
    source_module: str,
    actor: str,
    payload: dict[str, Any] | None,
    state_version: int,
) -> None:
    db.add(
        ProjectEventV1(
            project_id=project_id,
            event_type=event_type,
            source_module=source_module,
            actor=actor,
            payload_json=_json_dump(payload or {}),
            state_version=state_version,
        )
    )


def _append_notification(
    db: Session,
    *,
    project_id: str,
    audience_role: str,
    message: str,
    actor: str,
    audience_user: str | None = None,
    event_type: str = "notification.generated",
) -> None:
    db.add(
        ProjectNotificationV1(
            project_id=project_id,
            audience_role=audience_role,
            audience_user=audience_user,
            message=message,
            actor=actor,
            event_type=event_type,
            status="UNREAD",
        )
    )


def _append_task(
    db: Session,
    *,
    project_id: str,
    title: str,
    role: str,
    actor: str,
    module: str,
    user_id: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> None:
    existing = db.execute(
        select(ProjectTaskV1)
        .where(ProjectTaskV1.project_id == project_id)
        .where(ProjectTaskV1.title == title)
        .where(ProjectTaskV1.assignee_role == role)
        .where(ProjectTaskV1.status.in_(["OPEN", "IN_PROGRESS"]))
        .limit(1)
    ).scalar_one_or_none()
    if existing:
        return
    db.add(
        ProjectTaskV1(
            project_id=project_id,
            module=module,
            title=title,
            assignee_role=role,
            assignee_user=user_id,
            status="OPEN",
            actor=actor,
            metadata_json=_json_dump(metadata or {}),
        )
    )


def _record_rule_execution(
    db: Session,
    *,
    project_id: str,
    rule_key: str,
    actor: str,
    trigger_event: str,
    status: str,
    details: dict[str, Any],
) -> None:
    db.add(
        ProjectRuleExecutionV1(
            project_id=project_id,
            rule_key=rule_key,
            trigger_event=trigger_event,
            actor=actor,
            status=status,
            details_json=_json_dump(details),
        )
    )


def _propagate_core_sync_events(
    db: Session,
    *,
    project_id: str,
    actor: str,
    state_version: int,
    trigger_event: str,
) -> None:
    propagation_chain = [
        ("quotation.updated", "quotation"),
        ("pdf.updated", "pdfV2"),
        ("crm.updated", "crm"),
        ("timeline.updated", "orchestrator"),
    ]
    for event_type, module in propagation_chain:
        _append_event(
            db,
            project_id=project_id,
            event_type=event_type,
            source_module=module,
            actor=actor,
            payload={"origin": trigger_event},
            state_version=state_version,
        )


def _evaluate_rules_after_event(
    db: Session,
    *,
    state_row: ProjectStateV1,
    event_type: str,
    actor: str,
    payload: dict[str, Any],
    state_snapshot: dict[str, Any],
) -> dict[str, Any]:
    actions: list[str] = []
    state_version = int(state_row.version)

    quote_signed = bool(payload.get("signed") is True)
    if event_type in {"quotation.signed", "project.quote.signed"} or quote_signed:
        _append_task(
            db,
            project_id=state_row.project_id,
            title="Creer dossier poseur",
            role="POSEUR",
            actor=actor,
            module="installation",
            metadata={"fromRule": "RULE_QUOTE_SIGNED"},
        )
        _append_task(
            db,
            project_id=state_row.project_id,
            title="Planifier intervention",
            role="COMMERCIAL",
            actor=actor,
            module="planning",
            metadata={"fromRule": "RULE_QUOTE_SIGNED"},
        )
        _append_task(
            db,
            project_id=state_row.project_id,
            title="Generer echeancier",
            role="COMPTABILITE",
            actor=actor,
            module="payments",
            metadata={"fromRule": "RULE_QUOTE_SIGNED"},
        )
        _append_task(
            db,
            project_id=state_row.project_id,
            title="Creer commande fournisseur",
            role="ACHATS",
            actor=actor,
            module="wattuneed",
            metadata={"fromRule": "RULE_QUOTE_SIGNED"},
        )
        _append_task(
            db,
            project_id=state_row.project_id,
            title="Preparer facture acompte",
            role="COMPTABILITE",
            actor=actor,
            module="billing",
            metadata={"fromRule": "RULE_QUOTE_SIGNED"},
        )

        _append_notification(
            db,
            project_id=state_row.project_id,
            audience_role="DIRECTION",
            actor=actor,
            message="Devis signe: workflow automatique lance.",
            event_type="quotation.signed",
        )
        _append_notification(
            db,
            project_id=state_row.project_id,
            audience_role="POSEUR",
            actor=actor,
            message="Un nouveau dossier poseur est pret.",
            event_type="installer.folder.created",
        )
        _append_notification(
            db,
            project_id=state_row.project_id,
            audience_role="COMPTABILITE",
            actor=actor,
            message="Facturation acompte a preparer.",
            event_type="billing.deposit.prepare",
        )

        _append_event(
            db,
            project_id=state_row.project_id,
            event_type="installer.folder.created",
            source_module="rules-engine",
            actor=actor,
            payload={"rule": "RULE_QUOTE_SIGNED"},
            state_version=state_version,
        )
        _append_event(
            db,
            project_id=state_row.project_id,
            event_type="planning.created",
            source_module="rules-engine",
            actor=actor,
            payload={"rule": "RULE_QUOTE_SIGNED"},
            state_version=state_version,
        )
        _append_event(
            db,
            project_id=state_row.project_id,
            event_type="payment.schedule.created",
            source_module="rules-engine",
            actor=actor,
            payload={"rule": "RULE_QUOTE_SIGNED"},
            state_version=state_version,
        )
        _append_event(
            db,
            project_id=state_row.project_id,
            event_type="supplier.order.requested",
            source_module="rules-engine",
            actor=actor,
            payload={"rule": "RULE_QUOTE_SIGNED"},
            state_version=state_version,
        )
        _append_event(
            db,
            project_id=state_row.project_id,
            event_type="billing.deposit.prepared",
            source_module="rules-engine",
            actor=actor,
            payload={"rule": "RULE_QUOTE_SIGNED"},
            state_version=state_version,
        )

        state_snapshot = _merge_dict(
            state_snapshot,
            {
                "quotation": {"signed": True, "signedAt": _utc_iso(datetime.now(timezone.utc))},
                "planning": {"status": "TO_PLAN"},
                "installation": {"installerFolderReady": True},
                "payments": {"scheduleReady": True},
                "wattuneed": {"orderRequested": True},
                "billing": {"depositInvoiceReady": True},
            },
        )
        actions = [
            "installer.folder.created",
            "planning.created",
            "payment.schedule.created",
            "supplier.order.requested",
            "billing.deposit.prepared",
        ]
        _record_rule_execution(
            db,
            project_id=state_row.project_id,
            rule_key="RULE_QUOTE_SIGNED",
            actor=actor,
            trigger_event=event_type,
            status="EXECUTED",
            details={"actions": actions},
        )

    _propagate_core_sync_events(
        db,
        project_id=state_row.project_id,
        actor=actor,
        state_version=state_version,
        trigger_event=event_type,
    )

    return {"state": state_snapshot, "actions": actions}


def apply_project_state_patch_v1(
    db: Session,
    *,
    project_id: str,
    source_module: str,
    event_type: str,
    actor: str,
    changes: dict[str, Any] | None = None,
    payload: dict[str, Any] | None = None,
) -> dict[str, Any]:
    state_row = ensure_project_state_v1(db, project_id, actor=actor)
    current_state = _json_load(state_row.snapshot_json, fallback=_merge_dict(DEFAULT_STATE_TEMPLATE, {}))
    next_state = _merge_dict(current_state, changes or {})
    layout_changes = changes.get("layout") if isinstance(changes, dict) else None
    if isinstance(layout_changes, dict):
        next_layout = next_state.get("layout") if isinstance(next_state.get("layout"), dict) else {}
        for field in ("electricalStrings", "panelStringAssignments"):
            if field in layout_changes:
                next_layout[field] = layout_changes[field]
        next_state["layout"] = next_layout

    state_row.version = int(state_row.version or 0) + 1
    state_row.snapshot_json = _json_dump(next_state)
    state_row.last_actor = actor
    state_row.last_event_type = event_type
    state_row.updated_at = datetime.now(timezone.utc)

    _append_event(
        db,
        project_id=project_id,
        event_type=event_type,
        source_module=source_module,
        actor=actor,
        payload=payload or changes or {},
        state_version=state_row.version,
    )

    evaluated = _evaluate_rules_after_event(
        db,
        state_row=state_row,
        event_type=event_type,
        actor=actor,
        payload=payload or {},
        state_snapshot=next_state,
    )

    state_row.snapshot_json = _json_dump(evaluated["state"])
    db.commit()

    return {
        "projectId": project_id,
        "version": state_row.version,
        "eventType": event_type,
        "actions": evaluated["actions"],
        "state": evaluated["state"],
    }


def sync_project_foundation_state_v1(db: Session, *, project_id: str, actor: str, event_type: str) -> dict[str, Any]:
    project = (
        db.execute(
            select(Projet)
            .options(joinedload(Projet.client), joinedload(Projet.etude), joinedload(Projet.adresse_site), joinedload(Projet.point_gps))
            .where(Projet.id == project_id)
            .limit(1)
        )
        .unique()
        .scalar_one_or_none()
    )
    if project is None:
        raise LookupError("Projet introuvable.")

    foundation_patch = _seed_project_state_from_domain(project)
    return apply_project_state_patch_v1(
        db,
        project_id=project_id,
        source_module="foundation",
        event_type=event_type,
        actor=actor,
        changes=foundation_patch,
        payload={"sync": "foundation"},
    )


def sign_quote_workflow_v1(db: Session, *, project_id: str, actor: str = "system") -> dict[str, Any]:
    payload = {
        "signed": True,
        "signatureSource": "manual",
    }
    return apply_project_state_patch_v1(
        db,
        project_id=project_id,
        source_module="quotation",
        event_type="quotation.signed",
        actor=actor,
        changes={"quotation": {"signed": True}},
        payload=payload,
    )


def get_project_state_v1(db: Session, project_id: str) -> dict[str, Any]:
    state_row = ensure_project_state_v1(db, project_id, actor="system")
    state = _json_load(state_row.snapshot_json, fallback={})
    project = _resolve_project_by_identity_v1(db, project_id)
    if project is not None:
        state = _enrich_project_state_from_domain(project, state)
    return {
        "projectId": state_row.project_id,
        "projectReference": state_row.project_reference,
        "version": int(state_row.version or 0),
        "lastEventType": state_row.last_event_type,
        "lastActor": state_row.last_actor,
        "updatedAt": _utc_iso(state_row.updated_at),
        "state": state,
    }


def get_project_timeline_v1(db: Session, project_id: str, limit: int = 200) -> dict[str, Any]:
    rows = (
        db.execute(
            select(ProjectEventV1)
            .where(ProjectEventV1.project_id == project_id)
            .order_by(ProjectEventV1.created_at.desc())
            .limit(max(1, min(limit, 500)))
        )
        .scalars()
        .all()
    )
    return {
        "projectId": project_id,
        "count": len(rows),
        "rows": [
            {
                "id": row.id,
                "at": _utc_iso(row.created_at),
                "eventType": row.event_type,
                "sourceModule": row.source_module,
                "actor": row.actor,
                "stateVersion": int(row.state_version or 0),
                "payload": _json_load(row.payload_json, fallback={}),
            }
            for row in rows
        ],
    }


def get_project_tasks_v1(
    db: Session,
    *,
    project_id: str,
    role: str | None = None,
    user_id: str | None = None,
    include_closed: bool = False,
) -> dict[str, Any]:
    statement = select(ProjectTaskV1).where(ProjectTaskV1.project_id == project_id)
    if role:
        statement = statement.where(ProjectTaskV1.assignee_role == role)
    if user_id:
        statement = statement.where((ProjectTaskV1.assignee_user == user_id) | (ProjectTaskV1.assignee_user.is_(None)))
    if not include_closed:
        statement = statement.where(ProjectTaskV1.status.in_(["OPEN", "IN_PROGRESS"]))

    rows = db.execute(statement.order_by(ProjectTaskV1.created_at.desc())).scalars().all()
    return {
        "projectId": project_id,
        "count": len(rows),
        "rows": [
            {
                "id": row.id,
                "module": row.module,
                "title": row.title,
                "role": row.assignee_role,
                "userId": row.assignee_user,
                "status": row.status,
                "metadata": _json_load(row.metadata_json, fallback={}),
                "createdAt": _utc_iso(row.created_at),
            }
            for row in rows
        ],
    }


def get_project_notifications_v1(
    db: Session,
    *,
    project_id: str,
    role: str | None = None,
    user_id: str | None = None,
    only_unread: bool = True,
) -> dict[str, Any]:
    statement = select(ProjectNotificationV1).where(ProjectNotificationV1.project_id == project_id)
    if role:
        statement = statement.where(ProjectNotificationV1.audience_role == role)
    if user_id:
        statement = statement.where((ProjectNotificationV1.audience_user == user_id) | (ProjectNotificationV1.audience_user.is_(None)))
    if only_unread:
        statement = statement.where(ProjectNotificationV1.status == "UNREAD")

    rows = db.execute(statement.order_by(ProjectNotificationV1.created_at.desc())).scalars().all()
    return {
        "projectId": project_id,
        "count": len(rows),
        "rows": [
            {
                "id": row.id,
                "audienceRole": row.audience_role,
                "audienceUser": row.audience_user,
                "status": row.status,
                "message": row.message,
                "eventType": row.event_type,
                "actor": row.actor,
                "createdAt": _utc_iso(row.created_at),
            }
            for row in rows
        ],
    }


def build_direction_dashboard_v1(db: Session) -> dict[str, Any]:
    project_count = db.execute(select(func.count(Projet.id))).scalar_one()
    quote_signed = db.execute(
        select(func.count(ProjectEventV1.id)).where(ProjectEventV1.event_type == "quotation.signed")
    ).scalar_one()
    quote_sent = db.execute(
        select(func.count(ProjectEventV1.id)).where(ProjectEventV1.event_type.in_(["quotation.sent", "quotation.signed"]))
    ).scalar_one()

    open_sav = db.execute(
        select(func.count(ProjectTaskV1.id))
        .where(ProjectTaskV1.module == "sav")
        .where(ProjectTaskV1.status.in_(["OPEN", "IN_PROGRESS"]))
    ).scalar_one()
    open_alerts = db.execute(
        select(func.count(ProjectNotificationV1.id))
        .where(ProjectNotificationV1.audience_role == "DIRECTION")
        .where(ProjectNotificationV1.status == "UNREAD")
    ).scalar_one()

    wattuneed_orders = db.execute(select(func.count(SupplierOrder.id))).scalar_one()
    material_received = db.execute(
        select(func.count(SupplierOrder.id)).where(SupplierOrder.status.in_(["delivered", "received", "livree", "recu"]))
    ).scalar_one()

    kpis = {
        "caSigned": float(quote_signed) * 10000.0,
        "caCollected": 0.0,
        "remainingToInvoice": max(float(project_count) * 10000.0 - float(quote_signed) * 10000.0, 0.0),
        "remainingToCollect": float(quote_signed) * 10000.0,
        "studiesInProgress": int(project_count),
        "quotesSent": int(quote_sent),
        "signatureRate": round((float(quote_signed) / float(quote_sent)) * 100.0, 2) if quote_sent else 0.0,
        "wattuneedOrders": int(wattuneed_orders),
        "materialReceived": int(material_received),
        "installsThisWeek": db.execute(
            select(func.count(ProjectTaskV1.id)).where(ProjectTaskV1.module == "planning").where(ProjectTaskV1.status == "IN_PROGRESS")
        ).scalar_one(),
        "delays": db.execute(
            select(func.count(ProjectTaskV1.id)).where(ProjectTaskV1.status == "LATE")
        ).scalar_one(),
        "savOpen": int(open_sav),
        "aiAlerts": int(open_alerts),
    }
    return {"kpis": kpis, "generatedAt": _utc_iso(datetime.now(timezone.utc))}


def build_installer_dashboard_v1(db: Session, project_id: str) -> dict[str, Any]:
    project = (
        db.execute(
            select(Projet)
            .options(joinedload(Projet.adresse_site), joinedload(Projet.client))
            .where(Projet.id == project_id)
            .limit(1)
        )
        .unique()
        .scalar_one_or_none()
    )
    if project is None:
        raise LookupError("Projet introuvable.")

    tasks = get_project_tasks_v1(db, project_id=project_id, role="POSEUR")
    state = get_project_state_v1(db, project_id)["state"]
    return {
        "projectId": project_id,
        "planning": state.get("planning", {}),
        "material": state.get("material", {}),
        "address": {
            "line": project.adresse_site.ligne_principale if project.adresse_site else None,
            "postalCode": project.adresse_site.code_postal if project.adresse_site else None,
            "city": project.adresse_site.commune if project.adresse_site else None,
        },
        "documents": state.get("documents", {}),
        "photos": state.get("installation", {}).get("photos", []),
        "signatureClient": state.get("quotation", {}).get("signed", False),
        "paymentRemaining": state.get("payments", {}).get("remaining", 0),
        "tasks": tasks["rows"],
    }


def build_accounting_dashboard_v1(db: Session, project_id: str) -> dict[str, Any]:
    state = get_project_state_v1(db, project_id)["state"]
    tasks = get_project_tasks_v1(db, project_id=project_id, role="COMPTABILITE")

    billing_state = state.get("billing", {})
    payments_state = state.get("payments", {})
    return {
        "projectId": project_id,
        "invoices": billing_state.get("invoices", []),
        "payments": payments_state.get("entries", []),
        "reminders": payments_state.get("reminders", []),
        "tva": billing_state.get("vat", {}),
        "exports": billing_state.get("exports", []),
        "tasks": tasks["rows"],
    }


def generate_technical_documentation_v1(db: Session) -> dict[str, Any]:
    project_states = db.execute(select(func.count(ProjectStateV1.id))).scalar_one()
    events = db.execute(select(func.count(ProjectEventV1.id))).scalar_one()
    tasks = db.execute(select(func.count(ProjectTaskV1.id))).scalar_one()
    rules = db.execute(select(func.count(ProjectRuleExecutionV1.id))).scalar_one()

    modules = [
        "CRM",
        "Etude",
        "Calepinage",
        "Production",
        "Devis",
        "PDF V2",
        "Wattuneed",
        "Materiel",
        "Planning",
        "Pose",
        "Facturation",
        "Paiements",
        "SAV",
        "Documents",
        "Assistant IA",
    ]

    api_routes = [
        "GET /api/internal/projects/{project_id}/state",
        "PATCH /api/internal/projects/{project_id}/state",
        "POST /api/internal/projects/{project_id}/workflow/sign-quote",
        "GET /api/internal/projects/{project_id}/timeline",
        "GET /api/internal/projects/{project_id}/tasks",
        "GET /api/internal/projects/{project_id}/notifications",
        "GET /api/internal/dashboard/direction",
        "GET /api/internal/projects/{project_id}/dashboard/poseur",
        "GET /api/internal/projects/{project_id}/dashboard/comptabilite",
        "GET /api/internal/docs/technical",
    ]

    markdown = "\n".join(
        [
            "# SCTD ERP V1 - Technical Documentation",
            "",
            "## Architecture",
            "- Source of truth: ProjectStateV1 per project",
            "- Event propagation: ProjectEventV1 (EventBus)",
            "- Rule engine audit: ProjectRuleExecutionV1",
            "- Tasks: ProjectTaskV1",
            "- Notifications: ProjectNotificationV1",
            "",
            "## Modules",
            *[f"- {module}" for module in modules],
            "",
            "## Flows",
            "- client.updated -> quotation.updated -> pdf.updated -> crm.updated -> timeline.updated",
            "- quotation.signed -> installer folder + planning + payment schedule + supplier order + deposit invoice",
            "",
            "## Internal API",
            *[f"- {route}" for route in api_routes],
            "",
            "## Database",
            f"- project_states: {int(project_states)}",
            f"- project_events: {int(events)}",
            f"- project_tasks: {int(tasks)}",
            f"- project_rule_executions: {int(rules)}",
        ]
    )

    return {
        "generatedAt": _utc_iso(datetime.now(timezone.utc)),
        "modules": modules,
        "api": api_routes,
        "database": {
            "projectStates": int(project_states),
            "events": int(events),
            "tasks": int(tasks),
            "ruleExecutions": int(rules),
        },
        "markdown": markdown,
    }
