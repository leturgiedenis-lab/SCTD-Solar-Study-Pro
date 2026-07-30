from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import PROJECT_ROOT
from backend.crm.client_upsert_service import upsert_client_from_imported_data
from backend.models import (
    Client,
    CrmDetectedDocumentType,
    CrmDocumentClassification,
    CrmImportedSourceType,
    CrmMaintenanceRun,
    CrmReviewQueueItem,
    GmailImportedDocument,
    SupplierOrder,
    SupplierOrderDocument,
)


QUOTE_RE = re.compile(r"(?:devis|quote)[\s_\-:]*([A-Z0-9\-]{3,})", re.IGNORECASE)
INVOICE_RE = re.compile(r"(?:facture|invoice)[\s_\-:]*([A-Z0-9\-]{3,})", re.IGNORECASE)
SFC_INVOICE_RE = re.compile(r"\bSFC-[A-Z0-9\-]+\b", re.IGNORECASE)
SCTD_QUOTE_RE = re.compile(r"SCTD[-_ ]?\d{3,}", re.IGNORECASE)
SIGNED_RE = re.compile(r"(sign[eé]|accept[eé]|valide)", re.IGNORECASE)
EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
PHONE_RE = re.compile(r"(?:\+\d{1,3}[\s.-]?)?(?:\d[\s.-]?){8,14}")
TECH_ID_RE = re.compile(r"^[A-Z0-9_-]{7,20}$")


@dataclass
class ClassifiedRecord:
    source_type: str
    source_id: str
    file_name: str
    imported_at: Optional[str]
    current_module: str
    detected_type: str
    has_invoice_number: bool
    has_quote_number: bool
    has_signed_proof: bool
    quote_number: str
    invoice_number: str
    client_id: Optional[str]
    confidence: float
    client_data: dict[str, Any]
    proposed_action: str
    reason: str


class RepairError(RuntimeError):
    pass


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _to_iso(value: Optional[datetime]) -> Optional[str]:
    if not value:
        return None
    return value.astimezone(timezone.utc).isoformat()


def _norm(value: Any) -> str:
    return " ".join(str(value or "").strip().split())


def _norm_l(value: Any) -> str:
    return _norm(value).lower()


def _norm_phone(value: Any) -> str:
    return "".join(ch for ch in str(value or "") if ch.isdigit() or ch == "+")


def _looks_technical(value: str) -> bool:
    probe = _norm(value)
    return bool(probe and TECH_ID_RE.fullmatch(probe))


def _extract_from_filename(file_name: str) -> dict[str, str]:
    name = _norm(file_name)
    lower_name = name.lower()

    quote_match = QUOTE_RE.search(name) or SCTD_QUOTE_RE.search(name)
    invoice_match = INVOICE_RE.search(name)
    signed = bool(SIGNED_RE.search(name))

    email_match = EMAIL_RE.search(name)
    phone_match = PHONE_RE.search(name)

    cleaned = re.sub(r"\.[a-z0-9]{2,5}$", "", lower_name, flags=re.IGNORECASE)
    cleaned = re.sub(r"(devis|quote|facture|invoice|signe|sign[eé]|accepte|accept[eé]|pdf|scan|copie|copy|signed)", " ", cleaned)
    cleaned = re.sub(r"[^a-zA-ZÀ-ÿ0-9 ]", " ", cleaned)
    cleaned = " ".join(token for token in cleaned.split() if token)

    words = [w for w in cleaned.split(" ") if len(w) >= 2 and not w.isdigit()]
    first_name = ""
    last_name = ""
    if words:
        alpha_words = [w for w in words if re.search(r"[a-zA-ZÀ-ÿ]", w)]
        if len(alpha_words) >= 2:
            first_name = alpha_words[0].capitalize()
            last_name = " ".join(part.capitalize() for part in alpha_words[1:3])
        elif len(alpha_words) == 1:
            last_name = alpha_words[0].capitalize()

    if _looks_technical(last_name):
        last_name = ""
    if _looks_technical(first_name):
        first_name = ""

    quote_number = ""
    if quote_match:
        quote_number = quote_match.group(1) if hasattr(quote_match, "group") and quote_match.groups() else quote_match.group(0)

    invoice_number = ""
    sfc_invoice_match = SFC_INVOICE_RE.search(name)
    if sfc_invoice_match:
        invoice_number = sfc_invoice_match.group(0)
    elif invoice_match:
        invoice_number = invoice_match.group(1)

    return {
        "firstName": first_name,
        "lastName": last_name,
        "email": email_match.group(0).lower() if email_match else "",
        "phone": _norm_phone(phone_match.group(0)) if phone_match else "",
        "quoteNumber": _norm(quote_number),
        "invoiceNumber": _norm(invoice_number),
        "signed": "1" if signed else "0",
    }


