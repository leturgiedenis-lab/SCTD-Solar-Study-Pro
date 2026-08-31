from __future__ import annotations

from datetime import datetime, timedelta, timezone
import io

import pytest
from pypdf import PdfWriter
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from types import SimpleNamespace

from backend.database import Base
from backend.models import Client, Etude, Projet, SignatureDocumentV1, SignatureProofV1
from backend.signature_service_v1 import SignatureError, complete_signature_v1, create_signature_request_v1, issue_otp_v1, open_signature_request_v1
from backend.integrations.brevo_transactional_service import _normalize_phone



def _pdf() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=595, height=842)
    stream = io.BytesIO()
    writer.write(stream)
    return stream.getvalue()


def _db() -> Session:
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(engine)
    return Session(engine)


def _project(db: Session, reference: str) -> tuple[Client, Projet]:
    client = Client(reference=f"C-{reference}", type_client="PARTICULIER", nom="Dupont", prenom="Jean", email_principal="jean@example.test", telephone_principal="0612345678")
    study = Etude(reference=f"E-{reference}", client=client)
    project = Projet(reference=f"P-{reference}", titre="Projet test", client=client, etude=study)
    db.add(project)
    db.commit()
    return client, project


def _documents() -> list[dict]:
    pdf = _pdf()
    return [
        {"quoteId": "SOL-1", "quoteType": "SOLAR", "quoteVersion": 2, "amountTtc": 12000, "pdfBytes": pdf},
        {"quoteId": "BAT-1", "quoteType": "BATTERY", "quoteVersion": 2, "amountTtc": 3500, "pdfBytes": pdf + b"\n%BATTERY"},
        {"documentType": "TERMS_AND_CONDITIONS", "pdfBytes": pdf + b"\n%TERMS"},
        {"documentType": "WITHDRAWAL_FORM", "pdfBytes": pdf + b"\n%WITHDRAWAL"},
        {"documentType": "LAYOUT_PAGE", "pdfBytes": pdf + b"\n%LAYOUT"},
    ]


def _otp_sender(bucket: dict):
    def sender(channel: str, destination: str, code: str) -> None:
        bucket.update(channel=channel, destination=destination, code=code)
    return sender


def test_signature_request_freezes_two_documents_and_never_stores_raw_token() -> None:
    db = _db()
    client, project = _project(db, "1")
    request, token = create_signature_request_v1(db, project_id=project.id, client_id=client.id, documents=_documents())

    assert token not in request.token_hash
    assert len(request.token_hash) == 64
    view = open_signature_request_v1(db, token)
    assert view["status"] == "OPENED"
    assert {item["documentType"] for item in view["documents"]} == {"SOLAR", "BATTERY", "TERMS_AND_CONDITIONS", "WITHDRAWAL_FORM", "LAYOUT_PAGE"}
    assert all(item["status"] == "PENDING" for item in view["documents"])


def test_single_otp_creates_separate_proofs_for_both_quotes() -> None:
    db = _db()
    client, project = _project(db, "2")
    request, token = create_signature_request_v1(db, project_id=project.id, client_id=client.id, documents=_documents())
    captured = {}
    issue_otp_v1(db, token, "SMS", send_otp=_otp_sender(captured))
    document_ids = [item.id for item in db.query(SignatureDocumentV1).filter_by(signature_request_id=request.id).filter_by(is_signable=True)]
    result = complete_signature_v1(db, token, selected_document_ids=document_ids, otp_code=captured["code"], consent_accepted=True, request_ip="127.0.0.1", user_agent="pytest")

    assert result["status"] == "SIGNED"
    assert len(result["proofIds"]) == 2
    assert db.query(SignatureProofV1).filter_by(signature_request_id=request.id).count() == 2
    assert all(row.status == "SIGNED" and row.signed_pdf_hash for row in db.query(SignatureDocumentV1).filter_by(signature_request_id=request.id).filter_by(is_signable=True))
    assert all(row.accepted_at for row in db.query(SignatureDocumentV1).filter_by(signature_request_id=request.id).filter_by(is_signable=False))
    with pytest.raises(SignatureError, match="déjà été signée"):
        complete_signature_v1(db, token, selected_document_ids=document_ids, otp_code=captured["code"], consent_accepted=True, request_ip=None, user_agent=None)

    signed_view = open_signature_request_v1(db, token)
    assert signed_view["status"] == "SIGNED"
    assert signed_view["completedAt"] is not None
    assert signed_view["projectReference"] == project.reference
    assert {row["documentType"] for row in signed_view["documents"] if row["status"] == "SIGNED"} == {"SOLAR", "BATTERY"}
    assert request.otp_used_at is not None
    assert "otp" not in signed_view


