"""Google Drive documents OAuth and folder synchronization for supplementary resources."""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import secrets
import threading
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

import httpx
from cryptography.fernet import Fernet

from backend.config import PROJECT_ROOT, settings
from backend.products.catalog_service_v1 import _hydrate_product, _slug, load_catalog_v1, save_catalog_v1

logger = logging.getLogger(__name__)

GOOGLE_DRIVE_SCOPES = [
    "https://www.googleapis.com/auth/drive.readonly",
]
GOOGLE_DRIVE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_OAUTH_REVOKE_URL = "https://oauth2.googleapis.com/revoke"
GOOGLE_DRIVE_FILES_URL = "https://www.googleapis.com/drive/v3/files"
GOOGLE_DRIVE_ABOUT_URL = "https://www.googleapis.com/drive/v3/about"
GOOGLE_DRIVE_FILE_FIELDS = (
    "nextPageToken,files(id,name,mimeType,size,modifiedTime,createdTime,md5Checksum,"
    "webViewLink,webContentLink,trashed,permissions(id,type,role,allowFileDiscovery))"
)
SUPPORTED_GOOGLE_DRIVE_MIME_TYPES = {
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
}
GOOGLE_DRIVE_NATIVE_PREFIX = "application/vnd.google-apps"
PRODUCTS_ROOT = PROJECT_ROOT / "database" / "products"
GOOGLE_DRIVE_STATE_PATH = PRODUCTS_ROOT / "google_drive_documents_oauth.json"
_SYNC_LOCK = threading.Lock()


class GoogleDriveDocumentsConfigError(RuntimeError):
    pass


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc_aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _to_iso(value: datetime | None) -> str | None:
    normalized = _as_utc_aware(value)
    return normalized.isoformat() if normalized else None


def _to_expiration(expires_in: Any) -> datetime | None:
    seconds = int(expires_in or 0)
    if seconds <= 0:
        return None
    return _utc_now() + timedelta(seconds=seconds - 30)


def _authorization_session_expires_at() -> datetime:
    try:
        hours = int(settings.google_authorization_session_hours)
    except Exception:
        hours = 5
    return _utc_now() + timedelta(hours=max(1, hours))


def _google_drive_client_id() -> str:
    return str(settings.google_drive_client_id or settings.google_client_id or "").strip()


def _google_drive_client_secret() -> str:
    return str(settings.google_drive_client_secret or settings.google_client_secret or "").strip()


def _google_drive_redirect_uri() -> str:
    return str(settings.google_drive_redirect_uri or "").strip()


def _google_drive_folder_id() -> str:
    return str(settings.google_drive_documents_folder_id or "").strip()


def _assert_oauth_configured() -> None:
    missing: list[str] = []
    if not _google_drive_client_id():
        missing.append("GOOGLE_DRIVE_CLIENT_ID or GOOGLE_CLIENT_ID")
    if not _google_drive_client_secret():
        missing.append("GOOGLE_DRIVE_CLIENT_SECRET or GOOGLE_CLIENT_SECRET")
    if not _google_drive_redirect_uri():
        missing.append("GOOGLE_DRIVE_REDIRECT_URI")
    if missing:
        raise GoogleDriveDocumentsConfigError(
            "Configuration Google Drive OAuth incomplete cote serveur. Variables manquantes: " + ", ".join(missing)
        )
    if not settings.google_token_encryption_key:
        raise GoogleDriveDocumentsConfigError("GOOGLE_TOKEN_ENCRYPTION_KEY manquant cote serveur.")


def _assert_folder_configured() -> None:
    if not _google_drive_folder_id():
        raise GoogleDriveDocumentsConfigError("GOOGLE_DRIVE_DOCUMENTS_FOLDER_ID manquant cote serveur.")


def _fernet() -> Fernet:
    raw = settings.google_token_encryption_key.encode("utf-8")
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