def _parse_address_json(payload: str | None) -> dict[str, str]:
    if not payload:
        return {}
    try:
        parsed = json.loads(payload)
    except Exception:
        return {}
    if not isinstance(parsed, dict):
        return {}

    email = _norm_l(parsed.get("email"))
    if email.endswith("@wattuneed.com"):
        email = ""

    return {
        "firstName": _norm(parsed.get("firstName")),
        "lastName": _norm(parsed.get("lastName")),
        "fullName": _norm(parsed.get("fullName")),
        "company": _norm(parsed.get("company")),
        "email": email,
        "phone": _norm_phone(parsed.get("phone")),
        "address": _norm(parsed.get("addressLine1") or parsed.get("normalizedAddress")),
        "postalCode": _norm(parsed.get("postalCode")),
        "city": _norm(parsed.get("city")),
        "country": _norm(parsed.get("country")) or "France",
    }


def _classify_record(
    source_type: str,
    source_id: str,
    file_name: str,
    imported_at: Optional[str],
    client_id: Optional[str],
    doc_type_hint: str,
    client_data: dict[str, Any],
) -> ClassifiedRecord:
    filename_data = _extract_from_filename(file_name)
    invoice_number = _norm(filename_data["invoiceNumber"])
    has_invoice_marker = bool(INVOICE_RE.search(file_name))
    has_invoice_number = bool(invoice_number)
    has_sfc_invoice_number = invoice_number.lower().startswith("sfc-")
    has_quote_number = bool(filename_data["quoteNumber"])
    has_signed_proof = filename_data["signed"] == "1"

    explicit_invoice_type = _norm_l(doc_type_hint) == "invoice"
    invoice_is_valid = has_sfc_invoice_number

    if invoice_is_valid and (explicit_invoice_type or has_invoice_number):
        detected = CrmDetectedDocumentType.INVOICE
        action = "KEEP_INVOICES"
        confidence = 0.98 if explicit_invoice_type else 0.92
        reason = "invoice_criteria_matched"
    elif has_quote_number and has_signed_proof:
        detected = CrmDetectedDocumentType.SIGNED_QUOTE
        action = "MOVE_TO_SIGNED_QUOTES"
        confidence = 0.9
        reason = "signed_quote_detected"
    elif has_quote_number:
        detected = CrmDetectedDocumentType.QUOTE
        action = "MOVE_TO_QUOTES"
        confidence = 0.86
        reason = "quote_detected"
    elif explicit_invoice_type or has_invoice_marker:
        detected = CrmDetectedDocumentType.REVIEW
        action = "MOVE_TO_REVIEW"
        confidence = 0.35
        reason = "invoice_without_sfc_prefix"
    elif any([client_data.get("firstName"), client_data.get("lastName"), client_data.get("email"), client_data.get("phone")]):
        detected = CrmDetectedDocumentType.CLIENT_ONLY
        action = "MOVE_TO_CLIENTS_ONLY"
        confidence = 0.75
        reason = "client_data_detected"
    else:
        detected = CrmDetectedDocumentType.REVIEW
        action = "MOVE_TO_REVIEW"
        confidence = 0.4
        reason = "insufficient_data"

    merged_client_data = {
        "firstName": _norm(client_data.get("firstName") or filename_data.get("firstName")),
        "lastName": _norm(client_data.get("lastName") or filename_data.get("lastName")),
        "fullName": _norm(client_data.get("fullName")),
        "company": _norm(client_data.get("company")),
        "email": _norm_l(client_data.get("email") or filename_data.get("email")),
        "phone": _norm_phone(client_data.get("phone") or filename_data.get("phone")),
        "address": _norm(client_data.get("address")),
        "postalCode": _norm(client_data.get("postalCode")),
        "city": _norm(client_data.get("city")),
        "country": _norm(client_data.get("country")) or "France",
        "clientReference": _norm(client_data.get("clientReference")),
        "quoteNumber": filename_data.get("quoteNumber") or "",
        "invoiceNumber": filename_data.get("invoiceNumber") or "",
        "origin": source_type,
    }

    return ClassifiedRecord(
        source_type=source_type,
        source_id=source_id,
        file_name=file_name,
        imported_at=imported_at,
        current_module="billing",
        detected_type=str(detected),
        has_invoice_number=has_invoice_number,
        has_quote_number=has_quote_number,
        has_signed_proof=has_signed_proof,
        quote_number=_norm(filename_data.get("quoteNumber")),
        invoice_number=_norm(filename_data.get("invoiceNumber")),
        client_id=client_id,
        confidence=confidence,
        client_data=merged_client_data,
        proposed_action=action,
        reason=reason,
    )