def test_partial_signature_and_project_isolation() -> None:
    db = _db()
    client_a, project_a = _project(db, "A")
    client_b, project_b = _project(db, "B")
    request_a, token_a = create_signature_request_v1(db, project_id=project_a.id, client_id=client_a.id, documents=_documents())
    request_b, token_b = create_signature_request_v1(db, project_id=project_b.id, client_id=client_b.id, documents=_documents())
    captured = {}
    issue_otp_v1(db, token_a, "SMS", send_otp=_otp_sender(captured))
    solar_id = db.query(SignatureDocumentV1).filter_by(signature_request_id=request_a.id, quote_type="SOLAR").one().id
    battery_b_id = db.query(SignatureDocumentV1).filter_by(signature_request_id=request_b.id, quote_type="BATTERY").one().id
    result = complete_signature_v1(db, token_a, selected_document_ids=[solar_id], otp_code=captured["code"], consent_accepted=True, request_ip=None, user_agent=None)

    assert result["status"] == "PARTIALLY_SIGNED"
    assert db.query(SignatureDocumentV1).filter_by(signature_request_id=request_a.id, quote_type="BATTERY").one().status == "PENDING"
    issue_otp_v1(db, token_b, "SMS", send_otp=_otp_sender(captured))
    with pytest.raises(SignatureError, match="Sélection de devis invalide"):
        complete_signature_v1(db, token_b, selected_document_ids=[solar_id], otp_code=captured["code"], consent_accepted=True, request_ip=None, user_agent=None)
    assert battery_b_id


def test_invalid_expired_and_wrong_otp_are_refused() -> None:
    db = _db()
    client, project = _project(db, "3")
    request, token = create_signature_request_v1(db, project_id=project.id, client_id=client.id, documents=[_documents()[0], *_documents()[2:]])
    with pytest.raises(SignatureError, match="invalide"):
        open_signature_request_v1(db, "not-a-token")
    request.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db.commit()
    with pytest.raises(SignatureError, match="expiré"):
        open_signature_request_v1(db, token)
    request.expires_at += timedelta(days=1)
    request.status = "SENT"
    db.commit()
    captured = {}
    issue_otp_v1(db, token, "SMS", send_otp=_otp_sender(captured))
    document_id = db.query(SignatureDocumentV1).filter_by(signature_request_id=request.id, is_signable=True).one().id
    with pytest.raises(SignatureError, match="incorrect"):
        complete_signature_v1(db, token, selected_document_ids=[document_id], otp_code="000000", consent_accepted=True, request_ip=None, user_agent=None)
    request.otp_expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db.commit()
    with pytest.raises(SignatureError, match="expiré"):
        complete_signature_v1(db, token, selected_document_ids=[document_id], otp_code=captured["code"], consent_accepted=True, request_ip=None, user_agent=None)


def test_required_documents_contract_for_projects_with_and_without_battery() -> None:
    db = _db()
    client, project = _project(db, "4")
    full_request, full_token = create_signature_request_v1(db, project_id=project.id, client_id=client.id, documents=_documents())
    solar_only_documents = [_documents()[0], *_documents()[2:]]
    solar_request, solar_token = create_signature_request_v1(db, project_id=project.id, client_id=client.id, documents=solar_only_documents)

    full_documents = db.query(SignatureDocumentV1).filter_by(signature_request_id=full_request.id).all()
    solar_documents = db.query(SignatureDocumentV1).filter_by(signature_request_id=solar_request.id).all()
    assert len(full_documents) == 5
    assert len(solar_documents) == 4
    assert {row.quote_type for row in solar_documents} == {"SOLAR", "TERMS_AND_CONDITIONS", "WITHDRAWAL_FORM", "LAYOUT_PAGE"}
    assert all(len(row.pdf_hash) == 64 for row in full_documents + solar_documents)
    assert all(row.required for row in full_documents + solar_documents)
    assert all(not row.is_signable for row in solar_documents if row.quote_type in {"TERMS_AND_CONDITIONS", "WITHDRAWAL_FORM", "LAYOUT_PAGE"})

    captured = {}
    issue_otp_v1(db, full_token, "SMS", send_otp=_otp_sender(captured))
    ids = [row.id for row in full_documents if row.is_signable]
    complete_signature_v1(db, full_token, selected_document_ids=ids, otp_code=captured["code"], consent_accepted=True, request_ip=None, user_agent=None)
    proof = db.query(SignatureProofV1).filter_by(signature_request_id=full_request.id).first()
    accepted_hashes = set(__import__("json").loads(proof.accepted_document_hashes_json))
    assert accepted_hashes == {row.pdf_hash for row in full_documents}
    assert solar_token


