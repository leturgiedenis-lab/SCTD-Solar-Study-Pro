from __future__ import annotations

import json
import base64
import io
import zipfile
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from backend.models import (
    Client,
    CrmClientDocument,
    CrmClientHistoryEvent,
    CrmInstallerDossierHistoryV2,
    CrmInstallerDossierV2,
    CrmInstallerOfflineSyncV2,
    CrmClientPayment,
    CrmClientPlanning,
    CrmClientProfile,
    CrmClientSavTicket,
    CrmClientWorkflowStatus,
    CrmPaymentStatus,
    CrmSavStatus,
    Etude,
    GmailImportedDocument,
    ProjectEventV1,
    ProjectStateV1,
    Projet,
    SupplierOrder,
    SupplierOrderDocument,
    SupplierOrderItem,
)
from backend.extensions.crm_v2.client_sheet_service_v2 import get_client_sheet_v2
from backend.orchestrator.project_orchestrator_v1 import get_project_notifications_v1, get_project_state_v1, get_project_tasks_v1, get_project_timeline_v1


CRM_CLIENT_STATUSES_V1 = [
    CrmClientWorkflowStatus.PROSPECT,
    CrmClientWorkflowStatus.STUDY_IN_PROGRESS,
    CrmClientWorkflowStatus.QUOTE_SENT,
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
    CrmClientWorkflowStatus.AFTER_SALES_OPEN,
    CrmClientWorkflowStatus.FILE_CANCELLED,
]


def _safe_json_loads(value: str | None, fallback: Any) -> Any:
    if not value:
        return fallback
    try:
        return json.loads(value)
    except (TypeError, ValueError):
        return fallback


def _default_profile() -> dict[str, Any]:
    return {
        "workflowStatus": CrmClientWorkflowStatus.PROSPECT,
        "installerName": "",
        "installationDate": None,
        "installationPowerKwc": 0.0,
        "batteryLabel": "Sans batterie",
        "quoteTotalHt": 0.0,
        "quoteTotalVat": 0.0,
        "quoteTotalTtc": 0.0,
        "wattuneedReference": "",
        "wattuneedAmountTtc": 0.0,
        "supplierOrderStatus": "",
        "remainingToPay": 0.0,
        "paymentStatus": CrmPaymentStatus.PENDING,
        "serviceStatus": "Ouvert",
        "billingAddressLine": "",
        "billingPostalCode": "",
        "billingCity": "",
        "housingType": "",
        "annualConsumptionKwh": 0,
        "meterType": "",
        "notes": "",
        "leadOrigin": "",
        "salesOwner": "",
        "rawClientImportText": "",
        "validatedFields": {},
        "lastUpdatedBy": ""
    }


def _profile_to_payload(profile: CrmClientProfile | None) -> dict[str, Any]:
    payload = _default_profile()
    if not profile:
        return payload
    payload.update(
        {
            "workflowStatus": profile.workflow_status,
            "installerName": profile.installer_name or "",
            "installationDate": _iso(profile.installation_date),
            "installationPowerKwc": _safe_number(profile.installation_power_kwc),
            "batteryLabel": profile.battery_label or "Sans batterie",
            "quoteTotalHt": _safe_number(profile.quote_total_ht),
            "quoteTotalVat": _safe_number(profile.quote_total_vat),
            "quoteTotalTtc": _safe_number(profile.quote_total_ttc),
            "wattuneedReference": profile.wattuneed_reference or "",
            "wattuneedAmountTtc": _safe_number(profile.wattuneed_amount_ttc),
            "supplierOrderStatus": profile.supplier_order_status or "",
            "remainingToPay": _safe_number(profile.remaining_to_pay),
            "paymentStatus": profile.payment_status or CrmPaymentStatus.PENDING,
            "serviceStatus": profile.service_status or "Ouvert",
            "billingAddressLine": profile.billing_address_line or "",
            "billingPostalCode": profile.billing_postal_code or "",
            "billingCity": profile.billing_city or "",
            "housingType": profile.housing_type or "",
            "annualConsumptionKwh": int(profile.annual_consumption_kwh or 0),
            "meterType": profile.meter_type or "",
            "notes": profile.notes or "",
            "leadOrigin": profile.lead_origin or "",
            "salesOwner": profile.sales_owner or "",
            "rawClientImportText": profile.raw_client_import_text or "",
            "validatedFields": _safe_json_loads(profile.validated_fields_json, {}),
            "lastUpdatedBy": profile.last_updated_by or "",
        }
    )
    return payload


def _iso(value: datetime | None) -> str | None:
    if not value:
        return None
    return value.astimezone(timezone.utc).isoformat()


def _normalize_search_text(value: str) -> str:
    lowered = str(value or "").lower().strip()
    replacements = {
        "a": "àâä",
        "e": "éèêë",
        "i": "îï",
        "o": "ôö",
        "u": "ùûü",
        "c": "ç",
    }
    for plain, group in replacements.items():
        for char in group:
            lowered = lowered.replace(char, plain)
    return " ".join(lowered.split())


def _normalize_phone(value: str | None) -> str:
    return "".join(ch for ch in str(value or "") if ch.isdigit() or ch == "+")


def _safe_number(value: Any) -> float:
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0


def _to_pdf_cp1252_text_v1(value: Any) -> str:
    """Normalize PDF text to a Windows-1252 compatible payload without accent loss."""
    text = str(value or "").replace("\r", " ").replace("\n", " ").strip()
    if not text:
        return ""
    return text.encode("cp1252", errors="replace").decode("cp1252")


def _normalize_quote_status_v1(value: Any) -> str:
    probe = _normalize_search_text(value)
    if probe in {"valide", "validated", "valid", "accepte", "accepted", "signe", "signed"}:
        return "validated"
    if probe in {"refuse", "rejected", "refused", "annule", "cancelled", "canceled", "remplace", "replaced"}:
        return "cancelled"
    return "draft"


def _extract_project_quotation_rows_v1(snapshot: dict[str, Any]) -> list[dict[str, Any]]:
    quotation = snapshot.get("quotation") if isinstance(snapshot, dict) else {}
    if not isinstance(quotation, dict):
        return []

    saved_quotes = quotation.get("savedQuotes") if isinstance(quotation.get("savedQuotes"), list) else []
    candidates = list(saved_quotes)
    if not candidates and quotation.get("quoteId"):
        candidates = [quotation]

    rows: list[dict[str, Any]] = []
    for quote in candidates:
        if not isinstance(quote, dict):
            continue
        totals = quote.get("totals") if isinstance(quote.get("totals"), dict) else {}
        status = _normalize_quote_status_v1(quote.get("status"))
        rows.append(
            {
                "quoteId": quote.get("quoteId") or quote.get("id"),
                "quoteNumber": quote.get("quoteNumber") or quote.get("reference"),
                "quoteVersion": int(_safe_number(quote.get("quoteVersion") or quote.get("version") or 1)),
                "status": status,
                "totalHt": _safe_number(totals.get("totalHt") if totals else quote.get("totalHt")),
                "totalVat": _safe_number(totals.get("totalVat") if totals else quote.get("totalVat")),
                "totalTtc": _safe_number(totals.get("totalTtc") if totals else quote.get("totalTtc")),
                "updatedAt": quote.get("updatedAt") or quote.get("validatedAt") or quote.get("createdAt"),
                "createdAt": quote.get("createdAt"),
                "validatedAt": quote.get("validatedAt"),
                "summary": quote.get("summary") if isinstance(quote.get("summary"), dict) else {},
                "items": quote.get("items") if isinstance(quote.get("items"), list) else [],
                "splitTotals": quote.get("splitTotals") if isinstance(quote.get("splitTotals"), dict) else {},
            }
        )

    dedup: dict[tuple[str, int], dict[str, Any]] = {}
    for row in rows:
        key = (str(row.get("quoteId") or row.get("quoteNumber") or ""), int(row.get("quoteVersion") or 1))
        dedup[key] = row
    return list(dedup.values())


def _status_label(order_statuses: list[str], has_quote: bool, project_completed: bool = False) -> str:
    normalized = [str(item or "").strip().lower() for item in order_statuses]
    if project_completed:
        return "Termine"
    if any(item in ("delivered", "livre") for item in normalized):
        return "Livre"
    if any(item in ("shipped", "expedie") for item in normalized):
        return "Expedie"
    if normalized:
        if any(item in ("preparation", "processing", "pending") for item in normalized):
            return "En preparation"
        return "Commande"
    if has_quote:
        return "Devis en cours"
    return "Prospect"


def _pipeline_stage_v4(
    *,
    workflow_status: str,
    has_study: bool,
    has_quote: bool,
    has_signed_quote: bool,
    has_order: bool,
    has_delivery: bool,
    has_installation: bool,
    has_invoice: bool,
    has_payment: bool,
    has_sav: bool,
    is_closed: bool,
) -> tuple[str, str, str]:
    if is_closed:
        return ("Terminé", "Dossier clôturé détecté.", "Archivage")
    if has_sav:
        return ("SAV", "Ticket SAV ouvert détecté.", "Traiter ticket SAV")
    if has_payment:
        return ("Paiement", "Acompte/solde reçu détecté.", "Clôturer dossier")
    if has_invoice:
        return ("Facturation", "Facturation détectée.", "Encaisser paiement")
    if has_installation:
        return ("Pose", "Intervention planifiée ou réalisée détectée.", "Créer facture")
    if has_delivery:
        return ("Livraison", "Matériel reçu partiellement ou totalement.", "Planifier pose")
    if has_order:
        return ("Commande", "Commande Wattuneed associée.", "Suivre livraison")
    if has_signed_quote:
        return ("Devis signé", "Devis signé détecté.", "Créer commande")
    if has_quote:
        return ("Devis", "Devis généré détecté.", "Obtenir signature")
    if has_study:
        return ("Étude", "Calepinage/étude commencée détectée.", "Générer devis")
    if _normalize_search_text(workflow_status).strip():
        return ("Prospect", "Fiche client créée, sans indicateur d'avancement supérieur.", "Lancer étude")
    return ("Prospect", "Fiche client créée uniquement.", "Lancer étude")


def _material_category(name: str) -> str:
    probe = _normalize_search_text(name)
    if "panneau" in probe:
        return "panneaux"
    if "onduleur" in probe:
        return "onduleurs"
    if "batter" in probe:
        return "batteries"
    if "coffret" in probe:
        return "coffrets"
    if "cable" in probe:
        return "cables"
    if "disjonct" in probe:
        return "disjoncteurs"
    if "parafoudre" in probe:
        return "parafoudres"
    if "connect" in probe:
        return "connectiques"
    return "accessoires"


def _looks_like_technical_identifier(value: str) -> bool:
    probe = str(value or "").strip()
    if not probe:
        return False
    if len(probe) < 7 or len(probe) > 20:
        return False
    return probe.isupper() and probe.replace("-", "").replace("_", "").isalnum()


def _summarize_equipment(items: list[dict[str, Any]]) -> str:
    counters: dict[str, float] = {
        "panneaux": 0,
        "onduleurs": 0,
        "batteries": 0,
        "coffrets": 0,
        "accessoires": 0,
    }
    for item in items:
        category = _material_category(str(item.get("productName") or ""))
        quantity = _safe_number(item.get("quantity"))
        if category in counters:
            counters[category] += quantity
        else:
            counters["accessoires"] += quantity

    lines = []
    if counters["panneaux"]:
        lines.append(f"{int(counters['panneaux'])} panneaux")
    if counters["onduleurs"]:
        lines.append(f"{int(counters['onduleurs'])} onduleur")
    if counters["batteries"]:
        lines.append(f"{int(counters['batteries'])} batterie")
    if counters["coffrets"]:
        lines.append(f"{int(counters['coffrets'])} coffrets")
    if not lines:
        lines.append("Materiel non renseigne")
    return " | ".join(lines)


