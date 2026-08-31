"""CONTRACT_DOCUMENT_STORAGE_V1: isolated immutable storage foundation tests."""
from __future__ import annotations

import hashlib
import io

import pytest
from pypdf import PdfWriter
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from backend.contract_document_storage_v1 import (
    ContractDocumentStorageError,
    _resolve_storage_ref,
    create_ready_contract_document_package_v1,
    create_contract_document_package_v1,
    read_contract_document_v1,
    store_contract_document_v1,
)
from backend.database import Base
from backend.models import Client, ContractDocumentPackageV1, ContractDocumentV1, Etude, Projet
from backend.signature_service_v1 import SignatureError, create_signature_request_from_package_v1


def _pdf() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    payload = io.BytesIO()
    writer.write(payload)
    return payload.getvalue()


def _db() -> Session:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    return Session(engine)


def _project(db: Session, name: str) -> tuple[Client, Projet]:
    client = Client(reference=f"CLIENT-{name}", type_client="PARTICULIER", nom=f"Nom{name}")
    study = Etude(reference=f"ETUDE-{name}", client=client)
    project = Projet(reference=f"PROJECT-{name}", titre="Projet contractuel", client=client, etude=study)
    db.add(project)
    db.commit()
    return client, project


def test_store_read_and_integrity_use_real_bytes(tmp_path) -> None:
    db = _db()
    client, project = _project(db, "A")
    package = create_contract_document_package_v1(db, project_id=project.id, client_id=client.id, pdf_generation_id="generation-a")
    original = _pdf()
    document = store_contract_document_v1(db, package_id=package.id, project_id=project.id, client_id=client.id, document_type="SOLAR_QUOTE", pdf_generation_id="generation-a", pdf_bytes=original, metadata={"quoteId": "quote-a"}, storage_root=tmp_path)
    db.commit()

    assert read_contract_document_v1(db, document.id, storage_root=tmp_path) == original
    assert document.sha256 == hashlib.sha256(original).hexdigest()
    assert document.byte_length == len(original)
    assert document.storage_ref.startswith(f"{project.id}/v1/generation-a/")


def test_storage_detects_corruption_and_refuses_overwrite(tmp_path) -> None:
    db = _db()
    client, project = _project(db, "B")
    package = create_contract_document_package_v1(db, project_id=project.id, client_id=client.id, pdf_generation_id="generation-b")
    document = store_contract_document_v1(db, package_id=package.id, project_id=project.id, client_id=client.id, document_type="TERMS_AND_CONDITIONS", pdf_generation_id="generation-b", pdf_bytes=_pdf(), storage_root=tmp_path)
    db.commit()
    path = _resolve_storage_ref(document.storage_ref, tmp_path)
    path.write_bytes(b"corrupted")
    with pytest.raises(ContractDocumentStorageError) as integrity_error:
        read_contract_document_v1(db, document.id, storage_root=tmp_path)
    assert integrity_error.value.code == "CONTRACT_DOCUMENT_INTEGRITY_ERROR"
    with pytest.raises(ContractDocumentStorageError) as overwrite_error:
        store_contract_document_v1(db, package_id=package.id, project_id=project.id, client_id=client.id, document_type="TERMS_AND_CONDITIONS", pdf_generation_id="generation-b", pdf_bytes=_pdf(), storage_root=tmp_path)
    assert overwrite_error.value.code == "CONTRACT_DOCUMENT_IMMUTABLE"


def test_path_traversal_and_cross_project_writes_are_rejected(tmp_path) -> None:
    db = _db()
    client_a, project_a = _project(db, "C")
    client_b, project_b = _project(db, "D")
    package = create_contract_document_package_v1(db, project_id=project_a.id, client_id=client_a.id, pdf_generation_id="generation-c")
    with pytest.raises(ContractDocumentStorageError) as traversal_error:
        _resolve_storage_ref("../../test.pdf", tmp_path)
    assert traversal_error.value.code == "CONTRACT_DOCUMENT_PATH_INVALID"
    with pytest.raises(ContractDocumentStorageError) as mismatch_error:
        store_contract_document_v1(db, package_id=package.id, project_id=project_b.id, client_id=client_b.id, document_type="LAYOUT_PAGE", pdf_generation_id="generation-c", pdf_bytes=_pdf(), storage_root=tmp_path)
    assert mismatch_error.value.code == "CONTRACT_DOCUMENT_PROJECT_MISMATCH"


def test_package_versions_are_scoped_per_project_and_storage_is_isolated(tmp_path) -> None:
    db = _db()
    client_a, project_a = _project(db, "E")
    client_b, project_b = _project(db, "F")
    package_a1 = create_contract_document_package_v1(db, project_id=project_a.id, client_id=client_a.id, pdf_generation_id="generation-a1")
    document_a = store_contract_document_v1(db, package_id=package_a1.id, project_id=project_a.id, client_id=client_a.id, document_type="SOLAR_QUOTE", pdf_generation_id="generation-a1", pdf_bytes=_pdf(), storage_root=tmp_path)
    package_b1 = create_contract_document_package_v1(db, project_id=project_b.id, client_id=client_b.id, pdf_generation_id="generation-b1")
    document_b = store_contract_document_v1(db, package_id=package_b1.id, project_id=project_b.id, client_id=client_b.id, document_type="SOLAR_QUOTE", pdf_generation_id="generation-b1", pdf_bytes=_pdf(), storage_root=tmp_path)
    package_a2 = create_contract_document_package_v1(db, project_id=project_a.id, client_id=client_a.id, pdf_generation_id="generation-a2")
    db.commit()

    assert (package_a1.package_version, package_a2.package_version, package_b1.package_version) == (1, 2, 1)
    assert document_a.storage_ref != document_b.storage_ref
    assert project_a.id in document_a.storage_ref and project_b.id in document_b.storage_ref
    assert db.query(ContractDocumentPackageV1).count() == 3
    assert db.query(ContractDocumentV1).count() == 2