def test_otp_is_blocked_when_required_document_is_missing() -> None:
    db = _db()
    client, project = _project(db, "5")
    incomplete = [_documents()[0], _documents()[2], _documents()[3]]
    with pytest.raises(SignatureError, match="CGV"):
        create_signature_request_v1(db, project_id=project.id, client_id=client.id, documents=incomplete)


def test_local_otp_status_exposes_code_without_claiming_sms_delivery() -> None:
    db = _db()
    client, project = _project(db, "otp-local")
    _request, token = create_signature_request_v1(db, project_id=project.id, client_id=client.id, documents=[_documents()[0], *_documents()[2:]])
    result = issue_otp_v1(db, token, "SMS", send_otp=lambda _channel, _destination, code: {"status": "LOCAL_TEST", "localOtpCode": code})
    assert result["status"] == "LOCAL_TEST"
    assert result["ok"] is True
    assert len(result["localOtpCode"]) == 6


def test_french_sms_phone_is_normalized_for_provider() -> None:
    assert _normalize_phone("0650559998") == "+33650559998"


def test_otp_delivery_failure_is_persisted_without_completing_signature() -> None:
    db = _db()
    client, project = _project(db, "otp-failure")
    request, token = create_signature_request_v1(db, project_id=project.id, client_id=client.id, documents=[_documents()[0], *_documents()[2:]])
    with pytest.raises(SignatureError, match="n'a pas pu être envoyé"):
        issue_otp_v1(db, token, "SMS", send_otp=lambda *_args: (_ for _ in ()).throw(RuntimeError("provider failed")))
    assert request.status == "OTP_PENDING"
    assert request.otp_status == "FAILED"
    assert request.otp_error_code == "OTP_DELIVERY_FAILED"


def test_real_otp_test_rejects_non_whitelisted_number_without_provider_call(monkeypatch) -> None:
    import backend.signature_routes_v1 as routes

    monkeypatch.setattr(routes.settings, "sctd_env", "development")
    monkeypatch.setattr(routes.settings, "real_otp_test", True)
    monkeypatch.setattr(routes.settings, "real_otp_test_allowed_phones", "0650559998")
    with pytest.raises(SignatureError) as error:
        routes._send_otp("SMS", "0611223344", "123456")
    assert error.value.code == "OTP_TEST_RECIPIENT_NOT_ALLOWED"


def test_real_otp_test_uses_brevo_path_for_the_single_whitelisted_number(monkeypatch) -> None:
    import backend.signature_routes_v1 as routes

    class Provider:
        def __init__(self) -> None:
            self.destination = ""

        def send_transactional_sms(self, *, to_phone: str, content: str) -> dict:
            self.destination = to_phone
            assert "Votre code de signature : 123456" in content
            return {"status": "sent", "messageId": "provider-test-id"}

    provider = Provider()
    monkeypatch.setattr(routes.settings, "sctd_env", "development")
    monkeypatch.setattr(routes.settings, "real_otp_test", True)
    monkeypatch.setattr(routes.settings, "real_otp_test_allowed_phones", "0650559998")
    monkeypatch.setattr(routes, "get_brevo_transactional_service", lambda: provider)
    result = routes._send_otp("SMS", "0650559998", "123456")
    assert result == {"status": "SENT", "providerMessageId": "provider-test-id"}
    assert provider.destination == "+33650559998"


def test_signature_invitation_email_uses_real_signature_url_and_battery_conditionally() -> None:
    import backend.signature_routes_v1 as routes

    client = Client(reference="CLIENT-MAIL", type_client="PARTICULIER", nom="Durand", prenom="Alice", email_principal="alice@example.test")
    signature_url = "https://sctd.example/signature/REAL_TOKEN_123"
    with_battery = routes._signature_invitation_email_payload(client, signature_url=signature_url, project_reference="SCTD-2026-ABC", has_battery_quote=True)
    without_battery = routes._signature_invitation_email_payload(client, signature_url=signature_url, project_reference="SCTD-2026-ABC", has_battery_quote=False)

    assert with_battery["subject"] == "SCTD INDUSTRIES — Votre étude photovoltaïque est prête"
    assert "Bonjour Alice Durand" in with_battery["textContent"]
    assert "CONSULTER MON ÉTUDE" in with_battery["htmlContent"] and "ET SIGNER MES DEVIS" in with_battery["htmlContent"]
    assert with_battery["htmlContent"].count(f'href="{signature_url}"') == 2
    assert with_battery["htmlContent"].count(signature_url) == 3
    assert with_battery["textContent"].count(signature_url) == 2
    assert "SCTD-2026-ABC" in with_battery["htmlContent"]
    assert "devis batterie" in with_battery["htmlContent"]
    assert "devis batterie" not in without_battery["htmlContent"]
    assert "<meta charset=\"UTF-8\">" in with_battery["htmlContent"]