def _aggregate_row_v1(
    client: dict[str, Any],
    quotations: list[dict[str, Any]],
    supplier_orders: list[dict[str, Any]],
    documents: list[dict[str, Any]],
    profile: dict[str, Any] | None = None,
    planning: dict[str, Any] | None = None,
    payment_summary: dict[str, Any] | None = None,
    sav_summary: dict[str, Any] | None = None,
) -> dict[str, Any]:
    valid_quotes = [q for q in quotations if str(q.get("status") or "").lower() not in ("cancelled", "replaced")]
    quotation_ht = sum(_safe_number(q.get("totalHt")) for q in valid_quotes)
    quotation_vat = sum(_safe_number(q.get("totalVat")) for q in valid_quotes)
    quotation_ttc = sum(_safe_number(q.get("totalTtc")) for q in valid_quotes)

    active_supplier = [o for o in supplier_orders if str(o.get("status") or "").lower() != "cancelled"]
    supplier_ht = sum(_safe_number((o.get("totals") or {}).get("subtotalExclTax")) for o in active_supplier)
    supplier_vat = sum(_safe_number((o.get("totals") or {}).get("taxAmount")) for o in active_supplier)
    supplier_ttc = sum(_safe_number((o.get("totals") or {}).get("totalInclTax")) for o in active_supplier)

    refs = [
        str(order.get("supplierOrderReference") or "")
        for order in active_supplier
        if str(order.get("supplier") or "").lower() == "wattuneed"
    ]

    latest_update_candidates = [client.get("updatedAt")]
    latest_update_candidates.extend([order.get("updatedAt") for order in supplier_orders])
    latest_update_candidates.extend([doc.get("date") for doc in documents])
    latest_update = max([value for value in latest_update_candidates if value], default=client.get("updatedAt"))

    vat_breakdown: dict[float, dict[str, float]] = {}
    for quotation in valid_quotes:
        for line in quotation.get("vatBreakdown") or []:
            rate = float(line.get("rate") or 0)
            current = vat_breakdown.setdefault(rate, {"rate": rate, "baseHt": 0.0, "vatAmount": 0.0, "totalTtc": 0.0})
            current["baseHt"] += _safe_number(line.get("baseHt"))
            current["vatAmount"] += _safe_number(line.get("vatAmount"))
            current["totalTtc"] += _safe_number(line.get("totalTtc"))

    sorted_breakdown = [vat_breakdown[key] for key in sorted(vat_breakdown.keys())]

    raw_full_name = " ".join([str(client.get("firstName") or "").strip(), str(client.get("lastName") or "").strip()]).strip()
    fallback_last_name = str(client.get("lastName") or "").strip()
    display_name = raw_full_name or fallback_last_name
    if _looks_like_technical_identifier(display_name):
        display_name = "Client a identifier"

    profile_data = profile or _default_profile()
    planning_data = planning or {}
    payment_data = payment_summary or {"remainingToPay": 0.0, "paymentState": CrmPaymentStatus.PENDING}
    sav_data = sav_summary or {"status": "Ouvert"}

    workflow_status = str(profile_data.get("workflowStatus") or _status_label([str(order.get("status") or "") for order in active_supplier], bool(valid_quotes), False))
    workflow_probe = _normalize_search_text(workflow_status)
    supplier_state_probe = _normalize_search_text(profile_data.get("supplierOrderStatus") or (active_supplier[0].get("status") if active_supplier else ""))
    payment_state_probe = _normalize_search_text(payment_data.get("paymentState") or profile_data.get("paymentStatus") or CrmPaymentStatus.PENDING)
    sav_state_probe = _normalize_search_text(sav_data.get("status") or profile_data.get("serviceStatus") or "Ouvert")

    has_study = bool(_safe_number(profile_data.get("installationPowerKwc") or 0) > 0 or valid_quotes)
    has_quote = bool(valid_quotes or quotation_ttc > 0)
    has_signed_quote = bool("signe" in workflow_probe)
    has_order = bool(refs or active_supplier)
    has_delivery = bool(any(token in supplier_state_probe for token in ["recu", "livre", "delivered", "received", "partiel"]))
    has_installation = bool(planning_data.get("plannedDate") or profile_data.get("installationDate") or "pose" in workflow_probe)
    has_invoice = bool("factur" in workflow_probe or "encaisser" in workflow_probe or "invoice" in workflow_probe)
    has_payment = bool(any(token in payment_state_probe for token in ["recu", "received", "partiel", "partial"]))
    has_sav = bool("ouvert" in sav_state_probe or "open" in sav_state_probe or "sav" in workflow_probe)
    is_closed = bool(any(token in workflow_probe for token in ["termine", "clotur", "closed"]))

    if not has_payment and quotation_ttc > 0:
        remaining = _safe_number(payment_data.get("remainingToPay") or profile_data.get("remainingToPay") or 0)
        has_payment = remaining >= 0 and remaining < quotation_ttc

    pipeline_column, pipeline_reason, pipeline_next_action = _pipeline_stage_v4(
        workflow_status=workflow_status,
        has_study=has_study,
        has_quote=has_quote,
        has_signed_quote=has_signed_quote,
        has_order=has_order,
        has_delivery=has_delivery,
        has_installation=has_installation,
        has_invoice=has_invoice,
        has_payment=has_payment,
        has_sav=has_sav,
        is_closed=is_closed,
    )

    pipeline_alerts: list[str] = []
    if _safe_number(payment_data.get("remainingToPay") or profile_data.get("remainingToPay") or 0) > 0:
        pipeline_alerts.append("Paiement en attente")
    if has_order and not has_delivery:
        pipeline_alerts.append("Matériel manquant")
    if has_sav:
        pipeline_alerts.append("SAV ouvert")

    pipeline_material_missing = 1 if (has_order and not has_delivery) else 0

    return {
        "clientId": client.get("id"),
        "projectId": client.get("projectId"),
        "projectReference": client.get("projectReference") or client.get("reference"),
        "dossierReference": client.get("projectReference") or client.get("reference"),
        "clientReference": client.get("reference"),
        "fullName": display_name,
        "firstName": client.get("firstName") or "",
        "lastName": client.get("lastName") or "",
        "company": client.get("company") or "",
        "fullAddress": ", ".join(
            [
                str(client.get("address") or "").strip(),
                str(client.get("postalCode") or "").strip(),
                str(client.get("city") or "").strip(),
            ]
        ).strip(", "),
        "address": client.get("address") or "",
        "postalCode": client.get("postalCode") or "",
        "city": client.get("city") or "",
        "email": client.get("email") or "",
        "phone": client.get("phone") or "",
        "quotationTotals": {
            "ht": quotation_ht,
            "vat": quotation_vat,
            "ttc": quotation_ttc,
        },
        "supplierTotals": {
            "ht": supplier_ht,
            "vat": supplier_vat,
            "ttc": supplier_ttc,
        },
        "marginHt": quotation_ht - supplier_ht,
        "vatBreakdown": sorted_breakdown,
        "wattuneedReferences": refs,
        "equipmentSummary": _summarize_equipment([
            item
            for order in active_supplier
            for item in (order.get("items") or [])
        ]),
        "documentCount": len(documents),
        "status": profile_data.get("workflowStatus") or _status_label([str(order.get("status") or "") for order in active_supplier], bool(valid_quotes), False),
        "installationPowerKwc": _safe_number(profile_data.get("installationPowerKwc") or 0),
        "batteryLabel": profile_data.get("batteryLabel") or "Sans batterie",
        "quoteAmountHt": _safe_number(profile_data.get("quoteTotalHt") or quotation_ht),
        "quoteVatAmount": _safe_number(profile_data.get("quoteTotalVat") or quotation_vat),
        "quoteAmountTtc": _safe_number(profile_data.get("quoteTotalTtc") or quotation_ttc),
        "wattuneedOrderReference": profile_data.get("wattuneedReference") or (refs[0] if refs else ""),
        "wattuneedOrderAmountTtc": _safe_number(profile_data.get("wattuneedAmountTtc") or supplier_ttc),
        "supplierOrderState": profile_data.get("supplierOrderStatus") or (active_supplier[0].get("status") if active_supplier else ""),
        "installationDate": planning_data.get("plannedDate") or profile_data.get("installationDate"),
        "installerName": planning_data.get("installerName") or profile_data.get("installerName") or "",
        "remainingToPay": _safe_number(payment_data.get("remainingToPay") or profile_data.get("remainingToPay") or 0),
        "paymentState": payment_data.get("paymentState") or profile_data.get("paymentStatus") or CrmPaymentStatus.PENDING,
        "savState": sav_data.get("status") or profile_data.get("serviceStatus") or "Ouvert",
        "updatedAt": latest_update,
        "responsible": client.get("responsible") or "",
        "pipelineColumn": pipeline_column,
        "pipelineReason": pipeline_reason,
        "pipelineNextAction": pipeline_next_action,
        "pipelineAlerts": pipeline_alerts,
        "pipelineMaterialMissing": pipeline_material_missing,
        "supplierOrders": active_supplier,
        "documents": documents,
        "quotations": quotations,
        "profile": profile_data,
        "planning": planning_data,
        "paymentSummary": payment_data,
        "savSummary": sav_data,
    }


def _row_search_blob(row: dict[str, Any]) -> str:
    base_tokens = [
        row.get("fullName"),
        row.get("firstName"),
        row.get("lastName"),
        row.get("company"),
        row.get("address"),
        row.get("postalCode"),
        row.get("city"),
        row.get("phone"),
        row.get("email"),
        row.get("clientReference"),
    ]
    for ref in row.get("wattuneedReferences") or []:
        base_tokens.append(ref)
    for order in row.get("supplierOrders") or []:
        for item in order.get("items") or []:
            base_tokens.extend([item.get("supplierReference"), item.get("manufacturer"), item.get("productName")])
    return _normalize_search_text(" ".join([str(token or "") for token in base_tokens]))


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
    old_value: Any = None,
    new_value: Any = None,
    source: str = "CRM",
    user_name: str = "Utilisateur",
) -> None:
    event = CrmClientHistoryEvent(
        client_id=client_id,
        action=str(action or "Mise à jour"),
        old_value=json.dumps(old_value, ensure_ascii=False) if old_value is not None else None,
        new_value=json.dumps(new_value, ensure_ascii=False) if new_value is not None else None,
        source=source,
        user_name=user_name,
    )
    db.add(event)


def update_crm_client_status_v1(db: Session, client_id: str, status_label: str, user_name: str = "Utilisateur") -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    profile = _ensure_client_profile(db, client_id)
    old = profile.workflow_status
    profile.workflow_status = str(status_label or CrmClientWorkflowStatus.PROSPECT)
    profile.last_updated_by = user_name
    _add_history_event(
        db,
        client_id=client_id,
        action="Modification statut",
        old_value={"workflowStatus": old},
        new_value={"workflowStatus": profile.workflow_status},
        source="TABLEAU_CRM",
        user_name=user_name,
    )

    if profile.workflow_status == CrmClientWorkflowStatus.QUOTE_SIGNED:
        from backend.crm.workflow_v4_service import trigger_signed_quote_workflow_v4

        trigger_signed_quote_workflow_v4(
            db,
            client_id=client_id,
            user_name=user_name,
            source="CRM_V1_STATUS",
        )
        try:
            generate_installer_dossier_v2(
                db,
                client_id,
                actor_user=user_name,
                force=False,
                event_origin="auto-status",
            )
        except Exception:
            pass
        return {"clientId": client_id, "workflowStatus": profile.workflow_status, "workflowV4": "triggered"}

    db.commit()
    return {"clientId": client_id, "workflowStatus": profile.workflow_status}


