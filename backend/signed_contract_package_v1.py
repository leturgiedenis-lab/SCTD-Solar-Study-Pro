"""Immutable final signed contract package generation and download."""
from __future__ import annotations

import hashlib
import io
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from pypdf import PdfReader, PdfWriter
from pypdf.generic import DictionaryObject, DecodedStreamObject, NameObject
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.config import settings
from backend.contract_document_storage_v1 import ContractDocumentStorageError, read_contract_document_v1
from backend.models import Client, ContractDocumentPackageV1, ContractDocumentV1, Projet, SignatureDocumentV1, SignatureProofV1, SignatureRequestV1, SignedContractPackageV1, SignedPackageDeliveryV1
from backend.signature_service_v1 import CONSENT_TEXT_V1


class SignedContractPackageError(ValueError):
    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _sha256(payload: bytes | str) -> str:
    raw = payload.encode("utf-8") if isinstance(payload, str) else payload
    return hashlib.sha256(raw).hexdigest()


def _iso_seconds(value: datetime | None) -> str | None:
    return value.isoformat(timespec="seconds") if value else None


def _safe_filename(value: str) -> str:
    clean = re.sub(r"[^A-Za-z0-9_-]+", "_", str(value or "").strip()).strip("_")
    return clean or "DOSSIER"


def _storage_root(storage_root: Path | None = None) -> Path:
    return (storage_root or Path(settings.contract_documents_dir)).resolve()


def _safe_ref(storage_ref: str, root: Path) -> Path:
    ref = str(storage_ref or "").replace("\\", "/")
    if not ref or ref.startswith("/") or ".." in Path(ref).parts:
        raise SignedContractPackageError("Reference de stockage signee invalide.", "SIGNED_PACKAGE_PATH_INVALID")
    candidate = (root / ref).resolve()
    if candidate.parent != root and root not in candidate.parents:
        raise SignedContractPackageError("Reference hors stockage signe.", "SIGNED_PACKAGE_PATH_INVALID")
    return candidate


def _read_signed_package(package: SignedContractPackageV1, *, storage_root: Path | None = None) -> bytes:
    root = _storage_root(storage_root)
    path = _safe_ref(package.storage_ref, root)
    try:
        payload = path.read_bytes()
    except OSError as error:
        raise SignedContractPackageError("Dossier signe introuvable.", "SIGNED_PACKAGE_FILE_MISSING") from error
    if len(payload) != package.byte_length or _sha256(payload) != package.sha256:
        raise SignedContractPackageError("Hash du dossier signe invalide.", "SIGNED_PACKAGE_HASH_MISMATCH")
    return payload


def read_signed_contract_package_v1(db: Session, *, signature_request_id: str, storage_root: Path | None = None) -> tuple[SignedContractPackageV1, bytes]:
    package = db.execute(select(SignedContractPackageV1).where(SignedContractPackageV1.signature_request_id == signature_request_id)).scalar_one_or_none()
    if package is None:
        raise SignedContractPackageError("Dossier signe non disponible.", "SIGNED_PACKAGE_NOT_FOUND")
    return package, _read_signed_package(package, storage_root=storage_root)


def signed_contract_package_available_v1(db: Session, *, signature_request_id: str, storage_root: Path | None = None) -> bool:
    package = db.execute(select(SignedContractPackageV1).where(SignedContractPackageV1.signature_request_id == signature_request_id)).scalar_one_or_none()
    if package is None:
        return False
    try:
        _read_signed_package(package, storage_root=storage_root)
    except SignedContractPackageError:
        return False
    return True


def signed_contract_client_filename_v1(db: Session, *, signature_request_id: str) -> str:
    request = db.get(SignatureRequestV1, signature_request_id)
    project = db.get(Projet, request.project_id) if request else None
    reference = project.reference if project else signature_request_id
    return f"SCTD_DOSSIER_SIGNE_{_safe_filename(reference)}.pdf"


