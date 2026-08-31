from __future__ import annotations

import io
import json
import zipfile
from datetime import timezone
from hashlib import sha256

import pytest
from pypdf import PdfReader, PdfWriter
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from backend.contract_document_storage_v1 import create_contract_document_package_v1, store_contract_document_v1
from backend.database import Base
from backend.models import Client, Etude, Projet, SignatureDocumentV1, SignatureProofV1, SignatureRequestV1
from backend.signed_contract_package_v1 import SignedContractPackageError, build_signed_contract_delivery_messages_v1, create_signed_contract_package_v1, read_signed_contract_package_v1, send_signed_contract_package_pdf_v1, signed_contract_client_filename_v1
from backend.signed_package_delivery_v1 import send_signed_contract_package_v1


def _pdf() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    target = io.BytesIO()
    writer.write(target)
    return target.getvalue()


def _db() -> Session:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    return Session(engine)


def _package(db: Session, root, *, battery: bool) -> tuple[SignatureRequestV1, dict]:
    client = Client(reference="CLIENT-DELIVERY", type_client="PARTICULIER", nom="Dupont", prenom="Jeanne", email_principal="jeanne@example.test")
    project = Projet(reference="PROJECT-DELIVERY", titre="Projet", client=client, etude=Etude(reference="ETUDE-DELIVERY", client=client))
    db.add(project)
    db.commit()
    package = create_contract_document_package_v1(db, project_id=project.id, client_id=client.id, pdf_generation_id="delivery-generation")
    types = ["SOLAR_QUOTE", "TERMS_AND_CONDITIONS", "WITHDRAWAL_FORM", "LAYOUT_PAGE"]
    if battery:
        types.insert(1, "BATTERY_QUOTE")
    stored = {}
    for document_type in types:
        payload = _pdf() + document_type.encode("ascii")
        stored[document_type] = store_contract_document_v1(db, package_id=package.id, project_id=project.id, client_id=client.id, document_type=document_type, pdf_generation_id="delivery-generation", pdf_bytes=payload, storage_root=root)
    package.status = "READY"
    request = SignatureRequestV1(project_id=project.id, client_id=client.id, contract_document_package_id=package.id, token_hash="a" * 64, status="SIGNED", expires_at=project.date_creation)
    request.completed_at = project.date_creation.replace(tzinfo=timezone.utc)
    request.otp_used_at = request.completed_at
    request.otp_channel = "SMS"
    request.consent_version = "SIGNATURE_CONSENT_V1"
    db.add(request)
    db.flush()
    for quote_type, document_type in (("SOLAR", "SOLAR_QUOTE"), ("BATTERY", "BATTERY_QUOTE")):
        if document_type not in stored:
            continue
        original = (root / stored[document_type].storage_ref).read_bytes()
        signed = original + b"%SIGNED"
        proof = SignatureProofV1(signature_request_id=request.id, project_id=project.id, client_id=client.id, quote_id=quote_type, quote_type=quote_type, quote_version=1, document_hash=stored[document_type].sha256, amount_ttc=100, signatory_name="Jeanne Dupont", signatory_email="jeanne@example.test", signatory_phone_masked="06 ** ** ** 78", otp_channel="SMS", consent_version="SIGNATURE_CONSENT_V1", consent_text_hash="b" * 64, accepted_document_hashes_json="[]", signed_at=request.completed_at, proof_hash="c" * 64)
        db.add(proof)
        db.flush()
        db.add(SignatureDocumentV1(signature_request_id=request.id, quote_id=quote_type, quote_type=quote_type, quote_version=1, pdf_hash=stored[document_type].sha256, pdf_bytes=original, amount_ttc=100, required=True, is_signable=True, status="SIGNED", signed_at=request.completed_at, signature_proof_id=proof.id, signed_pdf_hash=__import__("hashlib").sha256(signed).hexdigest(), signed_pdf_bytes=signed))
    db.commit()
    return request, stored


def test_delivery_uses_only_package_storage_and_is_idempotent(tmp_path) -> None:
    db = _db()
    request, _ = _package(db, tmp_path, battery=True)
    captured = []
    def sender(*args):
        captured.append(args)
        return {"messageId": f"local-{len(captured)}"}
    rows = send_signed_contract_package_v1(db, signature_request_id=request.id, send=sender, internal_email="signed@sctd.test", storage_root=tmp_path)
    assert len(rows) == 2 and len(captured) == 2
    names = zipfile.ZipFile(io.BytesIO(captured[0][4])).namelist()
    assert set(names) == {"devis-solar-signe.pdf", "devis-battery-signe.pdf", "terms_and_conditions.pdf", "withdrawal_form.pdf", "layout_page.pdf", "preuve-signature.json"}
    again = send_signed_contract_package_v1(db, signature_request_id=request.id, send=sender, internal_email="signed@sctd.test", storage_root=tmp_path)
    assert len(again) == 2 and len(captured) == 2


