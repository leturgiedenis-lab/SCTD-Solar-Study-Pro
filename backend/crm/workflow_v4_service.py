from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.models import (
    Client,
    CrmClientHistoryEvent,
    CrmClientPayment,
    CrmClientPlanning,
    CrmClientProfile,
    CrmClientSavTicket,
    CrmClientWorkflowStatus,
    CrmPaymentStatus,
    CrmReminderV4,
    CrmSecurityLogV4,
    CrmWorkflowEventV4,
    CrmBackupSnapshotV4,
    CrmClientInvoiceV4,
    CrmPaymentLinkV4,
    SupplierMatchStatus,
    SupplierOrder,
)


def _iso(value: datetime | None) -> str | None:
    if not value:
        return None
    return value.astimezone(timezone.utc).isoformat()


def _safe_number(value: Any) -> float:
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _ensure_client_profile(db: Session, client_id: str) -> CrmClientProfile:
    profile = db.execute(select(CrmClientProfile).where(CrmClientProfile.client_id == client_id).limit(1)).scalar_one_or_none()
    if profile:
        return profile
    profile = CrmClientProfile(client_id=client_id)
    db.add(profile)
    db.flush()
    return profile


def _add_history_event(
    db: Session,
    *,
    client_id: str,
    action: str,
    source: str,
    user_name: str,
    old_value: Any = None,
    new_value: Any = None,
) -> None:
    db.add(
        CrmClientHistoryEvent(
            client_id=client_id,
            action=action,
            source=source,
            user_name=user_name,
            old_value=json.dumps(old_value, ensure_ascii=False) if old_value is not None else None,
            new_value=json.dumps(new_value, ensure_ascii=False) if new_value is not None else None,
        )
    )


def _register_workflow_event(
    db: Session,
    *,
    client_id: str,
    stage_label: str,
    source: str,
    user_name: str,
    metadata: dict[str, Any] | None = None,
) -> None:
    existing = db.execute(
        select(CrmWorkflowEventV4)
        .where(CrmWorkflowEventV4.client_id == client_id)
        .where(CrmWorkflowEventV4.stage_label == stage_label)
        .limit(1)
    ).scalar_one_or_none()
    if existing:
        return
    db.add(
        CrmWorkflowEventV4(
            client_id=client_id,
            stage_label=stage_label,
            source=source,
            user_name=user_name,
            metadata_json=json.dumps(metadata or {}, ensure_ascii=False),
            auto_generated=True,
        )
    )


