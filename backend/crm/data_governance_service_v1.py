from __future__ import annotations

import hashlib
import json
import shutil
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.config import PROJECT_ROOT, settings
from backend.models import (
    Client,
    CrmClientInvoiceV4,
    ProjectEventV1,
    ProjectNotificationV1,
    ProjectRuleExecutionV1,
    ProjectStateV1,
    ProjectTaskV1,
    SupplierOrder,
)
from backend.orchestrator.project_orchestrator_v1 import apply_project_state_patch_v1, get_project_state_v1

DEBUG_PURGE_DIR = PROJECT_ROOT / "debug" / "data_purge"
DEBUG_QUOTE_DIR = PROJECT_ROOT / "debug" / "quote_persistence"
TRASH_STORE_FILE = DEBUG_PURGE_DIR / "trash_store.json"
CONFIRM_PHRASE = "CONFIRMER_PURGE"


def _utc_iso(value: datetime | None = None) -> str:
    current = value or datetime.now(timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    return current.astimezone(timezone.utc).isoformat()


def _safe_json_loads(raw: str | None, fallback: Any) -> Any:
    if not raw:
        return fallback
    try:
        return json.loads(raw)
    except (TypeError, ValueError):
        return fallback


def _write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def _resolve_sqlite_path() -> Path:
    url = str(settings.database_url or "").strip()
    marker = "sqlite:///"
    if not url.startswith(marker):
        raise ValueError("Base de donnees non SQLite: purge controlee indisponible.")
    raw_path = url[len(marker):]
    return Path(raw_path).resolve()


def _sha256_file(path: Path) -> str:
    hasher = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            hasher.update(chunk)
    return hasher.hexdigest()


def _load_trash_store() -> dict[str, Any]:
    if not TRASH_STORE_FILE.exists():
        return {"entries": []}
    payload = _safe_json_loads(TRASH_STORE_FILE.read_text(encoding="utf-8"), {"entries": []})
    if not isinstance(payload, dict):
        return {"entries": []}
    entries = payload.get("entries")
    if not isinstance(entries, list):
        payload["entries"] = []
    return payload


def _save_trash_store(payload: dict[str, Any]) -> None:
    _write_json(TRASH_STORE_FILE, payload)


def create_backup_snapshot_v1(*, actor: str) -> dict[str, Any]:
    db_path = _resolve_sqlite_path()
    if not db_path.exists():
        raise FileNotFoundError(f"Base de donnees introuvable: {db_path}")

    backup_dir = PROJECT_ROOT / "database" / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)

    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    backup_path = backup_dir / f"purge_backup_{timestamp}.db"
    shutil.copy2(db_path, backup_path)

    manifest = {
        "createdAt": _utc_iso(),
        "createdBy": actor,
        "databasePath": str(db_path),
        "backupPath": str(backup_path),
        "sizeBytes": backup_path.stat().st_size,
        "sha256": _sha256_file(backup_path),
    }
    _write_json(DEBUG_PURGE_DIR / "backup_manifest.json", manifest)
    return manifest


def _count(db: Session, model: Any) -> int:
    return int(db.execute(select(func.count(model.id))).scalar_one() or 0)


def build_data_inventory_v1(db: Session) -> dict[str, Any]:
    inventory = {
        "generatedAt": _utc_iso(),
        "databasePath": str(_resolve_sqlite_path()),
        "tables": {
            "clients": _count(db, Client),
            "projectStates": _count(db, ProjectStateV1),
            "projectEvents": _count(db, ProjectEventV1),
            "projectTasks": _count(db, ProjectTaskV1),
            "projectNotifications": _count(db, ProjectNotificationV1),
            "projectRuleExecutions": _count(db, ProjectRuleExecutionV1),
            "clientInvoicesV4": _count(db, CrmClientInvoiceV4),
            "supplierOrders": _count(db, SupplierOrder),
        },
        "supplierProtection": {
            "supplierTables": ["supplier_orders", "supplier_order_items", "supplier_order_documents", "supplier_order_detail_history"],
            "supplierOrdersProtectedCount": _count(db, SupplierOrder),
            "policy": "SUPPLIER_DATA_PROTECTED",
        },
    }
    _write_json(DEBUG_PURGE_DIR / "before_purge_inventory.json", inventory)
    return inventory