def test_partial_delivery_excludes_unsigned_battery_and_provider_failure_is_recorded(tmp_path) -> None:
    db = _db()
    request, _ = _package(db, tmp_path, battery=True)
    request.status = "PARTIALLY_SIGNED"
    db.query(SignatureDocumentV1).filter_by(signature_request_id=request.id, quote_type="BATTERY").delete()
    db.commit()
    captured = []
    def sender(*args):
        captured.append(args)
        if args[0] == "SCTD":
            raise RuntimeError("provider unavailable")
        return {"messageId": "local-client"}
    rows = send_signed_contract_package_v1(db, signature_request_id=request.id, send=sender, internal_email="signed@sctd.test", storage_root=tmp_path)
    assert {row.status for row in rows} == {"SENT", "FAILED"}
    names = zipfile.ZipFile(io.BytesIO(captured[0][4])).namelist()
    assert "devis-solar-signe.pdf" in names and "devis-battery-signe.pdf" not in names
    assert request.status == "PARTIALLY_SIGNED"


def test_no_battery_package_has_no_battery_attachment(tmp_path) -> None:
    db = _db()
    request, _ = _package(db, tmp_path, battery=False)
    captured = []
    rows = send_signed_contract_package_v1(db, signature_request_id=request.id, send=lambda *args: captured.append(args) or {"messageId": "ok"}, internal_email="signed@sctd.test", storage_root=tmp_path)
    names = zipfile.ZipFile(io.BytesIO(captured[0][4])).namelist()
    assert len(rows) == 2 and "devis-battery-signe.pdf" not in names


def test_delivery_failure_never_changes_an_already_signed_request(tmp_path) -> None:
    db = _db()
    request, _ = _package(db, tmp_path, battery=False)
    request.status = "SIGNED"
    db.commit()
    rows = send_signed_contract_package_v1(
        db,
        signature_request_id=request.id,
        send=lambda *_args: (_ for _ in ()).throw(RuntimeError("delivery offline")),
        internal_email="signed@sctd.test",
        storage_root=tmp_path,
    )
    assert all(row.status == "FAILED" for row in rows)
    assert request.status == "SIGNED"


def test_final_signed_pdf_package_uses_signed_quotes_and_contract_storage(tmp_path) -> None:
    db = _db()
    request, _ = _package(db, tmp_path, battery=True)
    row = create_signed_contract_package_v1(db, signature_request_id=request.id, storage_root=tmp_path)
    again = create_signed_contract_package_v1(db, signature_request_id=request.id, storage_root=tmp_path)
    assert again.id == row.id
    stored, payload = read_signed_contract_package_v1(db, signature_request_id=request.id, storage_root=tmp_path)
    text = "\n".join(page.extract_text() or "" for page in PdfReader(io.BytesIO(payload)).pages)
    manifest = json.loads(stored.documents_manifest_json)
    proof = json.loads(stored.proof_json)
    assert "SIGNE ELECTRONIQUEMENT" in text
    assert "PREUVE DE SIGNATURE ELECTRONIQUE" in text
    assert "Code OTP" in text and "123456" not in text
    assert {item["type"] for item in manifest} == {"SOLAR", "BATTERY", "TERMS_AND_CONDITIONS", "WITHDRAWAL_FORM", "LAYOUT_PAGE"}
    assert proof["otpStatus"] == "VERIFIED"
    assert stored.sha256 == __import__("hashlib").sha256(payload).hexdigest()


def test_final_signed_pdf_package_excludes_unsigned_battery(tmp_path) -> None:
    db = _db()
    request, _ = _package(db, tmp_path, battery=True)
    battery = db.query(SignatureDocumentV1).filter_by(signature_request_id=request.id, quote_type="BATTERY").one()
    battery.status = "PENDING"
    battery.signed_pdf_bytes = None
    battery.signed_pdf_hash = None
    request.status = "PARTIALLY_SIGNED"
    db.commit()
    row = create_signed_contract_package_v1(db, signature_request_id=request.id, storage_root=tmp_path)
    manifest = json.loads(row.documents_manifest_json)
    assert "SOLAR" in {item["type"] for item in manifest}
    assert "BATTERY" not in {item["type"] for item in manifest}