def _record_fingerprint(record: ClassifiedRecord) -> str:
    payload = {
        "source_type": record.source_type,
        "source_id": record.source_id,
        "detected_type": record.detected_type,
        "quote_number": record.quote_number,
        "invoice_number": record.invoice_number,
        "client_data": record.client_data,
    }
    return hashlib.sha1(json.dumps(payload, ensure_ascii=True, sort_keys=True).encode("utf-8")).hexdigest()


def _audit_records(db: Session) -> list[ClassifiedRecord]:
    records: list[ClassifiedRecord] = []

    gmail_docs = db.execute(select(GmailImportedDocument).order_by(GmailImportedDocument.imported_at.desc())).scalars().all()
    for doc in gmail_docs:
        records.append(
            _classify_record(
                source_type=CrmImportedSourceType.GMAIL,
                source_id=doc.id,
                file_name=_norm(doc.filename) or "document",
                imported_at=_to_iso(doc.imported_at),
                client_id=doc.client_id,
                doc_type_hint="",
                client_data={},
            )
        )

    order_docs = db.execute(select(SupplierOrderDocument)).scalars().all()
    order_ids = [doc.supplier_order_id for doc in order_docs]
    order_map: dict[str, SupplierOrder] = {}
    if order_ids:
        orders = db.execute(select(SupplierOrder).where(SupplierOrder.id.in_(order_ids))).scalars().all()
        order_map = {order.id: order for order in orders}

    for doc in order_docs:
        order = order_map.get(doc.supplier_order_id)
        client_data = _parse_address_json(order.delivery_address_json if order else None)
        if not any(client_data.values()):
            client_data = _parse_address_json(order.billing_address_json if order else None)
        if order is not None:
            client_data["clientReference"] = _norm(order.supplier_order_reference)

        records.append(
            _classify_record(
                source_type=CrmImportedSourceType.SUPPLIER_ORDER_DOCUMENT,
                source_id=doc.id,
                file_name=_norm(doc.filename or doc.reference or "supplier-document"),
                imported_at=_to_iso(doc.imported_at),
                client_id=order.client_id if order else None,
                doc_type_hint=_norm(doc.type),
                client_data=client_data,
            )
        )

    return records


