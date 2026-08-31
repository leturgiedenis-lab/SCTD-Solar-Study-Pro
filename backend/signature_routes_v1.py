"""HTTP API for the public SCTD signature journey."""
from __future__ import annotations

import base64
import hashlib
import logging
from hmac import compare_digest
from typing import Any
from urllib.parse import urlparse
from uuid import NAMESPACE_URL, uuid5

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from backend.config import settings
from backend.contract_document_storage_v1 import ContractDocumentStorageError, create_ready_contract_document_package_v1
from backend.database import get_db
from backend.integrations.brevo_transactional_service import _normalize_phone, get_brevo_transactional_service
from backend.models import Client, ContractDocumentPackageV1, ContractDocumentV1, Etude, Projet, SignatureDocumentV1, SignedContractPackageV1, SignedPackageDeliveryV1, SignatureRequestV1
from backend.signed_contract_package_v1 import SignedContractPackageError, read_signed_contract_package_v1, signed_contract_client_filename_v1, signed_contract_package_available_v1
from backend.signed_package_delivery_v1 import send_signed_contract_package_v1
from backend.signature_service_v1 import SignatureError, _request_for_token, complete_signature_v1, create_signature_request_from_package_v1, issue_otp_v1, open_signature_request_v1

router = APIRouter(prefix="/signature", tags=["signature-v1"])
internal_router = APIRouter(prefix="/internal/signature", tags=["signature-v1-internal"])
logger = logging.getLogger(__name__)


def _error(error: SignatureError) -> HTTPException:
    status = 404 if error.code == "TOKEN_INVALID" else 409 if error.code in {"TOKEN_REVOKED", "TOKEN_USED", "TOKEN_EXPIRED"} else 400
    return HTTPException(status_code=status, detail={"code": error.code, "message": str(error)})


def _storage_error(error: ContractDocumentStorageError) -> HTTPException:
    return HTTPException(status_code=400, detail={"code": error.code, "message": str(error)})


def _signed_package_error(error: SignedContractPackageError) -> HTTPException:
    status = 404 if error.code in {"SIGNED_PACKAGE_NOT_FOUND", "SIGNED_PACKAGE_FILE_MISSING"} else 400
    return HTTPException(status_code=status, detail={"code": error.code, "message": str(error)})


def _sha256(payload: bytes) -> str:
    return hashlib.sha256(payload).hexdigest()


def _require_internal_token(request: Request) -> None:
    expected = str(settings.internal_api_token or "")
    if not expected:
        raise HTTPException(status_code=503, detail="API interne non configurée.")
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authorization Bearer requis.", headers={"WWW-Authenticate": "Bearer"})
    if not compare_digest(auth[7:], expected):
        raise HTTPException(status_code=403, detail="Token d'accès invalide.")


def _is_local_host(host: str | None) -> bool:
    value = str(host or "").split(":", 1)[0].strip().lower()
    return value in {"127.0.0.1", "localhost", "0.0.0.0"} or value.endswith(".localhost")


def _production_signature_api_base() -> str:
    return str(settings.frontend_base_url or "").rstrip("/")


def _should_forward_signature_to_render(request: Request) -> bool:
    target = _production_signature_api_base()
    parsed = urlparse(target)
    return settings.sctd_env == "production" and _is_local_host(request.url.hostname) and bool(parsed.scheme in {"http", "https"} and parsed.netloc and not _is_local_host(parsed.hostname))