def build_signed_contract_delivery_messages_v1(db: Session, *, signature_request_id: str, storage_root: Path | None = None) -> dict[str, Any]:
    package, payload = read_signed_contract_package_v1(db, signature_request_id=signature_request_id, storage_root=storage_root)
    request = db.get(SignatureRequestV1, signature_request_id)
    if request is None or request.status != "SIGNED":
        raise SignedContractPackageError("Demande de signature non finalisee.", "SIGNED_PACKAGE_REQUEST_NOT_READY")
    client = db.get(Client, request.client_id)
    project = db.get(Projet, request.project_id)
    proofs = _proofs(db, request.id)
    signed_documents = _signed_documents(db, request.id)
    signed_by_type = {document.quote_type: document for document in signed_documents}
    reference = project.reference if project else request.project_id
    client_name = f"{client.prenom or ''} {client.nom or ''}".strip() if client else "Client"
    filename = signed_contract_client_filename_v1(db, signature_request_id=signature_request_id)
    solar = signed_by_type.get("SOLAR")
    battery = signed_by_type.get("BATTERY")
    return {
        "signedContractPackageId": package.id,
        "signatureRequestId": request.id,
        "filename": filename,
        "attachmentBytes": payload,
        "attachmentSha256": _sha256(payload),
        "client": {
            "recipientType": "CLIENT",
            "email": client.email_principal if client else "",
            "subject": "SCTD INDUSTRIES — Votre dossier signé",
            "body": "Bonjour,\n\nNous vous confirmons la bonne prise en compte de votre signature électronique.\n\nVous trouverez en pièce jointe votre dossier contractuel signé.\n\nRéférence dossier : " + reference + "\n\nVotre dossier comprend les documents contractuels que vous avez validés et signés électroniquement.\n\nNous vous remercions pour votre confiance.\n\nSCTD INDUSTRIES",
        },
        "sctd": {
            "recipientType": "SCTD",
            "email": str(settings.brevo_study_copy_email or "").strip(),
            "subject": f"DOSSIER SIGNÉ — {reference}",
            "body": "\n".join([
                "Dossier client signé électroniquement.",
                "",
                f"Référence : {reference}",
                "",
                f"Date/heure signature : {(_iso_seconds(request.completed_at) or '-').replace('T', ' ')}",
                "",
                f"Devis photovoltaïque : {'SIGNÉ' if solar else 'NON SIGNÉ'}" + (f" — {solar.amount_ttc:,.2f} € TTC".replace(",", " ").replace(".", ",") if solar else ""),
                f"Devis batterie : {'SIGNÉ' if battery else 'NON SIGNÉ'}" + (f" — {battery.amount_ttc:,.2f} € TTC".replace(",", " ").replace(".", ",") if battery else ""),
                "",
                f"SignedContractPackageV1 ID : {package.id}",
                "",
                "Pièce jointe : même final.pdf.",
            ]),
        },
    }


