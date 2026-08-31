"""Signature V1: frozen documents, token security, OTP, and evidence records."""
from __future__ import annotations

import hashlib
import io
import json
import secrets
from datetime import datetime, timedelta, timezone
from hmac import compare_digest
from pathlib import Path
from typing import Any

from pypdf import PdfReader, PdfWriter
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.contract_document_storage_v1 import ContractDocumentStorageError, read_contract_document_v1
from backend.models import Client, ContractDocumentPackageV1, ContractDocumentV1, Projet, SignatureDocumentV1, SignatureProofV1, SignatureRequestV1

CONSENT_TEXT_V1 = "Je reconnais avoir pris connaissance du ou des devis sélectionnés, des conditions générales de vente, du bordereau de rétractation et du calepinage photovoltaïque, et je confirme ma volonté de signer électroniquement le ou les devis sélectionnés."
CONSENT_VERSION_V1 = "SIGNATURE_CONSENT_V1"
OTP_TTL_MINUTES = 10
REQUEST_TTL_DAYS = 14
MAX_OTP_ATTEMPTS = 5
QUOTE_TYPES = {"SOLAR", "BATTERY"}
REQUIRED_DOCUMENT_TYPES = {"TERMS_AND_CONDITIONS", "WITHDRAWAL_FORM", "LAYOUT_PAGE"}


class SignatureError(ValueError):
    def __init__(self, message: str, code: str = "SIGNATURE_INVALID") -> None:
        super().__init__(message)
        self.code = code


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)


def _hash(value: bytes | str) -> str:
    raw = value.encode("utf-8") if isinstance(value, str) else value
    return hashlib.sha256(raw).hexdigest()


def _mask_phone(value: str | None) -> str:
    digits = "".join(char for char in str(value or "") if char.isdigit())
    return f"{digits[:2]} ** ** ** {digits[-2:]}" if len(digits) >= 8 else ""


def _request_for_token(db: Session, token: str, *, require_active: bool = True, allow_signed: bool = False) -> SignatureRequestV1:
    token_hash = _hash(token)
    request = db.execute(select(SignatureRequestV1).where(SignatureRequestV1.token_hash == token_hash)).scalar_one_or_none()
    if request is None:
        raise SignatureError("Lien de signature invalide.", "TOKEN_INVALID")
    if require_active:
        if request.revoked_at:
            raise SignatureError("Cette demande a été révoquée.", "TOKEN_REVOKED")
        if request.status == "SIGNED" and allow_signed:
            return request
        if _utc(request.expires_at) <= _now():
            request.status = "EXPIRED"
            db.commit()
            raise SignatureError("Ce lien de signature a expiré.", "TOKEN_EXPIRED")
        if request.status == "SIGNED":
            raise SignatureError("Cette demande a déjà été signée.", "TOKEN_USED")
    return request


def _documents(db: Session, request_id: str) -> list[SignatureDocumentV1]:
    return db.execute(select(SignatureDocumentV1).where(SignatureDocumentV1.signature_request_id == request_id).order_by(SignatureDocumentV1.quote_type)).scalars().all()


def _serialize(request: SignatureRequestV1, client: Client, documents: list[SignatureDocumentV1], *, project_reference: str | None = None) -> dict[str, Any]:
    return {
        "requestId": request.id,
        "status": request.status,
        "expiresAt": request.expires_at.isoformat(),
        "openedAt": request.opened_at.isoformat() if request.opened_at else None,
        "completedAt": request.completed_at.isoformat() if request.completed_at else None,
        "projectReference": project_reference,
        "client": {"firstName": client.prenom or "", "lastName": client.nom or "", "email": client.email_principal or "", "phoneMasked": _mask_phone(client.telephone_principal)},
        "documents": [{"documentId": row.id, "documentType": row.quote_type, "quoteId": row.quote_id, "quoteVersion": row.quote_version, "amountTtc": row.amount_ttc, "required": row.required, "isSignable": row.is_signable, "accepted": row.accepted_at is not None, "status": row.status, "signedAt": row.signed_at.isoformat() if row.signed_at else None, "signatureProofId": row.signature_proof_id} for row in documents],
        "consentVersion": CONSENT_VERSION_V1,
        "consentText": CONSENT_TEXT_V1,
    }