def test_ready_package_is_atomic_and_is_the_only_signature_source(tmp_path) -> None:
    db = _db()
    client, project = _project(db, "G")
    pdf = _pdf()
    base = {"projectId": project.id, "clientId": client.id, "pdfGenerationId": "generation-ready", "pdfBytes": pdf}
    incomplete = [dict(base, documentType="SOLAR_QUOTE")]
    with pytest.raises(ContractDocumentStorageError) as incomplete_error:
        create_ready_contract_document_package_v1(db, project_id=project.id, client_id=client.id, pdf_generation_id="generation-ready", artifacts=incomplete, storage_root=tmp_path)
    assert incomplete_error.value.code == "CONTRACT_PACKAGE_INCOMPLETE"
    assert db.query(ContractDocumentPackageV1).count() == 0
    artifacts = [
        dict(base, documentType="SOLAR_QUOTE", metadata={"quoteId": "solar", "quoteVersion": 2, "amountTtc": 12000}),
        dict(base, documentType="TERMS_AND_CONDITIONS"),
        dict(base, documentType="WITHDRAWAL_FORM"),
        dict(base, documentType="LAYOUT_PAGE", metadata={"panelCount": 18}),
    ]
    package = create_ready_contract_document_package_v1(db, project_id=project.id, client_id=client.id, pdf_generation_id="generation-ready", artifacts=artifacts, storage_root=tmp_path)
    request, _token = create_signature_request_from_package_v1(db, package_id=package.id, project_id=project.id, client_id=client.id, storage_root=tmp_path)
    assert package.status == "READY"
    assert request.contract_document_package_id == package.id
    assert request.contract_document_package_version == package.package_version
    assert request.pdf_generation_id == "generation-ready"
    assert db.query(ContractDocumentV1).filter_by(package_id=package.id).count() == 4
    package.status = "BUILDING"
    db.commit()
    with pytest.raises(SignatureError) as not_ready_error:
        create_signature_request_from_package_v1(db, package_id=package.id, project_id=project.id, client_id=client.id, storage_root=tmp_path)
    assert not_ready_error.value.code == "SIGNATURE_REQUEST_PACKAGE_NOT_READY"


def test_package_quote_amount_metadata_stays_independent_in_signature_request(tmp_path) -> None:
    db = _db()
    client, project = _project(db, "H")
    pdf = _pdf()
    base = {"projectId": project.id, "clientId": client.id, "pdfGenerationId": "generation-amounts", "pdfBytes": pdf}
    artifacts = [
        dict(base, documentType="SOLAR_QUOTE", metadata={"quoteId": "solar-h", "quoteVersion": 2, "amountTtc": 8737.68}),
        dict(base, documentType="BATTERY_QUOTE", metadata={"quoteId": "battery-h", "quoteVersion": 1, "amountTtc": 3021.60}),
        dict(base, documentType="TERMS_AND_CONDITIONS"),
        dict(base, documentType="WITHDRAWAL_FORM"),
        dict(base, documentType="LAYOUT_PAGE"),
    ]
    package = create_ready_contract_document_package_v1(db, project_id=project.id, client_id=client.id, pdf_generation_id="generation-amounts", artifacts=artifacts, storage_root=tmp_path)
    request, token = create_signature_request_from_package_v1(db, package_id=package.id, project_id=project.id, client_id=client.id, storage_root=tmp_path)
    from backend.signature_service_v1 import open_signature_request_v1

    signature_documents = open_signature_request_v1(db, token)["documents"]
    amounts = {document["documentType"]: document["amountTtc"] for document in signature_documents if document["isSignable"]}
    assert amounts == {"SOLAR": 8737.68, "BATTERY": 3021.60}
    assert request.contract_document_package_id == package.id


@pytest.mark.parametrize("amount_ttc", [None, 0])
def test_package_rejects_missing_or_zero_quote_amount(tmp_path, amount_ttc) -> None:
    db = _db()
    client, project = _project(db, f"I-{amount_ttc}")
    base = {"projectId": project.id, "clientId": client.id, "pdfGenerationId": "generation-amount-required", "pdfBytes": _pdf()}
    artifacts = [
        dict(base, documentType="SOLAR_QUOTE", metadata={"quoteId": "solar-i", "quoteVersion": 1, "amountTtc": amount_ttc}),
        dict(base, documentType="TERMS_AND_CONDITIONS"),
        dict(base, documentType="WITHDRAWAL_FORM"),
        dict(base, documentType="LAYOUT_PAGE"),
    ]
    with pytest.raises(ContractDocumentStorageError) as error:
        create_ready_contract_document_package_v1(db, project_id=project.id, client_id=client.id, pdf_generation_id="generation-amount-required", artifacts=artifacts, storage_root=tmp_path)
    assert error.value.code == "SIGNATURE_QUOTE_AMOUNT_MISSING"
    assert db.query(ContractDocumentPackageV1).count() == 0