def _backup_repair_scope(db: Session, migration_key: str) -> str:
    backup_dir = PROJECT_ROOT / "database" / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)
    backup_path = backup_dir / f"crm-backup-before-classification-fix-{migration_key}.json"

    clients = db.execute(select(Client)).scalars().all()
    gmail_docs = db.execute(select(GmailImportedDocument)).scalars().all()
    supplier_orders = db.execute(select(SupplierOrder)).scalars().all()
    supplier_docs = db.execute(select(SupplierOrderDocument)).scalars().all()

    payload = {
        "exportedAt": _to_iso(_utc_now()),
        "counts": {
            "clients": len(clients),
            "gmailDocs": len(gmail_docs),
            "supplierOrders": len(supplier_orders),
            "supplierOrderDocs": len(supplier_docs),
        },
        "clients": [
            {
                "id": c.id,
                "reference": c.reference,
                "nom": c.nom,
                "prenom": c.prenom,
                "email": c.email_principal,
                "phone": c.telephone_principal,
            }
            for c in clients
        ],
        "gmailDocs": [
            {
                "id": d.id,
                "filename": d.filename,
                "clientId": d.client_id,
                "projectId": d.project_id,
                "importedAt": _to_iso(d.imported_at),
            }
            for d in gmail_docs
        ],
        "supplierOrders": [
            {
                "id": o.id,
                "reference": o.supplier_order_reference,
                "clientId": o.client_id,
                "status": o.status,
                "deliveryAddress": o.delivery_address_json,
                "billingAddress": o.billing_address_json,
            }
            for o in supplier_orders
        ],
        "supplierOrderDocs": [
            {
                "id": d.id,
                "supplierOrderId": d.supplier_order_id,
                "type": d.type,
                "filename": d.filename,
                "reference": d.reference,
            }
            for d in supplier_docs
        ],
    }

    backup_path.write_text(json.dumps(payload, ensure_ascii=True, indent=2), encoding="utf-8")
    return str(backup_path)


def _classification_payload(record: ClassifiedRecord) -> dict[str, Any]:
    return {
        "id": f"{record.source_type}:{record.source_id}",
        "sourceType": record.source_type,
        "sourceId": record.source_id,
        "fileName": record.file_name,
        "importedAt": record.imported_at,
        "currentModule": record.current_module,
        "detectedType": record.detected_type,
        "hasInvoiceNumber": record.has_invoice_number,
        "hasQuoteNumber": record.has_quote_number,
        "hasSignedPdf": record.has_signed_proof,
        "clientMatch": record.client_id,
        "quoteNumber": record.quote_number,
        "invoiceNumber": record.invoice_number,
        "proposedAction": record.proposed_action,
        "confidence": round(float(record.confidence or 0.0), 3),
        "reason": record.reason,
    }


def billing_overview(db: Session) -> dict[str, Any]:
    classifications = db.execute(select(CrmDocumentClassification)).scalars().all()

    if not classifications:
        records = _audit_records(db)
        payload_rows = [_classification_payload(row) for row in records]
    else:
        payload_rows = []
        for row in classifications:
            audit = {}
            if row.audit_payload_json:
                try:
                    audit = json.loads(row.audit_payload_json)
                except Exception:
                    audit = {}
            payload_rows.append(
                {
                    "id": row.id,
                    "sourceType": row.source_type,
                    "sourceId": row.source_id,
                    "fileName": audit.get("fileName") or audit.get("file_name") or "document",
                    "importedAt": audit.get("importedAt"),
                    "currentModule": row.current_module,
                    "detectedType": row.detected_type,
                    "hasInvoiceNumber": bool(row.has_invoice_number),
                    "hasQuoteNumber": bool(row.has_quote_number),
                    "hasSignedPdf": bool(row.has_signed_proof),
                    "clientMatch": row.client_id,
                    "quoteNumber": audit.get("quoteNumber") or "",
                    "invoiceNumber": audit.get("invoiceNumber") or "",
                    "proposedAction": row.proposed_action,
                    "confidence": float(row.confidence or 0.0),
                    "reason": audit.get("reason") or "classified",
                }
            )

    def by_type(document_type: str) -> list[dict[str, Any]]:
        return [item for item in payload_rows if str(item.get("detectedType") or "") == document_type]

    return {
        "tabs": {
            "quotes": by_type(CrmDetectedDocumentType.QUOTE),
            "signedQuotes": by_type(CrmDetectedDocumentType.SIGNED_QUOTE),
            "invoices": by_type(CrmDetectedDocumentType.INVOICE),
            "payments": by_type(CrmDetectedDocumentType.PAYMENT),
            "toReview": by_type(CrmDetectedDocumentType.REVIEW) + by_type(CrmDetectedDocumentType.CLIENT_ONLY),
        },
        "counts": {
            "quotes": len(by_type(CrmDetectedDocumentType.QUOTE)),
            "signedQuotes": len(by_type(CrmDetectedDocumentType.SIGNED_QUOTE)),
            "invoices": len(by_type(CrmDetectedDocumentType.INVOICE)),
            "payments": len(by_type(CrmDetectedDocumentType.PAYMENT)),
            "toReview": len(by_type(CrmDetectedDocumentType.REVIEW)) + len(by_type(CrmDetectedDocumentType.CLIENT_ONLY)),
        },
        "rows": payload_rows,
    }


