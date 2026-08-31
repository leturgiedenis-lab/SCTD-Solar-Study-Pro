"""Post-signature delivery using only immutable ContractDocumentPackageV1 files."""
from __future__ import annotations

import hashlib
import io
import json
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import settings
from backend.contract_document_storage_v1 import ContractDocumentStorageError, read_contract_document_v1
from backend.models import Client, ContractDocumentPackageV1, ContractDocumentV1, SignatureDocumentV1, SignatureProofV1, SignatureRequestV1, SignedPackageDeliveryV1


class SignedPackageDeliveryError(ValueError):
    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _sha256(payload: bytes) -> str:
    return hashlib.sha256(payload).hexdigest()


def _package_documents(db: Session, package_id: str) -> list[ContractDocumentV1]:
    return db.execute(select(ContractDocumentV1).where(ContractDocumentV1.package_id == package_id).order_by(ContractDocumentV1.document_type)).scalars().all()


def _proof_manifest(db: Session, request_id: str) -> bytes:
    proofs = db.execute(select(SignatureProofV1).where(SignatureProofV1.signature_request_id == request_id).order_by(SignatureProofV1.quote_type)).scalars().all()
    return json.dumps({"proofs": [{"proofId": proof.id, "quoteType": proof.quote_type, "documentHash": proof.document_hash, "signedAt": proof.signed_at.isoformat(), "signatureMethod": proof.signature_method, "otpChannel": proof.otp_channel} for proof in proofs]}, ensure_ascii=False, indent=2).encode("utf-8")


def _build_archive(db: Session, request: SignatureRequestV1, package: ContractDocumentPackageV1, storage_root: Path | None = None) -> tuple[bytes, list[str]]:
    documents = _package_documents(db, package.id)
    expected_types = {"SOLAR_QUOTE", "TERMS_AND_CONDITIONS", "WITHDRAWAL_FORM", "LAYOUT_PAGE"}
    if any(document.document_type == "BATTERY_QUOTE" for document in documents):
        expected_types.add("BATTERY_QUOTE")
    if package.status != "READY" or {document.document_type for document in documents} != expected_types:
        raise SignedPackageDeliveryError("Package contractuel incomplet ou non prêt.", "CONTRACT_PACKAGE_NOT_READY")
    signed_documents = {document.quote_type: document for document in db.execute(select(SignatureDocumentV1).where(SignatureDocumentV1.signature_request_id == request.id).where(SignatureDocumentV1.status == "SIGNED")).scalars().all()}
    output = io.BytesIO()
    names: list[str] = []
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for document in documents:
            payload = read_contract_document_v1(db, document.id, storage_root=storage_root)
            if _sha256(payload) != document.sha256:
                raise SignedPackageDeliveryError("Hash de stockage contractuel invalide.", "CONTRACT_DOCUMENT_INTEGRITY_ERROR")
            if document.document_type in {"SOLAR_QUOTE", "BATTERY_QUOTE"}:
                quote_type = "SOLAR" if document.document_type == "SOLAR_QUOTE" else "BATTERY"
                signed = signed_documents.get(quote_type)
                if signed is None:
                    continue
                if _sha256(signed.pdf_bytes) != document.sha256 or not signed.signed_pdf_bytes or _sha256(signed.signed_pdf_bytes) != signed.signed_pdf_hash:
                    raise SignedPackageDeliveryError("Copie PDF signée invalide.", "SIGNED_DOCUMENT_INTEGRITY_ERROR")
                filename = f"devis-{quote_type.lower()}-signe.pdf"
                archive.writestr(filename, signed.signed_pdf_bytes)
            else:
                filename = f"{document.document_type.lower()}.pdf"
                archive.writestr(filename, payload)
            names.append(filename)
        archive.writestr("preuve-signature.json", _proof_manifest(db, request.id))
        names.append("preuve-signature.json")
    return output.getvalue(), names


def send_signed_contract_package_v1(
    db: Session,
    *,
    signature_request_id: str,
    send: Callable[[str, str, str, str, bytes, str], dict[str, Any]],
    internal_email: str | None = None,
    storage_root: Path | None = None,
) -> list[SignedPackageDeliveryV1]:
    request = db.get(SignatureRequestV1, signature_request_id)
    if request is None or request.status not in {"SIGNED", "PARTIALLY_SIGNED"} or not request.contract_document_package_id:
        raise SignedPackageDeliveryError("Demande de signature non livrable.", "SIGNATURE_DELIVERY_NOT_READY")
    package = db.get(ContractDocumentPackageV1, request.contract_document_package_id)
    client = db.get(Client, request.client_id)
    if package is None or package.project_id != request.project_id or package.client_id != request.client_id:
        raise SignedPackageDeliveryError("Package associé incohérent.", "CONTRACT_PACKAGE_BINDING_MISMATCH")
    if not client or not client.email_principal:
        raise SignedPackageDeliveryError("E-mail client absent.", "CLIENT_EMAIL_MISSING")
    sctd_email = str(internal_email or settings.brevo_study_copy_email or "").strip()
    if not sctd_email:
        raise SignedPackageDeliveryError("E-mail interne SCTD non configuré.", "SCTD_EMAIL_MISSING")
    archive, names = _build_archive(db, request, package, storage_root)
    signed = {row.quote_type for row in db.execute(select(SignatureDocumentV1).where(SignatureDocumentV1.signature_request_id == request.id).where(SignatureDocumentV1.status == "SIGNED")).scalars().all()}
    subject_client = "SCTD INDUSTRIES - Vos documents signés"
    client_body = f"Bonjour {client.prenom or ''},\n\nVotre signature électronique a bien été enregistrée. Référence dossier : {package.project_id}.\nDevis photovoltaïque : {'SIGNÉ' if 'SOLAR' in signed else 'NON SIGNÉ'}\nDevis batterie : {'SIGNÉ' if 'BATTERY' in signed else 'NON SIGNÉ'}\n\nSCTD INDUSTRIES"
    subject_sctd = f"DOSSIER SIGNÉ - {client.prenom or ''} {client.nom} - {package.project_id}"
    sctd_body = f"Dossier signé électroniquement.\nClient : {client.prenom or ''} {client.nom}\nProjet : {package.project_id}\nPackage : {package.id} V{package.package_version}\nFichiers : {', '.join(names)}"
    rows: list[SignedPackageDeliveryV1] = []
    for recipient_type, email, subject, body in (("CLIENT", client.email_principal, subject_client, client_body), ("SCTD", sctd_email, subject_sctd, sctd_body)):
        delivery = db.execute(select(SignedPackageDeliveryV1).where(SignedPackageDeliveryV1.signature_request_id == request.id).where(SignedPackageDeliveryV1.recipient_type == recipient_type)).scalar_one_or_none()
        if delivery and delivery.status == "SENT":
            rows.append(delivery)
            continue
        if delivery is None:
            delivery = SignedPackageDeliveryV1(signature_request_id=request.id, package_id=package.id, client_id=request.client_id, project_id=request.project_id, recipient_type=recipient_type, recipient_email=email, status="PENDING")
            db.add(delivery)
            db.flush()
        try:
            result = send(recipient_type, email, subject, body, archive, "dossier-signe-sctd.zip")
            delivery.status = "SENT"
            delivery.sent_at = _now()
            delivery.provider_message_id = str(result.get("messageId") or "") or None
            delivery.error_code = None
            delivery.error_message = None
        except Exception as error:
            delivery.status = "FAILED"
            delivery.error_code = "DELIVERY_PROVIDER_FAILED"
            delivery.error_message = str(error)[:1000]
        rows.append(delivery)
    db.commit()
    return rows