def _render_internal_post(path: str, payload: dict[str, Any]) -> dict[str, Any]:
    token = str(settings.internal_api_token or "")
    if not token:
        raise HTTPException(status_code=503, detail={"code": "SIGNATURE_RENDER_GATEWAY_NOT_CONFIGURED", "message": "Le service de signature est momentanément indisponible. Aucune demande n'a été envoyée."})
    url = f"{_production_signature_api_base()}{path}"
    try:
        with httpx.Client(timeout=60.0) as client:
            response = client.post(url, json=payload, headers={"Authorization": f"Bearer {token}"})
    except Exception as error:
        raise HTTPException(status_code=503, detail={"code": "SIGNATURE_RENDER_UNAVAILABLE", "message": "Le service de signature est momentanément indisponible. Aucune demande n'a été envoyée."}) from error
    body = response.json() if response.headers.get("content-type", "").startswith("application/json") else {}
    if response.status_code >= 400:
        raise HTTPException(status_code=response.status_code, detail=body.get("detail") or body or {"code": "SIGNATURE_RENDER_ERROR", "message": "Le service de signature est momentanément indisponible. Aucune demande n'a été envoyée."})
    return body


def _identity_snapshot(db: Session, *, project_id: str, client_id: str) -> dict[str, Any]:
    project = db.get(Projet, project_id)
    client = db.get(Client, client_id)
    if project is None or client is None or project.client_id != client.id:
        raise HTTPException(status_code=400, detail={"code": "PROJECT_CLIENT_MISMATCH", "message": "Projet ou client incohérent."})
    return {
        "project": {"id": project.id, "reference": project.reference, "title": project.titre},
        "study": {"id": project.etude_id, "reference": project.etude.reference if project.etude else f"ETUDE-{project.reference}"},
        "client": {"id": client.id, "reference": client.reference, "typeClient": client.type_client, "firstName": client.prenom or "", "lastName": client.nom or "", "email": client.email_principal or "", "phone": client.telephone_principal or ""},
    }


def _upsert_identity_snapshot(db: Session, snapshot: dict[str, Any]) -> tuple[Client, Projet]:
    client_data = snapshot.get("client") if isinstance(snapshot.get("client"), dict) else {}
    project_data = snapshot.get("project") if isinstance(snapshot.get("project"), dict) else {}
    study_data = snapshot.get("study") if isinstance(snapshot.get("study"), dict) else {}
    client_id = str(client_data.get("id") or "").strip()
    project_id = str(project_data.get("id") or "").strip()
    if not client_id or not project_id:
        raise SignatureError("Snapshot contractuel incomplet.", "CONTRACT_SNAPSHOT_INVALID")
    client = db.get(Client, client_id)
    if client is None:
        client = Client(id=client_id, reference=str(client_data.get("reference") or f"C-{client_id[:8]}")[:32], type_client=str(client_data.get("typeClient") or "PARTICULIER")[:32], nom=str(client_data.get("lastName") or "Client")[:160], prenom=str(client_data.get("firstName") or "")[:160] or None, email_principal=str(client_data.get("email") or "")[:320] or None, telephone_principal=str(client_data.get("phone") or "")[:40] or None)
        db.add(client)
        db.flush()
    study_id = str(study_data.get("id") or uuid5(NAMESPACE_URL, f"sctd-render-study:{project_id}"))[:36]
    study = db.get(Etude, study_id)
    if study is None:
        study = Etude(id=study_id, reference=str(study_data.get("reference") or f"E-{project_data.get('reference') or project_id[:8]}")[:32], client_id=client.id)
        db.add(study)
        db.flush()
    project = db.get(Projet, project_id)
    if project is None:
        project = Projet(id=project_id, reference=str(project_data.get("reference") or f"P-{project_id[:8]}")[:32], titre=str(project_data.get("title") or project_data.get("reference") or "Projet SCTD")[:200], client_id=client.id, etude_id=study.id)
        db.add(project)
        db.flush()
    if project.client_id != client.id:
        raise SignatureError("Snapshot projet/client incohérent.", "PROJECT_CLIENT_MISMATCH")
    return client, project


