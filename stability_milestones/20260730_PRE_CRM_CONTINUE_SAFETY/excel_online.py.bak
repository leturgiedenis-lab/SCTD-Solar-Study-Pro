"""Microsoft Excel Online OAuth and table sync services."""

from __future__ import annotations

import base64
import hashlib
import json
import re
import secrets
import unicodedata
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import quote, urlencode

import httpx
from cryptography.fernet import Fernet
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from backend.config import settings
from backend.models import (
    AdresseSite,
    Client,
    ClientType,
    ExcelClientSourceLink,
    ExcelConnectionStatus,
    ExcelOAuthConnection,
    ExcelSourceConnection,
    ExcelSourceKey,
    ExcelSourceSyncRun,
    ExcelSyncRunStatus,
    Projet,
)
from backend.schemas import ClientCreate
from backend.services import create_client

EXCEL_SCOPES = [
    "offline_access",
    "openid",
    "profile",
    "email",
    "User.Read",
    "Files.Read",
]

GRAPH_API_BASE = "https://graph.microsoft.com/v1.0"


class ExcelOAuthConfigError(RuntimeError):
    pass


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc_aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _authority_base() -> str:
    tenant = str(settings.microsoft_tenant_id or "common").strip() or "common"
    if tenant.lower() != "common":
        raise ExcelOAuthConfigError("MICROSOFT_TENANT_ID doit etre 'common' pour accepter les comptes personnels Microsoft.")
    return f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0"


def _assert_oauth_configured() -> None:
    missing: list[str] = []
    if not settings.microsoft_client_id:
        missing.append("MICROSOFT_CLIENT_ID")
    if not settings.microsoft_client_secret:
        missing.append("MICROSOFT_CLIENT_SECRET")
    if not settings.microsoft_redirect_uri:
        missing.append("MICROSOFT_REDIRECT_URI")
    if missing:
        raise ExcelOAuthConfigError(
            "Configuration Microsoft OAuth incomplete cote serveur. Variables manquantes: " + ", ".join(missing)
        )
    if not settings.microsoft_token_encryption_key:
        raise ExcelOAuthConfigError("MICROSOFT_TOKEN_ENCRYPTION_KEY manquant cote serveur.")


def _fernet() -> Fernet:
    raw = settings.microsoft_token_encryption_key.encode("utf-8")
    digest = hashlib.sha256(raw).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def _encrypt_payload(payload: dict[str, Any]) -> str:
    cipher = _fernet()
    data = json.dumps(payload, ensure_ascii=True).encode("utf-8")
    return cipher.encrypt(data).decode("utf-8")


def _decrypt_payload(value: str | None) -> dict[str, Any]:
    if not value:
        return {}
    cipher = _fernet()
    decoded = cipher.decrypt(value.encode("utf-8"))
    parsed = json.loads(decoded.decode("utf-8"))
    return parsed if isinstance(parsed, dict) else {}


def _connection_or_create(db: Session) -> ExcelOAuthConnection:
    conn = db.execute(select(ExcelOAuthConnection).limit(1)).scalar_one_or_none()
    if conn is None:
        conn = ExcelOAuthConnection()
        db.add(conn)
        db.flush()
    return conn


def _status_from_connection(conn: ExcelOAuthConnection) -> str:
    expires_at = _as_utc_aware(conn.authorization_expires_at)
    if conn.status == ExcelConnectionStatus.CONNECTED and expires_at and expires_at <= _utc_now():
        return ExcelConnectionStatus.EXPIRED
    return conn.status


def _to_iso(value: datetime | None) -> str | None:
    normalized = _as_utc_aware(value)
    return normalized.isoformat() if normalized else None


def _build_authorization_url(state_token: str) -> str:
    query = urlencode(
        {
            "client_id": settings.microsoft_client_id,
            "response_type": "code",
            "redirect_uri": settings.microsoft_redirect_uri,
            "response_mode": "query",
            "scope": " ".join(EXCEL_SCOPES),
            "state": state_token,
            "prompt": "select_account",
        }
    )
    return f"{_authority_base()}/authorize?{query}"


def create_excel_connect_url(db: Session) -> dict[str, str]:
    _assert_oauth_configured()
    conn = _connection_or_create(db)
    state = secrets.token_urlsafe(48)
    conn.oauth_state = state
    conn.oauth_state_expires_at = _utc_now() + timedelta(minutes=10)
    conn.date_modification = _utc_now()
    db.commit()
    return {
        "auth_url": _build_authorization_url(state),
        "status": _status_from_connection(conn),
    }


