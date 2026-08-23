import base64
from dataclasses import dataclass

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import backend.routes as routes
from backend.app import app
from backend.database import Base, get_db
from backend.integrations.brevo_transactional_service import BrevoServiceError
from backend.schemas import ClientCreate
from backend.services import create_client


@dataclass
class _FakeService:
    mode: str = "test"
    email_enabled: bool = True
    sms_enabled: bool = True
    fail_email: bool = False
    sms_called: int = 0

    def config_status(self):
        class _Cfg:
            def __init__(self, outer):
                self.outer = outer

            def to_public_payload(self):
                return {
                    "emailEnabled": self.outer.email_enabled,
                    "smsEnabled": self.outer.sms_enabled,
                    "senderEmailConfigured": True,
                    "communicationMode": self.outer.mode,
                    "testEmailConfigured": True,
                    "testPhoneConfigured": True,
                }

        return _Cfg(self)

    @property
    def communication_mode(self):
        return self.mode

    def status_snapshot(self):
        return {
            "emailEnabled": self.email_enabled,
            "smsEnabled": self.sms_enabled,
            "senderEmailConfigured": True,
            "communicationMode": self.mode,
            "testEmailConfigured": True,
            "testPhoneConfigured": True,
            "apiKeyConfigured": True,
            "senderCheck": {"verified": True, "error": None},
            "emailQuota": {"available": None},
            "smsCredits": {"available": None},
        }

    def build_sms_metrics(self, text):
        return {"length": len(text or ""), "segments": 1 if text else 0}

    def assert_no_local_url(self, value, label):
        if "localhost" in str(value or ""):
            raise BrevoServiceError(f"{label}: URL locale interdite.", "LOCAL_URL_BLOCKED", 400)

    def compute_pdf_sha256(self, pdf_bytes):
        import hashlib

        return hashlib.sha256(pdf_bytes).hexdigest()

    def send_transactional_email(self, **kwargs):
        if self.fail_email:
            raise BrevoServiceError("Cle API invalide", "BREVO_HTTP_ERROR", 400)
        return {
            "status": "sent",
            "message": "E-mail envoye.",
            "messageId": "mail-001",
            "originalRecipient": kwargs["to_email"],
            "actualRecipient": "qa@sctd.test",
        }

    def send_transactional_sms(self, **kwargs):
        self.sms_called += 1
        return {
            "status": "sent",
            "message": "SMS envoye.",
            "messageId": "sms-001",
            "originalRecipient": kwargs["to_phone"],
            "actualRecipient": "+33600000000",
            "metrics": {"length": len(kwargs.get("content") or ""), "segments": 1},
        }