def _normalize_quote_status(value: Any) -> str:
    probe = str(value or "").strip().lower()
    if probe in {"validated", "valide", "signed", "signe", "accepted", "accepte"}:
        return "validated"
    if probe in {"rejected", "refused", "cancelled", "canceled", "annule", "remplace", "replaced"}:
        return "cancelled"
    return "draft"


def _collect_quotes_from_state(project_id: str, state: dict[str, Any]) -> list[dict[str, Any]]:
    quotation = state.get("quotation") if isinstance(state, dict) else {}
    if not isinstance(quotation, dict):
        return []
    saved = quotation.get("savedQuotes") if isinstance(quotation.get("savedQuotes"), list) else []
    candidates = list(saved)
    if not candidates and quotation.get("quoteId"):
        candidates = [quotation]

    rows = []
    for quote in candidates:
        if not isinstance(quote, dict):
            continue
        totals = quote.get("totals") if isinstance(quote.get("totals"), dict) else {}
        rows.append(
            {
                "projectId": project_id,
                "quoteId": quote.get("quoteId") or quote.get("id") or quote.get("quoteNumber") or quote.get("reference"),
                "quoteNumber": quote.get("quoteNumber") or quote.get("reference") or "DEV",
                "quoteVersion": int(quote.get("quoteVersion") or quote.get("version") or 1),
                "status": _normalize_quote_status(quote.get("status")),
                "updatedAt": quote.get("updatedAt") or quote.get("validatedAt") or quote.get("createdAt"),
                "totals": {
                    "totalHt": float(totals.get("totalHt") or quote.get("totalHt") or 0),
                    "totalVat": float(totals.get("totalVat") or quote.get("totalVat") or 0),
                    "totalTtc": float(totals.get("totalTtc") or quote.get("totalTtc") or 0),
                },
                "raw": quote,
            }
        )
    return rows


