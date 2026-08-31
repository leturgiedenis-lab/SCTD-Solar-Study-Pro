"""Phase-one immutable storage for generated contractual PDF documents."""
from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from backend.config import settings
from backend.models import Client, ContractDocumentPackageV1, ContractDocumentV1, Projet

ALLOWED_DOCUMENT_TYPES = {"SOLAR_QUOTE", "BATTERY_QUOTE", "TERMS_AND_CONDITIONS", "WITHDRAWAL_FORM", "LAYOUT_PAGE"}
REQUIRED_DOCUMENT_TYPES = {"SOLAR_QUOTE", "TERMS_AND_CONDITIONS", "WITHDRAWAL_FORM", "LAYOUT_PAGE"}
_SAFE_ID = re.compile(r"^[A-Za-z0-9_-]{1,80}$")


class ContractDocumentStorageError(ValueError):
    def __init__(self, message: str, code: str) -> None:
        super().__init__(message)
        self.code = code


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def _storage_root(storage_root: Path | None = None) -> Path:
    return (storage_root or Path(settings.contract_documents_dir)).resolve()


def _safe_segment(value: str, label: str) -> str:
    text = str(value or "").strip()
    if not _SAFE_ID.fullmatch(text):
        raise ContractDocumentStorageError(f"{label} invalide.", "CONTRACT_DOCUMENT_PATH_INVALID")
    return text


def _resolve_storage_ref(storage_ref: str, storage_root: Path | None = None) -> Path:
    root = _storage_root(storage_root)
    ref = str(storage_ref or "").replace("\\", "/")
    if not ref or ref.startswith("/") or ".." in Path(ref).parts:
        raise ContractDocumentStorageError("Référence de stockage invalide.", "CONTRACT_DOCUMENT_PATH_INVALID")
    candidate = (root / ref).resolve()
    if candidate.parent != root and root not in candidate.parents:
        raise ContractDocumentStorageError("Référence hors stockage contractuel.", "CONTRACT_DOCUMENT_PATH_INVALID")
    return candidate


def create_contract_document_package_v1(
    db: Session,
    *,
    project_id: str,
    client_id: str,
    pdf_generation_id: str,
    source_context_hash: str | None = None,
    renderer_version: str | None = None,
) -> ContractDocumentPackageV1:
    project = db.get(Projet, project_id)
    client = db.get(Client, client_id)
    if project is None or client is None or project.client_id != client.id:
        raise ContractDocumentStorageError("Projet ou client incohérent.", "CONTRACT_DOCUMENT_CLIENT_MISMATCH")
    _safe_segment(project_id, "projectId")
    _safe_segment(pdf_generation_id, "pdfGenerationId")
    current = db.execute(select(func.max(ContractDocumentPackageV1.package_version)).where(ContractDocumentPackageV1.project_id == project_id)).scalar_one()
    package = ContractDocumentPackageV1(
        project_id=project_id,
        client_id=client_id,
        package_version=int(current or 0) + 1,
        pdf_generation_id=pdf_generation_id,
        source_context_hash=source_context_hash,
        renderer_version=renderer_version,
        status="BUILDING",
    )
    db.add(package)
    db.flush()
    return package


def store_contract_document_v1(
    db: Session,
    *,
    package_id: str,
    project_id: str,
    client_id: str,
    document_type: str,
    pdf_generation_id: str,
    pdf_bytes: bytes,
    metadata: dict[str, Any] | None = None,
    storage_root: Path | None = None,
) -> ContractDocumentV1:
    package = db.get(ContractDocumentPackageV1, package_id)
    if package is None or package.status != "BUILDING":
        raise ContractDocumentStorageError("Package non inscriptible.", "CONTRACT_DOCUMENT_PACKAGE_IMMUTABLE")
    if package.project_id != project_id:
        raise ContractDocumentStorageError("Projet du document incohérent.", "CONTRACT_DOCUMENT_PROJECT_MISMATCH")
    if package.client_id != client_id:
        raise ContractDocumentStorageError("Client du document incohérent.", "CONTRACT_DOCUMENT_CLIENT_MISMATCH")
    if package.pdf_generation_id != pdf_generation_id:
        raise ContractDocumentStorageError("Génération PDF incohérente.", "CONTRACT_DOCUMENT_GENERATION_MISMATCH")
    if document_type not in ALLOWED_DOCUMENT_TYPES or not isinstance(pdf_bytes, bytes) or not pdf_bytes.startswith(b"%PDF-"):
        raise ContractDocumentStorageError("Document PDF contractuel invalide.", "CONTRACT_DOCUMENT_INVALID")
    if db.execute(select(ContractDocumentV1).where(ContractDocumentV1.package_id == package_id).where(ContractDocumentV1.document_type == document_type)).scalar_one_or_none():
        raise ContractDocumentStorageError("Document déjà archivé dans ce package.", "CONTRACT_DOCUMENT_IMMUTABLE")

    root = _storage_root(storage_root)
    project_segment = _safe_segment(project_id, "projectId")
    generation_segment = _safe_segment(pdf_generation_id, "pdfGenerationId")
    filename = f"{document_type.lower()}.pdf"
    storage_ref = f"{project_segment}/v{package.package_version}/{generation_segment}/{filename}"
    path = _resolve_storage_ref(storage_ref, root)
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        with path.open("xb") as handle:
            handle.write(pdf_bytes)
    except FileExistsError as error:
        raise ContractDocumentStorageError("Écrasement de document contractuel interdit.", "CONTRACT_DOCUMENT_IMMUTABLE") from error
    except OSError as error:
        raise ContractDocumentStorageError("Écriture du stockage contractuel impossible.", "CONTRACT_DOCUMENT_STORAGE_FAILED") from error

    stored_bytes = path.read_bytes()
    sha256 = _sha256(stored_bytes)
    if stored_bytes != pdf_bytes:
        path.unlink(missing_ok=True)
        raise ContractDocumentStorageError("Intégrité de l'écriture invalide.", "CONTRACT_DOCUMENT_INTEGRITY_ERROR")
    document = ContractDocumentV1(
        package_id=package.id,
        document_type=document_type,
        project_id=project_id,
        client_id=client_id,
        pdf_generation_id=pdf_generation_id,
        sha256=sha256,
        byte_length=len(stored_bytes),
        storage_ref=storage_ref,
        generated_at=_utc_now(),
        metadata_json=json.dumps(metadata or {}, ensure_ascii=False, sort_keys=True),
    )
    db.add(document)
    db.flush()
    return document