def update_crm_client_profile_v1(db: Session, client_id: str, payload: dict[str, Any], user_name: str = "Utilisateur") -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    profile = _ensure_client_profile(db, client_id)
    old_payload = _profile_to_payload(profile)

    profile.workflow_status = str(payload.get("workflowStatus") or profile.workflow_status or CrmClientWorkflowStatus.PROSPECT)
    profile.installer_name = str(payload.get("installerName") or "").strip() or None
    profile.battery_label = str(payload.get("batteryLabel") or "").strip() or None
    profile.quote_total_ht = _safe_number(payload.get("quoteTotalHt"))
    profile.quote_total_vat = _safe_number(payload.get("quoteTotalVat"))
    profile.quote_total_ttc = _safe_number(payload.get("quoteTotalTtc"))
    profile.wattuneed_reference = str(payload.get("wattuneedReference") or "").strip() or None
    profile.wattuneed_amount_ttc = _safe_number(payload.get("wattuneedAmountTtc"))
    profile.supplier_order_status = str(payload.get("supplierOrderStatus") or "").strip() or None
    profile.installation_power_kwc = _safe_number(payload.get("installationPowerKwc"))
    profile.remaining_to_pay = _safe_number(payload.get("remainingToPay"))
    profile.payment_status = str(payload.get("paymentStatus") or profile.payment_status or CrmPaymentStatus.PENDING)
    profile.service_status = str(payload.get("serviceStatus") or profile.service_status or "Ouvert")
    profile.billing_address_line = str(payload.get("billingAddressLine") or "").strip() or None
    profile.billing_postal_code = str(payload.get("billingPostalCode") or "").strip() or None
    profile.billing_city = str(payload.get("billingCity") or "").strip() or None
    profile.housing_type = str(payload.get("housingType") or "").strip() or None
    profile.annual_consumption_kwh = int(_safe_number(payload.get("annualConsumptionKwh")) or 0)
    profile.meter_type = str(payload.get("meterType") or "").strip() or None
    profile.notes = str(payload.get("notes") or "").strip() or None
    profile.lead_origin = str(payload.get("leadOrigin") or "").strip() or None
    profile.sales_owner = str(payload.get("salesOwner") or "").strip() or None
    profile.raw_client_import_text = str(payload.get("rawClientImportText") or "").strip() or None
    profile.validated_fields_json = json.dumps(payload.get("validatedFields") or {}, ensure_ascii=False)
    profile.last_updated_by = user_name

    install_date_raw = payload.get("installationDate")
    if install_date_raw:
        try:
            profile.installation_date = datetime.fromisoformat(str(install_date_raw).replace("Z", "+00:00"))
        except ValueError:
            profile.installation_date = None
    else:
        profile.installation_date = None

    _add_history_event(
        db,
        client_id=client_id,
        action="Mise à jour fiche client",
        old_value=old_payload,
        new_value=_profile_to_payload(profile),
        source="FICHE_CLIENT",
        user_name=user_name,
    )

    if profile.workflow_status == CrmClientWorkflowStatus.QUOTE_SIGNED:
        from backend.crm.workflow_v4_service import trigger_signed_quote_workflow_v4

        trigger_signed_quote_workflow_v4(
            db,
            client_id=client_id,
            user_name=user_name,
            source="CRM_V1_PROFILE",
        )
        try:
            generate_installer_dossier_v2(
                db,
                client_id,
                actor_user=user_name,
                force=False,
                event_origin="auto-profile",
            )
        except Exception:
            pass
        return {"clientId": client_id, "profile": _profile_to_payload(profile), "workflowV4": "triggered"}

    supplier_status_norm = _normalize_search_text(profile.supplier_order_status)
    if any(token in supplier_status_norm for token in ["valid", "valide", "confirm", "passee"]):
        try:
            generate_installer_dossier_v2(
                db,
                client_id,
                actor_user=user_name,
                force=False,
                event_origin="auto-supplier-status",
            )
        except Exception:
            pass

    db.commit()
    return {"clientId": client_id, "profile": _profile_to_payload(profile)}