def test_public_signed_package_download_is_bound_to_signed_token(tmp_path, monkeypatch) -> None:
    import backend.signed_contract_package_v1 as signed_package_service
    import backend.signature_routes_v1 as routes

    db = _db()
    request, _ = _package(db, tmp_path, battery=True)
    token = "download-token"
    request.token_hash = sha256(token.encode("utf-8")).hexdigest()
    db.commit()
    row = create_signed_contract_package_v1(db, signature_request_id=request.id, storage_root=tmp_path)
    monkeypatch.setattr(signed_package_service.settings, "contract_documents_dir", str(tmp_path))
    payload = routes.public_request(token, db=db)
    response = routes.public_signed_package(token, db=db)
    assert payload["signedPackageAvailable"] is True
    assert payload["signedPackageUrl"].endswith("/signed-package")
    assert response.media_type == "application/pdf"
    assert response.body.startswith(b"%PDF-")
    assert sha256(response.body).hexdigest() == row.sha256
    assert 'filename="SCTD_DOSSIER_SIGNE_PROJECT-DELIVERY.pdf"' in response.headers["Content-Disposition"]


def test_final_signed_package_delivery_preparation_uses_same_pdf_and_is_idempotent(tmp_path) -> None:
    db = _db()
    request, _ = _package(db, tmp_path, battery=True)
    package = create_signed_contract_package_v1(db, signature_request_id=request.id, storage_root=tmp_path)
    messages = build_signed_contract_delivery_messages_v1(db, signature_request_id=request.id, storage_root=tmp_path)
    captured = []

    def sender(*args):
        captured.append(args)
        return {"messageId": f"msg-{len(captured)}"}

    rows = send_signed_contract_package_pdf_v1(db, signature_request_id=request.id, send=sender, internal_email="signed@sctd.test", storage_root=tmp_path)
    again = send_signed_contract_package_pdf_v1(db, signature_request_id=request.id, send=sender, internal_email="signed@sctd.test", storage_root=tmp_path)

    assert signed_contract_client_filename_v1(db, signature_request_id=request.id) == "SCTD_DOSSIER_SIGNE_PROJECT-DELIVERY.pdf"
    assert messages["filename"] == "SCTD_DOSSIER_SIGNE_PROJECT-DELIVERY.pdf"
    assert messages["attachmentSha256"] == package.sha256
    assert len(rows) == 2 and len(again) == 2
    assert len(captured) == 2
    assert {row.status for row in rows} == {"SENT"}
    assert all(args[4] == messages["attachmentBytes"] for args in captured)
    assert all(args[5] == messages["filename"] for args in captured)


def test_final_signed_package_delivery_templates_and_missing_sctd_email_do_not_send(tmp_path, monkeypatch) -> None:
    import backend.signed_contract_package_v1 as signed_package_service

    monkeypatch.setattr(signed_package_service.settings, "brevo_study_copy_email", "")
    db = _db()
    request, _ = _package(db, tmp_path, battery=True)
    create_signed_contract_package_v1(db, signature_request_id=request.id, storage_root=tmp_path)
    messages = build_signed_contract_delivery_messages_v1(db, signature_request_id=request.id, storage_root=tmp_path)
    captured = []

    assert messages["client"]["subject"] == "SCTD INDUSTRIES — Votre dossier signé"
    assert "Votre dossier comprend les documents contractuels que vous avez validés" in messages["client"]["body"]
    assert messages["sctd"]["subject"] == "DOSSIER SIGNÉ — PROJECT-DELIVERY"
    assert "Dossier client signé électroniquement." in messages["sctd"]["body"]
    assert "SignedContractPackageV1 ID" in messages["sctd"]["body"]
    with pytest.raises(SignedContractPackageError) as error:
        send_signed_contract_package_pdf_v1(db, signature_request_id=request.id, send=lambda *args: captured.append(args), storage_root=tmp_path)
    assert error.value.code == "SCTD_EMAIL_MISSING"
    assert captured == []


def test_final_signed_package_hash_mismatch_blocks_delivery(tmp_path) -> None:
    db = _db()
    request, _ = _package(db, tmp_path, battery=True)
    package = create_signed_contract_package_v1(db, signature_request_id=request.id, storage_root=tmp_path)
    package.sha256 = "0" * 64
    db.commit()
    with pytest.raises(SignedContractPackageError) as error:
        send_signed_contract_package_pdf_v1(db, signature_request_id=request.id, send=lambda *_args: {"messageId": "nope"}, internal_email="signed@sctd.test", storage_root=tmp_path)
    assert error.value.code == "SIGNED_PACKAGE_HASH_MISMATCH"