def _log_security(
    db: Session,
    *,
    action: str,
    actor: str,
    permissions: list[str] | None = None,
    target_type: str | None = None,
    target_id: str | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    db.add(
        CrmSecurityLogV4(
            action=action,
            actor=actor,
            permissions=json.dumps(permissions or [], ensure_ascii=False),
            target_type=target_type,
            target_id=target_id,
            details_json=json.dumps(details or {}, ensure_ascii=False),
        )
    )


def trigger_signed_quote_workflow_v4(
    db: Session,
    *,
    client_id: str,
    user_name: str = "system",
    source: str = "CRM_V4_AUTOMATION",
) -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    profile = _ensure_client_profile(db, client_id)
    previous_status = profile.workflow_status
    profile.workflow_status = CrmClientWorkflowStatus.QUOTE_SIGNED
    profile.last_updated_by = user_name

    _register_workflow_event(
        db,
        client_id=client_id,
        stage_label=CrmClientWorkflowStatus.QUOTE_SIGNED,
        source=source,
        user_name=user_name,
        metadata={"trigger": "status-change"},
    )

    created_supplier_order_id: str | None = None
    existing_order = db.execute(select(SupplierOrder).where(SupplierOrder.client_id == client_id).limit(1)).scalar_one_or_none()
    if existing_order is None:
        project_id = client.projets[0].id if client.projets else None
        order = SupplierOrder(
            supplier="wattuneed",
            supplier_order_reference=f"AUTO-{client.reference}-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}",
            client_id=client_id,
            project_id=project_id,
            status="to_confirm",
            currency="EUR",
            raw_fingerprint=uuid4().hex,
            match_status=SupplierMatchStatus.AUTO,
        )
        db.add(order)
        db.flush()
        created_supplier_order_id = order.id
        _register_workflow_event(
            db,
            client_id=client_id,
            stage_label=CrmClientWorkflowStatus.SUPPLIER_ORDER_TO_DO,
            source=source,
            user_name=user_name,
            metadata={"supplierOrderId": order.id},
        )

    created_planning_id: str | None = None
    existing_planning = db.execute(select(CrmClientPlanning).where(CrmClientPlanning.client_id == client_id).limit(1)).scalar_one_or_none()
    if existing_planning is None:
        planning = CrmClientPlanning(
            client_id=client_id,
            planned_date=datetime.now(timezone.utc) + timedelta(days=10),
            intervention_status="À planifier",
            comment="Créé automatiquement après devis signé.",
            client_confirmation=False,
        )
        db.add(planning)
        db.flush()
        created_planning_id = planning.id
        _register_workflow_event(
            db,
            client_id=client_id,
            stage_label=CrmClientWorkflowStatus.INSTALLATION_TO_PLAN,
            source=source,
            user_name=user_name,
            metadata={"planningId": planning.id},
        )

    payments = db.execute(select(CrmClientPayment).where(CrmClientPayment.client_id == client_id)).scalars().all()
    payment_types = {str(item.payment_type or "").lower() for item in payments}
    quote_ttc = _safe_number(profile.quote_total_ttc)
    deposit_amount = round(quote_ttc * 0.3, 2)
    balance_amount = max(round(quote_ttc - deposit_amount, 2), 0)

    created_payment_ids: list[str] = []
    now = datetime.now(timezone.utc)

    if "acompte" not in payment_types:
        deposit = CrmClientPayment(
            client_id=client_id,
            payment_type="Acompte",
            expected_date=now + timedelta(days=5),
            amount=deposit_amount,
            status=CrmPaymentStatus.TO_REQUEST,
            note="Créé automatiquement après devis signé.",
        )
        db.add(deposit)
        db.flush()
        created_payment_ids.append(deposit.id)

    if "solde" not in payment_types:
        balance = CrmClientPayment(
            client_id=client_id,
            payment_type="Solde",
            expected_date=now + timedelta(days=35),
            amount=balance_amount,
            status=CrmPaymentStatus.TO_REQUEST,
            note="Créé automatiquement après devis signé.",
        )
        db.add(balance)
        db.flush()
        created_payment_ids.append(balance.id)

    if created_payment_ids:
        _register_workflow_event(
            db,
            client_id=client_id,
            stage_label=CrmClientWorkflowStatus.DEPOSIT_RECEIVED,
            source=source,
            user_name=user_name,
            metadata={"createdPayments": created_payment_ids},
        )

    due_reminders = [
        ("SUPPLIER_ORDER", now + timedelta(days=2), {"message": "Passer la commande fournisseur."}),
        ("INSTALLATION", now + timedelta(days=7), {"message": "Planifier la pose."}),
        ("PAYMENT", now + timedelta(days=4), {"message": "Demander l'acompte client."}),
    ]
    created_reminders = 0
    for reminder_type, due_at, payload in due_reminders:
        existing = db.execute(
            select(CrmReminderV4)
            .where(CrmReminderV4.client_id == client_id)
            .where(CrmReminderV4.reminder_type == reminder_type)
            .where(CrmReminderV4.status == "PENDING")
            .limit(1)
        ).scalar_one_or_none()
        if existing:
            continue
        db.add(
            CrmReminderV4(
                client_id=client_id,
                reminder_type=reminder_type,
                due_at=due_at,
                status="PENDING",
                payload_json=json.dumps(payload, ensure_ascii=False),
            )
        )
        created_reminders += 1

    _add_history_event(
        db,
        client_id=client_id,
        action="Automatisation V4 devis signé",
        source=source,
        user_name=user_name,
        old_value={"workflowStatus": previous_status},
        new_value={"workflowStatus": profile.workflow_status},
    )

    _log_security(
        db,
        action="WORKFLOW_AUTO_TRIGGER",
        actor=user_name,
        target_type="client",
        target_id=client_id,
        details={
            "createdSupplierOrderId": created_supplier_order_id,
            "createdPlanningId": created_planning_id,
            "createdPayments": created_payment_ids,
            "createdReminders": created_reminders,
        },
    )

    db.commit()

    return {
        "clientId": client_id,
        "workflowStatus": profile.workflow_status,
        "createdSupplierOrderId": created_supplier_order_id,
        "createdPlanningId": created_planning_id,
        "createdPaymentIds": created_payment_ids,
        "createdReminders": created_reminders,
    }


def get_client_timeline_v4(db: Session, client_id: str) -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    history_rows = db.execute(
        select(CrmClientHistoryEvent)
        .where(CrmClientHistoryEvent.client_id == client_id)
        .order_by(CrmClientHistoryEvent.occurred_at.asc())
    ).scalars().all()
    workflow_rows = db.execute(
        select(CrmWorkflowEventV4)
        .where(CrmWorkflowEventV4.client_id == client_id)
        .order_by(CrmWorkflowEventV4.occurred_at.asc())
    ).scalars().all()

    events: list[dict[str, Any]] = []
    for item in history_rows:
        events.append(
            {
                "type": "history",
                "at": _iso(item.occurred_at),
                "label": item.action,
                "source": item.source or "CRM",
                "user": item.user_name,
            }
        )
    for item in workflow_rows:
        events.append(
            {
                "type": "workflow",
                "at": _iso(item.occurred_at),
                "label": item.stage_label,
                "source": item.source or "CRM_V4",
                "user": item.user_name,
                "metadata": json.loads(item.metadata_json or "{}"),
            }
        )

    events.sort(key=lambda entry: str(entry.get("at") or ""))
    return {"clientId": client_id, "events": events, "count": len(events)}


def list_reminders_v4(db: Session, *, client_id: str | None = None, status: str | None = None) -> dict[str, Any]:
    stmt = select(CrmReminderV4)
    if client_id:
        stmt = stmt.where(CrmReminderV4.client_id == client_id)
    if status:
        stmt = stmt.where(CrmReminderV4.status == status)
    rows = db.execute(stmt.order_by(CrmReminderV4.due_at.asc())).scalars().all()

    now = datetime.now(timezone.utc)
    reminders = []
    overdue = 0
    for row in rows:
        due_at = _as_utc(row.due_at)
        is_overdue = row.status == "PENDING" and bool(due_at and due_at < now)
        if is_overdue:
            overdue += 1
        reminders.append(
            {
                "id": row.id,
                "clientId": row.client_id,
                "type": row.reminder_type,
                "status": row.status,
                "dueAt": _iso(due_at),
                "overdue": is_overdue,
                "payload": json.loads(row.payload_json or "{}"),
            }
        )

    return {
        "rows": reminders,
        "count": len(reminders),
        "overdue": overdue,
    }


def create_payment_link_v4(
    db: Session,
    *,
    client_id: str,
    amount: float,
    channel: str = "stripe",
    payment_id: str | None = None,
) -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    token = uuid4().hex
    link = CrmPaymentLinkV4(
        client_id=client_id,
        payment_id=payment_id,
        channel=channel,
        link_url=f"https://payments.sctd.local/{token}",
        qr_code_payload=f"SCTD_PAY::{token}",
        amount=_safe_number(amount),
        status="ACTIVE",
        expires_at=datetime.now(timezone.utc) + timedelta(days=14),
    )
    db.add(link)
    db.commit()

    return {
        "paymentLinkId": link.id,
        "linkUrl": link.link_url,
        "qrCodePayload": link.qr_code_payload,
        "amount": link.amount,
        "expiresAt": _iso(link.expires_at),
        "status": link.status,
    }


def create_invoice_placeholder_v4(
    db: Session,
    *,
    client_id: str,
    invoice_type: str,
    amount_ttc: float,
    amount_ht: float,
) -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    reference = f"INV-{client.reference}-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}"
    row = CrmClientInvoiceV4(
        client_id=client_id,
        invoice_type=invoice_type,
        reference=reference,
        amount_ht=_safe_number(amount_ht),
        amount_ttc=_safe_number(amount_ttc),
        status="DRAFT",
        due_date=datetime.now(timezone.utc) + timedelta(days=30),
        vat_json=json.dumps({"mode": "auto"}, ensure_ascii=False),
        notes="Facture placeholder V4. Génération PDF déléguée au moteur PDF V2 inchangé.",
    )
    db.add(row)
    db.commit()

    return {
        "invoiceId": row.id,
        "reference": row.reference,
        "status": row.status,
        "dueDate": _iso(row.due_date),
        "pdfEngine": "PDF_V2_UNCHANGED",
    }


def get_direction_dashboard_v4(db: Session) -> dict[str, Any]:
    profiles = db.execute(select(CrmClientProfile)).scalars().all()
    payments = db.execute(select(CrmClientPayment)).scalars().all()
    plannings = db.execute(select(CrmClientPlanning)).scalars().all()
    sav_rows = db.execute(select(CrmClientSavTicket)).scalars().all()

    signed_statuses = {
        CrmClientWorkflowStatus.QUOTE_SIGNED,
        CrmClientWorkflowStatus.DEPOSIT_RECEIVED,
        CrmClientWorkflowStatus.SUPPLIER_ORDER_TO_DO,
        CrmClientWorkflowStatus.SUPPLIER_ORDER_PLACED,
        CrmClientWorkflowStatus.MATERIAL_RECEIVED,
        CrmClientWorkflowStatus.INSTALLATION_TO_PLAN,
        CrmClientWorkflowStatus.INSTALLATION_PLANNED,
        CrmClientWorkflowStatus.INSTALLATION_DONE,
        CrmClientWorkflowStatus.BALANCE_TO_COLLECT,
        CrmClientWorkflowStatus.FILE_DONE,
    }

    active_profiles = [item for item in profiles if item.workflow_status != CrmClientWorkflowStatus.FILE_CANCELLED]
    signed_profiles = [item for item in profiles if item.workflow_status in signed_statuses]

    ca_signed = sum(_safe_number(item.quote_total_ttc) for item in signed_profiles)
    ca_collected = sum(
        _safe_number(item.amount)
        for item in payments
        if str(item.status or "").strip().lower() in {"reçu", "received", "partiel", "partial"}
    )
    ca_remaining = max(ca_signed - ca_collected, 0)
    signature_rate = (len(signed_profiles) / len(active_profiles) * 100) if active_profiles else 0.0

    now = datetime.now(timezone.utc)
    delayed_installations = [
        item
        for item in plannings
        if _as_utc(item.planned_date)
        and _as_utc(item.planned_date) < now
        and str(item.intervention_status or "") not in {"Terminée", "Annulée", "DONE", "CANCELLED"}
    ]

    open_sav = [
        item
        for item in sav_rows
        if str(item.status or "").strip().lower() not in {"fermé", "closed", "résolu", "resolu", "resolved"}
    ]

    return {
        "kpis": {
            "caSigned": round(ca_signed, 2),
            "caCollected": round(ca_collected, 2),
            "caRemaining": round(ca_remaining, 2),
            "signatureRate": round(signature_rate, 2),
            "delayedInstallations": len(delayed_installations),
            "openSavTickets": len(open_sav),
        },
        "counts": {
            "clientsActive": len(active_profiles),
            "clientsSigned": len(signed_profiles),
            "paymentsCount": len(payments),
            "planningCount": len(plannings),
        },
    }


def get_reports_overview_v4(db: Session, report_type: str) -> dict[str, Any]:
    normalized = str(report_type or "").strip().lower()
    dashboard = get_direction_dashboard_v4(db)

    if normalized == "commercial":
        metrics = {
            "signedQuotes": dashboard["counts"]["clientsSigned"],
            "signatureRate": dashboard["kpis"]["signatureRate"],
        }
    elif normalized == "financial":
        metrics = {
            "caSigned": dashboard["kpis"]["caSigned"],
            "caCollected": dashboard["kpis"]["caCollected"],
            "caRemaining": dashboard["kpis"]["caRemaining"],
        }
    elif normalized == "installation":
        metrics = {
            "planningCount": dashboard["counts"]["planningCount"],
            "delayedInstallations": dashboard["kpis"]["delayedInstallations"],
        }
    elif normalized == "sav":
        metrics = {
            "openSavTickets": dashboard["kpis"]["openSavTickets"],
        }
    else:
        raise ValueError("report_type invalide.")

    return {
        "reportType": normalized,
        "generatedAt": _iso(datetime.now(timezone.utc)),
        "metrics": metrics,
        "export": {
            "format": "pdf",
            "engine": "PDF_V2_UNCHANGED",
            "template": f"crm_{normalized}_v4",
        },
    }


def capture_permission_snapshot_v4(db: Session, *, actor: str, permissions: list[str]) -> dict[str, Any]:
    _log_security(
        db,
        action="PERMISSION_SNAPSHOT",
        actor=actor,
        permissions=permissions,
        details={"count": len(permissions)},
    )
    db.commit()
    return {
        "actor": actor,
        "permissions": permissions,
        "capturedAt": _iso(datetime.now(timezone.utc)),
    }


def get_security_journal_v4(db: Session, limit: int = 50) -> dict[str, Any]:
    rows = db.execute(select(CrmSecurityLogV4).order_by(CrmSecurityLogV4.created_at.desc()).limit(limit)).scalars().all()
    payload = [
        {
            "id": row.id,
            "action": row.action,
            "actor": row.actor,
            "permissions": json.loads(row.permissions or "[]"),
            "targetType": row.target_type,
            "targetId": row.target_id,
            "details": json.loads(row.details_json or "{}"),
            "createdAt": _iso(row.created_at),
        }
        for row in rows
    ]
    return {
        "rows": payload,
        "count": len(payload),
    }


def register_backup_snapshot_v4(db: Session, *, created_by: str, file_path: str, file_size_bytes: int) -> dict[str, Any]:
    row = CrmBackupSnapshotV4(
        created_by=created_by,
        file_path=file_path,
        file_size_bytes=max(int(file_size_bytes or 0), 0),
    )
    db.add(row)
    db.commit()
    return {
        "backupId": row.id,
        "createdAt": _iso(row.created_at),
        "filePath": row.file_path,
        "fileSizeBytes": row.file_size_bytes,
    }


def get_backup_status_v4(db: Session) -> dict[str, Any]:
    latest = db.execute(select(CrmBackupSnapshotV4).order_by(CrmBackupSnapshotV4.created_at.desc()).limit(1)).scalar_one_or_none()
    if latest is None:
        return {
            "status": "MISSING",
            "latest": None,
        }
    return {
        "status": "OK",
        "latest": {
            "backupId": latest.id,
            "createdBy": latest.created_by,
            "createdAt": _iso(latest.created_at),
            "filePath": latest.file_path,
            "fileSizeBytes": latest.file_size_bytes,
        },
    }