def get_crm_clients_table_v1(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 50,
    search: str = "",
    status: str | None = None,
    city: str | None = None,
    vat_rate: float | None = None,
    with_battery: bool | None = None,
    search_name: str | None = None,
    search_phone: str | None = None,
    search_address: str | None = None,
    search_dossier_ref: str | None = None,
    search_wattuneed_ref: str | None = None,
    department: str | None = None,
    min_power_kwc: float | None = None,
    max_power_kwc: float | None = None,
    installer: str | None = None,
    payment_state: str | None = None,
    supplier_state: str | None = None,
    include_archived: bool = False,
    installation_date_from: str | None = None,
    installation_date_to: str | None = None,
    quick_filter: str | None = None,
    sort_by: str = "updatedAt",
    sort_dir: str = "desc",
) -> dict[str, Any]:
    client_rows = db.execute(
        select(Client).options(joinedload(Client.projets).joinedload(Projet.adresse_site))
    ).unique().scalars().all()

    orders = db.execute(select(SupplierOrder).where(SupplierOrder.supplier == "wattuneed")).scalars().all()
    order_ids = [order.id for order in orders]
    items = db.execute(select(SupplierOrderItem).where(SupplierOrderItem.supplier_order_id.in_(order_ids))).scalars().all() if order_ids else []
    docs = db.execute(select(SupplierOrderDocument).where(SupplierOrderDocument.supplier_order_id.in_(order_ids))).scalars().all() if order_ids else []

    items_by_order: dict[str, list[SupplierOrderItem]] = {}
    for item in items:
        items_by_order.setdefault(item.supplier_order_id, []).append(item)

    docs_by_order: dict[str, list[SupplierOrderDocument]] = {}
    for doc in docs:
        docs_by_order.setdefault(doc.supplier_order_id, []).append(doc)

    gmail_docs = db.execute(select(GmailImportedDocument)).scalars().all()
    gmail_docs_by_client: dict[str, list[GmailImportedDocument]] = {}
    for doc in gmail_docs:
        if doc.client_id:
            gmail_docs_by_client.setdefault(doc.client_id, []).append(doc)

    profile_rows = db.execute(select(CrmClientProfile)).scalars().all()
    profiles_by_client = {item.client_id: item for item in profile_rows}

    planning_rows = db.execute(select(CrmClientPlanning)).scalars().all()
    planning_by_client: dict[str, list[CrmClientPlanning]] = {}
    for row in planning_rows:
        planning_by_client.setdefault(row.client_id, []).append(row)

    payment_rows = db.execute(select(CrmClientPayment)).scalars().all()
    payments_by_client: dict[str, list[CrmClientPayment]] = {}
    for row in payment_rows:
        payments_by_client.setdefault(row.client_id, []).append(row)

    sav_rows = db.execute(select(CrmClientSavTicket)).scalars().all()
    sav_by_client: dict[str, list[CrmClientSavTicket]] = {}
    for row in sav_rows:
        sav_by_client.setdefault(row.client_id, []).append(row)

    project_states = db.execute(select(ProjectStateV1)).scalars().all()
    quotations_by_project_id: dict[str, list[dict[str, Any]]] = {}
    for state_row in project_states:
        project_id = str(state_row.project_id or "").strip()
        if not project_id:
            continue
        snapshot = _safe_json_loads(state_row.snapshot_json, {})
        quotations = _extract_project_quotation_rows_v1(snapshot)
        if quotations:
            quotations_by_project_id[project_id] = quotations

    orders_by_client: dict[str, list[dict[str, Any]]] = {}
    latest_sync_at: datetime | None = None
    for order in orders:
        if order.last_synced_at and (latest_sync_at is None or order.last_synced_at > latest_sync_at):
            latest_sync_at = order.last_synced_at
        if not order.client_id:
            continue
        rows_items = [
            {
                "supplierOrderItemId": row.id,
                "productName": row.product_name or "",
                "manufacturer": row.manufacturer or "",
                "supplierReference": row.supplier_reference or "",
                "manufacturerReference": row.manufacturer_reference or "",
                "quantity": row.quantity,
                "unitPriceExclTax": row.unit_price_excl_tax,
                "totalExclTax": row.total_excl_tax,
                "category": row.category or "",
            }
            for row in items_by_order.get(order.id, [])
        ]
        rows_docs = [
            {
                "documentId": row.id,
                "documentType": row.type or "autre",
                "reference": row.reference or "",
                "filename": row.filename or "",
                "storageId": row.local_path_or_storage_id or "",
                "source": "wattuneed",
                "date": _iso(row.imported_at),
            }
            for row in docs_by_order.get(order.id, [])
        ]
        orders_by_client.setdefault(order.client_id, []).append(
            {
                "supplierOrderId": order.id,
                "supplier": order.supplier,
                "supplierOrderReference": order.supplier_order_reference,
                "orderDate": _iso(order.order_date),
                "status": order.status or "",
                "matchStatus": order.match_status,
                "totals": {
                    "subtotalExclTax": order.subtotal_excl_tax,
                    "taxAmount": order.tax_amount,
                    "totalInclTax": order.total_incl_tax,
                },
                "items": rows_items,
                "documents": rows_docs,
                "shipment": order.shipment_json,
                "updatedAt": _iso(order.last_synced_at),
            }
        )

    rows: list[dict[str, Any]] = []
    for client in client_rows:
        project = client.projets[0] if client.projets else None
        address = project.adresse_site if project and project.adresse_site else None
        profile_payload = _profile_to_payload(profiles_by_client.get(client.id))

        latest_plan = sorted(
            planning_by_client.get(client.id, []),
            key=lambda item: item.date_modification or item.date_creation,
            reverse=True,
        )[0] if planning_by_client.get(client.id) else None

        planning_payload = {
            "plannedDate": _iso(latest_plan.planned_date) if latest_plan else None,
            "installerName": latest_plan.installer_name if latest_plan else profile_payload.get("installerName", ""),
            "status": latest_plan.intervention_status if latest_plan else "À planifier",
            "team": latest_plan.team_name if latest_plan else "",
            "vehicle": latest_plan.vehicle_name if latest_plan else "",
            "estimatedDurationHours": _safe_number(latest_plan.estimated_duration_hours) if latest_plan else 0,
            "clientConfirmation": bool(latest_plan.client_confirmation) if latest_plan else False,
        }

        client_payments = payments_by_client.get(client.id, [])
        total_paid = sum(_safe_number(p.amount) for p in client_payments if str(p.status or "").strip().lower() in ("reçu", "partiel", "received"))
        quoted_ttc = _safe_number(profile_payload.get("quoteTotalTtc"))
        remaining_to_pay = quoted_ttc - total_paid
        if remaining_to_pay < 0:
            remaining_to_pay = 0
        payment_payload = {
            "remainingToPay": remaining_to_pay,
            "paymentState": profile_payload.get("paymentStatus") or CrmPaymentStatus.PENDING,
            "totalPaid": total_paid,
            "paymentsCount": len(client_payments),
        }

        client_sav = sav_by_client.get(client.id, [])
        open_sav = [item for item in client_sav if str(item.status or "").lower() not in ("résolu", "fermé", "resolu", "closed")]
        sav_payload = {
            "status": "SAV ouvert" if open_sav else (profile_payload.get("serviceStatus") or "Ouvert"),
            "openTickets": len(open_sav),
            "totalTickets": len(client_sav),
        }

        client_payload = {
            "id": client.id,
            "reference": client.reference,
            "projectId": project.id if project else None,
            "projectReference": project.reference if project else client.reference,
            "firstName": client.prenom or "",
            "lastName": client.nom or "",
            "company": client.raison_sociale or "",
            "email": client.email_principal or "",
            "phone": client.telephone_principal or "",
            "address": address.ligne_principale if address else "",
            "postalCode": address.code_postal if address else "",
            "city": address.commune if address else "",
            "responsible": "",
            "updatedAt": _iso(client.date_modification),
        }

        project_quotes = quotations_by_project_id.get(str(project.id), []) if project else []

        row_documents = [
            {
                "documentId": doc.id,
                "documentType": "document-mail",
                "reference": doc.gmail_message_id,
                "filename": doc.filename,
                "storageId": doc.saved_path,
                "source": "gmail",
                "date": _iso(doc.imported_at),
            }
            for doc in gmail_docs_by_client.get(client.id, [])
        ]

        supplier_rows = sorted(
            orders_by_client.get(client.id, []),
            key=lambda item: item.get("orderDate") or "",
            reverse=True,
        )

        rows.append(
            _aggregate_row_v1(
                client_payload,
                project_quotes,
                supplier_rows,
                row_documents,
                profile=profile_payload,
                planning=planning_payload,
                payment_summary=payment_payload,
                sav_summary=sav_payload,
            )
        )

    # Les prospects convertis restent masques dans CRM > Clients, mais sont
    # explicitement accessibles a la page Devis enregistres > Archives.
    if not include_archived:
        rows = [row for row in rows if _normalize_search_text(row.get("status")) != "convertie"]

    search_token = _normalize_search_text(search)
    if search_token:
        rows = [row for row in rows if search_token in _row_search_blob(row)]

    if search_name:
        name_token = _normalize_search_text(search_name)
        rows = [
            row
            for row in rows
            if name_token in _normalize_search_text(f"{row.get('firstName')} {row.get('lastName')} {row.get('fullName')}")
        ]

    if search_phone:
        phone_token = _normalize_phone(search_phone)
        rows = [row for row in rows if phone_token in _normalize_phone(row.get("phone"))]

    if search_address:
        address_token = _normalize_search_text(search_address)
        rows = [row for row in rows if address_token in _normalize_search_text(f"{row.get('address')} {row.get('postalCode')} {row.get('city')}")]

    if search_dossier_ref:
        dossier_token = _normalize_search_text(search_dossier_ref)
        rows = [row for row in rows if dossier_token in _normalize_search_text(row.get("dossierReference"))]

    if search_wattuneed_ref:
        wref_token = _normalize_search_text(search_wattuneed_ref)
        rows = [row for row in rows if wref_token in _normalize_search_text(row.get("wattuneedOrderReference"))]

    if status:
        filter_value = _normalize_search_text(status)
        rows = [row for row in rows if _normalize_search_text(row.get("status")) == filter_value]

    if city:
        city_token = _normalize_search_text(city)
        rows = [row for row in rows if city_token in _normalize_search_text(row.get("city"))]

    if department:
        dep_token = _normalize_search_text(department)
        rows = [row for row in rows if _normalize_search_text(str(row.get("postalCode") or "")[:2]) == dep_token]

    if vat_rate is not None:
        rows = [
            row
            for row in rows
            if any(abs(float(item.get("rate") or 0) - float(vat_rate)) < 0.001 for item in (row.get("vatBreakdown") or []))
        ]

    if with_battery is not None:
        def has_battery(row: dict[str, Any]) -> bool:
            for order in row.get("supplierOrders") or []:
                for item in order.get("items") or []:
                    if "batter" in _normalize_search_text(item.get("productName")):
                        return True
            return False

        rows = [row for row in rows if has_battery(row) == bool(with_battery)]

    if min_power_kwc is not None:
        rows = [row for row in rows if _safe_number(row.get("installationPowerKwc")) >= _safe_number(min_power_kwc)]

    if max_power_kwc is not None:
        rows = [row for row in rows if _safe_number(row.get("installationPowerKwc")) <= _safe_number(max_power_kwc)]

    if installer:
        installer_token = _normalize_search_text(installer)
        rows = [row for row in rows if installer_token in _normalize_search_text(row.get("installerName"))]

    if payment_state:
        payment_token = _normalize_search_text(payment_state)
        rows = [row for row in rows if payment_token == _normalize_search_text(row.get("paymentState"))]

    if supplier_state:
        supplier_token = _normalize_search_text(supplier_state)
        rows = [row for row in rows if supplier_token in _normalize_search_text(row.get("supplierOrderState"))]

    if installation_date_from:
        rows = [row for row in rows if str(row.get("installationDate") or "") >= str(installation_date_from)]

    if installation_date_to:
        rows = [row for row in rows if str(row.get("installationDate") or "") <= str(installation_date_to)]

    quick = _normalize_search_text(quick_filter or "")
    if quick == "incomplete":
        rows = [row for row in rows if not row.get("phone") or not row.get("email") or not row.get("address")]
    elif quick == "to_follow_up":
        rows = [
            row
            for row in rows
            if _normalize_search_text(row.get("status"))
            in {
                _normalize_search_text(CrmClientWorkflowStatus.QUOTE_SENT),
                _normalize_search_text(CrmClientWorkflowStatus.BALANCE_TO_COLLECT),
            }
        ]
    elif quick == "order_waiting":
        rows = [
            row
            for row in rows
            if _normalize_search_text(row.get("status"))
            in {
                _normalize_search_text(CrmClientWorkflowStatus.SUPPLIER_ORDER_TO_DO),
                _normalize_search_text(CrmClientWorkflowStatus.SUPPLIER_ORDER_PLACED),
            }
        ]
    elif quick == "install_to_plan":
        rows = [
            row
            for row in rows
            if _normalize_search_text(row.get("status"))
            in {
                _normalize_search_text(CrmClientWorkflowStatus.INSTALLATION_TO_PLAN),
                _normalize_search_text(CrmClientWorkflowStatus.INSTALLATION_PLANNED),
            }
        ]
    elif quick == "payment_waiting":
        rows = [row for row in rows if _safe_number(row.get("remainingToPay")) > 0]
    elif quick == "sav_open":
        rows = [row for row in rows if _normalize_search_text(row.get("savState")) == _normalize_search_text("SAV ouvert")]

    reverse = str(sort_dir or "desc").lower() != "asc"

    def sort_key(item: dict[str, Any]):
        if sort_by == "name":
            return (_normalize_search_text(item.get("fullName")), item.get("clientId"))
        if sort_by == "city":
            return (_normalize_search_text(item.get("city")), item.get("clientId"))
        if sort_by == "quotationTtc":
            return (_safe_number((item.get("quotationTotals") or {}).get("ttc")), item.get("clientId"))
        if sort_by == "supplierTtc":
            return (_safe_number((item.get("supplierTotals") or {}).get("ttc")), item.get("clientId"))
        if sort_by == "vat":
            return (_safe_number((item.get("quotationTotals") or {}).get("vat")), item.get("clientId"))
        if sort_by == "status":
            return (_normalize_search_text(item.get("status")), item.get("clientId"))
        if sort_by == "orderDate":
            first_order = (item.get("supplierOrders") or [{}])[0]
            return (str(first_order.get("orderDate") or ""), item.get("clientId"))
        if sort_by == "installationPowerKwc":
            return (_safe_number(item.get("installationPowerKwc")), item.get("clientId"))
        if sort_by == "installationDate":
            return (str(item.get("installationDate") or ""), item.get("clientId"))
        if sort_by == "remainingToPay":
            return (_safe_number(item.get("remainingToPay")), item.get("clientId"))
        return (str(item.get("updatedAt") or ""), item.get("clientId"))

    rows = sorted(rows, key=sort_key, reverse=reverse)

    total = len(rows)
    safe_page_size = max(1, min(200, int(page_size or 50)))
    safe_page = max(1, int(page or 1))
    start = (safe_page - 1) * safe_page_size
    end = start + safe_page_size

    return {
        "rows": rows[start:end],
        "total": total,
        "page": safe_page,
        "pageSize": safe_page_size,
        "lastSyncAt": _iso(latest_sync_at),
    }


def get_saved_quotes_table_v1(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 30,
    search: str = "",
    archived: bool = False,
    sort_dir: str = "desc",
) -> dict[str, Any]:
    """Read saved quotes directly from ProjectStateV1, without CRM client pagination."""
    state_rows = db.execute(
        select(ProjectStateV1, Projet)
        .join(Projet, Projet.id == ProjectStateV1.project_id)
        .options(joinedload(Projet.client), joinedload(Projet.adresse_site))
    ).all()
    legacy_pdf_generated_project_ids = set()
    pdf_generated_quote_keys = set()
    for event in db.execute(
        select(ProjectEventV1).where(ProjectEventV1.event_type == "pdf.generated")
    ).scalars().all():
        payload = _safe_json_loads(event.payload_json, {})
        quote_id = str(payload.get("quoteId") or "").strip()
        reference = str(payload.get("quoteReference") or "").strip()
        version = int(_safe_number(payload.get("quoteVersion") or 0))
        if event.project_id and (quote_id or (reference and version > 0)):
            pdf_generated_quote_keys.add((str(event.project_id), quote_id, reference, version))
        elif event.project_id:
            legacy_pdf_generated_project_ids.add(str(event.project_id))
    search_token = _normalize_search_text(search)
    rows: list[dict[str, Any]] = []

    for state_row, project in state_rows:
        snapshot = _safe_json_loads(state_row.snapshot_json, {})
        quotations = _extract_project_quotation_rows_v1(snapshot)
        client = project.client
        address = project.adresse_site
        client_label = " ".join(part for part in [client.prenom, client.nom] if part).strip() or client.raison_sociale or client.reference
        address_label = " ".join(part for part in [address.ligne_principale if address else "", address.code_postal if address else "", address.commune if address else ""] if part).strip()
        client_archived = _normalize_search_text(client.statut) == "convertie"
        project_pdf_archived = str(project.id) in legacy_pdf_generated_project_ids
        for quote in quotations:
            quote_reference = str(quote.get("quoteNumber") or quote.get("reference") or "").strip()
            quote_version = int(_safe_number(quote.get("quoteVersion") or quote.get("version") or 1))
            quote_id = str(quote.get("quoteId") or quote.get("id") or "").strip()
            is_archived = client_archived or project_pdf_archived or any(
                key[0] == str(project.id)
                and ((key[1] and key[1] == quote_id) or (not key[1] and key[2] == quote_reference and key[3] == quote_version))
                for key in pdf_generated_quote_keys
            )
            if is_archived != bool(archived):
                continue
            summary = quote.get("summary") if isinstance(quote.get("summary"), dict) else {}
            row = {
                **quote,
                "clientId": project.client_id,
                "projectId": project.id,
                "projectReference": project.reference,
                "clientName": client_label,
                "clientLabel": client_label,
                "address": address_label,
                "archived": is_archived,
                "archiveReason": "Convertie" if client_archived else ("PDF genere" if is_archived else ""),
                "powerKwc": summary.get("powerKwc") or quote.get("powerKwc") or 0,
                "panelCount": summary.get("panelCount") or quote.get("panelCount") or 0,
            }
            battery_total_ttc = _safe_number((quote.get("splitTotals") or {}).get("batteryTotalTTC"))
            battery_quote_number = f"{row.get('quoteNumber')}-B" if battery_total_ttc > 0 else ""
            search_blob = _normalize_search_text(" ".join(str(row.get(key) or "") for key in ("quoteNumber", "quoteId", "clientLabel", "projectReference", "address", "status")) + f" {battery_quote_number}")
            if search_token and search_token not in search_blob:
                continue
            rows.append(row)

    reverse = str(sort_dir or "desc").lower() != "asc"
    rows.sort(key=lambda item: (str(item.get("updatedAt") or item.get("createdAt") or ""), str(item.get("quoteId") or "")), reverse=reverse)
    total = len(rows)
    safe_page_size = max(1, min(200, int(page_size or 30)))
    safe_page = max(1, int(page or 1))
    start = (safe_page - 1) * safe_page_size
    return {
        "rows": rows[start:start + safe_page_size],
        "total": total,
        "page": safe_page,
        "pageSize": safe_page_size,
        "totalPages": (total + safe_page_size - 1) // safe_page_size,
    }


