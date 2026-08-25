"""Brevo transactional communication service used by protected backend routes."""

from __future__ import annotations

import base64
import hashlib
import re
from dataclasses import dataclass
from typing import Any

import httpx

from backend.config import settings

_LOCAL_URL_RE = re.compile(r"(?:localhost|127\.0\.0\.1|0\.0\.0\.0|file://)", re.IGNORECASE)
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_PHONE_KEEP_RE = re.compile(r"[^\d+]")


class BrevoServiceError(RuntimeError):
    """Handled Brevo integration error."""

    def __init__(self, message: str, code: str = "BREVO_SERVICE_ERROR", status_code: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.status_code = status_code


@dataclass(slots=True)
class BrevoConfigStatus:
    email_enabled: bool
    sms_enabled: bool
    sender_email_configured: bool
    communication_mode: str
    test_email_configured: bool
    test_phone_configured: bool

    def to_public_payload(self) -> dict[str, Any]:
        return {
            "emailEnabled": self.email_enabled,
            "smsEnabled": self.sms_enabled,
            "senderEmailConfigured": self.sender_email_configured,
            "communicationMode": self.communication_mode,
            "testEmailConfigured": self.test_email_configured,
            "testPhoneConfigured": self.test_phone_configured,
        }


@dataclass(slots=True)
class BrevoSmsAccountStatus:
    http_status: int | None
    account_api_reachable: bool
    account_api_error: str | None
    sms_plan_found: bool
    sms_credits: int | float | None
    sms_plan_type: str | None


def _coerce_credit_value(value: Any) -> int | float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        numeric = float(value)
    else:
        raw = str(value or "").strip().replace(",", ".")
        if not raw:
            return None
        try:
            numeric = float(raw)
        except ValueError:
            return None
    if numeric.is_integer():
        return int(numeric)
    return numeric


def _plan_type_text(plan: dict[str, Any]) -> str:
    return " ".join(
        str(plan.get(key) or "").strip().lower()
        for key in ("type", "planType", "name", "label")
        if str(plan.get(key) or "").strip()
    )


def _as_bool(value: Any) -> bool:
    if isinstance(value, bool):
        return value
    return str(value or "").strip().lower() in {"1", "true", "yes", "on"}


def _clean_email(value: Any) -> str:
    email = str(value or "").strip().lower()
    return email


def _is_valid_email(value: str) -> bool:
    return bool(_EMAIL_RE.fullmatch(value or ""))


def _contains_local_url(value: str) -> bool:
    return bool(_LOCAL_URL_RE.search(str(value or "")))


def _normalize_phone(phone: Any) -> str:
    raw = _PHONE_KEEP_RE.sub("", str(phone or "").strip())
    if not raw:
        return ""
    if raw.startswith("00"):
        raw = "+" + raw[2:]
    if raw.startswith("0") and len(raw) == 10 and raw[1] in {"6", "7"}:
        return "+33" + raw[1:]
    if raw.startswith("+33") and len(raw) == 12 and raw[3] in {"6", "7"}:
        return raw
    if raw.startswith("+") and len(raw) >= 8:
        return raw
    return ""


def _sms_metrics(text: str) -> dict[str, int]:
    content = str(text or "")
    length = len(content)
    gsm_7bit = all(ord(ch) < 128 for ch in content)
    if gsm_7bit:
        single_limit = 160
        concat_limit = 153
    else:
        single_limit = 70
        concat_limit = 67

    if length == 0:
        segments = 0
    elif length <= single_limit:
        segments = 1
    else:
        segments = (length + concat_limit - 1) // concat_limit

    return {
        "length": length,
        "segments": segments,
    }


class BrevoTransactionalService:
    """Small wrapper around Brevo APIs with safe defaults and no secret leaks."""

    def __init__(self) -> None:
        self.api_key = str(settings.brevo_api_key or "").strip()
        self.email_enabled = _as_bool(settings.brevo_email_enabled)
        self.sms_enabled = _as_bool(settings.brevo_sms_enabled)
        self.sender_email = str(settings.brevo_sender_email or "").strip()
        self.sender_name = str(settings.brevo_sender_name or "SCTD INDUSTRIES").strip() or "SCTD INDUSTRIES"
        self.sms_sender = str(settings.brevo_sms_sender or "SCTD").strip() or "SCTD"
        self.study_copy_enabled = _as_bool(getattr(settings, "brevo_study_copy_email_enabled", False))
        self.study_copy_email = _clean_email(getattr(settings, "brevo_study_copy_email", ""))
        self.communication_mode = str(settings.outbound_communication_mode or "test").strip().lower() or "test"
        self.test_email = _clean_email(settings.outbound_test_email)
        self.test_phone = _normalize_phone(settings.outbound_test_phone)
        self.last_response_status: int | None = None

    def config_status(self) -> BrevoConfigStatus:
        return BrevoConfigStatus(
            email_enabled=self.email_enabled,
            sms_enabled=self.sms_enabled,
            sender_email_configured=bool(self.sender_email),
            communication_mode=self.communication_mode,
            test_email_configured=_is_valid_email(self.test_email),
            test_phone_configured=bool(self.test_phone),
        )

    def assert_runtime_ready(self) -> None:
        if not self.api_key:
            raise BrevoServiceError("Configuration Brevo incomplète: BREVO_API_KEY manquante.", "BREVO_KEY_MISSING", 500)
        if not self.sender_email:
            raise BrevoServiceError("Configuration Brevo incomplète: BREVO_SENDER_EMAIL manquante.", "BREVO_SENDER_MISSING", 500)
        if self.communication_mode not in {"test", "production"}:
            raise BrevoServiceError(
                "Mode de communication invalide. Valeurs autorisées: test ou production.",
                "OUTBOUND_MODE_INVALID",
                500,
            )
        if self.communication_mode == "test" and not _is_valid_email(self.test_email):
            raise BrevoServiceError(
                "Mode test actif mais OUTBOUND_TEST_EMAIL est manquant ou invalide.",
                "OUTBOUND_TEST_EMAIL_INVALID",
                500,
            )

    def resolve_email_recipient(self, original_email: str) -> tuple[str, str]:
        original = _clean_email(original_email)
        if not _is_valid_email(original):
            raise BrevoServiceError("Adresse e-mail client invalide.", "EMAIL_INVALID", 400)
        if self.communication_mode == "test":
            return original, self.test_email
        return original, original

    def resolve_sms_recipient(self, original_phone: str) -> tuple[str, str]:
        original = _normalize_phone(original_phone)
        if not original:
            raise BrevoServiceError("Numéro de téléphone invalide pour un envoi SMS.", "PHONE_INVALID", 400)
        if self.communication_mode == "test":
            if not self.test_phone:
                raise BrevoServiceError(
                    "Mode test actif mais OUTBOUND_TEST_PHONE est manquant ou invalide.",
                    "OUTBOUND_TEST_PHONE_INVALID",
                    400,
                )
            return original, self.test_phone
        return original, original

    def assert_no_local_url(self, value: str, label: str) -> None:
        if _contains_local_url(value):
            raise BrevoServiceError(f"{label}: URL locale interdite.", "LOCAL_URL_BLOCKED", 400)

    def build_sms_metrics(self, sms_text: str) -> dict[str, int]:
        return _sms_metrics(sms_text)

    def compute_pdf_sha256(self, pdf_bytes: bytes) -> str:
        return hashlib.sha256(pdf_bytes).hexdigest()

    def encode_attachment_base64(self, payload_bytes: bytes) -> str:
        return base64.b64encode(payload_bytes).decode("ascii")

    def _brevo_request(self, method: str, endpoint: str, payload: dict[str, Any] | None = None, timeout: float = 20.0) -> dict[str, Any]:
        self.assert_runtime_ready()
        headers = {
            "accept": "application/json",
            "api-key": self.api_key,
        }
        if payload is not None:
            headers["content-type"] = "application/json"

        url = f"https://api.brevo.com/v3{endpoint}"
        try:
            with httpx.Client(timeout=timeout) as client:
                response = client.request(method=method, url=url, headers=headers, json=payload)
        except httpx.TimeoutException as error:
            raise BrevoServiceError("Brevo ne répond pas (timeout).", "BREVO_TIMEOUT", 504) from error
        except Exception as error:
            raise BrevoServiceError("Erreur réseau vers Brevo.", "BREVO_NETWORK_ERROR", 502) from error

        body: dict[str, Any] = {}
        try:
            parsed = response.json()
            if isinstance(parsed, dict):
                body = parsed
        except Exception:
            body = {}

        if response.status_code >= 400:
            message = str(body.get("message") or body.get("code") or f"HTTP {response.status_code}")
            code = str(body.get("code") or "BREVO_HTTP_ERROR")
            lower_message = message.lower()
            if "sender" in lower_message and ("not" in lower_message or "invalid" in lower_message):
                raise BrevoServiceError(
                    f"{response.status_code} Sender not verified: {message}",
                    "BREVO_SENDER_NOT_VERIFIED",
                    response.status_code,
                )
            if "credit" in lower_message or "insufficient" in lower_message:
                raise BrevoServiceError(
                    f"{response.status_code} SMS credit issue: {message}",
                    "BREVO_SMS_CREDIT_INSUFFICIENT",
                    response.status_code,
                )
            raise BrevoServiceError(f"{response.status_code} {message}", code, response.status_code)

        self.last_response_status = response.status_code
        return body

    def verify_sender(self) -> dict[str, Any]:
        payload = self._brevo_request("GET", "/senders", None, timeout=15.0)
        senders = payload.get("senders") if isinstance(payload, dict) else None
        if not isinstance(senders, list):
            raise BrevoServiceError("Impossible de vérifier l'expéditeur Brevo.", "BREVO_SENDER_CHECK_FAILED", 400)
        expected = self.sender_email.strip().lower()
        matched = False
        for sender in senders:
            sender_email = str(sender.get("email") or "").strip().lower()
            active = bool(sender.get("active") is True or sender.get("status") in {"active", "ACTIVE"})
            if sender_email == expected and active:
                matched = True
                break
        if not matched:
            raise BrevoServiceError(
                "Expéditeur Brevo non vérifié ou inactif. Envoi bloqué tant que l'expéditeur n'est pas validé.",
                "BREVO_SENDER_NOT_VERIFIED",
                400,
            )
        return {
            "senderVerified": True,
        }

    def fetch_sms_account_status(self) -> BrevoSmsAccountStatus:
        if not self.api_key:
            return BrevoSmsAccountStatus(
                http_status=None,
                account_api_reachable=False,
                account_api_error="Configuration Brevo incomplète: BREVO_API_KEY manquante.",
                sms_plan_found=False,
                sms_credits=None,
                sms_plan_type=None,
            )

        try:
            payload = self._brevo_request("GET", "/account", None, timeout=15.0)
        except BrevoServiceError as error:
            return BrevoSmsAccountStatus(
                http_status=error.status_code,
                account_api_reachable=False,
                account_api_error=str(error),
                sms_plan_found=False,
                sms_credits=None,
                sms_plan_type=None,
            )
        except Exception:
            return BrevoSmsAccountStatus(
                http_status=None,
                account_api_reachable=False,
                account_api_error="Impossible de joindre l'API compte Brevo.",
                sms_plan_found=False,
                sms_credits=None,
                sms_plan_type=None,
            )

        plans = payload.get("plan")
        if not isinstance(plans, list):
            plans = payload.get("plans")
        if not isinstance(plans, list):
            plans = []

        for plan in plans:
            if not isinstance(plan, dict):
                continue
            plan_type = _plan_type_text(plan)
            if "sms" not in plan_type:
                continue
            credits = _coerce_credit_value(
                plan.get("credits")
                if plan.get("credits") is not None
                else plan.get("remainingCredits")
            )
            if credits is None:
                credits = _coerce_credit_value(plan.get("remaining"))
            return BrevoSmsAccountStatus(
                http_status=200,
                account_api_reachable=True,
                account_api_error=None,
                sms_plan_found=True,
                sms_credits=credits,
                sms_plan_type=plan_type or "sms",
            )

        return BrevoSmsAccountStatus(
            http_status=200,
            account_api_reachable=True,
            account_api_error=None,
            sms_plan_found=False,
            sms_credits=None,
            sms_plan_type=None,
        )

    def status_snapshot(self) -> dict[str, Any]:
        cfg = self.config_status()
        sms_account = self.fetch_sms_account_status()
        sms_status = "unknown"
        sms_available = False
        if not self.sms_enabled:
            sms_status = "disabled"
        elif not sms_account.account_api_reachable:
            sms_status = "api_unreachable"
        elif sms_account.sms_plan_found and sms_account.sms_credits is not None and float(sms_account.sms_credits) > 0:
            sms_status = "available"
            sms_available = True
        elif sms_account.sms_plan_found and sms_account.sms_credits is not None and float(sms_account.sms_credits) <= 0:
            sms_status = "zero_credit"

        snapshot = {
            **cfg.to_public_payload(),
            "apiKeyConfigured": bool(self.api_key),
            "senderEmail": bool(self.sender_email),
            "senderCheck": {"verified": False, "error": None},
            "emailQuota": {"available": None},
            "smsAvailable": sms_available,
            "smsCredits": sms_account.sms_credits,
            "smsStatus": sms_status,
            "smsPlanFound": sms_account.sms_plan_found,
            "smsCreditType": sms_account.sms_plan_type,
            "accountApiHttpStatus": sms_account.http_status,
            "accountApiReachable": sms_account.account_api_reachable,
            "accountApiError": sms_account.account_api_error,
        }
        if not self.api_key:
            return snapshot
        try:
            self.verify_sender()
            snapshot["senderCheck"] = {"verified": True, "error": None}
        except BrevoServiceError as error:
            snapshot["senderCheck"] = {"verified": False, "error": str(error)}
        except Exception:
            snapshot["senderCheck"] = {"verified": False, "error": "Verification expéditeur indisponible."}
        return snapshot

    def send_transactional_email(
        self,
        *,
        to_email: str,
        subject: str,
        html_content: str,
        text_content: str,
        pdf_bytes: bytes,
        pdf_filename: str,
        bcc_email: str | None = None,
    ) -> dict[str, Any]:
        if not self.email_enabled:
            return {
                "status": "skipped",
                "message": "Envoi e-mail désactivé par configuration.",
                "messageId": None,
            }

        self.verify_sender()
        self.assert_no_local_url(html_content, "Corps e-mail")
        self.assert_no_local_url(text_content, "Texte e-mail")

        original_email, actual_email = self.resolve_email_recipient(to_email)
        mandatory_bcc = "contact@sctd.fr"
        extra_bcc = _clean_email(bcc_email or self.study_copy_email)
        bcc_set: set[str] = set()
        for address in [mandatory_bcc, extra_bcc]:
            if _is_valid_email(address):
                bcc_set.add(address)

        bcc_value = [{"email": email} for email in sorted(bcc_set)] if bcc_set else None

        payload = {
            "sender": {
                "name": self.sender_name,
                "email": self.sender_email,
            },
            "to": [{"email": actual_email}],
            "subject": subject,
            "htmlContent": html_content,
            "textContent": text_content,
            "attachment": [
                {
                    "name": pdf_filename,
                    "content": self.encode_attachment_base64(pdf_bytes),
                }
            ],
            "tags": ["sctd-study"],
        }
        if bcc_value is not None:
            payload["bcc"] = bcc_value

        response = self._brevo_request("POST", "/smtp/email", payload)
        return {
            "status": "sent",
            "message": "E-mail envoyé.",
            "messageId": str(response.get("messageId") or ""),
            "originalRecipient": original_email,
            "actualRecipient": actual_email,
            "bccRecipient": sorted(bcc_set) if bcc_set else None,
        }

    def send_simple_email(
        self,
        *,
        to_email: str,
        subject: str,
        text_content: str,
        html_content: str | None = None,
    ) -> dict[str, Any]:
        if not self.email_enabled:
            return {
                "status": "skipped",
                "message": "Envoi e-mail désactivé par configuration.",
                "messageId": None,
            }

        self.verify_sender()
        self.assert_no_local_url(text_content, "Texte e-mail")
        if html_content:
            self.assert_no_local_url(html_content, "Corps e-mail")

        original_email, actual_email = self.resolve_email_recipient(to_email)

        payload: dict[str, Any] = {
            "sender": {
                "name": self.sender_name,
                "email": self.sender_email,
            },
            "to": [{"email": actual_email}],
            "subject": str(subject or "").strip() or "Message SCTD",
            "textContent": text_content,
            "tags": ["sctd-direct-send"],
        }
        if html_content:
            payload["htmlContent"] = html_content

        response = self._brevo_request("POST", "/smtp/email", payload)
        return {
            "status": "sent",
            "message": "E-mail envoyé.",
            "messageId": str(response.get("messageId") or ""),
            "originalRecipient": original_email,
            "actualRecipient": actual_email,
        }

    def send_transactional_sms(self, *, to_phone: str, content: str) -> dict[str, Any]:
        metrics = self.build_sms_metrics(content)
        if not self.sms_enabled:
            return {
                "status": "skipped",
                "message": "SMS non envoyé : crédit Brevo insuffisant ou service SMS non activé.",
                "messageId": None,
                "metrics": metrics,
            }

        self.assert_no_local_url(content, "Texte SMS")
        original_phone, actual_phone = self.resolve_sms_recipient(to_phone)

        payload = {
            "sender": self.sms_sender,
            "recipient": actual_phone,
            "content": content,
            "type": "transactional",
            "webUrl": "https://www.installationpanneausolaire.fr",
        }
        try:
            response = self._brevo_request("POST", "/transactionalSMS/sms", payload)
        except BrevoServiceError as error:
            if error.code == "BREVO_SMS_CREDIT_INSUFFICIENT":
                return {
                    "status": "failed",
                    "message": "SMS non envoyé : crédit Brevo insuffisant ou service SMS non activé.",
                    "messageId": None,
                    "metrics": metrics,
                    "errorCode": error.code,
                }
            raise

        return {
            "status": "sent",
            "message": "SMS envoyé.",
            "messageId": str(response.get("messageId") or response.get("reference") or ""),
            "originalRecipient": original_phone,
            "actualRecipient": actual_phone,
            "provider": "Brevo",
            "providerHttpStatus": self.last_response_status,
            "providerStatus": "accepted",
            "metrics": metrics,
        }


def get_brevo_transactional_service() -> BrevoTransactionalService:
    return BrevoTransactionalService()