def _send_otp(channel: str, destination: str, code: str) -> dict[str, Any]:
    is_real_test = settings.sctd_env != "production" and settings.real_otp_test is True
    if settings.sctd_env != "production" and not is_real_test:
        logger.info("[SIGNATURE_OTP_LOCAL] channel=%s destination=%s code=%s", channel, destination[-4:], code)
        return {"status": "LOCAL_TEST", "localOtpCode": code}
    if is_real_test:
        if channel != "SMS":
            raise SignatureError("Le test OTP réel est limité au SMS.", "OTP_TEST_SMS_ONLY")
        allowed = {_normalize_phone(value) for value in str(settings.real_otp_test_allowed_phones or "").split(",")}
        normalized_destination = _normalize_phone(destination)
        if not normalized_destination or normalized_destination not in allowed:
            raise SignatureError("Numéro de test OTP non autorisé.", "OTP_TEST_RECIPIENT_NOT_ALLOWED")
        destination = normalized_destination
    service = get_brevo_transactional_service()
    try:
        if channel == "SMS":
            result = service.send_transactional_sms(to_phone=destination, content=f"SCTD INDUSTRIES - Votre code de signature : {code}. Valable 10 minutes.")
        else:
            result = service.send_simple_email(to_email=destination, subject="Votre code de signature SCTD", text_content=f"Votre code de signature est {code}. Il est valable 10 minutes.")
    except Exception as error:
        raise SignatureError("Le code de vérification n'a pas pu être envoyé.", "OTP_DELIVERY_FAILED") from error
    if str(result.get("status") or "").lower() != "sent":
        raise SignatureError("Le code de vérification n'a pas pu être envoyé.", "OTP_DELIVERY_FAILED")
    return {"status": "SENT", "providerMessageId": result.get("messageId")}