def _find_crm_client_row_by_id_v1(db: Session, client_id: str) -> dict[str, Any] | None:
    """Find a CRM table row by client ID without being limited by a single page."""
    safe_client_id = str(client_id or "").strip()
    if not safe_client_id:
        return None

    page = 1
    page_size = 200
    total = None
    scanned = 0

    while True:
        data = get_crm_clients_table_v1(db, page=page, page_size=page_size)
        rows = data.get("rows") if isinstance(data, dict) else []
        rows = rows if isinstance(rows, list) else []

        target = next((row for row in rows if str(row.get("clientId") or "") == safe_client_id), None)
        if target is not None:
            return target

        if total is None:
            try:
                total = max(0, int(data.get("total") or 0))
            except (TypeError, ValueError):
                total = 0

        scanned += len(rows)
        if not rows or scanned >= total:
            break

        page += 1

    return None


def get_crm_client_folder_v1(db: Session, client_id: str) -> dict[str, Any]:
    target = _find_crm_client_row_by_id_v1(db, client_id)
    if target is None:
        raise LookupError("Client introuvable pour le dossier CRM V1.")

    profile = db.execute(select(CrmClientProfile).where(CrmClientProfile.client_id == client_id).limit(1)).scalar_one_or_none()
    profile_payload = _profile_to_payload(profile)

    planning_rows = db.execute(
        select(CrmClientPlanning).where(CrmClientPlanning.client_id == client_id).order_by(CrmClientPlanning.date_creation.desc())
    ).scalars().all()
    payments = db.execute(
        select(CrmClientPayment).where(CrmClientPayment.client_id == client_id).order_by(CrmClientPayment.date_creation.desc())
    ).scalars().all()
    sav_rows = db.execute(
        select(CrmClientSavTicket).where(CrmClientSavTicket.client_id == client_id).order_by(CrmClientSavTicket.opened_at.desc())
    ).scalars().all()
    history_rows = db.execute(
        select(CrmClientHistoryEvent).where(CrmClientHistoryEvent.client_id == client_id).order_by(CrmClientHistoryEvent.occurred_at.desc())
    ).scalars().all()
    crm_docs = db.execute(
        select(CrmClientDocument).where(CrmClientDocument.client_id == client_id).order_by(CrmClientDocument.created_at.desc())
    ).scalars().all()

    planning_payload = [
        {
            "id": row.id,
            "date": _iso(row.planned_date),
            "time": row.planned_time,
            "durationHours": _safe_number(row.estimated_duration_hours),
            "installer": row.installer_name,
            "team": row.team_name,
            "vehicle": row.vehicle_name,
            "status": row.intervention_status,
            "comment": row.comment,
            "clientConfirmation": bool(row.client_confirmation),
        }
        for row in planning_rows
    ]

    payments_payload = [
        {
            "id": row.id,
            "type": row.payment_type or "",
            "expectedDate": _iso(row.expected_date),
            "receivedDate": _iso(row.received_date),
            "amount": _safe_number(row.amount),
            "method": row.payment_method or "",
            "reference": row.reference or "",
            "status": row.status,
            "proof": row.proof_document_path or "",
            "note": row.note or "",
        }
        for row in payments
    ]

    sav_payload = [
        {
            "id": row.id,
            "ticketNumber": row.ticket_number,
            "date": _iso(row.opened_at),
            "priority": row.priority,
            "description": row.description or "",
            "photos": _safe_json_loads(row.photos_json, []),
            "material": row.concerned_material or "",
            "diagnostic": row.diagnostic or "",
            "plannedIntervention": _iso(row.planned_intervention_at),
            "technician": row.technician or "",
            "status": row.status,
            "resolution": row.resolution or "",
        }
        for row in sav_rows
    ]

    history_payload = [
        {
            "date": _iso(item.occurred_at),
            "user": item.user_name,
            "action": item.action,
            "oldValue": _safe_json_loads(item.old_value, item.old_value),
            "newValue": _safe_json_loads(item.new_value, item.new_value),
            "source": item.source,
            "label": item.action,
        }
        for item in history_rows
    ]

    custom_docs_payload = [
        {
            "documentId": item.id,
            "documentType": item.document_type,
            "filename": item.label or item.path_or_storage_id or "",
            "storageId": item.path_or_storage_id or "",
            "source": item.source or "crm",
            "reference": item.linked_reference or "",
            "date": _iso(item.created_at),
        }
        for item in crm_docs
    ]

    equipment_rows: list[dict[str, Any]] = []
    for order in target.get("supplierOrders") or []:
        for item in order.get("items") or []:
            equipment_rows.append(
                {
                    "category": _material_category(item.get("productName") or ""),
                    "product": item.get("productName") or "",
                    "manufacturer": item.get("manufacturer") or "",
                    "supplierReference": item.get("supplierReference") or "",
                    "quantity": item.get("quantity") or 0,
                    "supplierOrderId": order.get("supplierOrderId"),
                    "supplierOrderReference": order.get("supplierOrderReference"),
                    "status": order.get("status") or "",
                }
            )

    anomalies = []
    if (target.get("quotationTotals") or {}).get("ttc", 0) > 0 and not (target.get("supplierOrders") or []):
        anomalies.append("devis signe sans commande")
    if target.get("supplierOrders") and not any(order.get("totals", {}).get("totalInclTax") for order in target.get("supplierOrders") or []):
        anomalies.append("montant commande absent")
    if any(not item.get("supplierReference") for item in equipment_rows):
        anomalies.append("materiel sans reference")

    project_rows = db.execute(select(Projet).where(Projet.client_id == client_id).order_by(Projet.date_creation.desc())).scalars().all()
    project = project_rows[0] if project_rows else None
    project_id = project.id if project else None
    project_reference = project.reference if project else None

    project_state_payload: dict[str, Any] = {}
    project_timeline_payload: dict[str, Any] = {"rows": []}
    project_tasks_payload: dict[str, Any] = {"rows": []}
    project_notifications_payload: dict[str, Any] = {"rows": []}
    erp_sheet_v2: dict[str, Any] = {}
    material_flow: dict[str, Any] = {"planned": {}, "ordered": {}, "delivered": {}, "installed": {}, "differences": []}
    last_pdf_generated_at: str | None = None
    if project_id:
        project_state_payload = get_project_state_v1(db, project_id)
        project_timeline_payload = get_project_timeline_v1(db, project_id, limit=200)
        project_tasks_payload = get_project_tasks_v1(db, project_id=project_id)
        project_notifications_payload = get_project_notifications_v1(db, project_id=project_id)
        erp_sheet_v2 = get_client_sheet_v2(db, project_id)

        last_pdf_event = db.execute(
            select(ProjectEventV1)
            .where(ProjectEventV1.project_id == project_id)
            .where(ProjectEventV1.event_type == "pdf.generated")
            .order_by(ProjectEventV1.created_at.desc())
            .limit(1)
        ).scalar_one_or_none()
        if last_pdf_event:
            last_pdf_generated_at = _iso(last_pdf_event.created_at)

        snapshot = _active_twin_snapshot_v1(project_state_payload)
        equipment_rows = _graph_equipment_rows_from_snapshot_v1(snapshot, equipment_rows)
        installation_rows = []
        state_data = project_state_payload.get("state") if isinstance(project_state_payload.get("state"), dict) else {}
        if isinstance(state_data.get("installation"), dict):
            installation_rows = list(state_data.get("installation", {}).get("materialLines") or state_data.get("installation", {}).get("materials") or [])
        material_flow = _material_flow_v1(equipment_rows, installation_rows)

    if material_flow.get("differences"):
        anomalies.append("ecarts graphe/devis/commande/livraison/pose")

    return {
        "clientId": target.get("clientId"),
        "projectId": project_id,
        "projectReference": project_reference,
        "clientReference": target.get("clientReference"),
        "lastPdfGeneratedAt": last_pdf_generated_at,
        "availableStatuses": CRM_CLIENT_STATUSES_V1,
        "header": {
            "fullName": target.get("fullName"),
            "company": target.get("company"),
            "address": target.get("fullAddress"),
            "phone": target.get("phone"),
            "email": target.get("email"),
            "status": target.get("status"),
            "createdAt": "",
            "responsible": target.get("responsible") or "",
        },
        "clientInfo": {
            "firstName": target.get("firstName"),
            "lastName": target.get("lastName"),
            "phone": target.get("phone"),
            "email": target.get("email"),
            "address": target.get("address"),
            "postalCode": target.get("postalCode"),
            "city": target.get("city"),
            "billingAddressLine": profile_payload.get("billingAddressLine"),
            "billingPostalCode": profile_payload.get("billingPostalCode"),
            "billingCity": profile_payload.get("billingCity"),
            "housingType": profile_payload.get("housingType"),
            "annualConsumptionKwh": profile_payload.get("annualConsumptionKwh"),
            "meterType": profile_payload.get("meterType"),
            "notes": profile_payload.get("notes"),
            "leadOrigin": profile_payload.get("leadOrigin"),
            "salesOwner": profile_payload.get("salesOwner"),
            "rawClientImportText": profile_payload.get("rawClientImportText"),
            "validatedFields": profile_payload.get("validatedFields"),
        },
        "overview": {
            "quotationTtc": (target.get("quotationTotals") or {}).get("ttc", 0),
            "quotationVat": (target.get("quotationTotals") or {}).get("vat", 0),
            "supplierTtc": (target.get("supplierTotals") or {}).get("ttc", 0),
            "supplierHt": (target.get("supplierTotals") or {}).get("ht", 0),
            "marginHt": target.get("marginHt", 0),
            "orderCount": len(target.get("supplierOrders") or []),
            "documentCount": target.get("documentCount", 0),
            "projectStatus": target.get("status"),
            "nextAction": "Verifier les anomalies" if anomalies else "Suivi standard",
            "vatBreakdown": target.get("vatBreakdown") or [],
        },
        "study": {
            "roof": "Source projet existante",
            "layout": "Source projet existante",
            "panels": "Source projet existante",
            "powerKwc": target.get("installationPowerKwc"),
            "production": "Source calcul existante",
            "materials": "Source devis/commande existante",
            "financial": "Source analyse existante",
            "quote": "Source devis existante",
            "pdfReport": "Source PDF V2 existante",
        },
        "supplierOrders": target.get("supplierOrders") or [],
        "equipment": equipment_rows,
        "materialFlow": material_flow,
        "documents": (target.get("documents") or []) + custom_docs_payload,
        "planning": planning_payload,
        "payments": payments_payload,
        "sav": sav_payload,
        "profile": profile_payload,
        "anomalies": anomalies,
        "history": history_payload or [
            {
                "date": target.get("updatedAt"),
                "label": "Derniere mise a jour du dossier CRM",
                "user": "system",
                "action": "Derniere mise a jour",
                "oldValue": None,
                "newValue": None,
                "source": "CRM",
            }
        ],
        "tabs": [
            "Informations client",
            "Étude photovoltaïque",
            "Devis",
            "Commande Wattuneed",
            "Matériel",
            "Dossier poseur",
            "Planning pose",
            "Photos",
            "Facturation",
            "Paiements",
            "SAV",
            "Documents",
            "E-mails",
            "Historique",
            "Assistant IA",
        ],
        "projectState": project_state_payload.get("state", {}),
        "projectStateVersion": project_state_payload.get("version", 0),
        "timeline": project_timeline_payload.get("rows", []),
        "tasks": project_tasks_payload.get("rows", []),
        "notifications": project_notifications_payload.get("rows", []),
        "erpSheetV2": erp_sheet_v2,
    }