def test_signature_invitation_email_freeze_v1(monkeypatch) -> None:
    import backend.signature_routes_v1 as routes

    class EmailHtmlParser(__import__("html.parser").parser.HTMLParser):
        def __init__(self) -> None:
            super().__init__()
            self.links = []
            self.images = []
            self.metas = []
            self.text = []

        def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
            values = dict(attrs)
            if tag == "a":
                self.links.append(values.get("href"))
            if tag == "img":
                self.images.append(values)
            if tag == "meta":
                self.metas.append(values)

        def handle_data(self, data: str) -> None:
            self.text.append(data)

    db = _db()
    client, project = _project(db, "INVITE-FREEZE")
    request, token = create_signature_request_v1(db, project_id=project.id, client_id=client.id, documents=_documents())
    signature_url = f"https://sctd.example/signature/{token}"
    payload = routes._signature_invitation_email_payload(client, signature_url=signature_url, project_reference=project.reference, has_battery_quote=True)
    without_battery = routes._signature_invitation_email_payload(client, signature_url=signature_url, project_reference=project.reference, has_battery_quote=False)
    parser = EmailHtmlParser()
    parser.feed(payload["htmlContent"])
    text = " ".join(" ".join(parser.text).split())

    assert payload["subject"] == "SCTD INDUSTRIES — Votre étude photovoltaïque est prête"
    assert any(image.get("alt") == "SCTD INDUSTRIES" and image.get("src", "").endswith("/assets/logo-sctd-client.png") for image in parser.images)
    assert "CONSULTER MON ÉTUDE" in text and "ET SIGNER MES DEVIS" in text
    assert parser.links.count(signature_url) == 2
    assert payload["htmlContent"].count(signature_url) == 3
    assert open_signature_request_v1(db, token)["requestId"] == request.id
    assert f"Bonjour {client.prenom} {client.nom}" in payload["textContent"]
    assert project.reference in payload["htmlContent"] and project.reference in payload["textContent"]
    assert "devis batterie" in payload["htmlContent"]
    assert "devis batterie" not in without_battery["htmlContent"]
    assert any(meta.get("name") == "viewport" for meta in parser.metas)
    assert request.otp_hash is None and request.otp_used_at is None

    calls = []

    class Provider:
        def send_simple_email(self, **kwargs):
            calls.append(kwargs)
            return {"status": "sent", "messageId": "freeze-test"}

    monkeypatch.setattr(routes.settings, "sctd_env", "production")
    monkeypatch.setattr(routes, "get_brevo_transactional_service", lambda: Provider())
    routes._send_signature_email(client, signature_url, project_reference=project.reference, has_battery_quote=True)

    assert len(calls) == 1
    assert calls[0]["subject"] == payload["subject"]
    assert calls[0]["html_content"] == payload["htmlContent"]
    assert calls[0]["text_content"] == payload["textContent"]
    assert request.otp_hash is None and request.otp_used_at is None


def test_signature_public_base_url_uses_configured_public_url_in_production(monkeypatch) -> None:
    import backend.signature_routes_v1 as routes

    monkeypatch.setattr(routes.settings, "sctd_env", "production")
    monkeypatch.setattr(routes.settings, "frontend_base_url", "https://sctd-simulateur.onrender.com")

    assert routes._signature_public_base_url("http://127.0.0.1:8000") == "https://sctd-simulateur.onrender.com"
    assert routes._signature_public_base_url("http://localhost:8000") == "https://sctd-simulateur.onrender.com"


def test_local_production_signature_gateway_forwards_to_render(monkeypatch) -> None:
    import backend.signature_routes_v1 as routes

    monkeypatch.setattr(routes.settings, "sctd_env", "production")
    monkeypatch.setattr(routes.settings, "frontend_base_url", "https://sctd-simulateur.onrender.com")
    request = SimpleNamespace(url=SimpleNamespace(hostname="127.0.0.1"))
    sent = []

    monkeypatch.setattr(routes, "_identity_snapshot", lambda *_args, **_kwargs: {"client": {"id": "client"}, "project": {"id": "project"}})
    monkeypatch.setattr(routes, "_render_internal_post", lambda path, payload: sent.append((path, payload)) or {"packageId": "render-package", "status": "READY"})
    result = routes.archive_contract_package({"projectId": "project", "clientId": "client", "artifacts": []}, request, db=object())

    assert result == {"packageId": "render-package", "status": "READY"}
    assert sent[0][0] == "/api/internal/signature/packages"
    assert sent[0][1]["contractSnapshot"]["project"]["id"] == "project"