def create_signature_request_v1(db: Session, *, project_id: str, client_id: str, documents: list[dict[str, Any]]) -> tuple[SignatureRequestV1, str]:
    project = db.execute(select(Projet).where(Projet.id == project_id)).scalar_one_or_none()
    client = db.execute(select(Client).where(Client.id == client_id)).scalar_one_or_none()
    if project is None or client is None or project.client_id != client.id:
        raise SignatureError("Client ou dossier invalide.", "PROJECT_CLIENT_MISMATCH")
    if not documents or len(documents) > 5:
        raise SignatureError("Le manifeste de signature est invalide.", "DOCUMENTS_INVALID")
    token = secrets.token_urlsafe(48)
    request = SignatureRequestV1(project_id=project.id, client_id=client.id, token_hash=_hash(token), status="CREATED", expires_at=_now() + timedelta(days=REQUEST_TTL_DAYS))
    db.add(request)
    db.flush()
    document_types: set[str] = set()
    signable_count = 0
    for source in documents:
        quote_type = str(source.get("quoteType") or source.get("documentType") or "").upper()
        pdf_bytes = source.get("pdfBytes") or b""
        is_signable = quote_type in QUOTE_TYPES
        if quote_type not in QUOTE_TYPES | REQUIRED_DOCUMENT_TYPES or quote_type in document_types or not isinstance(pdf_bytes, bytes) or not pdf_bytes.startswith(b"%PDF-") or (is_signable and not str(source.get("quoteId") or "")):
            raise SignatureError("Document de signature invalide.", "DOCUMENT_INVALID")
        document_types.add(quote_type)
        signable_count += int(is_signable)
        db.add(SignatureDocumentV1(signature_request_id=request.id, quote_id=str(source.get("quoteId") or quote_type), quote_type=quote_type, quote_version=max(1, int(source.get("quoteVersion") or 1)), pdf_hash=_hash(pdf_bytes), pdf_bytes=pdf_bytes, amount_ttc=float(source.get("amountTtc") or 0), required=True, is_signable=is_signable, status="PENDING"))
    if not signable_count or not REQUIRED_DOCUMENT_TYPES.issubset(document_types):
        raise SignatureError("CGV, bordereau de rétractation et calepinage figés sont requis.", "REQUIRED_DOCUMENT_MISSING")
    request.status = "SENT"
    db.commit()
    return request, token


def create_signature_request_from_package_v1(db: Session, *, package_id: str, project_id: str, client_id: str, storage_root: Path | None = None) -> tuple[SignatureRequestV1, str]:
    package = db.get(ContractDocumentPackageV1, package_id)
    if package is None or package.status != "READY":
        raise SignatureError("Package contractuel non prêt.", "SIGNATURE_REQUEST_PACKAGE_NOT_READY")
    if package.project_id != project_id or package.client_id != client_id:
        raise SignatureError("Package contractuel incohérent.", "PROJECT_CLIENT_MISMATCH")
    documents = db.execute(select(ContractDocumentV1).where(ContractDocumentV1.package_id == package.id)).scalars().all()
    required_types = REQUIRED_DOCUMENT_TYPES | {"SOLAR_QUOTE"}
    present_types = {document.document_type for document in documents}
    if len(documents) not in {4, 5} or not required_types.issubset(present_types) or ("BATTERY_QUOTE" in present_types) != (len(documents) == 5):
        raise SignatureError("Package contractuel incomplet.", "SIGNATURE_REQUEST_PACKAGE_NOT_READY")
    source_documents: list[dict[str, Any]] = []
    for document in documents:
        try:
            payload = read_contract_document_v1(db, document.id, storage_root=storage_root)
        except ContractDocumentStorageError as error:
            raise SignatureError(str(error), error.code) from error
        if _hash(payload) != document.sha256 or len(payload) != document.byte_length:
            raise SignatureError("Document package non intègre.", "PDF_HASH_MISMATCH")
        document_type = {"SOLAR_QUOTE": "SOLAR", "BATTERY_QUOTE": "BATTERY"}.get(document.document_type, document.document_type)
        metadata = json.loads(document.metadata_json or "{}")
        if document_type in QUOTE_TYPES:
            amount_ttc = metadata.get("amountTtc")
            if not str(metadata.get("quoteId") or "").strip() or not isinstance(amount_ttc, (int, float)) or isinstance(amount_ttc, bool) or amount_ttc <= 0:
                raise SignatureError("Montant TTC du devis absent ou invalide.", "SIGNATURE_QUOTE_AMOUNT_MISSING")
        source_documents.append({"documentType": document_type, "quoteId": metadata.get("quoteId") or document_type, "quoteVersion": metadata.get("quoteVersion") or 1, "amountTtc": metadata.get("amountTtc"), "pdfBytes": payload})
    request, token = create_signature_request_v1(db, project_id=project_id, client_id=client_id, documents=source_documents)
    request.contract_document_package_id = package.id
    request.contract_document_package_version = package.package_version
    request.pdf_generation_id = package.pdf_generation_id
    db.commit()
    return request, token