def build_quote_persistence_diagnostic_v1(db: Session, *, project_id: str | None = None) -> dict[str, Any]:
    DEBUG_QUOTE_DIR.mkdir(parents=True, exist_ok=True)

    selected_project_id = str(project_id or "").strip() or None
    latest_event = None

    if selected_project_id:
        latest_event = db.execute(
            select(ProjectEventV1)
            .where(ProjectEventV1.project_id == selected_project_id)
            .where(ProjectEventV1.event_type.in_(["quotation.saved", "quotation.validated", "quotation.signed"]))
            .order_by(ProjectEventV1.created_at.desc())
            .limit(1)
        ).scalar_one_or_none()
    else:
        latest_event = db.execute(
            select(ProjectEventV1)
            .where(ProjectEventV1.event_type.in_(["quotation.saved", "quotation.validated", "quotation.signed"]))
            .order_by(ProjectEventV1.created_at.desc())
            .limit(1)
        ).scalar_one_or_none()
        if latest_event:
            selected_project_id = latest_event.project_id

    if not selected_project_id:
        raise LookupError("Aucun evenement devis detecte pour generer le diagnostic.")

    project_state_payload = get_project_state_v1(db, selected_project_id)
    state = project_state_payload.get("state") if isinstance(project_state_payload, dict) else {}
    quote_rows = _collect_quotes_from_state(selected_project_id, state)
    quote_rows_sorted = sorted(quote_rows, key=lambda row: str(row.get("updatedAt") or ""), reverse=True)
    stored_quote = quote_rows_sorted[0] if quote_rows_sorted else {}
    client_id = (
        (state.get("crm") or {}).get("clientId")
        if isinstance(state.get("crm"), dict)
        else None
    )

    all_states = db.execute(select(ProjectStateV1)).scalars().all()
    all_quotes: list[dict[str, Any]] = []
    for state_row in all_states:
        snapshot = _safe_json_loads(state_row.snapshot_json, {})
        all_quotes.extend(_collect_quotes_from_state(state_row.project_id, snapshot))

    all_quotes_sorted = sorted(
        all_quotes,
        key=lambda row: (str(row.get("updatedAt") or ""), str(row.get("projectId") or ""), str(row.get("quoteId") or "")),
        reverse=True,
    )

    dp_quotes = [
        {
            "projectId": row.get("projectId"),
            "quoteId": row.get("quoteId"),
            "quoteNumber": row.get("quoteNumber"),
            "quoteVersion": row.get("quoteVersion"),
            "status": row.get("status"),
            "eligibleForDp": row.get("status") == "validated",
            "totalTtc": row.get("totals", {}).get("totalTtc", 0),
        }
        for row in all_quotes_sorted
    ]

    quote_save_request = {
        "projectId": selected_project_id,
        "eventType": latest_event.event_type if latest_event else None,
        "sourceModule": latest_event.source_module if latest_event else None,
        "actor": latest_event.actor if latest_event else None,
        "payload": _safe_json_loads(latest_event.payload_json, {}) if latest_event else {},
        "createdAt": _utc_iso(latest_event.created_at) if latest_event else None,
    }

    quote_save_response = {
        "projectId": selected_project_id,
        "version": project_state_payload.get("version", 0),
        "quotationSavedQuotesCount": len(quote_rows),
        "activeQuote": {
            "quoteId": stored_quote.get("quoteId"),
            "quoteNumber": stored_quote.get("quoteNumber"),
            "quoteVersion": stored_quote.get("quoteVersion"),
            "status": stored_quote.get("status"),
        },
    }

    report_lines = [
        "# Diagnostic persistence devis",
        "",
        f"- generatedAt: {_utc_iso()}",
        f"- projectId cible: {selected_project_id}",
        f"- evenement devis recent: {quote_save_request.get('eventType') or '-'}",
        f"- savedQuotes dans le projet: {len(quote_rows)}",
        f"- total devis references (tous projets): {len(all_quotes_sorted)}",
        "",
        "## Conclusion",
        "- Source unique retenue: ProjectStateV1.state.quotation.savedQuotes",
        "- Les vues doivent lire prioritairement cette source (avec fallback quotation active).",
        "- Statuts normalises pour exploitation UI: validated | draft | cancelled.",
    ]

    _write_json(DEBUG_QUOTE_DIR / "quote_save_request.json", quote_save_request)
    _write_json(DEBUG_QUOTE_DIR / "quote_save_response.json", quote_save_response)
    _write_json(DEBUG_QUOTE_DIR / "stored_quote.json", stored_quote)
    _write_json(DEBUG_QUOTE_DIR / "registered_quotes_query.json", {"rows": all_quotes_sorted})
    _write_json(DEBUG_QUOTE_DIR / "dp_quotes_query.json", {"rows": dp_quotes})
    (DEBUG_QUOTE_DIR / "diagnostic_report.md").write_text("\n".join(report_lines), encoding="utf-8")

    active_quote_id = stored_quote.get("quoteId")
    active_quote_status = _normalize_quote_status(stored_quote.get("status")) if stored_quote else "draft"
    present_in_saved_quotes_query = any(
        str(row.get("projectId") or "") == str(selected_project_id)
        and str(row.get("quoteId") or "") == str(active_quote_id or "")
        for row in all_quotes_sorted
    )
    present_in_dp_query = any(
        str(row.get("projectId") or "") == str(selected_project_id)
        and str(row.get("quoteId") or "") == str(active_quote_id or "")
        for row in dp_quotes
    )

    return {
        "projectId": selected_project_id,
        "clientId": client_id,
        "quoteId": active_quote_id,
        "statusNormalized": active_quote_status,
        "presentInPersistentSource": bool(stored_quote),
        "presentInSavedQuotesQuery": present_in_saved_quotes_query,
        "presentInDpQuery": present_in_dp_query,
        "artifactsCreated": True,
        "quoteRows": len(quote_rows),
        "registeredQuotes": len(all_quotes_sorted),
        "artifactsDir": str(DEBUG_QUOTE_DIR),
    }


