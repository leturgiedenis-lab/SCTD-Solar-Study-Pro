"""Secure Gmail OAuth 2.0 and sync services for CRM integration."""

from __future__ import annotations

import base64
import hashlib
import json
import logging
import re
import secrets
from datetime import datetime, timedelta, timezone
from email.utils import parseaddr
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

import httpx
from cryptography.fernet import Fernet
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from backend.config import settings
from backend.models import Client, ClientType, GmailConnectionStatus, GmailImportedDocument, GmailOAuthConnection, Projet
from backend.schemas import AddressUpdate, ClientCreate
from backend.services import create_client, update_project_address

try:
    from pypdf import PdfReader
except Exception:  # pragma: no cover - optional runtime dependency
    PdfReader = None

logger = logging.getLogger(__name__)

GMAIL_SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/userinfo.email",
]
GOOGLE_OAUTH_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_OAUTH_REVOKE_URL = "https://oauth2.googleapis.com/revoke"
GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo"
GMAIL_API_BASE_URL = "https://gmail.googleapis.com/gmail/v1/users/me"


class GmailOAuthConfigError(RuntimeError):
    pass


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc_aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _assert_oauth_configured() -> None:
    if not settings.google_client_id or not settings.google_client_secret or not settings.google_redirect_uri:
        raise GmailOAuthConfigError("Configuration Google OAuth incomplete cote serveur.")
    if not settings.google_token_encryption_key:
        raise GmailOAuthConfigError("GOOGLE_TOKEN_ENCRYPTION_KEY manquant cote serveur.")


def _fernet() -> Fernet:
    raw = settings.google_token_encryption_key.encode("utf-8")
    digest = hashlib.sha256(raw).digest()
    key = base64.urlsafe_b64encode(digest)
    return Fernet(key)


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


def _connection_or_create(db: Session) -> GmailOAuthConnection:
    conn = db.execute(select(GmailOAuthConnection).limit(1)).scalar_one_or_none()
    if conn is None:
        conn = GmailOAuthConnection()
        db.add(conn)
        db.flush()
    return conn


def _status_from_connection(conn: GmailOAuthConnection) -> str:
    expires_at = _as_utc_aware(conn.authorization_expires_at)
    if conn.status == GmailConnectionStatus.CONNECTED and expires_at:
        if expires_at <= _utc_now():
            return GmailConnectionStatus.EXPIRED
    return conn.status


def _build_authorization_url(state_token: str) -> str:
    query = urlencode(
        {
            "response_type": "code",
            "client_id": settings.google_client_id,
            "redirect_uri": settings.google_redirect_uri,
            "scope": " ".join(GMAIL_SCOPES),
            "access_type": "offline",
            "include_granted_scopes": "true",
            "prompt": "select_account consent",
            "state": state_token,
        }
    )
    return f"{GOOGLE_OAUTH_AUTH_URL}?{query}"


def create_connect_url(db: Session) -> dict[str, str]:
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
        GOOGLE_OAUTH_TOKEN_URL,
        data={
            "code": code,
            "client_id": settings.google_client_id,
            "client_secret": settings.google_client_secret,
            "redirect_uri": settings.google_redirect_uri,
            "grant_type": "authorization_code",
        },
        timeout=20,
    )
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict):
        raise RuntimeError("Reponse OAuth Google invalide.")
    return payload


def _google_error_message(response: httpx.Response) -> str:
    try:
        payload = response.json()
    except Exception:
        return response.text.strip() or "Erreur Google API"

    error_block = payload.get("error") if isinstance(payload, dict) else None
    if isinstance(error_block, dict):
        message = str(error_block.get("message") or "").strip()
        status = str(error_block.get("status") or "").strip()
        if message and status:
            return f"{message} ({status})"
        if message:
            return message
    if isinstance(error_block, str) and error_block.strip():
        return error_block.strip()
    return str(payload)