def open_signature_request_v1(db: Session, token: str) -> dict[str, Any]:
    request = _request_for_token(db, token, allow_signed=True)
    client = db.get(Client, request.client_id)
    project = db.get(Projet, request.project_id)
    if request.opened_at is None and request.status != "SIGNED":
        request.opened_at = _now()
        request.status = "OPENED"
        db.commit()
    return _serialize(request, client, _documents(db, request.id), project_reference=project.reference if project else None)


def issue_otp_v1(db: Session, token: str, channel: str, *, send_otp: Any) -> dict[str, Any]:
    request = _request_for_token(db, token)
    documents = _documents(db, request.id)
    present_types = {document.quote_type for document in documents if document.required and document.pdf_hash}
    if not REQUIRED_DOCUMENT_TYPES.issubset(present_types):
        raise SignatureError("Documents contractuels obligatoires absents.", "REQUIRED_DOCUMENT_MISSING")
    client = db.get(Client, request.client_id)
    channel = str(channel or "SMS").upper()
    if channel not in {"SMS", "EMAIL"}:
        raise SignatureError("Canal OTP invalide.", "OTP_CHANNEL_INVALID")
    destination = client.telephone_principal if channel == "SMS" else client.email_principal
    if not destination:
        raise SignatureError("Coordonnée de signature absente.", "OTP_DESTINATION_MISSING")
    code = f"{secrets.randbelow(1_000_000):06d}"
    request.otp_hash = _hash(code)
    request.otp_expires_at = _now() + timedelta(minutes=OTP_TTL_MINUTES)
    request.otp_attempts = 0
    request.otp_used_at = None
    request.otp_channel = channel
    request.otp_status = "SENDING"
    request.otp_provider_message_id = None
    request.otp_error_code = None
    request.status = "OTP_PENDING"
    db.commit()
    try:
        delivery = send_otp(channel, destination, code) or {}
    except SignatureError:
        request.otp_status = "FAILED"
        request.otp_error_code = "OTP_DELIVERY_FAILED"
        db.commit()
        raise
    except Exception as error:
        request.otp_status = "FAILED"
        request.otp_error_code = "OTP_DELIVERY_FAILED"
        db.commit()
        raise SignatureError("Le code de vérification n'a pas pu être envoyé.", "OTP_DELIVERY_FAILED") from error
    status = str(delivery.get("status") or "SENT").upper()
    request.otp_status = status
    request.otp_provider_message_id = str(delivery.get("providerMessageId") or "") or None
    request.otp_error_code = None if status in {"LOCAL_TEST", "SENT", "DELIVERED"} else "OTP_DELIVERY_FAILED"
    db.commit()
    return {
        "ok": status in {"LOCAL_TEST", "SENT", "DELIVERED"},
        "status": status,
        "channel": channel,
        "expiresAt": request.otp_expires_at.isoformat(),
        "phoneMasked": _mask_phone(client.telephone_principal),
        "localOtpCode": delivery.get("localOtpCode") if status == "LOCAL_TEST" else None,
    }


def _signed_pdf(original: bytes, proof_id: str, signatory_name: str, signed_at: datetime, document_hash: str) -> bytes:
    reader = PdfReader(io.BytesIO(original))
    writer = PdfWriter()
    writer.append_pages_from_reader(reader)
    writer.add_metadata({"/Title": "Devis signé électroniquement", "/SCTDSignatureProof": proof_id, "/SCTDSignatory": signatory_name, "/SCTDSignedAt": signed_at.isoformat(), "/SCTDOriginalHash": document_hash})
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()