def _load_state() -> dict[str, Any]:
    PRODUCTS_ROOT.mkdir(parents=True, exist_ok=True)
    if not GOOGLE_DRIVE_STATE_PATH.exists():
        return {
            "status": "DISCONNECTED",
            "accountEmail": "",
            "encryptedTokens": "",
            "scopes": "",
            "oauthState": "",
            "oauthStateExpiresAt": None,
            "authorizationExpiresAt": None,
            "lastSyncAt": None,
            "folderId": "",
            "documentsDetected": 0,
            "lastSummary": {},
            "lastError": "",
            "dateCreation": _utc_now().isoformat(),
            "dateModification": _utc_now().isoformat(),
        }
    try:
        payload = json.loads(GOOGLE_DRIVE_STATE_PATH.read_text(encoding="utf-8"))
    except Exception:
        payload = {}
    if not isinstance(payload, dict):
        payload = {}
    payload.setdefault("status", "DISCONNECTED")
    payload.setdefault("accountEmail", "")
    payload.setdefault("encryptedTokens", "")
    payload.setdefault("scopes", "")
    payload.setdefault("oauthState", "")
    payload.setdefault("oauthStateExpiresAt", None)
    payload.setdefault("authorizationExpiresAt", None)
    payload.setdefault("lastSyncAt", None)
    payload.setdefault("folderId", "")
    payload.setdefault("documentsDetected", 0)
    payload.setdefault("lastSummary", {})
    payload.setdefault("lastError", "")
    payload.setdefault("dateCreation", _utc_now().isoformat())
    payload.setdefault("dateModification", _utc_now().isoformat())
    return payload


def _save_state(state: dict[str, Any]) -> dict[str, Any]:
    next_state = dict(state or {})
    next_state["dateModification"] = _utc_now().isoformat()
    GOOGLE_DRIVE_STATE_PATH.write_text(json.dumps(next_state, ensure_ascii=False, indent=2), encoding="utf-8")
    return next_state


def _mask_folder_id(folder_id: str) -> str:
    raw = str(folder_id or "").strip()
    if len(raw) <= 8:
        return raw
    return f"{raw[:4]}...{raw[-4:]}"


def _status_from_state(state: dict[str, Any]) -> str:
    status = str(state.get("status") or "DISCONNECTED")
    expires_at_raw = state.get("authorizationExpiresAt")
    if status == "CONNECTED" and isinstance(expires_at_raw, str) and expires_at_raw:
        try:
            expires_at = datetime.fromisoformat(expires_at_raw)
            expires_at = _as_utc_aware(expires_at)
            if expires_at and expires_at <= _utc_now():
                return "EXPIRED"
        except ValueError:
            return "EXPIRED"
    return status


def _build_authorization_url(state_token: str) -> str:
    query = urlencode(
        {
            "response_type": "code",
            "client_id": _google_drive_client_id(),
            "redirect_uri": _google_drive_redirect_uri(),
            "scope": " ".join(GOOGLE_DRIVE_SCOPES),
            "access_type": "offline",
            "include_granted_scopes": "true",
            "prompt": "consent select_account",
            "state": state_token,
        }
    )
    return f"{GOOGLE_DRIVE_AUTH_URL}?{query}"


def _http_post(url: str, **kwargs: Any) -> httpx.Response:
    return httpx.post(url, **kwargs)


def _http_get(url: str, **kwargs: Any) -> httpx.Response:
    return httpx.get(url, **kwargs)


def create_google_drive_connect_url() -> dict[str, Any]:
    _assert_oauth_configured()
    state = _load_state()
    state_token = secrets.token_urlsafe(48)
    state["oauthState"] = state_token
    state["oauthStateExpiresAt"] = (_utc_now() + timedelta(minutes=10)).isoformat()
    state["folderId"] = _google_drive_folder_id()
    _save_state(state)
    return {
        "auth_url": _build_authorization_url(state_token),
        "status": _status_from_state(state),
    }