def read_contract_document_v1(db: Session, document_id: str, *, storage_root: Path | None = None) -> bytes:
    document = db.get(ContractDocumentV1, document_id)
    if document is None:
        raise ContractDocumentStorageError("Document contractuel introuvable.", "CONTRACT_DOCUMENT_NOT_FOUND")
    path = _resolve_storage_ref(document.storage_ref, storage_root)
    try:
        payload = path.read_bytes()
    except OSError as error:
        raise ContractDocumentStorageError("Document contractuel absent du stockage.", "CONTRACT_DOCUMENT_STORAGE_FAILED") from error
    if len(payload) != document.byte_length or _sha256(payload) != document.sha256:
        raise ContractDocumentStorageError("Intégrité du document contractuel invalide.", "CONTRACT_DOCUMENT_INTEGRITY_ERROR")
    return payload


def create_ready_contract_document_package_v1(
    db: Session,
    *,
    project_id: str,
    client_id: str,
    pdf_generation_id: str,
    artifacts: list[dict[str, Any]],
    source_context_hash: str | None = None,
    renderer_version: str | None = None,
    storage_root: Path | None = None,
) -> ContractDocumentPackageV1:
    """Atomically persist exactly the contract documents emitted by one PDF generation."""
    root = _storage_root(storage_root)
    written_paths: list[Path] = []
    try:
        package = create_contract_document_package_v1(
            db,
            project_id=project_id,
            client_id=client_id,
            pdf_generation_id=pdf_generation_id,
            source_context_hash=source_context_hash,
            renderer_version=renderer_version,
        )
        types = [str(item.get("documentType") or "") for item in artifacts]
        expected_types = REQUIRED_DOCUMENT_TYPES | ({"BATTERY_QUOTE"} if "BATTERY_QUOTE" in types else set())
        if len(artifacts) != len(expected_types) or set(types) != expected_types or len(set(types)) != len(types):
            raise ContractDocumentStorageError("Package contractuel incomplet.", "CONTRACT_PACKAGE_INCOMPLETE")
        for artifact in artifacts:
            if str(artifact.get("projectId") or project_id) != project_id:
                raise ContractDocumentStorageError("Projet artefact incohérent.", "CONTRACT_DOCUMENT_PROJECT_MISMATCH")
            if str(artifact.get("clientId") or client_id) != client_id:
                raise ContractDocumentStorageError("Client artefact incohérent.", "CONTRACT_DOCUMENT_CLIENT_MISMATCH")
            if str(artifact.get("pdfGenerationId") or pdf_generation_id) != pdf_generation_id:
                raise ContractDocumentStorageError("Génération artefact incohérente.", "CONTRACT_DOCUMENT_GENERATION_MISMATCH")
            document_type = str(artifact.get("documentType") or "")
            metadata = artifact.get("metadata") if isinstance(artifact.get("metadata"), dict) else {}
            if document_type in {"SOLAR_QUOTE", "BATTERY_QUOTE"}:
                amount_ttc = metadata.get("amountTtc")
                if not str(metadata.get("quoteId") or "").strip() or not isinstance(amount_ttc, (int, float)) or isinstance(amount_ttc, bool) or amount_ttc <= 0:
                    raise ContractDocumentStorageError("Montant TTC du devis absent ou invalide.", "SIGNATURE_QUOTE_AMOUNT_MISSING")
            document = store_contract_document_v1(
                db,
                package_id=package.id,
                project_id=project_id,
                client_id=client_id,
                document_type=document_type,
                pdf_generation_id=pdf_generation_id,
                pdf_bytes=artifact.get("pdfBytes") or b"",
                metadata=metadata,
                storage_root=root,
            )
            written_paths.append(_resolve_storage_ref(document.storage_ref, root))
        package.status = "READY"
        db.commit()
        return package
    except Exception:
        db.rollback()
        for path in written_paths:
            path.unlink(missing_ok=True)
        raise