@pytest.fixture()
def comm_client_and_factory(monkeypatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    Base.metadata.create_all(engine)

    def _override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = _override_get_db
    with TestClient(app) as test_client:
        yield test_client, TestingSessionLocal
    app.dependency_overrides.clear()


def _seed_project(session_factory):
    with session_factory() as db:
        created = create_client(
            db,
            ClientCreate(
                type_client="PARTICULIER",
                nom="Martin",
                prenom="Alice",
                email_principal="alice.martin@example.com",
                telephone_principal="0612345678",
            ),
        )
        project_id = created.etudes[0].projet.id
        return {
            "client_id": created.id,
            "project_id": project_id,
        }


def _headers_update():
    return {
        "x-sctd-user-id": "pytest-user",
        "x-sctd-permissions": "crm.clients.read,crm.clients.update",
    }


def _build_payload(seed):
    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF"
    pdf_b64 = base64.b64encode(pdf_bytes).decode("ascii")
    return {
        "projectId": seed["project_id"],
        "clientId": seed["client_id"],
        "clientName": "Alice Martin",
        "clientEmail": "alice.martin@example.com",
        "clientPhone": "0612345678",
        "quoteReference": "DEV-2026-001",
        "quoteVersion": 1,
        "pdfFilename": "SCTD_DEVIS_TEST.pdf",
        "pdfSize": len(pdf_bytes),
        "pdfMimeType": "application/pdf",
        "emailSubject": "Votre etude photovoltaique personnalisee - SCTD Industries",
        "emailText": "Bonjour, votre etude est en piece jointe.",
        "emailHtml": "<p>Bonjour, votre etude est en piece jointe.</p>",
        "smsText": "Bonjour Alice, votre etude vient d'etre envoyee.",
        "sendEmail": True,
        "sendSmsAfterEmail": True,
        "pdfBase64": pdf_b64,
    }


def test_send_blocks_on_email_error_and_no_sms(comm_client_and_factory, monkeypatch):
    client, session_factory = comm_client_and_factory
    seed = _seed_project(session_factory)
    fake = _FakeService(fail_email=True)
    monkeypatch.setattr(routes, "get_brevo_transactional_service", lambda: fake)

    response = client.post("/api/communications/study/send", json=_build_payload(seed), headers=_headers_update())

    assert response.status_code == 400
    payload = response.json()
    assert "detail" in payload
    assert fake.sms_called == 0


def test_send_success_and_history(comm_client_and_factory, monkeypatch):
    client, session_factory = comm_client_and_factory
    seed = _seed_project(session_factory)
    fake = _FakeService(fail_email=False)
    monkeypatch.setattr(routes, "get_brevo_transactional_service", lambda: fake)

    send_response = client.post("/api/communications/study/send", json=_build_payload(seed), headers=_headers_update())
    assert send_response.status_code == 200
    send_payload = send_response.json()
    assert send_payload["ok"] is True
    assert send_payload["email"]["status"] == "sent"
    assert send_payload["sms"]["status"] == "sent"

    history_response = client.get(
        f"/api/communications/projects/{seed['project_id']}/history",
        headers=_headers_update(),
    )
    assert history_response.status_code == 200
    history_items = history_response.json()["items"]
    assert len(history_items) >= 1
    assert history_items[0]["quoteReference"] == "DEV-2026-001"


def test_idempotency_blocks_duplicate_send(comm_client_and_factory, monkeypatch):
    client, session_factory = comm_client_and_factory
    seed = _seed_project(session_factory)
    fake = _FakeService(fail_email=False)
    monkeypatch.setattr(routes, "get_brevo_transactional_service", lambda: fake)

    payload = _build_payload(seed)
    first = client.post("/api/communications/study/send", json=payload, headers=_headers_update())
    assert first.status_code == 200

    second = client.post("/api/communications/study/send", json=payload, headers=_headers_update())
    assert second.status_code == 200
    second_payload = second.json()
    assert second_payload["ok"] is False
    assert second_payload["alreadySent"] is True


def test_brevo_service_adds_contact_bcc_for_all_crm_emails(monkeypatch):
    from backend.config import settings
    from backend.integrations.brevo_transactional_service import BrevoTransactionalService

    monkeypatch.setattr(settings, "brevo_api_key", "test-key")
    monkeypatch.setattr(settings, "brevo_email_enabled", True)
    monkeypatch.setattr(settings, "brevo_sender_email", "contact@sctd.fr")
    monkeypatch.setattr(settings, "brevo_study_copy_email_enabled", False)
    monkeypatch.setattr(settings, "brevo_study_copy_email", "")

    service = BrevoTransactionalService()
    captured = {}

    def fake_request(method, endpoint, payload=None, timeout=20.0):
        captured["payload"] = payload
        return {"messageId": "bcc-mail-123"}

    monkeypatch.setattr(service, "_brevo_request", fake_request)
    monkeypatch.setattr(service, "verify_sender", lambda: {"senderVerified": True})

    result = service.send_transactional_email(
        to_email="client@example.com",
        subject="Votre étude",
        html_content="<p>Bonjour</p>",
        text_content="Bonjour",
        pdf_bytes=b"%PDF-1.4",
        pdf_filename="etude.pdf",
        bcc_email="copie@sctd.test",
    )

    assert result["status"] == "sent"
    assert captured["payload"]["bcc"] == [
        {"email": "contact@sctd.fr"},
        {"email": "copie@sctd.test"},
    ]


def test_brevo_service_adds_study_bcc_when_configured(monkeypatch):
    from backend.config import settings
    from backend.integrations.brevo_transactional_service import BrevoTransactionalService

    monkeypatch.setattr(settings, "brevo_api_key", "test-key")
    monkeypatch.setattr(settings, "brevo_email_enabled", True)
    monkeypatch.setattr(settings, "brevo_sender_email", "contact@sctd.fr")
    monkeypatch.setattr(settings, "brevo_study_copy_email_enabled", True)
    monkeypatch.setattr(settings, "brevo_study_copy_email", "copie@sctd.test")

    service = BrevoTransactionalService()
    captured = {}

    def fake_request(method, endpoint, payload=None, timeout=20.0):
        captured["payload"] = payload
        return {"messageId": "bcc-mail-123"}

    monkeypatch.setattr(service, "_brevo_request", fake_request)
    monkeypatch.setattr(service, "verify_sender", lambda: {"senderVerified": True})

    result = service.send_transactional_email(
        to_email="client@example.com",
        subject="Votre étude",
        html_content="<p>Bonjour</p>",
        text_content="Bonjour",
        pdf_bytes=b"%PDF-1.4",
        pdf_filename="etude.pdf",
        bcc_email="copie@sctd.test",
    )

    assert result["status"] == "sent"
    assert captured["payload"]["bcc"] == [
        {"email": "contact@sctd.fr"},
        {"email": "copie@sctd.test"},
    ]