def repair_crm_imported_document_classification(
    db: Session,
    *,
    dry_run: bool,
    operation_key: str = "repairCrmImportedDocumentClassification.v1",
) -> dict[str, Any]:
    records = _audit_records(db)

    analyzed_count = len(records)
    kept_invoices = 0
    moved_quotes = 0
    moved_signed_quotes = 0
    to_review_count = 0
    detected_client_rows = 0
    created_clients = 0
    updated_clients = 0
    duplicates_avoided = 0
    errors: list[str] = []
    audit_rows: list[dict[str, Any]] = []
    backup_path = None
    migration_key = _utc_now().strftime("%Y%m%d%H%M%S")

    if not dry_run:
        backup_path = _backup_repair_scope(db, migration_key)

    for record in records:
        payload_row = _classification_payload(record)
        audit_rows.append(payload_row)

        if record.detected_type == CrmDetectedDocumentType.INVOICE:
            kept_invoices += 1
        elif record.detected_type == CrmDetectedDocumentType.SIGNED_QUOTE:
            moved_signed_quotes += 1
        elif record.detected_type == CrmDetectedDocumentType.QUOTE:
            moved_quotes += 1
        else:
            to_review_count += 1

        client_payload = record.client_data
        has_client_data = any(
            [
                client_payload.get("firstName"),
                client_payload.get("lastName"),
                client_payload.get("company"),
                client_payload.get("email"),
                client_payload.get("phone"),
                client_payload.get("address"),
            ]
        )
        if has_client_data:
            detected_client_rows += 1

        try:
            upsert_result = upsert_client_from_imported_data(
                db,
                client_payload,
                {"sourceType": record.source_type, "sourceId": record.source_id},
                dry_run=dry_run,
            )
            duplicates_avoided += int(upsert_result.duplicates_avoided or 0)
            created_clients += int(upsert_result.created or 0)
            updated_clients += int(upsert_result.updated or 0)

            resolved_client_id = upsert_result.client_id or record.client_id
            payload_row["upsertAction"] = upsert_result.action
            payload_row["upsertScore"] = upsert_result.score
            payload_row["upsertReviewReason"] = upsert_result.review_reason
            payload_row["resolvedClientId"] = resolved_client_id

            if not dry_run:
                classification = db.execute(
                    select(CrmDocumentClassification).where(
                        CrmDocumentClassification.source_type == record.source_type,
                        CrmDocumentClassification.source_id == record.source_id,
                    )
                ).scalar_one_or_none()
                if classification is None:
                    classification = CrmDocumentClassification(
                        source_type=record.source_type,
                        source_id=record.source_id,
                    )

                classification.current_module = record.current_module
                classification.detected_type = record.detected_type
                classification.has_invoice_number = bool(record.has_invoice_number)
                classification.has_quote_number = bool(record.has_quote_number)
                classification.has_signed_proof = bool(record.has_signed_proof)
                classification.client_id = resolved_client_id
                classification.proposed_action = record.proposed_action
                classification.confidence = float(record.confidence or 0.0)
                classification.fingerprint = _record_fingerprint(record)
                classification.audit_payload_json = json.dumps(payload_row, ensure_ascii=True)
                classification.applied_migration_key = operation_key
                classification.updated_at = _utc_now()
                db.add(classification)

                if record.detected_type in {CrmDetectedDocumentType.REVIEW, CrmDetectedDocumentType.CLIENT_ONLY}:
                    review_reason = payload_row.get("upsertReviewReason") or record.reason
                    review = db.execute(
                        select(CrmReviewQueueItem).where(
                            CrmReviewQueueItem.source_type == record.source_type,
                            CrmReviewQueueItem.source_id == record.source_id,
                            CrmReviewQueueItem.reason == review_reason,
                        )
                    ).scalar_one_or_none()
                    if review is None:
                        review = CrmReviewQueueItem(
                            source_type=record.source_type,
                            source_id=record.source_id,
                            reason=review_reason,
                        )
                    review.payload_json = json.dumps(payload_row, ensure_ascii=True)
                    review.resolved = False
                    review.updated_at = _utc_now()
                    db.add(review)

                if resolved_client_id and record.source_type == CrmImportedSourceType.GMAIL:
                    doc = db.execute(select(GmailImportedDocument).where(GmailImportedDocument.id == record.source_id)).scalar_one_or_none()
                    if doc is not None and not doc.client_id:
                        doc.client_id = resolved_client_id

                if resolved_client_id and record.source_type == CrmImportedSourceType.SUPPLIER_ORDER_DOCUMENT:
                    doc = db.execute(select(SupplierOrderDocument).where(SupplierOrderDocument.id == record.source_id)).scalar_one_or_none()
                    if doc is not None:
                        order = db.execute(select(SupplierOrder).where(SupplierOrder.id == doc.supplier_order_id)).scalar_one_or_none()
                        if order is not None and not order.client_id:
                            order.client_id = resolved_client_id

        except Exception as row_error:
            errors.append(f"{record.source_type}:{record.source_id}: {row_error}")

    status = "DRY_RUN" if dry_run else ("APPLIED" if not errors else "PARTIAL")

    run = CrmMaintenanceRun(
        operation_key=operation_key,
        dry_run=dry_run,
        analyzed_count=analyzed_count,
        kept_invoices=kept_invoices,
        moved_quotes=moved_quotes,
        moved_signed_quotes=moved_signed_quotes,
        to_review_count=to_review_count,
        detected_client_rows=detected_client_rows,
        created_clients=created_clients,
        updated_clients=updated_clients,
        duplicates_avoided=duplicates_avoided,
        errors_count=len(errors),
        status=status,
        backup_path=backup_path,
        summary_json=json.dumps({"rows": audit_rows[:800], "errors": errors[:100]}, ensure_ascii=True),
        executed_at=_utc_now(),
    )
    db.add(run)

    if not dry_run:
        try:
            db.commit()
        except Exception as commit_error:
            db.rollback()
            raise RepairError(f"Echec transactionnel de la migration: {commit_error}") from commit_error
    else:
        db.rollback()

    return {
        "operationKey": operation_key,
        "dryRun": dry_run,
        "status": status,
        "analyzed": analyzed_count,
        "keptInvoices": kept_invoices,
        "movedQuotes": moved_quotes,
        "movedSignedQuotes": moved_signed_quotes,
        "toReview": to_review_count,
        "detectedClientRows": detected_client_rows,
        "createdClients": created_clients,
        "updatedClients": updated_clients,
        "duplicatesAvoided": duplicates_avoided,
        "errors": errors,
        "backupPath": backup_path,
        "audit": audit_rows,
    }


def maintenance_runs_history(db: Session, limit: int = 20) -> dict[str, Any]:
    safe_limit = max(1, min(int(limit or 20), 100))
    runs = db.execute(select(CrmMaintenanceRun).order_by(CrmMaintenanceRun.executed_at.desc()).limit(safe_limit)).scalars().all()

    return {
        "runs": [
            {
                "id": row.id,
                "operationKey": row.operation_key,
                "dryRun": bool(row.dry_run),
                "status": row.status,
                "analyzed": int(row.analyzed_count or 0),
                "keptInvoices": int(row.kept_invoices or 0),
                "movedQuotes": int(row.moved_quotes or 0),
                "movedSignedQuotes": int(row.moved_signed_quotes or 0),
                "toReview": int(row.to_review_count or 0),
                "createdClients": int(row.created_clients or 0),
                "updatedClients": int(row.updated_clients or 0),
                "duplicatesAvoided": int(row.duplicates_avoided or 0),
                "errorsCount": int(row.errors_count or 0),
                "backupPath": row.backup_path,
                "executedAt": _to_iso(row.executed_at),
            }
            for row in runs
        ]
    }