def send_signed_contract_package_pdf_v1(
    db: Session,
    *,
    signature_request_id: str,
    send: Callable[[str, str, str, str, bytes, str], dict[str, Any]],
    internal_email: str | None = None,
    storage_root: Path | None = None,
) -> list[SignedPackageDeliveryV1]:
    messages = build_signed_contract_delivery_messages_v1(db, signature_request_id=signature_request_id, storage_root=storage_root)
    request = db.get(SignatureRequestV1, signature_request_id)
    package = db.get(SignedContractPackageV1, messages["signedContractPackageId"])
    if request is None or package is None:
        raise SignedContractPackageError("Dossier signé non livrable.", "SIGNED_PACKAGE_NOT_FOUND")
    recipients = [messages["client"], {**messages["sctd"], "email": str(internal_email or messages["sctd"].get("email") or "").strip()}]
    missing = [recipient["recipientType"] for recipient in recipients if not str(recipient.get("email") or "").strip()]
    if missing:
        raise SignedContractPackageError("Adresse e-mail de livraison absente.", f"{missing[0]}_EMAIL_MISSING")
    rows: list[SignedPackageDeliveryV1] = []
    for recipient in recipients:
        recipient_type = recipient["recipientType"]
        email = str(recipient.get("email") or "").strip()
        delivery = db.execute(select(SignedPackageDeliveryV1).where(SignedPackageDeliveryV1.signature_request_id == request.id).where(SignedPackageDeliveryV1.recipient_type == recipient_type)).scalar_one_or_none()
        if delivery and delivery.status == "SENT":
            rows.append(delivery)
            continue
        if delivery is None:
            delivery = SignedPackageDeliveryV1(signature_request_id=request.id, package_id=package.contract_document_package_id, client_id=request.client_id, project_id=request.project_id, recipient_type=recipient_type, recipient_email=email, status="PENDING")
            db.add(delivery)
            db.flush()
        try:
            delivery.status = "SENDING"
            db.commit()
            result = send(recipient_type, email, recipient["subject"], recipient["body"], messages["attachmentBytes"], messages["filename"])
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


def _pdf_text_escape(value: Any) -> str:
    return str(value if value is not None else "").replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _text_page(title: str, lines: list[str]) -> Any:
    writer = PdfWriter()
    page = writer.add_blank_page(width=595, height=842)
    font = DictionaryObject({
        NameObject("/Type"): NameObject("/Font"),
        NameObject("/Subtype"): NameObject("/Type1"),
        NameObject("/BaseFont"): NameObject("/Helvetica"),
    })
    page[NameObject("/Resources")] = DictionaryObject({NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})})
    commands = ["BT", "/F1 18 Tf", "72 770 Td", f"({_pdf_text_escape(title)}) Tj", "/F1 11 Tf", "0 -30 Td"]
    for line in lines:
        commands.append(f"({_pdf_text_escape(line)}) Tj")
        commands.append("0 -17 Td")
    commands.append("ET")
    stream = DecodedStreamObject()
    stream.set_data("\n".join(commands).encode("latin-1", "replace"))
    page[NameObject("/Contents")] = stream
    return page


def _append_pdf(writer: PdfWriter, payload: bytes) -> None:
    reader = PdfReader(io.BytesIO(payload))
    for page in reader.pages:
        writer.add_page(page)


def _package_documents(db: Session, package_id: str) -> dict[str, ContractDocumentV1]:
    rows = db.execute(select(ContractDocumentV1).where(ContractDocumentV1.package_id == package_id)).scalars().all()
    return {row.document_type: row for row in rows}


def _signed_documents(db: Session, request_id: str) -> list[SignatureDocumentV1]:
    rows = db.execute(select(SignatureDocumentV1).where(SignatureDocumentV1.signature_request_id == request_id).where(SignatureDocumentV1.is_signable == True)).scalars().all()  # noqa: E712
    order = {"SOLAR": 0, "BATTERY": 1}
    return sorted([row for row in rows if row.status == "SIGNED"], key=lambda row: order.get(row.quote_type, 99))


def _proofs(db: Session, request_id: str) -> dict[str, SignatureProofV1]:
    rows = db.execute(select(SignatureProofV1).where(SignatureProofV1.signature_request_id == request_id)).scalars().all()
    return {row.quote_type: row for row in rows}