def _has_supplier_protection_blockers(db: Session, *, client_ids: list[str], project_ids: list[str]) -> list[dict[str, Any]]:
    blockers: list[dict[str, Any]] = []
    if client_ids:
        rows = db.execute(select(SupplierOrder).where(SupplierOrder.client_id.in_(client_ids))).scalars().all()
        for row in rows:
            blockers.append(
                {
                    "code": "SUPPLIER_DATA_PROTECTED",
                    "scope": "client",
                    "clientId": row.client_id,
                    "supplierOrderReference": row.supplier_order_reference,
                    "message": "Suppression bloquee: commande fournisseur liee au client.",
                }
            )
    if project_ids:
        rows = db.execute(select(SupplierOrder).where(SupplierOrder.project_id.in_(project_ids))).scalars().all()
        for row in rows:
            blockers.append(
                {
                    "code": "SUPPLIER_DATA_PROTECTED",
                    "scope": "project",
                    "projectId": row.project_id,
                    "supplierOrderReference": row.supplier_order_reference,
                    "message": "Suppression bloquee: commande fournisseur liee au projet.",
                }
            )
    return blockers


def build_purge_dry_run_v1(db: Session, *, actor: str, request_payload: dict[str, Any]) -> dict[str, Any]:
    operations = [str(item).strip().lower() for item in request_payload.get("operations", []) if str(item).strip()]
    project_ids = [str(item).strip() for item in request_payload.get("projectIds", []) if str(item).strip()]
    client_ids = [str(item).strip() for item in request_payload.get("clientIds", []) if str(item).strip()]

    blockers = _has_supplier_protection_blockers(db, client_ids=client_ids, project_ids=project_ids)

    quote_candidates = 0
    dp_candidates = 0
    for project_id in project_ids:
        state_payload = get_project_state_v1(db, project_id)
        state = state_payload.get("state", {})
        quote_candidates += len(_collect_quotes_from_state(project_id, state))
        if isinstance(state.get("dpMairieV1"), dict) and state.get("dpMairieV1"):
            dp_candidates += 1

    invoice_candidates = 0
    if client_ids:
        invoice_candidates = int(
            db.execute(select(func.count(CrmClientInvoiceV4.id)).where(CrmClientInvoiceV4.client_id.in_(client_ids))).scalar_one()
            or 0
        )

    report = {
        "generatedAt": _utc_iso(),
        "actor": actor,
        "dryRun": True,
        "operations": operations,
        "targets": {
            "projectIds": project_ids,
            "clientIds": client_ids,
        },
        "candidates": {
            "quotes": quote_candidates,
            "dpStates": dp_candidates,
            "clientInvoices": invoice_candidates,
            "projects": len(project_ids),
            "clients": len(client_ids),
        },
        "blockers": blockers,
        "canExecute": len(blockers) == 0,
        "policy": {
            "supplier": "SUPPLIER_DATA_PROTECTED",
            "confirmationPhrase": CONFIRM_PHRASE,
        },
    }

    _write_json(DEBUG_PURGE_DIR / "dry_run_report.json", report)
    return report


def _append_trash_entry(entry: dict[str, Any]) -> None:
    store = _load_trash_store()
    store.setdefault("entries", []).append(entry)
    _save_trash_store(store)