def _signature_invitation_email_payload(client: Client, *, signature_url: str, project_reference: str, has_battery_quote: bool) -> dict[str, str]:
        client_name = " ".join(part for part in [client.prenom or "", client.nom or ""] if part).strip() or "Client"
        logo_url = f"{str(settings.frontend_base_url or '').rstrip('/')}/assets/logo-sctd-client.png"
        battery_line = "<li>consulter votre devis batterie lorsqu'il est présent ;</li>" if has_battery_quote else ""
        battery_text = "\n- consulter votre devis batterie lorsqu'il est présent ;" if has_battery_quote else ""
        subject = "SCTD INDUSTRIES — Votre étude photovoltaïque est prête"
        text_content = f"""Bonjour {client_name},

Nous avons le plaisir de vous informer que votre étude photovoltaïque SCTD INDUSTRIES est maintenant disponible.

Vous pouvez consulter votre projet et retrouver les documents qui vous ont été préparés.

Si vous souhaitez donner votre accord, vous pouvez également signer électroniquement votre ou vos devis directement en ligne.

Aucune impression, aucun scan et aucun retour postal ne sont nécessaires.

Consulter mon étude et signer mes devis :
{signature_url}

Depuis votre espace sécurisé, vous pourrez :
- consulter votre devis photovoltaïque ;{battery_text}
- consulter le calepinage de votre installation ;
- consulter les documents contractuels associés ;
- sélectionner le ou les devis que vous souhaitez accepter ;
- signer électroniquement à l'aide d'un code de vérification envoyé par SMS.

Signature simple et sécurisée : votre signature est validée grâce à un code de sécurité personnel envoyé par SMS. Une fois la signature terminée, vous pourrez télécharger votre dossier signé.

Référence de votre dossier :
{project_reference}

Si le bouton ne fonctionne pas, copiez le lien sécurisé ci-dessous dans votre navigateur :
{signature_url}

Nous vous remercions pour votre confiance.

L'équipe SCTD INDUSTRIES

699 Route des 4 Marronniers
74800 Saint-Pierre-en-Faucigny

04 84 80 01 28
contact@sctd.fr

www.sctd.fr"""
        html_content = f"""<!doctype html>
<html lang="fr">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>{subject}</title></head>
<body style="margin:0;padding:0;background:#edf3f1;color:#103f49;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#edf3f1;padding:24px 0;">
        <tr><td align="center">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#ffffff;border:1px solid #c6d8db;border-radius:8px;overflow:hidden;">
                <tr><td style="padding:26px 30px 18px;border-bottom:4px solid #e77c32;">
                    <img src="{logo_url}" alt="SCTD INDUSTRIES" width="150" style="display:block;max-width:150px;height:auto;margin-bottom:18px;">
                    <h1 style="margin:0;color:#103f49;font-size:26px;line-height:1.2;">Votre étude photovoltaïque est prête</h1>
                </td></tr>
                <tr><td style="padding:28px 30px;font-size:16px;line-height:1.55;color:#285961;">
                    <p style="margin:0 0 16px;">Bonjour <strong style="color:#103f49;">{client_name}</strong>,</p>
                    <p style="margin:0 0 16px;">Nous avons le plaisir de vous informer que votre étude photovoltaïque SCTD INDUSTRIES est maintenant disponible.</p>
                    <p style="margin:0 0 16px;">Vous pouvez consulter votre projet et retrouver les documents qui vous ont été préparés.</p>
                    <p style="margin:0 0 22px;">Si vous souhaitez donner votre accord, vous pouvez également signer électroniquement votre ou vos devis directement en ligne.</p>
                    <p style="margin:0 0 24px;"><strong>Aucune impression, aucun scan et aucun retour postal ne sont nécessaires.</strong></p>
                    <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 auto 20px;"><tr><td bgcolor="#e77c32" style="border-radius:6px;text-align:center;">
                        <a href="{signature_url}" style="display:inline-block;padding:16px 24px;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px;line-height:1.25;letter-spacing:.02em;">CONSULTER MON ÉTUDE<br>ET SIGNER MES DEVIS</a>
                    </td></tr></table>
                    <p style="margin:0 0 12px;color:#103f49;font-weight:700;">Depuis votre espace sécurisé, vous pourrez :</p>
                    <ul style="margin:0 0 22px 20px;padding:0;color:#285961;">
                        <li>consulter votre devis photovoltaïque ;</li>
                        {battery_line}
                        <li>consulter le calepinage de votre installation ;</li>
                        <li>consulter les documents contractuels associés ;</li>
                        <li>sélectionner le ou les devis que vous souhaitez accepter ;</li>
                        <li>signer électroniquement à l'aide d'un code de vérification envoyé par SMS.</li>
                    </ul>
                    <div style="border:1px solid #c6d8db;background:#f7fbfa;border-left:5px solid #e77c32;border-radius:6px;padding:15px 16px;margin:0 0 22px;">
                        <p style="margin:0 0 8px;color:#103f49;font-weight:700;">SIGNATURE SIMPLE ET SÉCURISÉE</p>
                        <p style="margin:0;">Votre signature est validée grâce à un code de sécurité personnel envoyé par SMS.</p>
                        <p style="margin:8px 0 0;">Une fois la signature terminée, vous pourrez télécharger votre dossier signé.</p>
                    </div>
                    <p style="margin:0 0 18px;"><strong style="color:#103f49;">Référence de votre dossier :</strong><br>{project_reference}</p>
                    <p style="margin:0 0 8px;font-size:13px;color:#587076;">Si le bouton ne fonctionne pas, copiez le lien sécurisé ci-dessous dans votre navigateur :</p>
                    <p style="margin:0 0 24px;font-size:13px;word-break:break-all;"><a href="{signature_url}" style="color:#103f49;">{signature_url}</a></p>
                    <p style="margin:0 0 4px;">Nous vous remercions pour votre confiance.</p>
                    <p style="margin:0;color:#103f49;font-weight:700;">L'équipe SCTD INDUSTRIES</p>
                </td></tr>
                <tr><td style="padding:18px 30px;background:#f7fbfa;border-top:1px solid #c6d8db;color:#587076;font-size:13px;line-height:1.45;">
                    <strong style="color:#103f49;">SCTD INDUSTRIES</strong><br>
                    699 Route des 4 Marronniers<br>
                    74800 Saint-Pierre-en-Faucigny<br><br>
                    04 84 80 01 28<br>
                    contact@sctd.fr<br>
                    <a href="https://www.sctd.fr" style="color:#103f49;">www.sctd.fr</a>
                </td></tr>
            </table>
        </td></tr>
    </table>
</body></html>"""
        return {"subject": subject, "textContent": text_content, "htmlContent": html_content}