def _proof_payload(request: SignatureRequestV1, package: ContractDocumentPackageV1, signed_documents: list[SignatureDocumentV1], proofs: dict[str, SignatureProofV1]) -> dict[str, Any]:
    documents = []
    for document in signed_documents:
        proof = proofs.get(document.quote_type)
        documents.append({
            "documentId": document.id,
            "documentType": document.quote_type,
            "quoteId": document.quote_id,
            "quoteVersion": document.quote_version,
            "amountTtc": document.amount_ttc,
            "originalHash": document.pdf_hash,
            "signedArtifactHash": document.signed_pdf_hash,
            "signedAt": _iso_seconds(document.signed_at),
            "proofId": proof.id if proof else document.signature_proof_id,
            "proofHash": proof.proof_hash if proof else None,
        })
    payload = {
        "signatureRequestId": request.id,
        "projectId": request.project_id,
        "clientId": request.client_id,
        "packageId": package.id,
        "packageVersion": package.package_version,
        "documentsSigned": documents,
        "signedAt": _iso_seconds(request.completed_at),
        "authenticationMethod": "OTP_SMS" if request.otp_channel == "SMS" else f"OTP_{request.otp_channel or 'UNKNOWN'}",
        "maskedPhone": next((proof.signatory_phone_masked for proof in proofs.values() if proof.signatory_phone_masked), None),
        "otpStatus": "VERIFIED" if request.otp_used_at else "NOT_VERIFIED",
        "consentRecorded": bool(request.consent_version),
        "consentTextHash": _sha256(CONSENT_TEXT_V1),
    }
    payload["integrityHash"] = _sha256(json.dumps(payload, ensure_ascii=False, sort_keys=True))
    return payload