def _fetch_user_email(access_token: str) -> str:
    attempts: list[tuple[str, str]] = [
        (GOOGLE_USERINFO_URL, "email"),
        (f"{GMAIL_API_BASE_URL}/profile", "emailAddress"),
    ]
    errors: list[str] = []

    for endpoint, email_field in attempts:
        try:
            response = httpx.get(
                endpoint,
                headers={"Authorization": f"Bearer {access_token}"},
                timeout=20,
            )
            response.raise_for_status()
            payload = response.json()
            email = str(payload.get(email_field) or "").strip().lower()
            if email:
                return email
            errors.append(f"{endpoint}: adresse email absente")
        except httpx.HTTPStatusError as error:
            status_code = error.response.status_code if error.response else "?"
            detail = _google_error_message(error.response) if error.response else str(error)
            errors.append(f"{endpoint} [{status_code}] {detail}")

    raise RuntimeError(
        "Impossible de lire l'adresse email Google. "
        "Verifiez les scopes OAuth, l'utilisateur de test et l'activation de Gmail API. "
        + " | ".join(errors)
    )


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


def handle_oauth_callback(db: Session, code: str, state: str) -> dict[str, Any]:
    _assert_oauth_configured()
    conn = _connection_or_create(db)

    if not conn.oauth_state or not conn.oauth_state_expires_at:
        raise ValueError("Etat OAuth introuvable. Relancez la connexion Gmail.")
    if state != conn.oauth_state:
        raise ValueError("Etat OAuth invalide.")
    oauth_state_expires_at = _as_utc_aware(conn.oauth_state_expires_at)
    if oauth_state_expires_at and oauth_state_expires_at < _utc_now():
        raise ValueError("Etat OAuth expire. Relancez la connexion Gmail.")

    token_payload = _exchange_authorization_code(code)
    access_token = str(token_payload.get("access_token") or "")
    if not access_token:
        raise RuntimeError("Jeton d'acces Google absent.")

    email = _fetch_user_email(access_token)
    expected_account = str(settings.google_expected_account_email or "").strip().lower()
    if expected_account and email.lower() != expected_account:
        raise ValueError(f"Le compte autorise doit etre {expected_account}.")

    conn.account_email = email
    conn.status = GmailConnectionStatus.CONNECTED
    conn.scopes = " ".join(GMAIL_SCOPES)
    conn.oauth_state = None
    conn.oauth_state_expires_at = None
    token_expires_at = _to_expiration(token_payload.get("expires_in"))
    conn.authorization_expires_at = _authorization_session_expires_at()
    conn.encrypted_tokens = _encrypt_payload(
        {
            "access_token": access_token,
            "refresh_token": token_payload.get("refresh_token"),
            "token_type": token_payload.get("token_type", "Bearer"),
            "expires_at": token_expires_at.isoformat() if token_expires_at else None,
            "scope": token_payload.get("scope", " ".join(GMAIL_SCOPES)),
        }
    )
    conn.date_modification = _utc_now()
    db.commit()

    return connection_status(db)


def _refresh_access_token_if_needed(db: Session, conn: GmailOAuthConnection) -> dict[str, Any]:
    tokens = _decrypt_payload(conn.encrypted_tokens)
    if not tokens:
        raise RuntimeError("Jetons OAuth indisponibles.")

    expires_at_raw = tokens.get("expires_at")
    expires_at = None
    if isinstance(expires_at_raw, str) and expires_at_raw:
        try:
            expires_at = datetime.fromisoformat(expires_at_raw)
            if expires_at.tzinfo is None:
                expires_at = expires_at.replace(tzinfo=timezone.utc)
        except ValueError:
            expires_at = None

    still_valid = expires_at and expires_at > _utc_now() + timedelta(seconds=30)
    if still_valid and tokens.get("access_token"):
        conn.authorization_expires_at = _authorization_session_expires_at()
        conn.date_modification = _utc_now()
        db.commit()
        return tokens

    refresh_token = tokens.get("refresh_token")
    if not refresh_token:
        conn.status = GmailConnectionStatus.EXPIRED
        conn.date_modification = _utc_now()
        db.commit()
        raise RuntimeError("Autorisation Gmail expiree. Renouvelez l'autorisation.")

    response = httpx.post(
        GOOGLE_OAUTH_TOKEN_URL,
        data={
            "client_id": settings.google_client_id,
            "client_secret": settings.google_client_secret,
            "refresh_token": refresh_token,
            "grant_type": "refresh_token",
        },
        timeout=20,
    )
    response.raise_for_status()
    refreshed = response.json()

    access_token = str(refreshed.get("access_token") or "")
    if not access_token:
        conn.status = GmailConnectionStatus.EXPIRED
        conn.date_modification = _utc_now()
        db.commit()
        raise RuntimeError("Impossible de renouveler l'autorisation Gmail.")

    conn.status = GmailConnectionStatus.CONNECTED
    token_expires_at = _to_expiration(refreshed.get("expires_in"))
    conn.authorization_expires_at = _authorization_session_expires_at()

    merged = {
        **tokens,
        "access_token": access_token,
        "expires_at": token_expires_at.isoformat() if token_expires_at else None,
    }
    conn.encrypted_tokens = _encrypt_payload(merged)
    conn.date_modification = _utc_now()
    db.commit()
    return merged