def _signature_public_base_url(payload_base_url: str | None) -> str:
    configured = str(settings.frontend_base_url or "").rstrip("/")
    requested = str(payload_base_url or "").rstrip("/")
    if settings.sctd_env == "production":
        return configured or requested
    return requested or configured


def _send_signature_email(client: Client, signature_url: str, *, project_reference: str, has_battery_quote: bool) -> None:
    if settings.sctd_env != "production":
        return
    payload = _signature_invitation_email_payload(client, signature_url=signature_url, project_reference=project_reference, has_battery_quote=has_battery_quote)
    get_brevo_transactional_service().send_simple_email(to_email=client.email_principal or "", subject=payload["subject"], text_content=payload["textContent"], html_content=payload["htmlContent"])


def _decode_contract_artifacts(payload: dict[str, Any]) -> list[dict[str, Any]]:
    artifacts = []
    for item in payload.get("artifacts") or []:
        try:
            pdf_bytes = base64.b64decode(str(item.get("pdfBase64") or ""), validate=True)
        except Exception as error:
            raise HTTPException(status_code=400, detail={"code": "CONTRACT_DOCUMENT_INVALID", "message": "Artefact PDF invalide."}) from error
        expected_hash = str(item.get("sha256") or "").strip().lower()
        if expected_hash and expected_hash != _sha256(pdf_bytes):
            raise HTTPException(status_code=400, detail={"code": "CONTRACT_DOCUMENT_HASH_MISMATCH", "message": "Hash artefact invalide."})
        artifacts.append({**item, "pdfBytes": pdf_bytes})
    return artifacts


def _archive_contract_package_payload(payload: dict[str, Any], db: Session) -> dict[str, Any]:
    artifacts = _decode_contract_artifacts(payload)
    if payload.get("contractSnapshot"):
        _upsert_identity_snapshot(db, payload.get("contractSnapshot") or {})
    try:
        package = create_ready_contract_document_package_v1(
            db,
            project_id=str(payload.get("projectId") or ""),
            client_id=str(payload.get("clientId") or ""),
            pdf_generation_id=str(payload.get("pdfGenerationId") or ""),
            artifacts=artifacts,
            source_context_hash=str(payload.get("sourceContextHash") or "") or None,
            renderer_version=str(payload.get("rendererVersion") or "") or None,
        )
    except ContractDocumentStorageError as error:
        raise _storage_error(error) from error
    return {"packageId": package.id, "packageVersion": package.package_version, "pdfGenerationId": package.pdf_generation_id, "status": package.status}