def _exchange_authorization_code(code: str) -> dict[str, Any]:
    response = _http_post(
        GOOGLE_OAUTH_TOKEN_URL,
        data={
            "code": code,
            "client_id": _google_drive_client_id(),
            "client_secret": _google_drive_client_secret(),
            "redirect_uri": _google_drive_redirect_uri(),
            "grant_type": "authorization_code",
        },
        timeout=25,
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise RuntimeError("Reponse OAuth Google Drive invalide.")
    return payload


def _fetch_drive_account_email(access_token: str) -> str:
    response = _http_get(
        GOOGLE_DRIVE_ABOUT_URL,
        headers={"Authorization": f"Bearer {access_token}"},
        params={"fields": "user(emailAddress)"},
        timeout=20,
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        return ""
    user_payload = payload.get("user") if isinstance(payload.get("user"), dict) else {}
    return str(user_payload.get("emailAddress") or "").strip().lower()


def handle_google_drive_oauth_callback(code: str, state_token: str) -> dict[str, Any]:
    _assert_oauth_configured()
    state = _load_state()
    stored_state = str(state.get("oauthState") or "")
    expires_raw = state.get("oauthStateExpiresAt")
    if not stored_state or not expires_raw:
        raise ValueError("Etat OAuth Google Drive introuvable. Relancez la connexion.")
    if state_token != stored_state:
        raise ValueError("Etat OAuth Google Drive invalide.")
    expires_at = _as_utc_aware(datetime.fromisoformat(str(expires_raw)))
    if expires_at and expires_at < _utc_now():
        raise ValueError("Etat OAuth Google Drive expire. Relancez la connexion.")

    existing_tokens = _decrypt_payload(state.get("encryptedTokens"))
    token_payload = _exchange_authorization_code(code)
    access_token = str(token_payload.get("access_token") or "").strip()
    if not access_token:
        raise RuntimeError("Jeton d'acces Google Drive absent.")

    token_expires_at = _to_expiration(token_payload.get("expires_in"))
    refresh_token = str(token_payload.get("refresh_token") or existing_tokens.get("refresh_token") or settings.google_drive_refresh_token or "").strip()
    if not refresh_token:
        raise RuntimeError("Refresh token Google Drive absent. Recommencez la connexion avec consentement complet.")

    state["accountEmail"] = _fetch_drive_account_email(access_token)
    state["status"] = "CONNECTED"
    state["scopes"] = str(token_payload.get("scope") or " ".join(GOOGLE_DRIVE_SCOPES))
    state["oauthState"] = ""
    state["oauthStateExpiresAt"] = None
    state["authorizationExpiresAt"] = _authorization_session_expires_at().isoformat()
    state["folderId"] = _google_drive_folder_id()
    state["lastError"] = ""
    state["encryptedTokens"] = _encrypt_payload(
        {
            "access_token": access_token,
            "refresh_token": refresh_token,
            "token_type": token_payload.get("token_type", "Bearer"),
            "expires_at": token_expires_at.isoformat() if token_expires_at else None,
            "scope": token_payload.get("scope", " ".join(GOOGLE_DRIVE_SCOPES)),
        }
    )
    _save_state(state)
    return google_drive_connection_status()


def _refresh_access_token_if_needed(state: dict[str, Any]) -> dict[str, Any]:
    tokens = _decrypt_payload(state.get("encryptedTokens"))
    if not tokens:
        refresh_token_env = str(settings.google_drive_refresh_token or "").strip()
        if refresh_token_env:
            tokens = {"refresh_token": refresh_token_env}
        else:
            raise RuntimeError("Jetons Google Drive indisponibles.")

    expires_at_raw = tokens.get("expires_at")
    expires_at = None
    if isinstance(expires_at_raw, str) and expires_at_raw:
        try:
            expires_at = _as_utc_aware(datetime.fromisoformat(expires_at_raw))
        except ValueError:
            expires_at = None

    if expires_at and expires_at > _utc_now() + timedelta(seconds=30) and tokens.get("access_token"):
        state["authorizationExpiresAt"] = _authorization_session_expires_at().isoformat()
        _save_state(state)
        return tokens

    refresh_token = str(tokens.get("refresh_token") or settings.google_drive_refresh_token or "").strip()
    if not refresh_token:
        state["status"] = "EXPIRED"
        _save_state(state)
        raise RuntimeError("Refresh token Google Drive absent. Reconnectez Google Drive.")

    response = _http_post(
        GOOGLE_OAUTH_TOKEN_URL,
        data={
            "client_id": _google_drive_client_id(),
            "client_secret": _google_drive_client_secret(),
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        },
        timeout=25,
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise RuntimeError("Reponse refresh token Google Drive invalide.")

    access_token = str(payload.get("access_token") or "").strip()
    if not access_token:
        state["status"] = "EXPIRED"
        _save_state(state)
        raise RuntimeError("Impossible de renouveler l'autorisation Google Drive.")

    refreshed_expires_at = _to_expiration(payload.get("expires_in"))
    updated = {
        "access_token": access_token,
        "refresh_token": payload.get("refresh_token") or refresh_token,
        "token_type": payload.get("token_type") or tokens.get("token_type") or "Bearer",
        "expires_at": refreshed_expires_at.isoformat() if refreshed_expires_at else None,
        "scope": payload.get("scope") or tokens.get("scope") or " ".join(GOOGLE_DRIVE_SCOPES),
    }
    state["encryptedTokens"] = _encrypt_payload(updated)
    state["status"] = "CONNECTED"
    state["authorizationExpiresAt"] = _authorization_session_expires_at().isoformat()
    _save_state(state)
    return updated


def _extensionless_title(value: str) -> str:
    raw = str(value or "").strip()
    return Path(raw).stem.strip() or raw or "Document"


def _make_drive_view_url(file_id: str) -> str:
    return f"https://drive.google.com/file/d/{file_id}/view"


def _is_google_drive_public(file_payload: dict[str, Any]) -> bool:
    permissions = file_payload.get("permissions") if isinstance(file_payload.get("permissions"), list) else []
    for permission in permissions:
        if not isinstance(permission, dict):
            continue
        if str(permission.get("type") or "") == "anyone" and str(permission.get("role") or "") in {"reader", "commenter", "writer"}:
            return True
    return False


def _list_drive_folder_files(access_token: str, folder_id: str) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    next_page_token: str | None = None
    while True:
        response = _http_get(
            GOOGLE_DRIVE_FILES_URL,
            headers={"Authorization": f"Bearer {access_token}"},
            params={
                "q": f"'{folder_id}' in parents",
                "pageSize": 200,
                "supportsAllDrives": "false",
                "includeItemsFromAllDrives": "false",
                "fields": GOOGLE_DRIVE_FILE_FIELDS,
                "pageToken": next_page_token or "",
            },
            timeout=30,
        )
        response.raise_for_status()
        payload = response.json()
        if not isinstance(payload, dict):
            break
        for item in payload.get("files") or []:
            if isinstance(item, dict):
                items.append(item)
        next_page_token = str(payload.get("nextPageToken") or "").strip() or None
        if not next_page_token:
            break
    return items


def _fetch_drive_file(access_token: str, file_id: str) -> dict[str, Any] | None:
    response = _http_get(
        f"{GOOGLE_DRIVE_FILES_URL}/{file_id}",
        headers={"Authorization": f"Bearer {access_token}"},
        params={
            "fields": GOOGLE_DRIVE_FILE_FIELDS.replace("nextPageToken,files(", "").rstrip(")"),
        },
        timeout=20,
    )
    if response.status_code == 404:
        return None
    response.raise_for_status()
    payload = response.json()
    return payload if isinstance(payload, dict) else None


def _infer_resource_type(file_payload: dict[str, Any]) -> str:
    mime_type = str(file_payload.get("mimeType") or "").strip().lower()
    name = str(file_payload.get("name") or "").lower()
    if mime_type == "application/pdf":
        if "garantie" in name:
            return "garantie"
        if "batter" in name:
            return "batterie"
        if "guide" in name:
            return "guide"
        if "notice" in name:
            return "notice"
        return "document"
    if mime_type.startswith("image/"):
        return "image"
    return "other"


def _find_catalog_entry_by_drive_id(catalog: dict[str, Any], drive_file_id: str, folder_id: str) -> dict[str, Any] | None:
    for product in catalog.get("products", []):
        if str(product.get("sourceType") or "") != "google_drive":
            continue
        if str(product.get("driveFileId") or "") != drive_file_id:
            continue
        product_folder_id = str(product.get("driveFolderId") or "")
        if not product_folder_id or product_folder_id == folder_id:
            return product
    return None


def _mark_entry_missing(product: dict[str, Any], *, actor: str, reason: str) -> None:
    product["syncStatus"] = "missing"
    product["active"] = False
    product["lastSyncedAt"] = _utc_now().isoformat()
    product["syncMessage"] = reason
    product["updatedAt"] = _utc_now().isoformat()
    product["updatedBy"] = actor


def _apply_drive_file_to_product(product: dict[str, Any], file_payload: dict[str, Any], *, actor: str, is_new: bool) -> bool:
    now_iso = _utc_now().isoformat()
    drive_file_id = str(file_payload.get("id") or "").strip()
    file_name = str(file_payload.get("name") or "").strip()
    mime_type = str(file_payload.get("mimeType") or "").strip()
    modified_time = str(file_payload.get("modifiedTime") or "").strip()
    created_time = str(file_payload.get("createdTime") or "").strip()
    checksum = str(file_payload.get("md5Checksum") or "").strip()
    size_bytes = int(file_payload.get("size") or 0)
    web_view_link = str(file_payload.get("webViewLink") or "").strip() or _make_drive_view_url(drive_file_id)
    public_shared = _is_google_drive_public(file_payload)
    public_url = web_view_link if public_shared else ""
    sync_status = "synced" if public_shared else "private"
    sync_message = "Document synchronise depuis Google Drive." if public_shared else "Le fichier Google Drive n'est pas partagé publiquement"

    before = json.dumps(product, ensure_ascii=True, sort_keys=True)

    if is_new:
        product.setdefault("designation", _extensionless_title(file_name))
        product.setdefault("description", "")
        product.setdefault("category", "RESSOURCES")
        product.setdefault("subCategory", "Documents supplémentaires")
        product.setdefault("productFamilies", [])
        product.setdefault("includeByDefault", False)
        product.setdefault("displayOrder", 0)
        product.setdefault("isProduct", False)
        product.setdefault("isResource", True)
        product.setdefault("priceHt", 0.0)
        product.setdefault("vatRate", 0.0)
        product.setdefault("availability", "Disponible")
        product.setdefault("supplier", "")
        product.setdefault("datasheetPdf", "")
        product.setdefault("mainPhoto", None)
        product.setdefault("secondaryPhotos", [])
        product.setdefault("source", "google_drive_sync")
        product.setdefault("photoMatchStatus", "Photo manquante")
        product.setdefault("active", False)

    product["sourceType"] = "google_drive"
    product["driveFileId"] = drive_file_id
    product["driveFolderId"] = _google_drive_folder_id()
    product["driveFileName"] = file_name
    product["mimeType"] = mime_type
    product["sizeBytes"] = size_bytes
    product["modifiedTime"] = modified_time
    product["createdTime"] = created_time
    product["checksum"] = checksum
    product["publicUrl"] = public_url
    product["webViewLink"] = web_view_link
    product["webContentLink"] = str(file_payload.get("webContentLink") or "").strip()
    product["syncStatus"] = sync_status
    product["lastSyncedAt"] = now_iso
    product["syncMessage"] = sync_message
    product["resourceType"] = str(product.get("resourceType") or _infer_resource_type(file_payload) or "document")
    if not public_shared:
        product["active"] = False
    product["updatedAt"] = now_iso
    product["updatedBy"] = actor
    if public_shared and not is_new:
        product["syncMessage"] = "Document mis à jour depuis Google Drive"

    after = json.dumps(product, ensure_ascii=True, sort_keys=True)
    return before != after


def google_drive_connection_status() -> dict[str, Any]:
    state = _load_state()
    summary = state.get("lastSummary") if isinstance(state.get("lastSummary"), dict) else {}
    folder_id = _google_drive_folder_id() or str(state.get("folderId") or "")
    return {
        "account_email": str(state.get("accountEmail") or "") or None,
        "status": _status_from_state(state),
        "folder_id": _mask_folder_id(folder_id) if folder_id else None,
        "folder_url": f"https://drive.google.com/drive/folders/{folder_id}" if folder_id else None,
        "folder_configured": bool(folder_id),
        "last_sync_at": state.get("lastSyncAt"),
        "documents_detected": int(state.get("documentsDetected") or 0),
        "authorization_expires_at": state.get("authorizationExpiresAt"),
        "last_error": str(state.get("lastError") or "") or None,
        "summary": {
            "created": int(summary.get("created") or 0),
            "updated": int(summary.get("updated") or 0),
            "missing": int(summary.get("missing") or 0),
            "private": int(summary.get("private") or 0),
            "ignored": int(summary.get("ignored") or 0),
            "errors": int(summary.get("errors") or 0),
        },
    }


def disconnect_google_drive() -> dict[str, Any]:
    state = _load_state()
    tokens = _decrypt_payload(state.get("encryptedTokens"))
    revoke_token = str(tokens.get("refresh_token") or tokens.get("access_token") or settings.google_drive_refresh_token or "").strip()
    if revoke_token:
        try:
            _http_post(GOOGLE_OAUTH_REVOKE_URL, params={"token": revoke_token}, timeout=20)
        except Exception:
            logger.warning("Google Drive token revoke failed", exc_info=True)
    state.update(
        {
            "status": "DISCONNECTED",
            "accountEmail": "",
            "encryptedTokens": "",
            "scopes": "",
            "oauthState": "",
            "oauthStateExpiresAt": None,
            "authorizationExpiresAt": None,
            "lastError": "",
        }
    )
    _save_state(state)
    return google_drive_connection_status()


def _create_new_drive_resource(file_payload: dict[str, Any], *, actor: str) -> dict[str, Any]:
    title = _extensionless_title(str(file_payload.get("name") or "").strip())
    base_slug = _slug(title)
    drive_file_id = str(file_payload.get("id") or "").strip()
    return {
        "productId": f"drive-doc-{base_slug}-{drive_file_id[:8]}",
        "internalReference": "",
        "supplierReference": "",
        "sku": "",
        "productFamily": "",
        "brand": "",
        "model": "",
        "category": "A vérifier",
        "subCategory": "Documents supplémentaires",
        "designation": title,
        "description": "",
        "power": "",
        "capacity": "",
        "dimensions": "",
        "priceHt": 0.0,
        "vatRate": 0.0,
        "availability": "Disponible",
        "supplier": "",
        "mainPhoto": None,
        "secondaryPhotos": [],
        "datasheetPdf": "",
        "source": "google_drive_sync",
        "updatedAt": _utc_now().isoformat(),
        "updatedBy": actor,
        "active": False,
        "photoMatchStatus": "Photo manquante",
        "isProduct": False,
        "isResource": True,
        "includeByDefault": False,
        "displayOrder": 0,
        "productFamilies": [],
    }


def _sync_catalog_from_drive_files(files: list[dict[str, Any]], *, actor: str = "google-drive-sync", only_file_id: str | None = None) -> dict[str, Any]:
    folder_id = _google_drive_folder_id()
    catalog = load_catalog_v1()
    created = 0
    updated = 0
    missing = 0
    private = 0
    ignored = 0
    errors = 0

    existing_drive_entries = {
        str(product.get("driveFileId") or ""): product
        for product in catalog.get("products", [])
        if str(product.get("sourceType") or "") == "google_drive"
        and str(product.get("driveFolderId") or folder_id or "") == folder_id
    }
    seen_ids: set[str] = set()

    for file_payload in files:
        if not isinstance(file_payload, dict):
            continue
        drive_file_id = str(file_payload.get("id") or "").strip()
        if not drive_file_id:
            errors += 1
            continue
        if only_file_id and drive_file_id != only_file_id:
            continue
        seen_ids.add(drive_file_id)
        mime_type = str(file_payload.get("mimeType") or "").strip().lower()
        if mime_type.startswith(GOOGLE_DRIVE_NATIVE_PREFIX) or mime_type == f"{GOOGLE_DRIVE_NATIVE_PREFIX}.folder":
            ignored += 1
            continue
        if mime_type not in SUPPORTED_GOOGLE_DRIVE_MIME_TYPES:
            ignored += 1
            continue

        product = existing_drive_entries.get(drive_file_id)
        is_new = product is None
        if product is None:
            product = _create_new_drive_resource(file_payload, actor=actor)
            catalog.setdefault("products", []).append(product)
            existing_drive_entries[drive_file_id] = product

        changed = _apply_drive_file_to_product(product, file_payload, actor=actor, is_new=is_new)
        if is_new:
            created += 1
        elif changed:
            updated += 1
        if str(product.get("syncStatus") or "") == "private":
            private += 1

    if only_file_id is None:
        for drive_file_id, product in existing_drive_entries.items():
            if drive_file_id in seen_ids:
                continue
            _mark_entry_missing(product, actor=actor, reason="Document absent du dossier Google Drive")
            missing += 1

    save_catalog_v1(catalog)
    return {
        "created": created,
        "updated": updated,
        "missing": missing,
        "private": private,
        "ignored": ignored,
        "errors": errors,
        "detected": len(seen_ids),
        "folderId": folder_id,
    }


def sync_google_drive_documents_folder(*, actor: str = "google-drive-sync") -> dict[str, Any]:
    _assert_oauth_configured()
    _assert_folder_configured()
    with _SYNC_LOCK:
        state = _load_state()
        try:
            tokens = _refresh_access_token_if_needed(state)
            access_token = str(tokens.get("access_token") or "").strip()
            files = _list_drive_folder_files(access_token, _google_drive_folder_id())
            summary = _sync_catalog_from_drive_files(files, actor=actor)
            state["status"] = "CONNECTED"
            state["folderId"] = _google_drive_folder_id()
            state["lastSyncAt"] = _utc_now().isoformat()
            state["documentsDetected"] = int(summary.get("detected") or 0)
            state["lastSummary"] = summary
            state["lastError"] = ""
            _save_state(state)
            logger.info(
                "Google Drive documents sync completed",
                extra={
                    "created": summary["created"],
                    "updated": summary["updated"],
                    "missing": summary["missing"],
                    "private": summary["private"],
                    "ignored": summary["ignored"],
                    "errors": summary["errors"],
                },
            )
            return {**google_drive_connection_status(), "sync": summary}
        except Exception as error:
            state["lastError"] = str(error)
            state["lastSyncAt"] = _utc_now().isoformat()
            _save_state(state)
            logger.warning("Google Drive documents sync failed: %s", error)
            raise


def refresh_google_drive_document(product_id: str, *, actor: str = "google-drive-sync") -> dict[str, Any]:
    _assert_oauth_configured()
    _assert_folder_configured()
    with _SYNC_LOCK:
        catalog = load_catalog_v1()
        product = next((entry for entry in catalog.get("products", []) if _slug(entry.get("productId") or "") == _slug(product_id)), None)
        if product is None:
            raise LookupError("Document introuvable.")
        if str(product.get("sourceType") or "") != "google_drive":
            raise LookupError("Ce document n'est pas synchronise depuis Google Drive.")
        drive_file_id = str(product.get("driveFileId") or "").strip()
        if not drive_file_id:
            raise LookupError("Identifiant Google Drive manquant.")

        state = _load_state()
        tokens = _refresh_access_token_if_needed(state)
        access_token = str(tokens.get("access_token") or "").strip()
        file_payload = _fetch_drive_file(access_token, drive_file_id)
        if not file_payload or bool(file_payload.get("trashed")):
            _mark_entry_missing(product, actor=actor, reason="Document absent du dossier Google Drive")
            save_catalog_v1(catalog)
            return _hydrate_product(product)

        _apply_drive_file_to_product(product, file_payload, actor=actor, is_new=False)
        save_catalog_v1(catalog)
        return _hydrate_product(product)


def detach_google_drive_document(product_id: str, *, actor: str = "system") -> dict[str, Any]:
    catalog = load_catalog_v1()
    product = next((entry for entry in catalog.get("products", []) if _slug(entry.get("productId") or "") == _slug(product_id)), None)
    if product is None:
        raise LookupError("Document introuvable.")
    for key in (
        "sourceType",
        "driveFileId",
        "driveFolderId",
        "driveFileName",
        "mimeType",
        "sizeBytes",
        "modifiedTime",
        "createdTime",
        "checksum",
        "webViewLink",
        "webContentLink",
        "syncStatus",
        "syncMessage",
        "lastSyncedAt",
    ):
        product.pop(key, None)
    product["publicUrl"] = ""
    product["active"] = False
    product["updatedAt"] = _utc_now().isoformat()
    product["updatedBy"] = actor
    save_catalog_v1(catalog)
    return _hydrate_product(product)


def run_google_drive_documents_startup_sync_safe() -> None:
    try:
        if not _google_drive_folder_id():
            return
        state = _load_state()
        if _status_from_state(state) != "CONNECTED" and not state.get("encryptedTokens") and not settings.google_drive_refresh_token:
            return
        sync_google_drive_documents_folder(actor="google-drive-startup")
    except Exception as error:
        logger.warning("Google Drive startup sync skipped: %s", error)