def delete_quote_business_v1(
    db: Session,
    *,
    project_id: str,
    quote_id: str,
    quote_version: int,
    actor: str,
    dry_run: bool,
) -> dict[str, Any]:
    state_payload = get_project_state_v1(db, project_id)
    state = state_payload.get("state", {})
    quotation = state.get("quotation") if isinstance(state.get("quotation"), dict) else {}
    saved_quotes = quotation.get("savedQuotes") if isinstance(quotation.get("savedQuotes"), list) else []

    removed: list[dict[str, Any]] = []
    kept: list[dict[str, Any]] = []
    for row in saved_quotes:
        row_id = str(row.get("quoteId") or row.get("id") or "")
        row_version = int(row.get("quoteVersion") or row.get("version") or 1)
        if row_id == str(quote_id) and row_version == int(quote_version):
            removed.append(row)
        else:
            kept.append(row)

    if not removed:
        raise LookupError("Devis introuvable dans le projet cible.")

    if dry_run:
        return {
            "dryRun": True,
            "projectId": project_id,
            "quoteId": quote_id,
            "quoteVersion": int(quote_version),
            "removedCount": len(removed),
        }

    next_quotation = dict(quotation)
    next_quotation["savedQuotes"] = kept
    if str(next_quotation.get("quoteId") or "") == str(quote_id) and int(next_quotation.get("quoteVersion") or 1) == int(quote_version):
        if kept:
            latest = sorted(kept, key=lambda item: int(item.get("quoteVersion") or 0), reverse=True)[0]
            next_quotation["quoteId"] = latest.get("quoteId") or latest.get("id")
            next_quotation["quoteNumber"] = latest.get("quoteNumber") or latest.get("reference")
            next_quotation["quoteVersion"] = int(latest.get("quoteVersion") or latest.get("version") or 1)
            next_quotation["status"] = latest.get("status") or "draft"
        else:
            next_quotation["quoteId"] = None
            next_quotation["quoteNumber"] = None
            next_quotation["quoteVersion"] = 0
            next_quotation["status"] = "not_saved"

    apply_project_state_patch_v1(
        db,
        project_id=project_id,
        source_module="maintenance",
        event_type="quotation.deleted",
        actor=actor,
        changes={"quotation": next_quotation},
        payload={"quoteId": quote_id, "quoteVersion": int(quote_version), "deleted": True},
    )

    for row in removed:
        _append_trash_entry(
            {
                "entityType": "quote",
                "projectId": project_id,
                "quoteId": quote_id,
                "quoteVersion": int(quote_version),
                "deletedAt": _utc_iso(),
                "deletedBy": actor,
                "payload": row,
            }
        )

    return {
        "dryRun": False,
        "projectId": project_id,
        "quoteId": quote_id,
        "quoteVersion": int(quote_version),
        "removedCount": len(removed),
    }


def restore_quote_business_v1(db: Session, *, project_id: str, quote_id: str, quote_version: int, actor: str) -> dict[str, Any]:
    store = _load_trash_store()
    entries = store.get("entries") if isinstance(store.get("entries"), list) else []

    restored_entry = None
    remaining = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        if (
            entry.get("entityType") == "quote"
            and str(entry.get("projectId") or "") == str(project_id)
            and str(entry.get("quoteId") or "") == str(quote_id)
            and int(entry.get("quoteVersion") or 1) == int(quote_version)
            and restored_entry is None
        ):
            restored_entry = entry
            continue
        remaining.append(entry)

    if restored_entry is None:
        raise LookupError("Aucun devis correspondant dans la corbeille.")

    state_payload = get_project_state_v1(db, project_id)
    state = state_payload.get("state", {})
    quotation = state.get("quotation") if isinstance(state.get("quotation"), dict) else {}
    saved_quotes = quotation.get("savedQuotes") if isinstance(quotation.get("savedQuotes"), list) else []

    payload = restored_entry.get("payload") if isinstance(restored_entry.get("payload"), dict) else None
    if not payload:
        raise ValueError("Corbeille invalide: payload devis manquant.")

    saved_quotes.append(payload)
    dedup: dict[tuple[str, int], dict[str, Any]] = {}
    for row in saved_quotes:
        key = (str(row.get("quoteId") or row.get("id") or row.get("quoteNumber") or row.get("reference") or ""), int(row.get("quoteVersion") or row.get("version") or 1))
        dedup[key] = row
    normalized = list(dedup.values())

    next_quotation = dict(quotation)
    next_quotation["savedQuotes"] = normalized
    next_quotation["quoteId"] = payload.get("quoteId") or payload.get("id")
    next_quotation["quoteNumber"] = payload.get("quoteNumber") or payload.get("reference")
    next_quotation["quoteVersion"] = int(payload.get("quoteVersion") or payload.get("version") or 1)
    next_quotation["status"] = payload.get("status") or "draft"

    apply_project_state_patch_v1(
        db,
        project_id=project_id,
        source_module="maintenance",
        event_type="quotation.restored",
        actor=actor,
        changes={"quotation": next_quotation},
        payload={"quoteId": quote_id, "quoteVersion": int(quote_version), "restored": True},
    )

    store["entries"] = remaining
    _save_trash_store(store)

    return {
        "projectId": project_id,
        "quoteId": quote_id,
        "quoteVersion": int(quote_version),
        "restored": True,
    }