@router.post("/packages")
def archive_contract_package(payload: dict[str, Any], request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    if _should_forward_signature_to_render(request):
        enriched = {**payload, "contractSnapshot": _identity_snapshot(db, project_id=str(payload.get("projectId") or ""), client_id=str(payload.get("clientId") or ""))}
        return _render_internal_post("/api/internal/signature/packages", enriched)
    return _archive_contract_package_payload(payload, db)


@internal_router.get("/preflight")
def internal_signature_preflight(request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    _require_internal_token(request)
    tables = set(inspect(db.get_bind()).get_table_names())
    required = {
        "contract_document_packages_v1": "ContractDocumentPackageV1",
        "contract_documents_v1": "ContractDocumentV1",
        "signature_requests_v1": "SignatureRequestV1",
        "signed_contract_packages_v1": "SignedContractPackageV1",
        "signed_package_deliveries_v1": "SignedPackageDeliveryV1",
    }
    return {"ok": True, "runtimeEnvironment": settings.sctd_env, "database": str(db.get_bind().url).split("@")[-1], "tables": {label: table in tables for table, label in required.items()}, "packageCreatable": all(table in tables for table in required), "signatureRequestCreatable": "signature_requests_v1" in tables, "tokenCreated": False}


@internal_router.post("/packages")
def internal_archive_contract_package(payload: dict[str, Any], request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    _require_internal_token(request)
    if payload.get("dryRun") is True:
        artifacts = _decode_contract_artifacts(payload)
        types = {str(item.get("documentType") or "") for item in artifacts}
        required = {"SOLAR_QUOTE", "TERMS_AND_CONDITIONS", "WITHDRAWAL_FORM", "LAYOUT_PAGE"}
        return {"ok": required.issubset(types), "dryRun": True, "artifactCount": len(artifacts), "requiredPresent": required.issubset(types), "hashesVerified": True, "packageCreated": False}
    existing = db.execute(select(ContractDocumentPackageV1).where(ContractDocumentPackageV1.project_id == str(payload.get("projectId") or "")).where(ContractDocumentPackageV1.pdf_generation_id == str(payload.get("pdfGenerationId") or ""))).scalar_one_or_none()
    if existing and existing.status == "READY":
        return {"packageId": existing.id, "packageVersion": existing.package_version, "pdfGenerationId": existing.pdf_generation_id, "status": existing.status, "idempotent": True}
    return _archive_contract_package_payload(payload, db)


@internal_router.post("/requests")
def internal_create_request(payload: dict[str, Any], request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    _require_internal_token(request)
    if payload.get("dryRun") is True:
        package = db.get(ContractDocumentPackageV1, str(payload.get("packageId") or ""))
        return {"ok": bool(package and package.status == "READY"), "dryRun": True, "signatureRequestCreated": False, "tokenCreated": False, "packageStatus": package.status if package else None}
    return _create_signature_request_payload(payload, db)


def _send_signed_contract_package(recipient_type: str, email: str, subject: str, body: str, archive: bytes, filename: str) -> dict[str, Any]:
    if settings.sctd_env != "production":
        logger.info("[SIGNED_PACKAGE_DELIVERY_LOCAL] recipient=%s email=%s files=%s", recipient_type, email, filename)
        return {"messageId": f"local-{recipient_type.lower()}"}
    service = get_brevo_transactional_service()
    return service.send_transactional_email(
        to_email=email,
        subject=subject,
        html_content=f"<p>{body.replace(chr(10), '<br>')}</p>",
        text_content=body,
        pdf_bytes=archive,
        pdf_filename=filename,
    )


@router.post("/requests")
def create_request(payload: dict[str, Any], request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    if _should_forward_signature_to_render(request):
        return _render_internal_post("/api/internal/signature/requests", payload)
    return _create_signature_request_payload(payload, db)


def _create_signature_request_payload(payload: dict[str, Any], db: Session) -> dict[str, Any]:
    try:
        signature_request, token = create_signature_request_from_package_v1(db, package_id=str(payload.get("packageId") or ""), project_id=str(payload.get("projectId") or ""), client_id=str(payload.get("clientId") or ""))
    except SignatureError as error:
        raise _error(error) from error
    base_url = _signature_public_base_url(payload.get("publicBaseUrl"))
    signature_url = f"{base_url}/signature/{token}"
    client = db.get(Client, signature_request.client_id)
    project = db.get(Projet, signature_request.project_id)
    has_battery_quote = db.execute(select(SignatureDocumentV1).where(SignatureDocumentV1.signature_request_id == signature_request.id).where(SignatureDocumentV1.quote_type == "BATTERY").where(SignatureDocumentV1.is_signable == True)).scalar_one_or_none() is not None  # noqa: E712
    _send_signature_email(client, signature_url, project_reference=project.reference if project else signature_request.project_id, has_battery_quote=has_battery_quote)
    return {"requestId": signature_request.id, "status": signature_request.status, "expiresAt": signature_request.expires_at.isoformat(), "signatureUrl": signature_url}


@router.get("/public/{token}")
def public_request(token: str, db: Session = Depends(get_db)) -> dict[str, Any]:
    try:
        payload = open_signature_request_v1(db, token)
        payload["signedPackageAvailable"] = payload.get("status") == "SIGNED" and signed_contract_package_available_v1(db, signature_request_id=str(payload.get("requestId") or ""))
        payload["signedPackageUrl"] = f"/api/signature/public/{token}/signed-package" if payload["signedPackageAvailable"] else None
        return payload
    except SignatureError as error:
        raise _error(error) from error


@router.get("/public/{token}/signed-package")
def public_signed_package(token: str, db: Session = Depends(get_db)) -> Response:
    try:
        signature_request = _request_for_token(db, token, allow_signed=True)
        if signature_request.status != "SIGNED":
            raise SignedContractPackageError("Demande de signature non finalisée.", "SIGNED_PACKAGE_REQUEST_NOT_READY")
        package, payload = read_signed_contract_package_v1(db, signature_request_id=signature_request.id)
        if package.contract_document_package_id != signature_request.contract_document_package_id or package.project_id != signature_request.project_id or package.client_id != signature_request.client_id:
            raise SignedContractPackageError("Package signé incohérent.", "SIGNED_PACKAGE_BINDING_MISMATCH")
    except SignatureError as error:
        raise _error(error) from error
    except SignedContractPackageError as error:
        raise _signed_package_error(error) from error
    filename = signed_contract_client_filename_v1(db, signature_request_id=signature_request.id)
    return Response(content=payload, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.post("/public/{token}/otp")
def request_otp(token: str, payload: dict[str, Any], db: Session = Depends(get_db)) -> dict[str, Any]:
    try:
        return issue_otp_v1(db, token, str(payload.get("channel") or "SMS"), send_otp=_send_otp)
    except SignatureError as error:
        raise _error(error) from error


@router.post("/public/{token}/complete")
def complete_request(token: str, payload: dict[str, Any], request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    try:
        result = complete_signature_v1(db, token, selected_document_ids=list(payload.get("documentIds") or []), otp_code=str(payload.get("otpCode") or ""), consent_accepted=payload.get("consentAccepted") is True, request_ip=request.client.host if request.client else None, user_agent=request.headers.get("user-agent"))
        signature_request = _request_for_token(db, token, require_active=False)
        result["success"] = True
        result["signatureStatus"] = signature_request.status
        result["deliveryStatus"] = "SKIPPED"
        if signature_request.contract_document_package_id:
            try:
                result["deliveries"] = [
                    {"recipientType": row.recipient_type, "status": row.status, "sentAt": row.sent_at.isoformat() if row.sent_at else None}
                    for row in send_signed_contract_package_v1(
                        db,
                        signature_request_id=signature_request.id,
                        send=_send_signed_contract_package,
                    )
                ]
                result["deliveryStatus"] = "SENT" if all(row["status"] == "SENT" for row in result["deliveries"]) else "FAILED"
            except Exception as error:
                logger.warning("[SIGNED_PACKAGE_DELIVERY] signature_request=%s error=%s", signature_request.id, error)
                result["deliveryStatus"] = "FAILED"
        return result
    except SignatureError as error:
        raise _error(error) from error


@router.get("/public/{token}/documents/{document_id}")
def public_document(token: str, document_id: str, signed: bool = False, db: Session = Depends(get_db)) -> Response:
    try:
        signature_request = _request_for_token(db, token, require_active=not signed)
    except SignatureError as error:
        raise _error(error) from error
    document = db.execute(select(SignatureDocumentV1).where(SignatureDocumentV1.id == document_id).where(SignatureDocumentV1.signature_request_id == signature_request.id)).scalar_one_or_none()
    if document is None:
        raise HTTPException(status_code=404, detail={"code": "DOCUMENT_NOT_FOUND", "message": "Document introuvable."})
    content = document.signed_pdf_bytes if signed else document.pdf_bytes
    if signed and (document.status != "SIGNED" or not content):
        raise HTTPException(status_code=404, detail={"code": "SIGNED_DOCUMENT_NOT_FOUND", "message": "Document signé indisponible."})
    return Response(content=content, media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="devis-{document.quote_type.lower()}{"-signe" if signed else ""}.pdf"'})