def add_crm_client_planning_v1(db: Session, client_id: str, payload: dict[str, Any], user_name: str = "Utilisateur") -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    planned_date = None
    if payload.get("date"):
        try:
            planned_date = datetime.fromisoformat(str(payload.get("date")).replace("Z", "+00:00"))
        except ValueError:
            planned_date = None

    row = CrmClientPlanning(
        client_id=client_id,
        planned_date=planned_date,
        planned_time=str(payload.get("time") or "").strip() or None,
        estimated_duration_hours=_safe_number(payload.get("durationHours")),
        installer_name=str(payload.get("installer") or "").strip() or None,
        team_name=str(payload.get("team") or "").strip() or None,
        vehicle_name=str(payload.get("vehicle") or "").strip() or None,
        intervention_status=str(payload.get("status") or "À planifier"),
        comment=str(payload.get("comment") or "").strip() or None,
        client_confirmation=bool(payload.get("clientConfirmation", False)),
    )
    db.add(row)
    _add_history_event(
        db,
        client_id=client_id,
        action="Pose planifiée",
        old_value=None,
        new_value=payload,
        source="PLANNING",
        user_name=user_name,
    )
    db.commit()
    return {"planningId": row.id}


def add_crm_client_payment_v1(db: Session, client_id: str, payload: dict[str, Any], user_name: str = "Utilisateur") -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    expected_date = None
    if payload.get("expectedDate"):
        try:
            expected_date = datetime.fromisoformat(str(payload.get("expectedDate")).replace("Z", "+00:00"))
        except ValueError:
            expected_date = None

    received_date = None
    if payload.get("receivedDate"):
        try:
            received_date = datetime.fromisoformat(str(payload.get("receivedDate")).replace("Z", "+00:00"))
        except ValueError:
            received_date = None

    row = CrmClientPayment(
        client_id=client_id,
        payment_type=str(payload.get("type") or "").strip() or None,
        expected_date=expected_date,
        received_date=received_date,
        amount=_safe_number(payload.get("amount")),
        payment_method=str(payload.get("method") or "").strip() or None,
        reference=str(payload.get("reference") or "").strip() or None,
        status=str(payload.get("status") or CrmPaymentStatus.PENDING),
        proof_document_path=str(payload.get("proof") or "").strip() or None,
        note=str(payload.get("note") or "").strip() or None,
    )
    db.add(row)
    _add_history_event(
        db,
        client_id=client_id,
        action="Paiement ajouté",
        old_value=None,
        new_value=payload,
        source="PAIEMENT",
        user_name=user_name,
    )
    db.commit()
    return {"paymentId": row.id}


def add_crm_client_sav_ticket_v1(db: Session, client_id: str, payload: dict[str, Any], user_name: str = "Utilisateur") -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    opened_at = datetime.now(timezone.utc)
    if payload.get("date"):
        try:
            opened_at = datetime.fromisoformat(str(payload.get("date")).replace("Z", "+00:00"))
        except ValueError:
            opened_at = datetime.now(timezone.utc)

    planned_intervention = None
    if payload.get("plannedIntervention"):
        try:
            planned_intervention = datetime.fromisoformat(str(payload.get("plannedIntervention")).replace("Z", "+00:00"))
        except ValueError:
            planned_intervention = None

    row = CrmClientSavTicket(
        client_id=client_id,
        ticket_number=str(payload.get("ticketNumber") or f"SAV-{client.reference}-{int(datetime.now(timezone.utc).timestamp())}"),
        opened_at=opened_at,
        priority=str(payload.get("priority") or "Moyenne"),
        description=str(payload.get("description") or "").strip() or None,
        photos_json=json.dumps(payload.get("photos") or [], ensure_ascii=False),
        concerned_material=str(payload.get("material") or "").strip() or None,
        diagnostic=str(payload.get("diagnostic") or "").strip() or None,
        planned_intervention_at=planned_intervention,
        technician=str(payload.get("technician") or "").strip() or None,
        status=str(payload.get("status") or CrmSavStatus.NEW),
        resolution=str(payload.get("resolution") or "").strip() or None,
    )
    db.add(row)
    _add_history_event(
        db,
        client_id=client_id,
        action="SAV ouvert",
        old_value=None,
        new_value=payload,
        source="SAV",
        user_name=user_name,
    )
    db.commit()
    return {"savTicketId": row.id, "ticketNumber": row.ticket_number}


def add_crm_client_document_v1(db: Session, client_id: str, payload: dict[str, Any], user_name: str = "Utilisateur") -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    row = CrmClientDocument(
        client_id=client_id,
        document_type=str(payload.get("documentType") or "autre"),
        label=str(payload.get("label") or "").strip() or None,
        path_or_storage_id=str(payload.get("path") or "").strip() or None,
        source=str(payload.get("source") or "crm"),
        linked_reference=str(payload.get("linkedReference") or "").strip() or None,
    )
    db.add(row)
    _add_history_event(
        db,
        client_id=client_id,
        action="Document ajouté",
        old_value=None,
        new_value=payload,
        source="DOCUMENT",
        user_name=user_name,
    )
    db.commit()
    return {"documentId": row.id}


def _installer_trigger_from_folder(folder: dict[str, Any]) -> tuple[bool, str]:
    workflow = _normalize_search_text((folder.get("profile") or {}).get("workflowStatus"))
    if "devis signe" in workflow:
        return True, "DEVIS_SIGNE"

    for order in folder.get("supplierOrders") or []:
        status_norm = _normalize_search_text(order.get("status"))
        if any(token in status_norm for token in ["valid", "valide", "passee", "confirm", "approved"]):
            return True, "COMMANDE_FOURNISSEUR_VALIDEE"

    return False, "MANUAL"


def _safe_float(value: Any) -> float:
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0


def _material_line_key(item: dict[str, Any]) -> str:
    return _normalize_search_text(
        "|".join(
            [
                str(item.get("reference") or item.get("supplierReference") or ""),
                str(item.get("designation") or item.get("productName") or ""),
                str(item.get("category") or ""),
            ]
        )
    )


def _active_twin_snapshot_v1(project_state_payload: dict[str, Any]) -> dict[str, Any]:
    state = project_state_payload.get("state") if isinstance(project_state_payload.get("state"), dict) else {}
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