def delete_dp_business_v1(db: Session, *, project_id: str, actor: str, dry_run: bool) -> dict[str, Any]:
    state_payload = get_project_state_v1(db, project_id)
    state = state_payload.get("state", {})
    dp_state = state.get("dpMairieV1") if isinstance(state.get("dpMairieV1"), dict) else {}

    if not dp_state:
        raise LookupError("Aucune donnee DP Mairie trouvee pour ce projet.")

    if dry_run:
        return {
            "dryRun": True,
            "projectId": project_id,
            "dpStateFound": True,
        }

    apply_project_state_patch_v1(
        db,
        project_id=project_id,
        source_module="maintenance",
        event_type="dp_mairie.deleted",
        actor=actor,
        changes={"dpMairieV1": {}},
        payload={"projectId": project_id, "deleted": True},
    )

    _append_trash_entry(
        {
            "entityType": "dpMairieV1",
            "projectId": project_id,
            "deletedAt": _utc_iso(),
            "deletedBy": actor,
            "payload": dp_state,
        }
    )

    return {
        "dryRun": False,
        "projectId": project_id,
        "deleted": True,
    }


def soft_delete_project_v1(db: Session, *, project_id: str, actor: str, dry_run: bool) -> dict[str, Any]:
    blockers = _has_supplier_protection_blockers(db, client_ids=[], project_ids=[project_id])
    if blockers:
        return {
            "dryRun": dry_run,
            "blocked": True,
            "blockers": blockers,
        }

    state_payload = get_project_state_v1(db, project_id)
    state = state_payload.get("state", {})
    metadata = state.get("metadata") if isinstance(state.get("metadata"), dict) else {}

    if dry_run:
        return {
            "dryRun": True,
            "projectId": project_id,
            "alreadyDeleted": metadata.get("deleted") is True,
            "blocked": False,
        }

    apply_project_state_patch_v1(
        db,
        project_id=project_id,
        source_module="maintenance",
        event_type="project.soft_deleted",
        actor=actor,
        changes={"metadata": {"deleted": True, "deletedAt": _utc_iso(), "deletedBy": actor}},
        payload={"projectId": project_id, "deleted": True},
    )
    return {
        "dryRun": False,
        "projectId": project_id,
        "deleted": True,
    }


def restore_project_v1(db: Session, *, project_id: str, actor: str) -> dict[str, Any]:
    apply_project_state_patch_v1(
        db,
        project_id=project_id,
        source_module="maintenance",
        event_type="project.restored",
        actor=actor,
        changes={"metadata": {"deleted": False, "deletedAt": None, "deletedBy": None}},
        payload={"projectId": project_id, "restored": True},
    )
    return {
        "projectId": project_id,
        "restored": True,
    }


