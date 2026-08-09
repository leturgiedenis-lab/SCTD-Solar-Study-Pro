from __future__ import annotations

import json
import shutil
import sys
import sqlite3
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from backend.config import settings

ROOT_TABLES = {"clients", "etudes", "projets"}
ROOT_TABLE_LABELS = {
    "clients": "clients",
    "etudes": "study_records",
    "projets": "projects",
}
TARGET_COUNT_TABLES = [
    "clients",
    "etudes",
    "projets",
    "adresses_site",
    "points_gps",
    "project_states_v1",
    "project_events_v1",
    "project_tasks_v1",
    "project_notifications_v1",
    "project_rule_executions_v1",
    "study_transmissions_v1",
    "crm_client_profiles",
    "crm_client_payments",
    "crm_client_sav_tickets",
    "crm_client_documents",
    "crm_client_history_events",
    "crm_installer_dossiers_v2",
    "crm_installer_dossier_history_v2",
    "crm_installer_offline_sync_v2",
    "crm_workflow_events_v4",
    "crm_client_invoices_v4",
    "crm_payment_links_v4",
    "crm_reminders_v4",
    "gmail_imported_documents",
    "crm_document_classifications",
    "crm_review_queue_items",
    "crm_client_import_traces",
    "excel_client_source_links",
    "wattuneed_match_decision_logs",
    "wattuneed_material_gaps",
    "supplier_orders",
    "supplier_order_items",
    "supplier_order_documents",
    "supplier_order_detail_history",
]


def _utc_stamp() -> str:
    return datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")


def _resolve_db_path() -> Path:
    url = str(settings.database_url or "").strip()
    marker = "sqlite:///"
    if not url.startswith(marker):
        raise RuntimeError("Database URL must point to SQLite for this reset.")
    return Path(url[len(marker):]).resolve()


def _connect(db_path: Path) -> sqlite3.Connection:
    con = sqlite3.connect(db_path)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    return con


def _table_names(cur: sqlite3.Cursor) -> list[str]:
    return [row[0] for row in cur.execute("select name from sqlite_master where type='table' order by name").fetchall()]


def _foreign_key_targets(cur: sqlite3.Cursor, table: str) -> set[str]:
    return {
        str(row[2])
        for row in cur.execute(f'PRAGMA foreign_key_list("{table}")').fetchall()
        if row[2]
    }


def _discover_reset_tables(cur: sqlite3.Cursor) -> tuple[set[str], dict[str, set[str]]]:
    tables = set(_table_names(cur))
    selected = set(ROOT_TABLES.intersection(tables))
    references = {table: _foreign_key_targets(cur, table) for table in tables}

    queue: deque[str] = deque(selected)
    while queue:
        parent = queue.popleft()
        for table in tables:
            if table in selected:
                continue
            if parent in references.get(table, set()):
                selected.add(table)
                queue.append(table)

    dependents: dict[str, set[str]] = {table: set() for table in selected}
    for table in selected:
        for referenced in references.get(table, set()):
            if referenced in selected:
                dependents.setdefault(referenced, set()).add(table)

    return selected, dependents


def _compute_delete_order(selected: set[str], dependents: dict[str, set[str]]) -> list[str]:
    depth: dict[str, int] = {table: 0 for table in ROOT_TABLES if table in selected}
    queue: deque[str] = deque(depth.keys())

    while queue:
        parent = queue.popleft()
        parent_depth = depth[parent]
        for child in dependents.get(parent, set()):
            next_depth = parent_depth + 1
            if depth.get(child, -1) < next_depth:
                depth[child] = next_depth
                queue.append(child)

    missing = [table for table in selected if table not in depth]
    for table in missing:
        depth[table] = 1

    return sorted(selected, key=lambda name: (depth.get(name, 1), name), reverse=True)


def _count_table(cur: sqlite3.Cursor, table: str) -> int | None:
    try:
        return int(cur.execute(f'select count(*) from "{table}"').fetchone()[0])
    except sqlite3.Error:
        return None


def _count_quote_versions(cur: sqlite3.Cursor) -> int | None:
    try:
        rows = cur.execute("select snapshot_json from project_states_v1").fetchall()
    except sqlite3.Error:
        return None

    total = 0
    for row in rows:
        try:
            snapshot = json.loads(row[0] or "{}")
        except Exception:
            continue
        quotation = snapshot.get("quotation") if isinstance(snapshot, dict) else {}
        saved_quotes = quotation.get("savedQuotes") if isinstance(quotation, dict) and isinstance(quotation.get("savedQuotes"), list) else []
        total += len(saved_quotes)
    return total