def complete_signature_v1(db: Session, token: str, *, selected_document_ids: list[str], otp_code: str, consent_accepted: bool, request_ip: str | None, user_agent: str | None) -> dict[str, Any]:
    request = _request_for_token(db, token)
    if not consent_accepted:
        raise SignatureError("Le consentement explicite est requis.", "CONSENT_REQUIRED")
    if request.otp_used_at or not request.otp_hash or not request.otp_expires_at or _utc(request.otp_expires_at) <= _now():
        raise SignatureError("Code expiré ou déjà utilisé.", "OTP_EXPIRED_OR_USED")
    if request.otp_attempts >= MAX_OTP_ATTEMPTS:
        raise SignatureError("Nombre maximal de tentatives atteint.", "OTP_LOCKED")
    if not compare_digest(request.otp_hash, _hash(str(otp_code or ""))):
        request.otp_attempts += 1
        db.commit()
        raise SignatureError("Code de vérification incorrect.", "OTP_INVALID")
    documents = _documents(db, request.id)
    selected = {str(value) for value in selected_document_ids}
    selected_documents = [row for row in documents if row.id in selected and row.status == "PENDING" and row.is_signable]
    if not selected_documents or len(selected_documents) != len(selected):
        raise SignatureError("Sélection de devis invalide.", "DOCUMENT_SELECTION_INVALID")
    client = db.get(Client, request.client_id)
    signed_at = _now()
    consent_hash = _hash(CONSENT_TEXT_V1)
    accepted_documents = [row for row in documents if row.required]
    if not REQUIRED_DOCUMENT_TYPES.issubset({row.quote_type for row in accepted_documents}):
        raise SignatureError("Documents contractuels obligatoires absents.", "REQUIRED_DOCUMENT_MISSING")
    accepted_hashes = [row.pdf_hash for row in accepted_documents]
    for accepted_document in accepted_documents:
        accepted_document.accepted_at = signed_at
    proofs = []
    for document in selected_documents:
        if _hash(document.pdf_bytes) != document.pdf_hash:
            document.status = "INVALIDATED"
            db.commit()
            raise SignatureError("Le document figé ne correspond plus à son empreinte.", "PDF_HASH_MISMATCH")
        proof = SignatureProofV1(signature_request_id=request.id, project_id=request.project_id, client_id=request.client_id, quote_id=document.quote_id, quote_type=document.quote_type, quote_version=document.quote_version, document_hash=document.pdf_hash, amount_ttc=document.amount_ttc, signatory_name=f"{client.prenom or ''} {client.nom}".strip(), signatory_email=client.email_principal, signatory_phone_masked=_mask_phone(client.telephone_principal), otp_channel=request.otp_channel or "SMS", consent_version=CONSENT_VERSION_V1, consent_text_hash=consent_hash, accepted_document_hashes_json=json.dumps(accepted_hashes), signed_at=signed_at, ip_address=(request_ip or "")[:64] or None, user_agent=(user_agent or "")[:600] or None, proof_hash="")
        db.add(proof)
        db.flush()
        proof.proof_hash = _hash(json.dumps({"proofId": proof.id, "documentHash": document.pdf_hash, "signedAt": signed_at.isoformat(), "tokenHash": request.token_hash}, sort_keys=True))
        document.status = "SIGNED"
        document.signed_at = signed_at
        document.signature_proof_id = proof.id
        document.signed_pdf_bytes = _signed_pdf(document.pdf_bytes, proof.id, proof.signatory_name, signed_at, document.pdf_hash)
        document.signed_pdf_hash = _hash(document.signed_pdf_bytes)
        proofs.append(proof)
    request.otp_used_at = signed_at
    request.completed_at = signed_at
    request.consent_version = CONSENT_VERSION_V1
    all_quotes_signed = all(row.status == "SIGNED" for row in documents if row.is_signable)
    all_required_documents_accepted = all(row.accepted_at is not None for row in documents if row.required and not row.is_signable)
    request.status = "SIGNED" if all_quotes_signed and all_required_documents_accepted else "PARTIALLY_SIGNED"
    db.commit()
    return {"status": request.status, "proofIds": [proof.id for proof in proofs], "documents": _serialize(request, client, _documents(db, request.id))["documents"]}