def _graph_equipment_rows_from_snapshot_v1(snapshot: dict[str, Any], existing_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    bom = snapshot.get("billOfMaterial") if isinstance(snapshot.get("billOfMaterial"), dict) else {}
    equipments = list(bom.get("equipments") or [])
    if not equipments:
        return existing_rows

    by_key_existing: dict[str, dict[str, Any]] = {}
    for row in existing_rows:
        by_key_existing[_material_line_key(row)] = row

    rows: list[dict[str, Any]] = []
    for item in equipments:
        draft = {
            "category": str(item.get("category") or ""),
            "product": item.get("model") or item.get("reference") or item.get("sku") or "",
            "manufacturer": item.get("brand") or "",
            "supplierReference": item.get("reference") or item.get("sku") or "",
            "quantity": item.get("quantity") or 0,
            "quantityPlanned": item.get("quantity") or 0,
            "status": "prevu_graphe",
        }
        key = _material_line_key({
            "reference": draft["supplierReference"],
            "designation": draft["product"],
            "category": draft["category"],
        })
        match = by_key_existing.get(key)
        if match:
            draft["supplierOrderId"] = match.get("supplierOrderId")
            draft["supplierOrderReference"] = match.get("supplierOrderReference")
            draft["quantityOrdered"] = match.get("quantity") or 0
            draft["quantityDelivered"] = match.get("quantityDelivered") or 0
            draft["status"] = match.get("status") or "commande"
        rows.append(draft)

    return rows


def _material_flow_v1(equipment_rows: list[dict[str, Any]], installation_rows: list[dict[str, Any]]) -> dict[str, Any]:
    planned: dict[str, float] = {}
    ordered: dict[str, float] = {}
    delivered: dict[str, float] = {}
    installed: dict[str, float] = {}

    for row in equipment_rows:
        key = _material_line_key(
            {
                "reference": row.get("supplierReference") or row.get("reference"),
                "designation": row.get("product") or row.get("designation"),
                "category": row.get("category"),
            }
        )
        if not key:
            continue
        qty_planned = _safe_float(row.get("quantityPlanned") or row.get("quantity"))
        qty_ordered = _safe_float(row.get("quantityOrdered") or row.get("quantity"))
        qty_delivered = _safe_float(row.get("quantityDelivered") or row.get("quantityShipped") or 0)
        planned[key] = planned.get(key, 0.0) + qty_planned
        ordered[key] = ordered.get(key, 0.0) + qty_ordered
        delivered[key] = delivered.get(key, 0.0) + qty_delivered

    for row in installation_rows:
        key = _material_line_key(
            {
                "reference": row.get("reference") or row.get("sku"),
                "designation": row.get("model") or row.get("designation"),
                "category": row.get("category"),
            }
        )
        if not key:
            continue
        installed[key] = installed.get(key, 0.0) + _safe_float(row.get("quantity") or row.get("quantityInstalled"))

    differences: list[dict[str, Any]] = []
    keys = sorted(set(planned.keys()) | set(ordered.keys()) | set(delivered.keys()) | set(installed.keys()))
    for key in keys:
        p = planned.get(key, 0.0)
        o = ordered.get(key, 0.0)
        d = delivered.get(key, 0.0)
        i = installed.get(key, 0.0)
        if abs(p - o) < 0.0001 and abs(o - d) < 0.0001 and abs(p - i) < 0.0001:
            continue
        differences.append(
            {
                "line": key,
                "planned": p,
                "ordered": o,
                "delivered": d,
                "installed": i,
            }
        )

    return {
        "planned": planned,
        "ordered": ordered,
        "delivered": delivered,
        "installed": installed,
        "differences": differences,
    }


def _to_installer_material_lines(equipment_rows: list[dict[str, Any]], planning_rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    planning_done = any(
        "terminee" in _normalize_search_text(row.get("status")) or "done" in _normalize_search_text(row.get("status"))
        for row in (planning_rows or [])
    )
    rows: list[dict[str, Any]] = []
    for index, row in enumerate(equipment_rows or []):
        quantity_planned = _safe_float(row.get("quantityPlanned") or row.get("quantity") or 0)
        quantity_ordered = _safe_float(row.get("quantityOrdered") or row.get("quantity") or quantity_planned)
        quantity_delivered = _safe_float(row.get("quantityDelivered") or row.get("quantityShipped") or 0)
        if quantity_delivered <= 0:
            status_norm = _normalize_search_text(row.get("status"))
            if any(token in status_norm for token in ["livre", "recu", "received"]):
                quantity_delivered = quantity_ordered
        quantity_installed = quantity_delivered if planning_done else _safe_float(row.get("quantityInstalled") or 0)

        rows.append(
            {
                "lineId": str(row.get("supplierOrderItemId") or row.get("supplierLineId") or index + 1),
                "photo": str(row.get("imageUrl") or row.get("photo") or ""),
                "reference": str(row.get("reference") or row.get("supplierReference") or ""),
                "designation": str(row.get("designation") or row.get("productName") or ""),
                "category": str(row.get("category") or "Autres"),
                "quantityPlanned": quantity_planned,
                "quantityOrdered": quantity_ordered,
                "quantityDelivered": quantity_delivered,
                "quantityInstalled": quantity_installed,
                "status": str(row.get("status") or ""),
            }
        )
    return rows


def _compute_material_comparison_installer_v2(lines: list[dict[str, Any]]) -> dict[str, Any]:
    planned: dict[str, float] = {}
    ordered: dict[str, float] = {}
    delivered: dict[str, float] = {}
    installed: dict[str, float] = {}
    details: dict[str, dict[str, Any]] = {}

    for line in lines:
        key = _material_line_key(line)
        if not key:
            continue
        planned[key] = planned.get(key, 0.0) + _safe_float(line.get("quantityPlanned"))
        ordered[key] = ordered.get(key, 0.0) + _safe_float(line.get("quantityOrdered"))
        delivered[key] = delivered.get(key, 0.0) + _safe_float(line.get("quantityDelivered"))
        installed[key] = installed.get(key, 0.0) + _safe_float(line.get("quantityInstalled"))
        details[key] = {
            "reference": line.get("reference"),
            "designation": line.get("designation"),
            "category": line.get("category"),
        }

    missing = []
    supplementary = []
    different = []
    for key in sorted(set(planned.keys()) | set(ordered.keys()) | set(delivered.keys()) | set(installed.keys())):
        p_qty = planned.get(key, 0.0)
        o_qty = ordered.get(key, 0.0)
        d_qty = delivered.get(key, 0.0)
        i_qty = installed.get(key, 0.0)
        entry = {
            "line": key,
            "reference": details.get(key, {}).get("reference"),
            "designation": details.get(key, {}).get("designation"),
            "planned": p_qty,
            "ordered": o_qty,
            "delivered": d_qty,
            "installed": i_qty,
        }
        if o_qty < p_qty or d_qty < p_qty or i_qty < p_qty:
            missing.append(entry)
        if o_qty > p_qty:
            supplementary.append(entry)
        if abs(o_qty - p_qty) > 0.0001 or abs(d_qty - o_qty) > 0.0001:
            different.append(entry)

    return {
        "planned": planned,
        "ordered": ordered,
        "delivered": delivered,
        "installed": installed,
        "missing": missing,
        "supplementary": supplementary,
        "different": different,
    }


def _build_checklist_v2(comparison: dict[str, Any], lines: list[dict[str, Any]]) -> list[dict[str, Any]]:
    material_received = len(comparison.get("missing") or []) == 0
    has_inverter = any("onduleur" in _normalize_search_text(line.get("designation")) for line in lines)
    has_battery = any("batter" in _normalize_search_text(line.get("designation")) for line in lines)
    has_cabinet = any("coffret" in _normalize_search_text(line.get("designation")) for line in lines)

    return [
        {"key": "material_received", "label": "Materiel recu", "checked": material_received},
        {"key": "security", "label": "Securite", "checked": False},
        {"key": "grounding", "label": "Mise a la terre", "checked": False},
        {"key": "inverter", "label": "Onduleur", "checked": has_inverter},
        {"key": "battery", "label": "Batterie", "checked": has_battery},
        {"key": "cabinets", "label": "Coffrets", "checked": has_cabinet},
        {"key": "tests", "label": "Tests", "checked": False},
        {"key": "commissioning", "label": "Mise en service", "checked": False},
        {"key": "photos", "label": "Photos", "checked": False},
        {"key": "client_signature", "label": "Signature client", "checked": False},
    ]


def _qr_payload_for_dossier(client_reference: str, version_number: int) -> str:
    return f"SCTD-DOSSIER-POSEUR|{client_reference}|v{version_number}|{datetime.now(timezone.utc).isoformat()}"


def _build_installer_dossier_payload_v2(folder: dict[str, Any], trigger: str, version_number: int, actor_user: str) -> dict[str, Any]:
    latest_planning = (folder.get("planning") or [{}])[0]
    equipment_rows = folder.get("equipment") or []
    material_lines = _to_installer_material_lines(equipment_rows, folder.get("planning") or [])
    comparison = _compute_material_comparison_installer_v2(material_lines)
    checklist = _build_checklist_v2(comparison, material_lines)
    docs = folder.get("documents") or []

    photos_before = [doc for doc in docs if "avant" in _normalize_search_text(doc.get("label") or doc.get("filename"))]
    photos_during = [doc for doc in docs if "pendant" in _normalize_search_text(doc.get("label") or doc.get("filename"))]
    photos_after = [doc for doc in docs if "apres" in _normalize_search_text(doc.get("label") or doc.get("filename"))]
    photos_reception = [doc for doc in docs if "reception" in _normalize_search_text(doc.get("label") or doc.get("filename"))]

    client_info = folder.get("clientInfo") or {}
    header = folder.get("header") or {}
    dossier = {
        "meta": {
            "version": version_number,
            "generatedAt": datetime.now(timezone.utc).isoformat(),
            "generationTrigger": trigger,
            "generatedAutomatically": trigger in {"DEVIS_SIGNE", "COMMANDE_FOURNISSEUR_VALIDEE"},
            "generatedBy": actor_user,
            "projectReference": folder.get("clientReference"),
        },
        "client": {
            "name": header.get("fullName"),
            "address": header.get("address"),
            "phone": header.get("phone"),
            "gps": {
                "lat": client_info.get("gpsLat"),
                "lng": client_info.get("gpsLng"),
            },
            "contact": {
                "email": header.get("email"),
                "responsible": header.get("responsible"),
            },
        },
        "site": {
            "date": latest_planning.get("date") or (folder.get("profile") or {}).get("installationDate"),
            "time": latest_planning.get("time"),
            "estimatedDurationHours": latest_planning.get("durationHours") or latest_planning.get("estimatedDurationHours"),
            "team": latest_planning.get("team"),
            "vehicle": latest_planning.get("vehicle"),
        },
        "study": {
            "layoutCapture": "Capture calepinage disponible via source projet",
            "implantation": "Implantation disponible via source projet",
            "production": "Production disponible via source projet",
            "orientation": (folder.get("study") or {}).get("orientation") or "N/A",
            "slope": (folder.get("study") or {}).get("slope") or "N/A",
            "panelsCount": int(sum(_safe_float(line.get("quantityPlanned")) for line in material_lines if "panneau" in _normalize_search_text(line.get("designation")))),
        },
        "material": {
            "lines": material_lines,
            "comparison": comparison,
            "alerts": {
                "missing": comparison.get("missing") or [],
                "supplementary": comparison.get("supplementary") or [],
                "different": comparison.get("different") or [],
            },
        },
        "schemas": {
            "singleLine": "Schema unifilaire",
            "principle": "Schema principe",
            "implantation": "Implantation",
        },
        "photos": {
            "before": photos_before,
            "during": photos_during,
            "after": photos_after,
            "clientReception": photos_reception,
        },
        "checklist": checklist,
        "signatures": {
            "installer": None,
            "client": None,
            "signedDate": None,
            "signedHour": None,
            "qrCode": _qr_payload_for_dossier(str(folder.get("clientReference") or ""), version_number),
        },
        "exports": {
            "pdf": {"available": True},
            "zip": {"available": True},
            "tablet": {"available": True},
            "phone": {"available": True},
        },
        "offline": {
            "enabled": True,
            "lastSyncAt": None,
            "pendingChanges": 0,
        },
    }
    return dossier


def _save_installer_dossier_history(
    db: Session,
    *,
    dossier: CrmInstallerDossierV2,
    client_id: str,
    event_type: str,
    event_origin: str,
    actor_user: str,
    old_payload: dict[str, Any] | None,
    new_payload: dict[str, Any] | None,
) -> None:
    db.add(
        CrmInstallerDossierHistoryV2(
            dossier_id=dossier.id,
            client_id=client_id,
            event_type=event_type,
            event_origin=event_origin,
            actor_user=actor_user,
            old_payload_json=json.dumps(old_payload or {}, ensure_ascii=False),
            new_payload_json=json.dumps(new_payload or {}, ensure_ascii=False),
            archived=False,
        )
    )


def _upsert_installer_dossier_v2(
    db: Session,
    *,
    client_id: str,
    payload: dict[str, Any],
    trigger: str,
    actor_user: str,
    event_origin: str,
) -> CrmInstallerDossierV2:
    dossier = db.execute(select(CrmInstallerDossierV2).where(CrmInstallerDossierV2.client_id == client_id).limit(1)).scalar_one_or_none()
    if dossier is None:
        dossier = CrmInstallerDossierV2(
            client_id=client_id,
            project_reference=str(payload.get("meta", {}).get("projectReference") or ""),
            generation_trigger=trigger,
            status="ACTIVE",
            version_number=int(payload.get("meta", {}).get("version") or 1),
            offline_ready=True,
            payload_json=json.dumps(payload, ensure_ascii=False),
            generated_at=datetime.now(timezone.utc),
            updated_at=datetime.now(timezone.utc),
        )
        db.add(dossier)
        db.flush()
        _save_installer_dossier_history(
            db,
            dossier=dossier,
            client_id=client_id,
            event_type="GENERATED",
            event_origin=event_origin,
            actor_user=actor_user,
            old_payload=None,
            new_payload=payload,
        )
        return dossier

    old_payload = _safe_json_loads(dossier.payload_json, {})
    dossier.project_reference = str(payload.get("meta", {}).get("projectReference") or dossier.project_reference or "")
    dossier.generation_trigger = trigger
    dossier.status = "ACTIVE"
    dossier.version_number = int(payload.get("meta", {}).get("version") or dossier.version_number or 1)
    dossier.offline_ready = True
    dossier.payload_json = json.dumps(payload, ensure_ascii=False)
    dossier.updated_at = datetime.now(timezone.utc)
    _save_installer_dossier_history(
        db,
        dossier=dossier,
        client_id=client_id,
        event_type="UPDATED",
        event_origin=event_origin,
        actor_user=actor_user,
        old_payload=old_payload,
        new_payload=payload,
    )
    return dossier


def generate_installer_dossier_v2(
    db: Session,
    client_id: str,
    *,
    actor_user: str = "system",
    force: bool = False,
    event_origin: str = "manual",
) -> dict[str, Any]:
    folder = get_crm_client_folder_v1(db, client_id)
    eligible, trigger = _installer_trigger_from_folder(folder)
    if not eligible and not force:
        raise ValueError("Generation auto non autorisee: devis non signe et commande fournisseur non validee.")

    existing = db.execute(select(CrmInstallerDossierV2).where(CrmInstallerDossierV2.client_id == client_id).limit(1)).scalar_one_or_none()
    next_version = int(existing.version_number or 0) + 1 if existing else 1
    payload = _build_installer_dossier_payload_v2(folder, trigger=trigger, version_number=next_version, actor_user=actor_user)
    dossier = _upsert_installer_dossier_v2(
        db,
        client_id=client_id,
        payload=payload,
        trigger=trigger,
        actor_user=actor_user,
        event_origin=event_origin,
    )
    _add_history_event(
        db,
        client_id=client_id,
        action="Dossier poseur genere",
        old_value=None,
        new_value={"version": dossier.version_number, "trigger": trigger},
        source="DOSSIER_POSEUR_V2",
        user_name=actor_user,
    )
    db.commit()
    return payload


def _ensure_installer_dossier_v2(db: Session, client_id: str, actor_user: str = "system") -> dict[str, Any]:
    existing = db.execute(select(CrmInstallerDossierV2).where(CrmInstallerDossierV2.client_id == client_id).limit(1)).scalar_one_or_none()
    if existing and existing.payload_json:
        return _safe_json_loads(existing.payload_json, {})

    folder = get_crm_client_folder_v1(db, client_id)
    eligible, _trigger = _installer_trigger_from_folder(folder)
    if eligible:
        return generate_installer_dossier_v2(db, client_id, actor_user=actor_user, force=False, event_origin="auto")
    return {
        "meta": {
            "version": 0,
            "generatedAt": None,
            "generationTrigger": "MANUAL",
            "generatedAutomatically": False,
            "generatedBy": actor_user,
            "projectReference": folder.get("clientReference"),
        },
        "warning": "Dossier non genere automatiquement: devis non signe ou commande fournisseur non validee.",
    }


def build_installer_dossier_payload_v1(db: Session, client_id: str) -> dict[str, Any]:
    return _ensure_installer_dossier_v2(db, client_id, actor_user="system")


def update_installer_dossier_checklist_v2(
    db: Session,
    client_id: str,
    checklist: list[dict[str, Any]],
    actor_user: str = "system",
    event_origin: str = "manual",
) -> dict[str, Any]:
    payload = _ensure_installer_dossier_v2(db, client_id, actor_user=actor_user)
    if not payload.get("meta", {}).get("version"):
        raise ValueError("Dossier poseur indisponible pour mise a jour checklist.")

    old_payload = json.loads(json.dumps(payload, ensure_ascii=False))
    payload.setdefault("checklist", [])
    payload["checklist"] = checklist or []

    existing = db.execute(select(CrmInstallerDossierV2).where(CrmInstallerDossierV2.client_id == client_id).limit(1)).scalar_one_or_none()
    if existing is None:
        raise LookupError("Dossier poseur introuvable.")
    payload.setdefault("meta", {})
    payload["meta"]["version"] = int(existing.version_number or 0) + 1
    payload["meta"]["generatedAt"] = datetime.now(timezone.utc).isoformat()

    dossier = _upsert_installer_dossier_v2(
        db,
        client_id=client_id,
        payload=payload,
        trigger=str(existing.generation_trigger or "MANUAL"),
        actor_user=actor_user,
        event_origin=event_origin,
    )
    _save_installer_dossier_history(
        db,
        dossier=dossier,
        client_id=client_id,
        event_type="CHECKLIST_UPDATED",
        event_origin=event_origin,
        actor_user=actor_user,
        old_payload=old_payload,
        new_payload=payload,
    )
    db.commit()
    return payload


def export_installer_dossier_v2(
    db: Session,
    client_id: str,
    export_format: str,
    device: str,
    actor_user: str = "system",
) -> dict[str, Any]:
    payload = _ensure_installer_dossier_v2(db, client_id, actor_user=actor_user)
    if not payload.get("meta", {}).get("version"):
        raise ValueError("Export impossible: dossier poseur non genere.")

    export_format_norm = _normalize_search_text(export_format)
    device_norm = _normalize_search_text(device)
    now_iso = datetime.now(timezone.utc).isoformat()

    if export_format_norm not in {"pdf", "zip"}:
        raise ValueError("Format export supporte: pdf ou zip.")

    if export_format_norm == "pdf":
        client_name = _to_pdf_cp1252_text_v1(str(payload.get("client", {}).get("name") or "Client")[:60]).replace("(", "[").replace(")", "]")
        project_ref = _to_pdf_cp1252_text_v1(str(payload.get("meta", {}).get("projectReference") or "N/A")[:60]).replace("(", "[").replace(")", "]")
        generated_at = _to_pdf_cp1252_text_v1(now_iso).replace("(", "[").replace(")", "]")
        pdf_lines = [
            "BT",
            "/F1 12 Tf",
            "50 780 Td",
            f"(Dossier Poseur V2 - {project_ref}) Tj",
            "0 -20 Td",
            f"(Client: {client_name}) Tj",
            "0 -20 Td",
            f"(Généré le: {generated_at}) Tj",
            "ET",
        ]
        content_stream = "\n".join(pdf_lines).encode("cp1252", errors="replace")
        pdf = (
            b"%PDF-1.4\n"
            b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n"
            b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n"
            b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n"
            + f"4 0 obj << /Length {len(content_stream)} >> stream\n".encode("ascii")
            + content_stream
            + b"\nendstream endobj\n"
            + b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n"
            + b"xref\n0 6\n0000000000 65535 f \n"
            + b"0000000010 00000 n \n0000000060 00000 n \n0000000118 00000 n \n0000000245 00000 n \n0000000000 00000 n \n"
            + b"trailer << /Size 6 /Root 1 0 R >>\nstartxref\n320\n%%EOF"
        )
        content_b64 = base64.b64encode(pdf).decode("ascii")
        mime = "application/pdf"
        filename = f"dossier-poseur-{client_id}.pdf"
    else:
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, mode="w", compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr("manifest.json", json.dumps({"generatedAt": now_iso, "device": device_norm}, ensure_ascii=False, indent=2))
            archive.writestr("dossier-poseur.json", json.dumps(payload, ensure_ascii=False, indent=2))
        content_b64 = base64.b64encode(buffer.getvalue()).decode("ascii")
        mime = "application/zip"
        filename = f"dossier-poseur-{client_id}.zip"

    dossier = db.execute(select(CrmInstallerDossierV2).where(CrmInstallerDossierV2.client_id == client_id).limit(1)).scalar_one_or_none()
    if dossier is not None:
        if export_format_norm == "pdf":
            dossier.last_export_pdf_at = datetime.now(timezone.utc)
        else:
            dossier.last_export_zip_at = datetime.now(timezone.utc)
        dossier.updated_at = datetime.now(timezone.utc)
        _save_installer_dossier_history(
            db,
            dossier=dossier,
            client_id=client_id,
            event_type="EXPORTED",
            event_origin="export",
            actor_user=actor_user,
            old_payload=None,
            new_payload={"format": export_format_norm, "device": device_norm, "filename": filename},
        )
        db.commit()

    return {
        "format": export_format_norm,
        "device": device_norm,
        "filename": filename,
        "mimeType": mime,
        "generatedAt": now_iso,
        "contentBase64": content_b64,
    }


def queue_installer_dossier_offline_sync_v2(
    db: Session,
    client_id: str,
    action: str,
    payload: dict[str, Any],
    actor_user: str = "system",
) -> dict[str, Any]:
    dossier = db.execute(select(CrmInstallerDossierV2).where(CrmInstallerDossierV2.client_id == client_id).limit(1)).scalar_one_or_none()
    if dossier is None:
        raise LookupError("Dossier poseur introuvable pour synchronisation hors ligne.")

    row = CrmInstallerOfflineSyncV2(
        dossier_id=dossier.id,
        client_id=client_id,
        sync_action=str(action or "patch"),
        payload_json=json.dumps(payload or {}, ensure_ascii=False),
        status="QUEUED",
    )
    db.add(row)
    _save_installer_dossier_history(
        db,
        dossier=dossier,
        client_id=client_id,
        event_type="OFFLINE_QUEUED",
        event_origin="offline",
        actor_user=actor_user,
        old_payload=None,
        new_payload={"syncAction": row.sync_action, "payload": payload},
    )
    db.commit()
    return {"queued": True, "syncId": row.id, "status": row.status}


def flush_installer_dossier_offline_sync_v2(db: Session, client_id: str, actor_user: str = "system") -> dict[str, Any]:
    dossier = db.execute(select(CrmInstallerDossierV2).where(CrmInstallerDossierV2.client_id == client_id).limit(1)).scalar_one_or_none()
    if dossier is None:
        raise LookupError("Dossier poseur introuvable pour synchronisation.")

    rows = db.execute(
        select(CrmInstallerOfflineSyncV2)
        .where(CrmInstallerOfflineSyncV2.client_id == client_id)
        .where(CrmInstallerOfflineSyncV2.status == "QUEUED")
        .order_by(CrmInstallerOfflineSyncV2.created_at.asc())
    ).scalars().all()

    processed = 0
    for row in rows:
        row.status = "SYNCED"
        row.processed_at = datetime.now(timezone.utc)
        processed += 1

    _save_installer_dossier_history(
        db,
        dossier=dossier,
        client_id=client_id,
        event_type="OFFLINE_SYNCED",
        event_origin="offline",
        actor_user=actor_user,
        old_payload=None,
        new_payload={"processed": processed},
    )
    db.commit()
    return {"processed": processed, "status": "SYNCED"}


def list_installer_dossier_history_v2(db: Session, client_id: str, limit: int = 200) -> list[dict[str, Any]]:
    dossier = db.execute(select(CrmInstallerDossierV2).where(CrmInstallerDossierV2.client_id == client_id).limit(1)).scalar_one_or_none()
    if dossier is None:
        return []

    rows = db.execute(
        select(CrmInstallerDossierHistoryV2)
        .where(CrmInstallerDossierHistoryV2.dossier_id == dossier.id)
        .order_by(CrmInstallerDossierHistoryV2.created_at.desc())
        .limit(max(1, min(500, int(limit or 200))))
    ).scalars().all()
    return [
        {
            "id": row.id,
            "eventType": row.event_type,
            "eventOrigin": row.event_origin,
            "actorUser": row.actor_user,
            "createdAt": _iso(row.created_at),
            "archived": bool(row.archived),
        }
        for row in rows
    ]


def delete_crm_client_v1(db: Session, client_id: str) -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    projects = db.execute(select(Projet).where(Projet.client_id == client_id)).scalars().all()
    project_ids = [project.id for project in projects]
    study_ids = [project.etude_id for project in projects if project.etude_id]

    supplier_orders = db.execute(select(SupplierOrder).where(SupplierOrder.client_id == client_id)).scalars().all()
    for order in supplier_orders:
        order.client_id = None
        if order.project_id in project_ids:
            order.project_id = None

    gmail_docs = db.execute(select(GmailImportedDocument).where(GmailImportedDocument.client_id == client_id)).scalars().all()
    for document in gmail_docs:
        document.client_id = None
        if document.project_id in project_ids:
            document.project_id = None

    for project in projects:
        db.delete(project)

    if study_ids:
        studies = db.execute(select(Etude).where(Etude.id.in_(study_ids))).scalars().all()
        for study in studies:
            db.delete(study)

    db.delete(client)
    db.commit()

    return {
        "deleted": True,
        "clientId": client_id,
    }