def soft_delete_client_v1(db: Session, *, client_id: str, actor: str, dry_run: bool) -> dict[str, Any]:
    blockers = _has_supplier_protection_blockers(db, client_ids=[client_id], project_ids=[])
    if blockers:
        return {
            "dryRun": dry_run,
            "blocked": True,
            "blockers": blockers,
        }

    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    if dry_run:
        return {
            "dryRun": True,
            "clientId": client_id,
            "alreadyDeleted": str(client.statut or "").upper() == "SUPPRIME",
            "blocked": False,
        }

    client.statut = "SUPPRIME"
    db.commit()
    return {
        "dryRun": False,
        "clientId": client_id,
        "deleted": True,
        "actor": actor,
    }


def restore_client_v1(db: Session, *, client_id: str, actor: str) -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")
    if str(client.statut or "").upper() == "SUPPRIME":
        client.statut = "PROSPECT"
        db.commit()
    return {
        "clientId": client_id,
        "restored": True,
        "actor": actor,
    }


def execute_controlled_purge_v1(db: Session, *, actor: str, request_payload: dict[str, Any]) -> dict[str, Any]:
    dry_run_report = build_purge_dry_run_v1(db, actor=actor, request_payload=request_payload)
    if dry_run_report.get("blockers"):
        report = {
            "executed": False,
            "reason": "SUPPLIER_DATA_PROTECTED",
            "dryRun": dry_run_report,
        }
        _write_json(DEBUG_PURGE_DIR / "purge_report.json", report)
        return report

    if str(request_payload.get("confirmationPhrase") or "").strip() != CONFIRM_PHRASE:
        raise ValueError("Confirmation invalide. Phrase attendue: CONFIRMER_PURGE")

    manifest = create_backup_snapshot_v1(actor=actor)

    operations = [str(item).strip().lower() for item in request_payload.get("operations", []) if str(item).strip()]
    project_ids = [str(item).strip() for item in request_payload.get("projectIds", []) if str(item).strip()]
    client_ids = [str(item).strip() for item in request_payload.get("clientIds", []) if str(item).strip()]

    actions: list[dict[str, Any]] = []

    for project_id in project_ids:
        if "quotes" in operations:
            state_payload = get_project_state_v1(db, project_id)
            state = state_payload.get("state", {})
            for quote in _collect_quotes_from_state(project_id, state):
                quote_id = str(quote.get("quoteId") or "")
                quote_version = int(quote.get("quoteVersion") or 1)
                if quote_id:
                    actions.append(delete_quote_business_v1(db, project_id=project_id, quote_id=quote_id, quote_version=quote_version, actor=actor, dry_run=False))
        if "dp" in operations:
            try:
                actions.append(delete_dp_business_v1(db, project_id=project_id, actor=actor, dry_run=False))
            except LookupError:
                pass
        if "project" in operations:
            actions.append(soft_delete_project_v1(db, project_id=project_id, actor=actor, dry_run=False))

    if "invoices" in operations and client_ids:
        invoices = db.execute(select(CrmClientInvoiceV4).where(CrmClientInvoiceV4.client_id.in_(client_ids))).scalars().all()
        for invoice in invoices:
            db.delete(invoice)
        db.commit()
        actions.append({"entityType": "invoice", "deletedCount": len(invoices)})

    if "client" in operations:
        for client_id in client_ids:
            actions.append(soft_delete_client_v1(db, client_id=client_id, actor=actor, dry_run=False))

    report = {
        "executed": True,
        "executedAt": _utc_iso(),
        "actor": actor,
        "operations": operations,
        "targets": {
            "projectIds": project_ids,
            "clientIds": client_ids,
        },
        "backup": manifest,
        "actions": actions,
        "supplierPolicy": "SUPPLIER_DATA_PROTECTED",
    }

    _write_json(DEBUG_PURGE_DIR / "purge_report.json", report)
    return report