def connection_status(db: Session) -> dict[str, Any]:
    conn = _connection_or_create(db)
    status = _status_from_connection(conn)
    if status == GmailConnectionStatus.EXPIRED and conn.status != GmailConnectionStatus.EXPIRED:
        conn.status = GmailConnectionStatus.EXPIRED
        conn.date_modification = _utc_now()
        db.commit()

    return {
        "account_email": conn.account_email,
        "status": status,
        "last_sync_at": conn.last_sync_at.isoformat() if conn.last_sync_at else None,
        "messages_analyzed": int(conn.messages_analyzed or 0),
        "signed_quotes_detected": int(conn.signed_quotes_detected or 0),
        "documents_to_verify": int(conn.documents_to_verify or 0),
        "authorization_expires_at": conn.authorization_expires_at.isoformat() if conn.authorization_expires_at else None,
    }


def refresh_authorization(db: Session) -> dict[str, Any]:
    _assert_oauth_configured()
    conn = _connection_or_create(db)
    if conn.status not in {GmailConnectionStatus.CONNECTED, GmailConnectionStatus.EXPIRED}:
        raise ValueError("Aucun compte Gmail connecte.")

    _refresh_access_token_if_needed(db, conn)
    return connection_status(db)


def _collect_parts(parts: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    collected: list[dict[str, Any]] = []
    for part in parts or []:
        collected.append(part)
        nested = part.get("parts")
        if isinstance(nested, list):
            collected.extend(_collect_parts(nested))
    return collected


def _extract_email_from_headers(headers: list[dict[str, Any]], key: str) -> str | None:
    for header in headers:
        if str(header.get("name") or "").lower() == key.lower():
            _, email = parseaddr(str(header.get("value") or ""))
            clean = email.strip().lower()
            return clean or None
    return None


def _find_client_project_by_email(db: Session, email: str | None) -> tuple[str | None, str | None]:
    if not email:
        return None, None

    client = db.execute(select(Client).where(Client.email_principal == email)).scalar_one_or_none()
    if not client:
        return None, None

    project = db.execute(select(Projet).where(Projet.client_id == client.id).limit(1)).scalar_one_or_none()
    return client.id, project.id if project else None


def _sanitize_filename(value: str) -> str:
    name = "".join(ch if ch.isalnum() or ch in {"-", "_", "."} else "_" for ch in (value or "document.pdf"))
    return name[:180] or "document.pdf"


def _download_attachment(access_token: str, message_id: str, attachment_id: str) -> bytes:
    response = httpx.get(
        f"{GMAIL_API_BASE_URL}/messages/{message_id}/attachments/{attachment_id}",
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=30,
    )
    response.raise_for_status()
    payload = response.json()
    data = str(payload.get("data") or "")
    if not data:
        return b""
    padded = data + ("=" * ((4 - len(data) % 4) % 4))
    return base64.urlsafe_b64decode(padded.encode("utf-8"))


def _fetch_message_metadata(access_token: str, message_id: str) -> dict[str, Any]:
    response = httpx.get(
        f"{GMAIL_API_BASE_URL}/messages/{message_id}",
        headers={"Authorization": f"Bearer {access_token}"},
        params={
            "format": "metadata",
            "metadataHeaders": ["From", "To", "Subject"],
        },
        timeout=20,
    )
    response.raise_for_status()
    payload = response.json()
    return payload if isinstance(payload, dict) else {}


def _extract_text_from_pdf(saved_path: str | None) -> str:
    if not saved_path or not PdfReader:
        return ""
    file_path = Path(saved_path)
    if not file_path.exists() or file_path.suffix.lower() != ".pdf":
        return ""
    try:
        reader = PdfReader(str(file_path))
        chunks: list[str] = []
        for page in reader.pages[:5]:
            page_text = page.extract_text() or ""
            if page_text:
                chunks.append(page_text)
        return "\n".join(chunks)[:16000]
    except Exception:
        return ""


def _extract_sender_name_and_email(headers: list[dict[str, Any]]) -> tuple[str | None, str | None]:
    for header in headers:
        if str(header.get("name") or "").lower() != "from":
            continue
        raw = str(header.get("value") or "")
        name, email = parseaddr(raw)
        clean_email = email.strip().lower() or None
        clean_name = name.strip() or None
        return clean_name, clean_email
    return None, None


def _extract_contact_details(text: str, fallback_name: str | None, fallback_email: str | None) -> dict[str, str | None]:
    normalized = text.replace("\r", "\n")

    email_match = re.search(r"[^@\s]+@[^@\s]+\.[^@\s]+", normalized)
    email = email_match.group(0).strip().lower() if email_match else fallback_email

    phone_match = re.search(r"(?:\+33|0)\s?[1-9](?:[\s.\-]?\d{2}){4}", normalized)
    phone = phone_match.group(0).strip() if phone_match else None

    postal_city_match = re.search(r"\b(\d{5})\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'\- ]{1,80})", normalized)
    postal_code = postal_city_match.group(1).strip() if postal_city_match else None
    city = postal_city_match.group(2).strip() if postal_city_match else None

    address = None
    for raw_line in normalized.split("\n"):
        line = raw_line.strip()
        if not line:
            continue
        if re.search(r"\d", line) and re.search(r"\b(rue|avenue|av\.?|boulevard|bd\.?|chemin|impasse|allee|allée|route|place)\b", line, re.IGNORECASE):
            address = line
            break

    name_source = (fallback_name or "").strip()
    if not name_source and email:
        name_source = re.sub(r"[._\-]+", " ", email.split("@")[0]).strip()
    if not name_source:
        name_source = "Client Gmail"

    parts = [part for part in name_source.split() if part]
    if len(parts) >= 2:
        prenom = parts[0]
        nom = " ".join(parts[1:])
    else:
        prenom = None
        nom = name_source

    return {
        "nom": nom[:160],
        "prenom": prenom[:160] if prenom else None,
        "email": email,
        "phone": phone,
        "address": address,
        "postal_code": postal_code,
        "city": city,
    }


def create_clients_from_searched_mail_documents(db: Session, search_query: str, max_documents: int = 5) -> dict[str, Any]:
    _assert_oauth_configured()
    conn = _connection_or_create(db)
    if conn.status not in {GmailConnectionStatus.CONNECTED, GmailConnectionStatus.EXPIRED}:
        raise ValueError("Aucun compte Gmail connecte.")

    query = search_query.strip()
    if not query:
        raise ValueError("La recherche email est vide.")

    tokens = _refresh_access_token_if_needed(db, conn)
    access_token = str(tokens.get("access_token") or "")
    if not access_token:
        raise RuntimeError("Jeton Gmail indisponible.")

    safe_limit = max(1, min(int(max_documents or 5), 20))
    docs = (
        db.execute(
            select(GmailImportedDocument)
            .where(GmailImportedDocument.client_id.is_(None))
            .order_by(GmailImportedDocument.imported_at.desc())
            .limit(300)
        )
        .scalars()
        .all()
    )

    lowered_tokens = [tok for tok in re.split(r"\s+", query.lower()) if tok]
    selected_docs = [doc for doc in docs if all(tok in (doc.filename or "").lower() for tok in lowered_tokens)]
    if not selected_docs:
        raise LookupError("Aucun document Gmail correspondant a la recherche.")
    selected_docs = selected_docs[:safe_limit]

    created_count = 0
    reused_count = 0
    result_clients: list[dict[str, Any]] = []

    for doc in selected_docs:
        metadata = _fetch_message_metadata(access_token, doc.gmail_message_id)
        payload = metadata.get("payload") if isinstance(metadata.get("payload"), dict) else {}
        headers = payload.get("headers") if isinstance(payload.get("headers"), list) else []
        snippet = str(metadata.get("snippet") or "")
        sender_name, sender_email = _extract_sender_name_and_email(headers)
        pdf_text = _extract_text_from_pdf(doc.saved_path)
        candidate_text = "\n".join(filter(None, [doc.filename, snippet, pdf_text]))
        details = _extract_contact_details(candidate_text, sender_name, sender_email)

        existing = None
        email_value = str(details.get("email") or "").strip().lower()
        if email_value:
            existing = db.execute(select(Client).where(Client.email_principal == email_value).limit(1)).scalar_one_or_none()

        if existing is None:
            payload_client = ClientCreate(
                type_client=ClientType.PARTICULIER,
                nom=str(details.get("nom") or "Client Gmail"),
                prenom=details.get("prenom"),
                email_principal=email_value or None,
                telephone_principal=details.get("phone"),
            )
            client = create_client(db, payload_client)
            created_now = True
            created_count += 1
        else:
            client = existing
            created_now = False
            reused_count += 1
            updated = False
            if not client.telephone_principal and details.get("phone"):
                client.telephone_principal = str(details.get("phone"))
                updated = True
            if not client.email_principal and email_value:
                client.email_principal = email_value
                updated = True
            if updated:
                client.date_modification = _utc_now()
                db.commit()

        project = db.execute(select(Projet).where(Projet.client_id == client.id).limit(1)).scalar_one_or_none()
        if project and any(details.get(k) for k in ["address", "postal_code", "city"]):
            update_project_address(
                db,
                project.id,
                AddressUpdate(
                    ligne_principale=details.get("address"),
                    code_postal=details.get("postal_code"),
                    commune=details.get("city"),
                    pays="France",
                ),
            )

        doc.client_id = client.id
        doc.project_id = project.id if project else None
        db.commit()

        full_name = " ".join(part for part in [client.prenom or "", client.nom or ""] if part).strip() or client.nom
        result_clients.append(
            {
                "client_id": client.id,
                "client_reference": client.reference,
                "full_name": full_name,
                "email": client.email_principal,
                "phone": client.telephone_principal,
                "address": details.get("address"),
                "postal_code": details.get("postal_code"),
                "city": details.get("city"),
                "project_id": project.id if project else None,
                "project_reference": project.reference if project else None,
                "source_document": doc.filename,
                "already_existing": not created_now,
            }
        )

    conn.documents_to_verify = len(
        db.execute(select(GmailImportedDocument).where(GmailImportedDocument.client_id.is_(None))).scalars().all()
    )
    conn.date_modification = _utc_now()
    db.commit()

    return {
        "search_query": query,
        "documents_scanned": len(selected_docs),
        "clients_created": created_count,
        "clients_reused": reused_count,
        "clients": result_clients,
    }


def sync_gmail_signed_quotes(db: Session) -> dict[str, Any]:
    _assert_oauth_configured()
    conn = _connection_or_create(db)
    if conn.status not in {GmailConnectionStatus.CONNECTED, GmailConnectionStatus.EXPIRED}:
        raise ValueError("Aucun compte Gmail connecte.")

    tokens = _refresh_access_token_if_needed(db, conn)
    access_token = str(tokens.get("access_token") or "")
    if not access_token:
        raise RuntimeError("Jeton Gmail indisponible.")

    list_response = httpx.get(
        f"{GMAIL_API_BASE_URL}/messages",
        headers={"Authorization": f"Bearer {access_token}"},
        params={
            "q": "(devis OR quote) (signe OR signé OR accepte OR accepté) has:attachment filename:pdf",
            "maxResults": 50,
        },
        timeout=30,
    )
    try:
        list_response.raise_for_status()
    except httpx.HTTPStatusError as error:
        if error.response is not None and error.response.status_code == 403:
            detail = _google_error_message(error.response)
            raise RuntimeError(
                "Acces Gmail refuse (403). Activez Gmail API dans le projet Google Cloud, "
                "ajoutez le compte en utilisateur de test OAuth, puis reconnectez le compte. "
                f"Detail Google: {detail}"
            ) from None
        raise

    message_refs = list_response.json().get("messages") or []
    analyzed = 0
    signed_detected = len(message_refs)
    imported_new = 0
    duplicates = 0
    failed_messages = 0
    failed_attachments = 0

    target_dir = Path(settings.gmail_import_dir)
    target_dir.mkdir(parents=True, exist_ok=True)

    for message_ref in message_refs:
        message_id = str(message_ref.get("id") or "")
        if not message_id:
            continue

        try:
            msg_response = httpx.get(
                f"{GMAIL_API_BASE_URL}/messages/{message_id}",
                headers={"Authorization": f"Bearer {access_token}"},
                params={"format": "full"},
                timeout=30,
            )
            msg_response.raise_for_status()
            message_payload = msg_response.json().get("payload") or {}
            headers = message_payload.get("headers") or []
            from_email = _extract_email_from_headers(headers, "From")
            to_email = _extract_email_from_headers(headers, "To")
            linked_client_id, linked_project_id = _find_client_project_by_email(db, from_email)
            if not linked_client_id:
                linked_client_id, linked_project_id = _find_client_project_by_email(db, to_email)

            parts = _collect_parts(message_payload.get("parts"))
            for part in parts:
                filename = str(part.get("filename") or "")
                body = part.get("body") or {}
                attachment_id = str(body.get("attachmentId") or "")
                mime_type = str(part.get("mimeType") or "")

                if not attachment_id or not filename.lower().endswith(".pdf"):
                    continue

                try:
                    content = _download_attachment(access_token, message_id, attachment_id)
                except Exception:
                    failed_attachments += 1
                    continue

                if not content:
                    continue

                digest = hashlib.sha256(content).hexdigest()
                existing = db.execute(select(GmailImportedDocument).where(GmailImportedDocument.sha256 == digest)).scalar_one_or_none()
                if existing:
                    duplicates += 1
                    continue

                safe_name = _sanitize_filename(filename)
                saved_name = f"{_utc_now().strftime('%Y%m%d_%H%M%S')}_{digest[:12]}_{safe_name}"
                saved_path = target_dir / saved_name
                saved_path.write_bytes(content)

                document = GmailImportedDocument(
                    gmail_message_id=message_id,
                    attachment_id=attachment_id,
                    filename=safe_name,
                    mime_type=mime_type,
                    sha256=digest,
                    saved_path=str(saved_path),
                    client_id=linked_client_id,
                    project_id=linked_project_id,
                )
                try:
                    with db.begin_nested():
                        db.add(document)
                        db.flush()
                    imported_new += 1
                except IntegrityError:
                    duplicates += 1
                    if saved_path.exists():
                        saved_path.unlink(missing_ok=True)
                    continue

            analyzed += 1
        except Exception:
            failed_messages += 1
            continue

    conn.last_sync_at = _utc_now()
    conn.messages_analyzed = analyzed
    conn.signed_quotes_detected = signed_detected
    conn.documents_to_verify = len(
        db.execute(select(GmailImportedDocument).where(GmailImportedDocument.client_id.is_(None))).scalars().all()
    )
    conn.date_modification = _utc_now()
    db.commit()

    status_payload = connection_status(db)
    status_payload.update(
        {
            "imported_new_documents": imported_new,
            "duplicates_detected": duplicates,
            "failed_messages": failed_messages,
            "failed_attachments": failed_attachments,
        }
    )
    return status_payload


def disconnect_gmail(db: Session) -> dict[str, Any]:
    conn = _connection_or_create(db)
    tokens = _decrypt_payload(conn.encrypted_tokens)

    revoke_candidates = []
    if tokens.get("access_token"):
        revoke_candidates.append(tokens.get("access_token"))
    if tokens.get("refresh_token"):
        revoke_candidates.append(tokens.get("refresh_token"))

    for token in revoke_candidates:
        try:
            httpx.post(
                GOOGLE_OAUTH_REVOKE_URL,
                data={"token": token},
                timeout=15,
            )
        except Exception:
            logger.warning("Echec de revocation OAuth Google.")

    conn.status = GmailConnectionStatus.DISCONNECTED
    conn.account_email = None
    conn.encrypted_tokens = None
    conn.scopes = None
    conn.authorization_expires_at = None
    conn.oauth_state = None
    conn.oauth_state_expires_at = None
    conn.date_modification = _utc_now()
    db.commit()

    return connection_status(db)


def get_gmail_sync_insights(db: Session, max_documents: int = 30) -> dict[str, Any]:
    conn = _connection_or_create(db)

    safe_limit = max(1, min(int(max_documents or 30), 200))
    documents = (
        db.execute(select(GmailImportedDocument).order_by(GmailImportedDocument.imported_at.desc()).limit(safe_limit))
        .scalars()
        .all()
    )

    total_documents = int(db.execute(select(func.count(GmailImportedDocument.id))).scalar() or 0)
    to_verify_count = int(
        db.execute(select(func.count(GmailImportedDocument.id)).where(GmailImportedDocument.client_id.is_(None))).scalar() or 0
    )

    client_ids = sorted({doc.client_id for doc in documents if doc.client_id})
    project_ids = sorted({doc.project_id for doc in documents if doc.project_id})

    clients_by_id: dict[str, Client] = {}
    if client_ids:
        clients = db.execute(select(Client).where(Client.id.in_(client_ids))).scalars().all()
        clients_by_id = {client.id: client for client in clients}

    projects_by_id: dict[str, Projet] = {}
    if project_ids:
        projects = db.execute(select(Projet).where(Projet.id.in_(project_ids))).scalars().all()
        projects_by_id = {project.id: project for project in projects}

    recent_documents: list[dict[str, Any]] = []
    linked_counter: dict[str, int] = {}

    for doc in documents:
        client = clients_by_id.get(doc.client_id or "")
        project = projects_by_id.get(doc.project_id or "")
        client_name = None
        client_email = None
        if client is not None:
            client_name = " ".join(part for part in [client.prenom or "", client.nom or ""] if part).strip() or client.nom
            client_email = client.email_principal
            linked_counter[client_name or client.nom] = linked_counter.get(client_name or client.nom, 0) + 1

        imported_at = _as_utc_aware(doc.imported_at)
        recent_documents.append(
            {
                "filename": doc.filename,
                "mime_type": doc.mime_type,
                "imported_at": imported_at.isoformat() if imported_at else None,
                "client_name": client_name,
                "client_email": client_email,
                "project_reference": project.reference if project else None,
                "matched": bool(doc.client_id),
            }
        )

    top_clients = [
        {"client_name": name, "documents": count}
        for name, count in sorted(linked_counter.items(), key=lambda item: item[1], reverse=True)[:10]
    ]

    last_sync_at = _as_utc_aware(conn.last_sync_at)
    return {
        "status": conn.status,
        "account_email": conn.account_email,
        "last_sync_at": last_sync_at.isoformat() if last_sync_at else None,
        "total_imported_documents": total_documents,
        "documents_to_verify": to_verify_count,
        "documents_linked_to_client": max(0, total_documents - to_verify_count),
        "recent_documents": recent_documents,
        "top_clients": top_clients,
    }