def _exchange_authorization_code(code: str) -> dict[str, Any]:
    response = httpx.post(
        f"{_authority_base()}/token",
        data={
            "client_id": settings.microsoft_client_id,
            "client_secret": settings.microsoft_client_secret,
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": settings.microsoft_redirect_uri,
            "scope": " ".join(EXCEL_SCOPES),
        },
        timeout=25,
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise RuntimeError("Reponse OAuth Microsoft invalide.")
    return payload


def _to_expiration(expires_in: Any) -> datetime | None:
    seconds = int(expires_in or 0)
    if seconds <= 0:
        return None
    return _utc_now() + timedelta(seconds=seconds - 30)


def _authorization_session_expires_at() -> datetime:
    try:
        hours = int(settings.microsoft_authorization_session_hours)
    except Exception:
        hours = 5
    return _utc_now() + timedelta(hours=max(1, hours))


def _fetch_account_email(access_token: str) -> str:
    response = httpx.get(
        f"{GRAPH_API_BASE}/me?$select=mail,userPrincipalName",
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=20,
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        return ""
    return str(payload.get("mail") or payload.get("userPrincipalName") or "").strip().lower()


def excel_connection_status(db: Session) -> dict[str, Any]:
    conn = _connection_or_create(db)
    status = _status_from_connection(conn)
    return {
        "account_email": conn.account_email,
        "status": status,
        "last_sync_at": _to_iso(conn.last_sync_at),
        "authorization_expires_at": _to_iso(conn.authorization_expires_at),
        "last_workbook_item_id": conn.last_workbook_item_id,
        "last_table_name": conn.last_table_name,
        "last_rows_count": int(conn.last_rows_count or 0),
    }


def handle_excel_oauth_callback(db: Session, code: str, state: str) -> dict[str, Any]:
    _assert_oauth_configured()
    conn = _connection_or_create(db)

    if not conn.oauth_state or not conn.oauth_state_expires_at:
        raise ValueError("Etat OAuth introuvable. Relancez la connexion Excel Online.")
    if state != conn.oauth_state:
        raise ValueError("Etat OAuth invalide.")
    oauth_state_expires_at = _as_utc_aware(conn.oauth_state_expires_at)
    if oauth_state_expires_at and oauth_state_expires_at < _utc_now():
        raise ValueError("Etat OAuth expire. Relancez la connexion Excel Online.")

    token_payload = _exchange_authorization_code(code)
    access_token = str(token_payload.get("access_token") or "")
    if not access_token:
        raise RuntimeError("Jeton d'acces Microsoft absent.")

    account_email = _fetch_account_email(access_token)
    token_expires_at = _to_expiration(token_payload.get("expires_in"))

    conn.account_email = account_email or None
    conn.status = ExcelConnectionStatus.CONNECTED
    conn.scopes = str(token_payload.get("scope") or " ".join(EXCEL_SCOPES))
    conn.oauth_state = None
    conn.oauth_state_expires_at = None
    conn.authorization_expires_at = _authorization_session_expires_at()
    conn.encrypted_tokens = _encrypt_payload(
        {
            "access_token": access_token,
            "refresh_token": token_payload.get("refresh_token"),
            "token_type": token_payload.get("token_type", "Bearer"),
            "expires_at": token_expires_at.isoformat() if token_expires_at else None,
            "scope": token_payload.get("scope", " ".join(EXCEL_SCOPES)),
        }
    )
    conn.date_modification = _utc_now()
    db.commit()

    return excel_connection_status(db)


def _refresh_access_token_if_needed(db: Session, conn: ExcelOAuthConnection) -> dict[str, Any]:
    tokens = _decrypt_payload(conn.encrypted_tokens)
    if not tokens:
        raise RuntimeError("Jetons OAuth Microsoft indisponibles.")

    expires_at_raw = tokens.get("expires_at")
    expires_at = None
    if isinstance(expires_at_raw, str) and expires_at_raw:
        try:
            expires_at = datetime.fromisoformat(expires_at_raw)
            if expires_at.tzinfo is None:
                expires_at = expires_at.replace(tzinfo=timezone.utc)
        except ValueError:
            expires_at = None

    still_valid = bool(expires_at and expires_at > _utc_now() + timedelta(seconds=30))
    if still_valid and tokens.get("access_token"):
        conn.authorization_expires_at = _authorization_session_expires_at()
        conn.date_modification = _utc_now()
        db.commit()
        return tokens

    refresh_token = str(tokens.get("refresh_token") or "").strip()
    if not refresh_token:
        raise RuntimeError("Refresh token Microsoft absent. Reconnectez Excel Online.")

    response = httpx.post(
        f"{_authority_base()}/token",
        data={
            "client_id": settings.microsoft_client_id,
            "client_secret": settings.microsoft_client_secret,
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "scope": " ".join(EXCEL_SCOPES),
        },
        timeout=25,
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise RuntimeError("Reponse refresh token Microsoft invalide.")

    new_access_token = str(payload.get("access_token") or "").strip()
    if not new_access_token:
        raise RuntimeError("Nouveau jeton Microsoft absent.")

    refreshed_expires_at = _to_expiration(payload.get("expires_in"))
    updated = {
        "access_token": new_access_token,
        "refresh_token": payload.get("refresh_token") or refresh_token,
        "token_type": payload.get("token_type") or tokens.get("token_type") or "Bearer",
        "expires_at": refreshed_expires_at.isoformat() if refreshed_expires_at else None,
        "scope": payload.get("scope") or tokens.get("scope") or " ".join(EXCEL_SCOPES),
    }

    conn.encrypted_tokens = _encrypt_payload(updated)
    conn.status = ExcelConnectionStatus.CONNECTED
    conn.authorization_expires_at = _authorization_session_expires_at()
    conn.date_modification = _utc_now()
    db.commit()
    return updated


def _auth_header(tokens: dict[str, Any]) -> dict[str, str]:
    access_token = str(tokens.get("access_token") or "").strip()
    if not access_token:
        raise RuntimeError("Jeton Microsoft absent.")
    return {"Authorization": f"Bearer {access_token}"}


def _source_defaults() -> list[tuple[str, str]]:
    return [
        (ExcelSourceKey.SOURCE_1, "SOURCE EXCEL 1"),
        (ExcelSourceKey.SOURCE_2, "SOURCE EXCEL 2"),
    ]


def _safe_json_load(raw: str | None, default: Any) -> Any:
    if not raw:
        return default
    try:
        parsed = json.loads(raw)
    except Exception:
        return default
    return parsed


def _safe_json_dump(payload: Any) -> str:
    return json.dumps(payload, ensure_ascii=True)


def _source_or_create(db: Session, source_key: str) -> ExcelSourceConnection:
    probe = db.execute(select(ExcelSourceConnection).where(ExcelSourceConnection.source_key == source_key)).scalar_one_or_none()
    if probe:
        return probe
    default_labels = {key: label for key, label in _source_defaults()}
    label = default_labels.get(source_key, source_key)
    created = ExcelSourceConnection(source_key=source_key, label=label)
    db.add(created)
    db.flush()
    return created


def _ensure_sources_exist(db: Session) -> list[ExcelSourceConnection]:
    existing = db.execute(select(ExcelSourceConnection)).scalars().all()
    by_key = {row.source_key: row for row in existing}
    for source_key, _label in _source_defaults():
        if source_key not in by_key:
            by_key[source_key] = _source_or_create(db, source_key)
    db.commit()
    return [by_key[key] for key, _ in _source_defaults()]


def _source_to_payload(source: ExcelSourceConnection) -> dict[str, Any]:
    return {
        "id": source.id,
        "sourceKey": source.source_key,
        "label": source.label,
        "driveId": source.drive_id,
        "itemId": source.item_id,
        "workbookName": source.workbook_name,
        "worksheetName": source.worksheet_name,
        "tableName": source.table_name,
        "enabled": bool(source.enabled),
        "columnMapping": _safe_json_load(source.column_mapping_json, {}),
        "lastSyncAt": _to_iso(source.last_sync_at),
        "lastSyncStatus": source.last_sync_status or "",
        "rowsRead": int(source.rows_read or 0),
        "lastError": source.last_error,
    }


def list_excel_sources(db: Session) -> dict[str, Any]:
    sources = _ensure_sources_exist(db)
    return {
        "sources": [_source_to_payload(source) for source in sources]
    }


def save_excel_source_connection(
    db: Session,
    source_key: str,
    label: str | None,
    drive_id: str | None,
    item_id: str | None,
    workbook_name: str | None,
    worksheet_name: str | None,
    table_name: str | None,
    enabled: bool,
    column_mapping: dict[str, str] | None,
) -> dict[str, Any]:
    source = _source_or_create(db, source_key)
    source.label = _normalize_text(label) or source.label
    source.drive_id = _normalize_text(drive_id) or None
    source.item_id = _normalize_text(item_id) or None
    source.workbook_name = _normalize_text(workbook_name) or None
    source.worksheet_name = _normalize_text(worksheet_name) or None
    source.table_name = _normalize_text(table_name) or None
    source.enabled = bool(enabled)
    source.column_mapping_json = _safe_json_dump(column_mapping or {})
    source.date_modification = _utc_now()
    db.commit()
    db.refresh(source)
    return _source_to_payload(source)


def _connection_with_auth(db: Session) -> tuple[ExcelOAuthConnection, dict[str, str]]:
    conn = _connection_or_create(db)
    if _status_from_connection(conn) == ExcelConnectionStatus.DISCONNECTED:
        raise RuntimeError("Connexion Excel Online absente. Authentification requise.")
    tokens = _refresh_access_token_if_needed(db, conn)
    return conn, _auth_header(tokens)


def _graph_get_json(url: str, headers: dict[str, str], timeout: int = 25) -> dict[str, Any]:
    response = httpx.get(url, headers=headers, timeout=timeout)
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise RuntimeError("Reponse Microsoft Graph invalide.")
    return payload


def _item_workbook_base(drive_id: str | None, item_id: str) -> str:
    safe_item = quote(item_id)
    safe_drive = _normalize_text(drive_id)
    if safe_drive:
        return f"{GRAPH_API_BASE}/drives/{quote(safe_drive)}/items/{safe_item}/workbook"
    return f"{GRAPH_API_BASE}/me/drive/items/{safe_item}/workbook"


def list_excel_files(db: Session, top: int = 100) -> dict[str, Any]:
    _conn, headers = _connection_with_auth(db)
    safe_top = max(10, min(200, int(top or 100)))

    files_by_id: dict[str, dict[str, Any]] = {}
    urls = [
        f"{GRAPH_API_BASE}/me/drive/recent?$top={safe_top}",
        f"{GRAPH_API_BASE}/me/drive/root/children?$top={safe_top}&$select=id,name,webUrl,lastModifiedDateTime,file,parentReference",
    ]
    for url in urls:
        payload = _graph_get_json(url, headers=headers)
        values = payload.get("value") if isinstance(payload, dict) else []
        if not isinstance(values, list):
            continue
        for row in values:
            if not isinstance(row, dict):
                continue
            file_info = row.get("file") if isinstance(row.get("file"), dict) else {}
            mime = str(file_info.get("mimeType") or "").lower()
            name = str(row.get("name") or "").strip()
            if not name:
                continue
            looks_excel = name.lower().endswith((".xlsx", ".xlsm", ".xlsb")) or "spreadsheetml" in mime
            if not looks_excel:
                continue
            item_id = _normalize_text(str(row.get("id") or ""))
            if not item_id:
                continue
            parent = row.get("parentReference") if isinstance(row.get("parentReference"), dict) else {}
            drive_id = _normalize_text(str(parent.get("driveId") or ""))
            files_by_id[item_id] = {
                "id": item_id,
                "driveId": drive_id,
                "itemId": item_id,
                "name": name,
                "webUrl": _normalize_text(str(row.get("webUrl") or "")) or None,
                "lastModifiedDateTime": _normalize_text(str(row.get("lastModifiedDateTime") or "")) or None,
            }

    return {
        "files": list(files_by_id.values()),
        "count": len(files_by_id),
    }


def workbook_metadata(db: Session, drive_id: str | None, item_id: str) -> dict[str, Any]:
    _conn, headers = _connection_with_auth(db)
    safe_item_id = _normalize_text(item_id)
    if not safe_item_id:
        raise ValueError("itemId est obligatoire.")

    workbook_base = _item_workbook_base(drive_id, safe_item_id)

    worksheets_payload = _graph_get_json(f"{workbook_base}/worksheets?$top=200", headers=headers)
    worksheet_values = worksheets_payload.get("value") if isinstance(worksheets_payload, dict) else []
    worksheets: list[dict[str, Any]] = []
    if isinstance(worksheet_values, list):
        for row in worksheet_values:
            if not isinstance(row, dict):
                continue
            worksheets.append({
                "id": _normalize_text(str(row.get("id") or "")),
                "name": _normalize_text(str(row.get("name") or "")),
                "position": int(row.get("position") or 0),
                "visibility": _normalize_text(str(row.get("visibility") or "")),
            })

    tables_payload = _graph_get_json(f"{workbook_base}/tables?$top=200", headers=headers)
    table_values = tables_payload.get("value") if isinstance(tables_payload, dict) else []
    tables: list[dict[str, Any]] = []
    if isinstance(table_values, list):
        for row in table_values:
            if not isinstance(row, dict):
                continue
            table_name = _normalize_text(str(row.get("name") or ""))
            if not table_name:
                continue
            worksheet_name = _normalize_text(str(row.get("worksheet") or row.get("worksheetName") or ""))
            headers_range = _graph_get_json(f"{workbook_base}/tables/{quote(table_name)}/headerRowRange", headers=headers)
            headers_text: list[str] = []
            range_values = headers_range.get("values") if isinstance(headers_range, dict) else []
            if isinstance(range_values, list) and range_values and isinstance(range_values[0], list):
                headers_text = [_normalize_text(str(cell)) for cell in range_values[0]]
            tables.append(
                {
                    "id": _normalize_text(str(row.get("id") or "")),
                    "name": table_name,
                    "worksheetName": worksheet_name,
                    "headers": headers_text,
                }
            )

    return {
        "driveId": _normalize_text(drive_id) or None,
        "itemId": safe_item_id,
        "worksheets": worksheets,
        "tables": tables,
    }


def _pick_table_name(
    headers: dict[str, str],
    workbook_item_id: str,
    preferred_table_name: str | None,
    drive_id: str | None = None,
) -> str:
    if preferred_table_name:
        return preferred_table_name

    workbook_base = _item_workbook_base(drive_id, workbook_item_id)
    payload = _graph_get_json(f"{workbook_base}/tables?$top=20", headers=headers)
    values = payload.get("value") if isinstance(payload, dict) else []
    if not isinstance(values, list) or not values:
        raise RuntimeError("Aucun tableau Excel detecte dans ce fichier.")
    first = values[0] if isinstance(values[0], dict) else {}
    table_name = str(first.get("name") or "").strip()
    if not table_name:
        raise RuntimeError("Impossible de determiner le nom du premier tableau Excel.")
    return table_name


def sync_excel_table(
    db: Session,
    workbook_item_id: str,
    drive_id: str | None = None,
    table_name: str | None = None,
    top: int = 200,
) -> dict[str, Any]:
    conn, headers = _connection_with_auth(db)

    safe_item_id = str(workbook_item_id or "").strip()
    if not safe_item_id:
        raise ValueError("workbookItemId est obligatoire.")

    safe_table_name = _pick_table_name(headers, safe_item_id, (table_name or "").strip() or None, drive_id=drive_id)
    safe_top = max(1, min(1000, int(top or 200)))

    workbook_base = _item_workbook_base(drive_id, safe_item_id)
    rows_url = f"{workbook_base}/tables/{quote(safe_table_name)}/rows?$top={safe_top}"
    payload = _graph_get_json(rows_url, headers=headers, timeout=40)
    values = payload.get("value") if isinstance(payload, dict) else []

    rows: list[dict[str, Any]] = []
    if isinstance(values, list):
        for idx, row in enumerate(values):
            if not isinstance(row, dict):
                continue
            rows.append(
                {
                    "index": idx,
                    "id": str(row.get("id") or ""),
                    "values": row.get("values") if isinstance(row.get("values"), list) else [],
                }
            )

    conn.last_sync_at = _utc_now()
    conn.last_workbook_item_id = safe_item_id
    conn.last_table_name = safe_table_name
    conn.last_rows_count = len(rows)
    conn.date_modification = _utc_now()
    db.commit()

    return {
        "status": _status_from_connection(conn),
        "workbookItemId": safe_item_id,
        "tableName": safe_table_name,
        "rowsCount": len(rows),
        "rows": rows,
        "lastSyncAt": _to_iso(conn.last_sync_at),
    }


def _normalize_text(value: str | None) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def _fold_text(value: str | None) -> str:
    return "".join(
        char for char in unicodedata.normalize("NFKD", str(value or "")) if not unicodedata.combining(char)
    )


def _normalize_phone(value: str | None) -> str:
    return re.sub(r"[^0-9+]", "", str(value or ""))


def _normalize_header_key(value: str | None) -> str:
    return re.sub(r"[^a-z0-9]", "", _fold_text(_normalize_text(value)).lower())


def _first_non_empty(*values: str | None) -> str:
    for value in values:
        probe = _normalize_text(value)
        if probe:
            return probe
    return ""


def _row_cells(row: dict[str, Any]) -> list[str]:
    values = row.get("values")
    if not isinstance(values, list):
        return []
    if values and isinstance(values[0], list):
        return [_normalize_text(str(cell)) for cell in values[0]]
    return [_normalize_text(str(cell)) for cell in values]


def _find_col_index(headers: list[str], requested: str | None, aliases: list[str]) -> int | None:
    normalized_headers = [_normalize_header_key(header) for header in headers]

    if requested:
        probe = str(requested).strip()
        if probe.isdigit():
            idx = int(probe)
            if 0 <= idx < len(headers):
                return idx
        normalized_requested = _normalize_header_key(probe)
        if normalized_requested:
            for idx, header_key in enumerate(normalized_headers):
                if header_key == normalized_requested:
                    return idx

    normalized_aliases = [_normalize_header_key(alias) for alias in aliases if alias]
    for idx, header_key in enumerate(normalized_headers):
        if header_key in normalized_aliases:
            return idx
    return None


def _extract_excel_client_rows(
    rows: list[dict[str, Any]],
    has_header: bool,
    column_map: dict[str, str],
) -> list[dict[str, Any]]:
    if not rows:
        return []

    raw_rows = [_row_cells(row) for row in rows]
    raw_rows = [cells for cells in raw_rows if any(_normalize_text(cell) for cell in cells)]
    if not raw_rows:
        return []

    if has_header:
        headers = raw_rows[0]
        data_rows = raw_rows[1:]
    else:
        width = max(len(cells) for cells in raw_rows)
        headers = [f"col_{idx}" for idx in range(width)]
        data_rows = raw_rows

    col_email = _find_col_index(headers, column_map.get("email"), ["email", "mail", "courriel"])
    col_phone = _find_col_index(headers, column_map.get("phone"), ["phone", "telephone", "tel", "mobile"])
    col_first_name = _find_col_index(headers, column_map.get("firstName"), ["firstname", "prenom", "first"])
    col_last_name = _find_col_index(headers, column_map.get("lastName"), ["lastname", "nom", "last"])
    col_full_name = _find_col_index(headers, column_map.get("fullName"), ["fullname", "nomcomplet", "client"])
    col_company = _find_col_index(headers, column_map.get("company"), ["company", "societe", "raisonsociale", "entreprise"])
    col_client_ref = _find_col_index(headers, column_map.get("clientReference"), ["clientid", "clientreference", "reference", "idclient", "sctd"])
    col_address = _find_col_index(headers, column_map.get("address"), ["address", "adresse", "ligneadresse"])
    col_postal = _find_col_index(headers, column_map.get("postalCode"), ["postalcode", "cp", "zipcode", "codepostal"])
    col_city = _find_col_index(headers, column_map.get("city"), ["city", "ville", "commune"])
    col_country = _find_col_index(headers, column_map.get("country"), ["country", "pays"])

    def read_cell(cells: list[str], idx: int | None) -> str:
        if idx is None or idx < 0 or idx >= len(cells):
            return ""
        return _normalize_text(cells[idx])

    extracted: list[dict[str, Any]] = []
    raw_data_rows = rows[1:] if has_header else rows

    for internal_index, cells in enumerate(data_rows, start=1 if has_header else 0):
        source_row = raw_data_rows[internal_index - (1 if has_header else 0)] if internal_index - (1 if has_header else 0) < len(raw_data_rows) else {}
        row_id = _normalize_text(str(source_row.get("id") or "")) or f"row-{internal_index}"
        full_name = read_cell(cells, col_full_name)
        first_name = read_cell(cells, col_first_name)
        last_name = read_cell(cells, col_last_name)
        company = read_cell(cells, col_company)
        client_reference = read_cell(cells, col_client_ref)
        email = read_cell(cells, col_email).lower()
        phone = read_cell(cells, col_phone)
        address = read_cell(cells, col_address)
        postal_code = read_cell(cells, col_postal)
        city = read_cell(cells, col_city)
        country = _first_non_empty(read_cell(cells, col_country), "France")

        if full_name and (not first_name or not last_name):
            parts = [part for part in full_name.split(" ") if part]
            if parts:
                first_name = first_name or (parts[0] if len(parts) > 1 else "")
                last_name = last_name or (" ".join(parts[1:]) if len(parts) > 1 else parts[0])

        if not any([email, phone, first_name, last_name, company, address, postal_code, city]):
            continue

        extracted.append(
            {
                "rowIndex": internal_index,
                "rowId": row_id,
                "clientReference": client_reference,
                "email": email,
                "phone": phone,
                "firstName": first_name,
                "lastName": last_name,
                "company": company,
                "address": address,
                "postalCode": postal_code,
                "city": city,
                "country": country,
            }
        )
    return extracted


def _client_match_key_name(first_name: str, last_name: str) -> str:
    return _normalize_header_key(f"{first_name} {last_name}")


def _is_empty(value: str | None) -> bool:
    return not _normalize_text(value)


def _compare_values(left: str | None, right: str | None) -> bool:
    return _normalize_header_key(left) == _normalize_header_key(right)


def _build_client_maps(clients: list[Client]) -> dict[str, dict[str, list[Client]]]:
    email_map: dict[str, list[Client]] = {}
    phone_map: dict[str, list[Client]] = {}
    name_map: dict[str, list[Client]] = {}
    ref_map: dict[str, list[Client]] = {}

    for client in clients:
        email = _normalize_text(client.email_principal).lower()
        if email:
            email_map.setdefault(email, []).append(client)

        phone = _normalize_phone(client.telephone_principal)
        if phone:
            phone_map.setdefault(phone, []).append(client)

        name_key = _client_match_key_name(str(client.prenom or ""), str(client.nom or ""))
        if name_key:
            name_map.setdefault(name_key, []).append(client)

        reference = _normalize_text(client.reference).upper()
        if reference:
            ref_map.setdefault(reference, []).append(client)

    return {
        "email": email_map,
        "phone": phone_map,
        "name": name_map,
        "reference": ref_map,
    }


def _choose_match(row: dict[str, Any], maps: dict[str, dict[str, list[Client]]]) -> tuple[Client | None, float, str]:
    reference = _normalize_text(row.get("clientReference")).upper()
    email = _normalize_text(row.get("email")).lower()
    phone = _normalize_phone(row.get("phone"))
    first_name = _normalize_text(row.get("firstName"))
    last_name = _normalize_text(row.get("lastName"))

    if reference and reference in maps["reference"]:
        return maps["reference"][reference][0], 0.99, "reference"
    if email and email in maps["email"]:
        return maps["email"][email][0], 0.95, "email"
    if phone and phone in maps["phone"]:
        return maps["phone"][phone][0], 0.90, "telephone"

    name_key = _client_match_key_name(first_name, last_name)
    candidates = maps["name"].get(name_key) if name_key else None
    if candidates:
        return candidates[0], 0.72, "nom_prenom"
    return None, 0.0, "none"


def _row_conflicts_and_updates(client: Client | None, row: dict[str, Any]) -> tuple[list[dict[str, str]], list[str]]:
    if not client:
        return [], []

    conflicts: list[dict[str, str]] = []
    updates: list[str] = []

    def compare(field_name: str, current_value: str | None, incoming_value: str | None):
        incoming = _normalize_text(incoming_value)
        current = _normalize_text(current_value)
        if not incoming:
            return
        if not current:
            updates.append(field_name)
            return
        if not _compare_values(current, incoming):
            conflicts.append({"field": field_name, "crm": current, "source": incoming})

    compare("email_principal", client.email_principal, row.get("email"))
    compare("telephone_principal", client.telephone_principal, row.get("phone"))
    compare("prenom", client.prenom, row.get("firstName"))
    compare("nom", client.nom, row.get("lastName"))
    compare("raison_sociale", client.raison_sociale, row.get("company"))

    project = client.projets[0] if client.projets else None
    address = project.adresse_site if project else None
    compare("adresse_site.ligne_principale", address.ligne_principale if address else None, row.get("address"))
    compare("adresse_site.code_postal", address.code_postal if address else None, row.get("postalCode"))
    compare("adresse_site.commune", address.commune if address else None, row.get("city"))
    compare("adresse_site.pays", address.pays if address else None, row.get("country"))

    return conflicts, updates


def _apply_non_conflicting_updates(client: Client, row: dict[str, Any], allow_conflict_overwrite: bool) -> list[str]:
    updated_fields: list[str] = []

    def set_field(field_name: str, current_value: str | None, incoming_value: str | None) -> str | None:
        incoming = _normalize_text(incoming_value)
        current = _normalize_text(current_value)
        if not incoming:
            return current_value
        if not current:
            updated_fields.append(field_name)
            return incoming
        if allow_conflict_overwrite and not _compare_values(current, incoming):
            updated_fields.append(field_name)
            return incoming
        return current_value

    client.email_principal = set_field("email_principal", client.email_principal, row.get("email"))
    client.telephone_principal = set_field("telephone_principal", client.telephone_principal, row.get("phone"))
    client.prenom = set_field("prenom", client.prenom, row.get("firstName"))
    client.nom = set_field("nom", client.nom, row.get("lastName"))
    client.raison_sociale = set_field("raison_sociale", client.raison_sociale, row.get("company"))

    project = client.projets[0] if client.projets else None
    if project:
        address = project.adresse_site
        if address is None:
            address = AdresseSite(projet_id=project.id)
            db_address = address
            project.adresse_site = db_address
        address.ligne_principale = set_field("adresse_site.ligne_principale", address.ligne_principale, row.get("address"))
        address.code_postal = set_field("adresse_site.code_postal", address.code_postal, row.get("postalCode"))
        address.commune = set_field("adresse_site.commune", address.commune, row.get("city"))
        address.pays = set_field("adresse_site.pays", address.pays, row.get("country"))

    return updated_fields


def _build_preview_for_source(
    db: Session,
    source: ExcelSourceConnection,
    top: int,
    has_header: bool,
    column_map: dict[str, str],
) -> dict[str, Any]:
    if not source.item_id:
        raise ValueError(f"{source.label}: itemId manquant. Configurez la source d'abord.")

    table_payload = sync_excel_table(
        db,
        workbook_item_id=source.item_id,
        drive_id=source.drive_id,
        table_name=source.table_name,
        top=top,
    )
    rows = table_payload.get("rows") if isinstance(table_payload, dict) else []
    extracted_rows = _extract_excel_client_rows(rows if isinstance(rows, list) else [], has_header, column_map)

    clients = db.execute(
        select(Client).options(joinedload(Client.projets).joinedload(Projet.adresse_site))
    ).unique().scalars().all()
    maps = _build_client_maps(clients)

    links = db.execute(select(ExcelClientSourceLink)).scalars().all()
    by_client_sources: dict[str, set[str]] = {}
    for link in links:
        by_client_sources.setdefault(link.client_id, set()).add(link.source_key)

    preview_rows: list[dict[str, Any]] = []
    action_counts: dict[str, int] = {
        "CREER": 0,
        "METTRE_A_JOUR": 0,
        "IDENTIQUE": 0,
        "FUSIONNER": 0,
        "A_VERIFIER": 0,
        "IGNORER": 0,
    }

    for row in extracted_rows:
        candidate, confidence, method = _choose_match(row, maps)
        conflicts, updates = _row_conflicts_and_updates(candidate, row)

        if candidate is None:
            action = "CREER"
        elif conflicts:
            action = "A_VERIFIER"
        elif updates:
            action = "METTRE_A_JOUR"
        else:
            action = "IDENTIQUE"

        action_counts[action] = action_counts.get(action, 0) + 1
        sources_for_client = sorted(list(by_client_sources.get(candidate.id, set()))) if candidate else []

        preview_rows.append(
            {
                "source": source.source_key,
                "sourceLabel": source.label,
                "rowIndex": int(row.get("rowIndex") or 0),
                "externalRowId": _normalize_text(row.get("rowId")) or f"row-{int(row.get('rowIndex') or 0)}",
                "name": _first_non_empty(
                    _normalize_text(f"{_normalize_text(row.get('firstName'))} {_normalize_text(row.get('lastName'))}"),
                    _normalize_text(row.get("company")),
                    "Inconnu",
                ),
                "phone": _normalize_text(row.get("phone")),
                "email": _normalize_text(row.get("email")),
                "address": _normalize_text(row.get("address")),
                "postalCode": _normalize_text(row.get("postalCode")),
                "city": _normalize_text(row.get("city")),
                "proposedClientId": candidate.id if candidate else None,
                "proposedClientReference": candidate.reference if candidate else None,
                "action": action,
                "confidence": round(confidence, 3),
                "matchMethod": method,
                "conflicts": conflicts,
                "proposedUpdates": updates,
                "linkedSources": sources_for_client,
                "raw": row,
            }
        )

    source.rows_read = len(extracted_rows)
    source.last_sync_status = "PREVIEW"
    source.last_sync_at = _utc_now()
    source.last_error = None
    source.date_modification = _utc_now()
    db.commit()

    return {
        "sourceKey": source.source_key,
        "label": source.label,
        "workbookItemId": source.item_id,
        "tableName": table_payload.get("tableName") if isinstance(table_payload, dict) else source.table_name,
        "rowsRead": len(extracted_rows),
        "actionCounts": action_counts,
        "rows": preview_rows,
        "lastSyncAt": _to_iso(source.last_sync_at),
    }


def preview_excel_source(
    db: Session,
    source_key: str,
    top: int = 200,
    has_header: bool = True,
    column_map: dict[str, str] | None = None,
) -> dict[str, Any]:
    source = _source_or_create(db, source_key)
    mapping = column_map if column_map is not None else _safe_json_load(source.column_mapping_json, {})
    return _build_preview_for_source(db, source, top=max(1, min(1000, int(top or 200))), has_header=has_header, column_map=mapping)


def _create_client_from_excel_row(db: Session, row: dict[str, Any]) -> Client:
    first_name = _normalize_text(row.get("firstName"))
    last_name = _normalize_text(row.get("lastName")) or _normalize_text(row.get("company")) or "Client"
    company = _normalize_text(row.get("company"))

    type_client = ClientType.PARTICULIER if first_name else ClientType.ENTREPRISE
    payload = ClientCreate(
        type_client=type_client,
        nom=last_name,
        prenom=first_name if type_client == ClientType.PARTICULIER else None,
        raison_sociale=company if type_client == ClientType.ENTREPRISE else None,
        email_principal=_normalize_text(row.get("email")) or None,
        telephone_principal=_normalize_text(row.get("phone")) or None,
    )
    client = create_client(db, payload)

    project = client.projets[0] if client.projets else None
    if project and project.adresse_site:
        address = project.adresse_site
        if _is_empty(address.ligne_principale):
            address.ligne_principale = _normalize_text(row.get("address")) or None
        if _is_empty(address.code_postal):
            address.code_postal = _normalize_text(row.get("postalCode")) or None
        if _is_empty(address.commune):
            address.commune = _normalize_text(row.get("city")) or None
        if _is_empty(address.pays):
            address.pays = _normalize_text(row.get("country")) or "France"
        db.commit()
    return client


def sync_excel_source_to_crm(
    db: Session,
    source_key: str,
    top: int = 200,
    has_header: bool = True,
    column_map: dict[str, str] | None = None,
    decisions: list[dict[str, Any]] | None = None,
    allow_conflict_overwrite: bool = False,
) -> dict[str, Any]:
    source = _source_or_create(db, source_key)
    mapping = column_map if column_map is not None else _safe_json_load(source.column_mapping_json, {})
    preview = _build_preview_for_source(db, source, top=max(1, min(1000, int(top or 200))), has_header=has_header, column_map=mapping)

    decisions_map: dict[str, dict[str, Any]] = {}
    for decision in decisions or []:
        if not isinstance(decision, dict):
            continue
        row_key = _normalize_text(decision.get("externalRowId")) or f"row-{int(decision.get('rowIndex') or 0)}"
        decisions_map[row_key] = decision

    created_clients = 0
    updated_clients_set: set[str] = set()
    duplicates_between_sources = 0
    conflicts_count = 0
    identical_rows = 0
    errors: list[str] = []
    per_row_results: list[dict[str, Any]] = []

    for row in preview.get("rows", []):
        external_row_id = _normalize_text(row.get("externalRowId")) or f"row-{int(row.get('rowIndex') or 0)}"
        chosen = decisions_map.get(external_row_id, {})
        action = _normalize_text(chosen.get("action") or row.get("action")).upper() or "A_VERIFIER"
        target_client_id = _normalize_text(chosen.get("targetClientId"))

        try:
            if action == "IGNORER":
                per_row_results.append({"externalRowId": external_row_id, "action": "IGNORER"})
                continue

            client: Client | None = None
            if target_client_id:
                client = db.execute(
                    select(Client).options(joinedload(Client.projets).joinedload(Projet.adresse_site)).where(Client.id == target_client_id)
                ).unique().scalar_one_or_none()
                action = "FUSIONNER"
            elif row.get("proposedClientId"):
                client = db.execute(
                    select(Client).options(joinedload(Client.projets).joinedload(Projet.adresse_site)).where(Client.id == row.get("proposedClientId"))
                ).unique().scalar_one_or_none()

            raw = row.get("raw") if isinstance(row.get("raw"), dict) else {}
            if client is None and action in {"CREER", "A_VERIFIER"}:
                client = _create_client_from_excel_row(db, raw)
                created_clients += 1
                action = "CREER"

            if client is None:
                per_row_results.append({"externalRowId": external_row_id, "action": "IGNORER", "reason": "Aucun client cible"})
                continue

            conflicts = row.get("conflicts") if isinstance(row.get("conflicts"), list) else []
            if conflicts and not allow_conflict_overwrite and action not in {"FUSIONNER"}:
                conflicts_count += 1
                per_row_results.append({"externalRowId": external_row_id, "action": "A_VERIFIER", "conflicts": conflicts})
                continue

            updated_fields = _apply_non_conflicting_updates(client, raw, allow_conflict_overwrite=allow_conflict_overwrite)
            if updated_fields:
                updated_clients_set.add(client.id)
            else:
                identical_rows += 1

            link = db.execute(
                select(ExcelClientSourceLink).where(
                    ExcelClientSourceLink.source_key == source.source_key,
                    ExcelClientSourceLink.external_row_id == external_row_id,
                )
            ).scalar_one_or_none()
            if link is None:
                link = ExcelClientSourceLink(
                    client_id=client.id,
                    source_key=source.source_key,
                    external_row_id=external_row_id,
                    row_index=int(row.get("rowIndex") or 0),
                )
                db.add(link)
            link.client_id = client.id
            link.last_sync_at = _utc_now()
            link.raw_payload_json = _safe_json_dump(raw)

            other_links = db.execute(
                select(ExcelClientSourceLink).where(
                    ExcelClientSourceLink.client_id == client.id,
                    ExcelClientSourceLink.source_key != source.source_key,
                )
            ).scalars().all()
            if other_links:
                duplicates_between_sources += 1

            per_row_results.append(
                {
                    "externalRowId": external_row_id,
                    "action": action,
                    "clientId": client.id,
                    "clientReference": client.reference,
                    "updatedFields": updated_fields,
                    "conflicts": conflicts,
                }
            )
        except Exception as row_error:
            errors.append(f"{external_row_id}: {row_error}")

    source.last_sync_at = _utc_now()
    source.last_sync_status = "SUCCESS" if not errors else ("PARTIAL" if per_row_results else "FAILED")
    source.rows_read = int(preview.get("rowsRead") or 0)
    source.last_error = " | ".join(errors[:5]) if errors else None
    source.date_modification = _utc_now()

    run = ExcelSourceSyncRun(
        run_scope=source.source_key,
        source_key=source.source_key,
        status=(ExcelSyncRunStatus.SUCCESS if not errors else (ExcelSyncRunStatus.PARTIAL if per_row_results else ExcelSyncRunStatus.FAILED)),
        rows_read=int(preview.get("rowsRead") or 0),
        created_clients=created_clients,
        updated_clients=len(updated_clients_set),
        identical_rows=identical_rows,
        duplicate_rows=duplicates_between_sources,
        conflicts_count=conflicts_count,
        errors_count=len(errors),
        summary_json=_safe_json_dump(
            {
                "sourceKey": source.source_key,
                "rows": per_row_results[:300],
                "errors": errors[:100],
            }
        ),
        started_at=_utc_now(),
        finished_at=_utc_now(),
    )
    db.add(run)
    db.commit()

    return {
        "sourceKey": source.source_key,
        "label": source.label,
        "rowsRead": int(preview.get("rowsRead") or 0),
        "createdClients": created_clients,
        "updatedClients": len(updated_clients_set),
        "identicalRows": identical_rows,
        "duplicatesBetweenSources": duplicates_between_sources,
        "conflictsToReview": conflicts_count,
        "errors": errors,
        "status": source.last_sync_status,
        "lastSyncAt": _to_iso(source.last_sync_at),
        "results": per_row_results[:300],
    }


def sync_both_excel_sources_to_crm(
    db: Session,
    top: int = 200,
    has_header: bool = True,
    allow_conflict_overwrite: bool = False,
) -> dict[str, Any]:
    source_results: list[dict[str, Any]] = []
    global_errors: list[str] = []
    total_created = 0
    total_updated = 0
    total_duplicates = 0
    total_conflicts = 0
    total_rows = 0

    for source_key, _label in _source_defaults():
        try:
            source = _source_or_create(db, source_key)
            if not source.enabled:
                source_results.append(
                    {
                        "sourceKey": source.source_key,
                        "status": "SKIPPED",
                        "reason": "Source desactivee",
                    }
                )
                continue

            mapping = _safe_json_load(source.column_mapping_json, {})
            result = sync_excel_source_to_crm(
                db,
                source_key=source.source_key,
                top=top,
                has_header=has_header,
                column_map=mapping,
                decisions=None,
                allow_conflict_overwrite=allow_conflict_overwrite,
            )
            source_results.append(result)
            total_created += int(result.get("createdClients") or 0)
            total_updated += int(result.get("updatedClients") or 0)
            total_duplicates += int(result.get("duplicatesBetweenSources") or 0)
            total_conflicts += int(result.get("conflictsToReview") or 0)
            total_rows += int(result.get("rowsRead") or 0)
        except Exception as source_error:
            global_errors.append(f"{source_key}: {source_error}")
            source_results.append({"sourceKey": source_key, "status": "FAILED", "error": str(source_error)})

    run = ExcelSourceSyncRun(
        run_scope="BOTH",
        source_key=None,
        status=(ExcelSyncRunStatus.SUCCESS if not global_errors else ExcelSyncRunStatus.PARTIAL),
        rows_read=total_rows,
        created_clients=total_created,
        updated_clients=total_updated,
        identical_rows=0,
        duplicate_rows=total_duplicates,
        conflicts_count=total_conflicts,
        errors_count=len(global_errors),
        summary_json=_safe_json_dump({"results": source_results, "errors": global_errors}),
        started_at=_utc_now(),
        finished_at=_utc_now(),
    )
    db.add(run)
    db.commit()

    return {
        "status": "SUCCESS" if not global_errors else "PARTIAL",
        "rowsRead": total_rows,
        "createdClients": total_created,
        "updatedClients": total_updated,
        "duplicatesBetweenSources": total_duplicates,
        "conflictsToReview": total_conflicts,
        "errors": global_errors,
        "sources": source_results,
        "lastSyncAt": _to_iso(_utc_now()),
    }


def excel_sync_history(db: Session, limit: int = 30) -> dict[str, Any]:
    safe_limit = max(1, min(100, int(limit or 30)))
    runs = db.execute(select(ExcelSourceSyncRun).order_by(ExcelSourceSyncRun.started_at.desc()).limit(safe_limit)).scalars().all()
    return {
        "runs": [
            {
                "id": run.id,
                "runScope": run.run_scope,
                "sourceKey": run.source_key,
                "status": run.status,
                "rowsRead": run.rows_read,
                "createdClients": run.created_clients,
                "updatedClients": run.updated_clients,
                "identicalRows": run.identical_rows,
                "duplicateRows": run.duplicate_rows,
                "conflictsCount": run.conflicts_count,
                "errorsCount": run.errors_count,
                "startedAt": _to_iso(run.started_at),
                "finishedAt": _to_iso(run.finished_at),
                "summary": _safe_json_load(run.summary_json, {}),
            }
            for run in runs
        ]
    }


def sync_excel_clients_to_crm(
    db: Session,
    workbook_item_id: str,
    table_name: str | None = None,
    top: int = 200,
    has_header: bool = True,
    column_map: dict[str, str] | None = None,
) -> dict[str, Any]:
    table_payload = sync_excel_table(db, workbook_item_id=workbook_item_id, table_name=table_name, top=top)
    rows = table_payload.get("rows") if isinstance(table_payload, dict) else []
    extracted_rows = _extract_excel_client_rows(rows if isinstance(rows, list) else [], has_header, column_map or {})

    clients = (
        db.execute(select(Client).options(joinedload(Client.projets).joinedload(Projet.adresse_site))).unique().scalars().all()
    )

    email_map: dict[str, list[Client]] = {}
    phone_map: dict[str, list[Client]] = {}
    name_map: dict[str, list[Client]] = {}

    for client in clients:
        email = _normalize_text(client.email_principal).lower()
        if email:
            email_map.setdefault(email, []).append(client)

        phone = _normalize_phone(client.telephone_principal)
        if phone:
            phone_map.setdefault(phone, []).append(client)

        key = _client_match_key_name(str(client.prenom or ""), str(client.nom or ""))
        if key:
            name_map.setdefault(key, []).append(client)

    matches: list[dict[str, Any]] = []
    matched_rows = 0
    updated_clients_set: set[str] = set()
    updated_fields_count = 0
    skipped_rows = 0
    unmatched_rows = 0

    for row in extracted_rows:
        email = _normalize_text(row.get("email")).lower()
        phone = _normalize_phone(row.get("phone"))
        first_name = _normalize_text(row.get("firstName"))
        last_name = _normalize_text(row.get("lastName"))
        company = _normalize_text(row.get("company"))

        candidates: list[Client] = []
        if email and email in email_map:
            candidates = email_map[email]
        elif phone and phone in phone_map:
            candidates = phone_map[phone]
        else:
            key = _client_match_key_name(first_name, last_name)
            if key and key in name_map:
                candidates = name_map[key]

        if not candidates:
            unmatched_rows += 1
            continue

        client = candidates[0]
        matched_rows += 1
        updated_fields: list[str] = []

        if not _normalize_text(client.email_principal) and email:
            client.email_principal = email
            updated_fields.append("email_principal")
        if not _normalize_text(client.telephone_principal) and phone:
            client.telephone_principal = _normalize_text(row.get("phone"))
            updated_fields.append("telephone_principal")
        if not _normalize_text(client.prenom) and first_name:
            client.prenom = first_name
            updated_fields.append("prenom")
        if (
            client.type_client != "PARTICULIER"
            and not _normalize_text(client.raison_sociale)
            and company
        ):
            client.raison_sociale = company
            updated_fields.append("raison_sociale")

        project = client.projets[0] if client.projets else None
        if project:
            address = project.adresse_site
            if address is None:
                address = AdresseSite(projet_id=project.id)
                db.add(address)
                project.adresse_site = address

            excel_address = _normalize_text(row.get("address"))
            excel_postal = _normalize_text(row.get("postalCode"))
            excel_city = _normalize_text(row.get("city"))
            excel_country = _normalize_text(row.get("country")) or "France"

            if address and not _normalize_text(address.ligne_principale) and excel_address:
                address.ligne_principale = excel_address
                updated_fields.append("adresse_site.ligne_principale")
            if address and not _normalize_text(address.code_postal) and excel_postal:
                address.code_postal = excel_postal
                updated_fields.append("adresse_site.code_postal")
            if address and not _normalize_text(address.commune) and excel_city:
                address.commune = excel_city
                updated_fields.append("adresse_site.commune")
            if address and not _normalize_text(address.pays) and excel_country:
                address.pays = excel_country
                updated_fields.append("adresse_site.pays")

        if not updated_fields:
            skipped_rows += 1
            continue

        updated_clients_set.add(client.id)
        updated_fields_count += len(updated_fields)
        matches.append(
            {
                "rowIndex": int(row.get("rowIndex") or 0),
                "clientId": client.id,
                "clientReference": client.reference,
                "updatedFields": updated_fields,
            }
        )

    db.commit()

    return {
        "status": table_payload.get("status") if isinstance(table_payload, dict) else ExcelConnectionStatus.CONNECTED,
        "workbookItemId": table_payload.get("workbookItemId") if isinstance(table_payload, dict) else workbook_item_id,
        "tableName": table_payload.get("tableName") if isinstance(table_payload, dict) else (table_name or ""),
        "processedRows": len(extracted_rows),
        "matchedRows": matched_rows,
        "updatedClients": len(updated_clients_set),
        "updatedFieldsCount": updated_fields_count,
        "skippedRows": skipped_rows,
        "unmatchedRows": unmatched_rows,
        "matches": matches[:200],
        "lastSyncAt": table_payload.get("lastSyncAt") if isinstance(table_payload, dict) else None,
    }


def disconnect_excel(db: Session) -> dict[str, Any]:
    conn = _connection_or_create(db)
    conn.status = ExcelConnectionStatus.DISCONNECTED
    conn.encrypted_tokens = None
    conn.scopes = None
    conn.oauth_state = None
    conn.oauth_state_expires_at = None
    conn.authorization_expires_at = None
    conn.account_email = None
    conn.date_modification = _utc_now()
    db.commit()
    return excel_connection_status(db)