def create_signed_contract_package_v1(db: Session, *, signature_request_id: str, storage_root: Path | None = None) -> SignedContractPackageV1:
    existing = db.execute(select(SignedContractPackageV1).where(SignedContractPackageV1.signature_request_id == signature_request_id)).scalar_one_or_none()
    if existing:
        _read_signed_package(existing, storage_root=storage_root)
        return existing
    request = db.get(SignatureRequestV1, signature_request_id)
    if request is None or request.status not in {"SIGNED", "PARTIALLY_SIGNED"} or not request.contract_document_package_id:
        raise SignedContractPackageError("Demande signee non eligible.", "SIGNED_PACKAGE_REQUEST_NOT_READY")
    package = db.get(ContractDocumentPackageV1, request.contract_document_package_id)
    if package is None or package.status != "READY" or package.project_id != request.project_id or package.client_id != request.client_id:
        raise SignedContractPackageError("Package contractuel incoherent.", "SIGNED_PACKAGE_BINDING_MISMATCH")
    project = db.get(Projet, request.project_id)
    source_documents = _package_documents(db, package.id)
    required_contract_types = ["TERMS_AND_CONDITIONS", "WITHDRAWAL_FORM", "LAYOUT_PAGE"]
    if not all(document_type in source_documents for document_type in required_contract_types):
        raise SignedContractPackageError("Documents contractuels requis absents.", "SIGNED_PACKAGE_CONTRACT_DOC_MISSING")
    signed_documents = _signed_documents(db, request.id)
    if not signed_documents:
        raise SignedContractPackageError("Aucun devis signe disponible.", "SIGNED_PACKAGE_NO_SIGNED_QUOTE")
    proofs = _proofs(db, request.id)
    writer = PdfWriter()
    manifest: list[dict[str, Any]] = []
    project_reference = project.reference if project else request.project_id
    for document in signed_documents:
        contract_type = "SOLAR_QUOTE" if document.quote_type == "SOLAR" else "BATTERY_QUOTE"
        source = source_documents.get(contract_type)
        if source is None:
            raise SignedContractPackageError("Document source du devis absent.", "SIGNED_PACKAGE_SOURCE_QUOTE_MISSING")
        source_payload = read_contract_document_v1(db, source.id, storage_root=storage_root)
        if _sha256(source_payload) != document.pdf_hash or _sha256(document.pdf_bytes) != document.pdf_hash:
            raise SignedContractPackageError("Hash original du devis invalide.", "SIGNED_PACKAGE_ORIGINAL_HASH_MISMATCH")
        if not document.signed_pdf_bytes or _sha256(document.signed_pdf_bytes) != document.signed_pdf_hash:
            raise SignedContractPackageError("Hash du devis signe invalide.", "SIGNED_PACKAGE_SIGNED_HASH_MISMATCH")
        proof = proofs.get(document.quote_type)
        _append_pdf(writer, document.signed_pdf_bytes)
        writer.add_page(_text_page("SIGNE ELECTRONIQUEMENT", [
            f"Date et heure : {_iso_seconds(document.signed_at) or _iso_seconds(request.completed_at) or '-'}",
            f"Reference dossier : {project_reference}",
            "Signature electronique verifiee par code SMS.",
            f"Identifiant de preuve : {proof.id if proof else document.signature_proof_id or '-'}",
            "Code OTP : non enregistre et non affiche.",
        ]))
        manifest.append({"type": document.quote_type, "originalHash": document.pdf_hash, "signedArtifactHash": document.signed_pdf_hash, "proofId": proof.id if proof else document.signature_proof_id})
    for document_type in required_contract_types:
        source = source_documents[document_type]
        payload = read_contract_document_v1(db, source.id, storage_root=storage_root)
        if _sha256(payload) != source.sha256:
            raise SignedContractPackageError("Hash contractuel invalide.", "SIGNED_PACKAGE_CONTRACT_HASH_MISMATCH")
        _append_pdf(writer, payload)
        manifest.append({"type": document_type, "hash": source.sha256})
    proof_payload = _proof_payload(request, package, signed_documents, proofs)
    proof_json = json.dumps(proof_payload, ensure_ascii=False, sort_keys=True, indent=2)
    writer.add_page(_text_page("PREUVE DE SIGNATURE ELECTRONIQUE", [
        f"signatureRequestId : {request.id}",
        f"projectId : {request.project_id}",
        f"clientId : {request.client_id}",
        f"packageId : {package.id}",
        f"packageVersion : {package.package_version}",
        f"date/heure serveur : {proof_payload.get('signedAt') or '-'}",
        f"methode authentification : {proof_payload.get('authenticationMethod')}",
        f"telephone masque : {proof_payload.get('maskedPhone') or '-'}",
        f"statut OTP : {proof_payload.get('otpStatus')}",
        f"consentement enregistre : {'OUI' if proof_payload.get('consentRecorded') else 'NON'}",
        f"preuve integrite : {proof_payload.get('integrityHash')}",
    ]))
    output = io.BytesIO()
    writer.write(output)
    pdf_bytes = output.getvalue()
    pdf_hash = _sha256(pdf_bytes)
    proof_hash = _sha256(proof_json)
    package_hash = _sha256(json.dumps({"pdfHash": pdf_hash, "proofHash": proof_hash, "documents": manifest}, sort_keys=True))
    root = _storage_root(storage_root)
    generation = str(request.pdf_generation_id or package.pdf_generation_id or "signature")
    storage_ref = f"{request.project_id}/v{package.package_version}/{generation}/signed/final.pdf"
    path = _safe_ref(storage_ref, root)
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        with path.open("xb") as handle:
            handle.write(pdf_bytes)
    except FileExistsError as error:
        raise SignedContractPackageError("Dossier signe deja present mais non reference.", "SIGNED_PACKAGE_IMMUTABLE") from error
    stored = path.read_bytes()
    if stored != pdf_bytes or _sha256(stored) != pdf_hash:
        path.unlink(missing_ok=True)
        raise SignedContractPackageError("Ecriture du dossier signe invalide.", "SIGNED_PACKAGE_WRITE_INTEGRITY_ERROR")
    row = SignedContractPackageV1(
        signature_request_id=request.id,
        contract_document_package_id=package.id,
        project_id=request.project_id,
        client_id=request.client_id,
        package_version=package.package_version,
        storage_ref=storage_ref,
        sha256=pdf_hash,
        byte_length=len(pdf_bytes),
        package_hash=package_hash,
        proof_json=proof_json,
        proof_json_sha256=proof_hash,
        documents_manifest_json=json.dumps(manifest, ensure_ascii=False, sort_keys=True),
        created_at=_now(),
    )
    db.add(row)
    db.commit()
    return row