def _count_product_catalog() -> dict[str, int | None]:
    catalog_path = PROJECT_ROOT / "database" / "products" / "catalog.json"
    resources_root = PROJECT_ROOT / "database" / "products" / "resources"
    images_root = PROJECT_ROOT / "database" / "products" / "images"
    counts: dict[str, int | None] = {
        "catalogProducts": None,
        "catalogResources": None,
        "resourceFiles": None,
        "imageFiles": None,
    }
    try:
        payload = json.loads(catalog_path.read_text(encoding="utf-8"))
        products = payload.get("products") if isinstance(payload, dict) else []
        if isinstance(products, list):
            counts["catalogProducts"] = len(products)
            counts["catalogResources"] = sum(1 for row in products if isinstance(row, dict) and row.get("isResource") is True)
    except Exception:
        pass

    try:
        counts["resourceFiles"] = sum(1 for path in resources_root.rglob("*") if path.is_file())
    except Exception:
        pass

    try:
        counts["imageFiles"] = sum(1 for path in images_root.rglob("*") if path.is_file())
    except Exception:
        pass

    return counts


def _capture_inventory(cur: sqlite3.Cursor) -> dict[str, Any]:
    counts = {table: _count_table(cur, table) for table in TARGET_COUNT_TABLES}
    counts["quoteVersions"] = _count_quote_versions(cur)
    counts.update(_count_product_catalog())
    return {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "databasePath": str(_resolve_db_path()),
        "counts": counts,
    }


def _write_json(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def reset_client_project_quote_data(*, actor: str = "maintenance-ui") -> dict[str, Any]:
    db_path = _resolve_db_path()
    if not db_path.exists():
        raise FileNotFoundError(f"Database not found: {db_path}")

    timestamp = _utc_stamp()
    backup_root = PROJECT_ROOT / "database" / "backups" / f"backup_before_real_client_reset_{timestamp}"
    backup_root.mkdir(parents=True, exist_ok=True)
    backup_db_path = backup_root / db_path.name
    shutil.copy2(db_path, backup_db_path)

    report_root = PROJECT_ROOT / "debug" / "data_purge"
    report_root.mkdir(parents=True, exist_ok=True)

    with _connect(db_path) as con:
        cur = con.cursor()
        before_inventory = _capture_inventory(cur)
        selected_tables, dependents = _discover_reset_tables(cur)
        delete_order = _compute_delete_order(selected_tables, dependents)

        deleted_counts: dict[str, int] = {}
        for table in delete_order:
            count_before = _count_table(cur, table) or 0
            cur.execute(f'DELETE FROM "{table}"')
            deleted_counts[table] = count_before

        for table in delete_order:
            try:
                cur.execute("DELETE FROM sqlite_sequence WHERE name = ?", (table,))
            except sqlite3.Error:
                pass

        con.commit()
        after_inventory = _capture_inventory(cur)

    report = {
        "actor": actor,
        "backup": {
            "createdAt": datetime.now(timezone.utc).isoformat(),
            "backupRoot": str(backup_root),
            "backupDatabasePath": str(backup_db_path),
        },
        "before": before_inventory,
        "after": after_inventory,
        "deletedTables": delete_order,
        "deletedCounts": deleted_counts,
        "preservedCatalog": {
            "products": after_inventory["counts"].get("catalogProducts"),
            "resources": after_inventory["counts"].get("catalogResources"),
            "resourceFiles": after_inventory["counts"].get("resourceFiles"),
            "imageFiles": after_inventory["counts"].get("imageFiles"),
        },
        "resetScope": {
            "roots": sorted(ROOT_TABLES),
            "tableCount": len(delete_order),
        },
    }

    _write_json(backup_root / "before_inventory.json", before_inventory)
    _write_json(backup_root / "after_inventory.json", after_inventory)
    _write_json(backup_root / "reset_report.json", report)
    _write_json(report_root / "latest_reset_report.json", report)
    return report


if __name__ == "__main__":
    result = reset_client_project_quote_data()
    print(json.dumps(result, ensure_ascii=False, indent=2))
