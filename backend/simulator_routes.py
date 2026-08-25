"""Routes publiques du simulateur SCTD — aucune dépendance métier interne."""

import json as _json
import hashlib as _hashlib
import re as _re
import time as _time
import logging
from uuid import uuid4
from hmac import compare_digest
from datetime import datetime, timezone
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from backend.database import get_db

router = APIRouter()
logger = logging.getLogger(__name__)


def _mask_phone_v1(phone: str) -> str:
    digits = _re.sub(r"\D", "", str(phone or ""))
    if digits.startswith("33") and len(digits) >= 10:
        return f"+33{digits[2:6]}****{digits[-4:]}"
    if digits.startswith("0") and len(digits) >= 10:
        return f"+33{digits[1:5]}****{digits[-4:]}"
    return "[redacted]"


def _trigger_simulator_sms_v1(*, submission_id: str, phone: str, first_name: str) -> dict[str, Any]:
    from backend.integrations.brevo_transactional_service import BrevoServiceError, get_brevo_transactional_service

    service = get_brevo_transactional_service()
    if not phone:
        logger.warning("[SMS_TRIGGER] %s triggered=false reason=phone_missing", submission_id)
        return {"status": "skipped", "reason": "phone_missing"}
    logger.info("[SMS_TRIGGER] %s triggered=true provider=Brevo phone=%s", submission_id, _mask_phone_v1(phone))
    content = f"Bonjour {first_name}, votre demande SCTD a bien ete recue. Notre equipe vous recontactera prochainement."
    try:
        result = service.send_transactional_sms(to_phone=phone, content=content)
        logger.info("[SMS_PROVIDER_RESPONSE] %s provider=Brevo httpStatus=%s providerMessageId=%s providerStatus=%s errorCode=%s", submission_id, result.get("providerHttpStatus"), result.get("messageId") or "", result.get("providerStatus") or result.get("status") or "", result.get("errorCode") or "")
        return result
    except BrevoServiceError as error:
        logger.error("[SMS_PROVIDER_RESPONSE] %s provider=Brevo httpStatus=%s providerMessageId= providerStatus=failed errorCode=%s errorMessage=%s", submission_id, error.status_code, error.code, str(error))
        return {"status": "failed", "provider": "Brevo", "providerHttpStatus": error.status_code, "errorCode": error.code, "errorMessage": str(error)}
    except Exception as error:
        logger.exception("[SMS_PROVIDER_RESPONSE] %s provider=Brevo providerStatus=failed errorCode=UNEXPECTED_SMS_ERROR errorMessage=%s", submission_id, str(error))
        return {"status": "failed", "provider": "Brevo", "errorCode": "UNEXPECTED_SMS_ERROR", "errorMessage": str(error)}

_ALLOWED_FUNNEL_EVENTS = {
    "landing_view",
    "address_started",
    "address_validated",
    "roof_selected",
    "configuration_completed",
    "result_viewed",
    "contact_started",
    "prospect_submitted",
}

# ── Rate limiting en mémoire (reset au redémarrage) ──────────────────────────
_PROSPECT_IP_RATE: dict[str, list[float]] = {}
_RATE_WINDOW_S = 300
_RATE_MAX = 5


def _check_rate_limit(client_ip: str) -> bool:
    now = _time.monotonic()
    timestamps = [t for t in _PROSPECT_IP_RATE.get(client_ip, []) if now - t < _RATE_WINDOW_S]
    if len(timestamps) >= _RATE_MAX:
        return True
    timestamps.append(now)
    _PROSPECT_IP_RATE[client_ip] = timestamps
    return False


def _require_internal_token(request: Request) -> None:
    from backend.config import settings
    expected = getattr(settings, "internal_api_token", "") or ""
    if not expected:
        raise HTTPException(status_code=503, detail="API interne non configurée.")
    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Authorization Bearer requis.",
                            headers={"WWW-Authenticate": "Bearer"})
    token = auth[7:]
    if not compare_digest(token, expected):
        raise HTTPException(status_code=403, detail="Token d'accès invalide.")


# ── Health check ──────────────────────────────────────────────────────────────

@router.get("/simulator/health", tags=["simulator"])
def simulator_health_check() -> dict[str, str]:
    return {"status": "ok", "service": "sctd-public-simulator"}


@router.post("/simulator/funnel-event", tags=["simulator"], status_code=202)
async def simulator_funnel_event_route(request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    from backend.models import SimulatorFunnelEventV1
    from sqlalchemy import select

    # En test local, init_db peut être neutralisé: on s'assure que la table existe.
    SimulatorFunnelEventV1.__table__.create(bind=db.get_bind(), checkfirst=True)

    body = await request.json()
    event_name = str(body.get("eventName") or "").strip()
    session_id = str(body.get("sessionId") or "").strip()
    if event_name not in _ALLOWED_FUNNEL_EVENTS:
        raise HTTPException(status_code=422, detail="eventName invalide.")
    if not session_id:
        raise HTTPException(status_code=422, detail="sessionId requis.")

    existing = db.execute(
        select(SimulatorFunnelEventV1)
        .where(SimulatorFunnelEventV1.event_name == event_name)
        .where(SimulatorFunnelEventV1.session_id == session_id)
        .limit(1)
    ).scalar_one_or_none()
    if existing:
        return {"ok": True, "accepted": False, "deduplicated": True}

    client_ip = request.client.host if request.client else ""
    ip_hash = _hashlib.sha256(client_ip.encode("utf-8")).hexdigest()[:32] if client_ip else None
    row = SimulatorFunnelEventV1(
        event_name=event_name,
        session_id=session_id[:128],
        utm_source=str(body.get("utmSource") or "")[:160] or None,
        utm_medium=str(body.get("utmMedium") or "")[:160] or None,
        utm_campaign=str(body.get("utmCampaign") or "")[:200] or None,
        utm_content=str(body.get("utmContent") or "")[:200] or None,
        utm_term=str(body.get("utmTerm") or "")[:200] or None,
        client_ip_hash=ip_hash,
    )
    db.add(row)
    db.commit()
    return {"ok": True, "accepted": True}


@router.get("/internal/simulator/funnel-stats", tags=["internal"], include_in_schema=False)
async def simulator_funnel_stats_route(request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    from backend.models import SimulatorFunnelEventV1
    from sqlalchemy import func, select

    _require_internal_token(request)

    # Même garantie côté endpoint de lecture.
    SimulatorFunnelEventV1.__table__.create(bind=db.get_bind(), checkfirst=True)

    counts: dict[str, int] = {name: 0 for name in _ALLOWED_FUNNEL_EVENTS}
    rows = db.execute(
        select(SimulatorFunnelEventV1.event_name, func.count(SimulatorFunnelEventV1.id))
        .group_by(SimulatorFunnelEventV1.event_name)
    ).all()
    for event_name, count_value in rows:
        if event_name in counts:
            counts[event_name] = int(count_value or 0)
    return {"ok": True, "counts": counts}


# ── Proxy PVGIS ───────────────────────────────────────────────────────────────

@router.get("/production/pvgis-v1/calc", tags=["production"])
async def production_pvgis_v1_calc_route(
    lat: float = Query(..., ge=-90, le=90),
    lon: float = Query(..., ge=-180, le=180),
    peakpower: float = Query(..., gt=0),
    loss: float = Query(default=5, ge=0, le=100),
    angle: float = Query(..., ge=0, le=90),
    aspect: float = Query(..., ge=-180, le=180),
    pvtechchoice: str = Query(default="crystSi"),
    mountingplace: str = Query(default="building"),
    raddatabase: str = Query(default="PVGIS-SARAH2"),
    usehorizon: int = Query(default=1, ge=0, le=1),
    optimalinclination: int = Query(default=0, ge=0, le=1),
    optimalangles: int = Query(default=0, ge=0, le=1),
    outputformat: str = Query(default="json"),
) -> dict[str, Any]:
    endpoint = "https://re.jrc.ec.europa.eu/api/v5_2/PVcalc"
    candidate_databases: list[str] = []
    for value in [raddatabase, "PVGIS-SARAH2", "PVGIS-ERA5"]:
        normalized = str(value or "").strip()
        if normalized and normalized not in candidate_databases:
            candidate_databases.append(normalized)

    attempts: list[dict[str, Any]] = []
    async with httpx.AsyncClient(timeout=25.0) as client:
        for db_name in candidate_databases:
            params = {
                "lat": f"{lat:.6f}",
                "lon": f"{lon:.6f}",
                "peakpower": f"{peakpower:.4f}",
                "loss": f"{loss:.2f}",
                "angle": f"{angle:.2f}",
                "aspect": f"{aspect:.2f}",
                "pvtechchoice": pvtechchoice,
                "mountingplace": mountingplace,
                "raddatabase": db_name,
                "usehorizon": str(int(usehorizon)),
                "optimalinclination": str(int(optimalinclination)),
                "optimalangles": str(int(optimalangles)),
                "outputformat": outputformat,
            }
            try:
                resp = await client.get(endpoint, params=params)
                if resp.status_code == 200:
                    data = resp.json()
                    if "outputs" in data:
                        uplift = 1.10
                        try:
                            e_y = data["outputs"]["totals"]["fixed"]["E_y"]
                            data["outputs"]["totals"]["fixed"]["E_y_sctd"] = round(e_y * uplift, 2)
                        except (KeyError, TypeError):
                            pass
                        return data
                attempts.append({"db": db_name, "status": resp.status_code})
            except Exception as exc:
                attempts.append({"db": db_name, "error": str(exc)})

    raise HTTPException(status_code=503, detail={"message": "PVGIS indisponible.", "attempts": attempts})


# ── Liste prospects simulateur ────────────────────────────────────────────────

@router.get("/simulator/prospects", tags=["simulator"])
async def simulator_prospects_list_route(db: Session = Depends(get_db)) -> dict[str, Any]:
    from backend.models import Client, CrmClientProfile
    from sqlalchemy import select

    rows_q = db.execute(
        select(Client, CrmClientProfile)
        .join(CrmClientProfile, CrmClientProfile.client_id == Client.id)
        .where(CrmClientProfile.lead_origin == "simulateur-solaire")
        .order_by(CrmClientProfile.date_creation.desc())
        .limit(200)
    ).all()

    prospects = []
    for client, profile in rows_q:
        sim_data: dict = {}
        if profile.validated_fields_json:
            try:
                sim_data = _json.loads(profile.validated_fields_json)
            except Exception:
                pass
        callback = sim_data.get("callbackRequested", False)
        status_val = "À rappeler" if callback else "Nouveau"
        if profile.workflow_status and profile.workflow_status not in ("Prospect",):
            status_val = profile.workflow_status
        prospects.append({
            "id": f"sim-{client.id}",
            "clientId": client.id,
            "source": "simulateur-solaire",
            "created_at": profile.date_creation.isoformat() if profile.date_creation else None,
            "status": status_val,
            "first_name": client.prenom or "",
            "last_name": client.nom or "",
            "name": f"{client.prenom or ''} {client.nom or ''}".strip(),
            "email": client.email_principal or "",
            "phone": client.telephone_principal or "",
            "address": sim_data.get("address", ""),
            "postal_code": sim_data.get("postalCode", ""),
            "city": sim_data.get("city", ""),
            "annual_consumption_kwh": sim_data.get("annualConsumptionKwh"),
            "roof_type": sim_data.get("roofType", ""),
            "electrical_phase": "Monophasee" if sim_data.get("phasing") == "mono" else "Triphasee" if sim_data.get("phasing") == "tri" else "",
            "comment": profile.notes or "",
            "callback_requested": callback,
            "pdl_prm": sim_data.get("pdlPrm") or "",
            "enedis_consent": bool(sim_data.get("enedisConsent")),
            "enedis_consent_at": sim_data.get("enedisConsentAt"),
            "imported_into_sctd": profile.workflow_status not in ("Prospect", None),
            "sctd_client_id": client.id,
            "simulation_snapshot": sim_data,
        })
    return {"rows": prospects, "count": len(prospects), "source": "simulateur-solaire"}


# ── Mise à jour statut prospect ───────────────────────────────────────────────

@router.post("/simulator/prospect/status", tags=["simulator"])
async def simulator_prospect_status_route(request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    from backend.models import CrmClientProfile
    from sqlalchemy import select

    body = await request.json()
    client_id = str(body.get("clientId") or "").strip()
    new_status = str(body.get("status") or "").strip()
    if not client_id or not new_status:
        raise HTTPException(status_code=422, detail="clientId et status requis.")
    profile = db.execute(
        select(CrmClientProfile).where(CrmClientProfile.client_id == client_id).limit(1)
    ).scalar_one_or_none()
    if not profile:
        raise HTTPException(status_code=404, detail="Profil non trouvé.")
    profile.workflow_status = new_status
    profile.date_modification = datetime.now(timezone.utc)
    db.commit()
    return {"ok": True, "clientId": client_id, "status": new_status}


# ── API interne serveur-à-serveur ─────────────────────────────────────────────

@router.get("/internal/simulator/prospects", tags=["internal"], include_in_schema=False)
async def internal_simulator_prospects_route(
    request: Request,
    since: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    _require_internal_token(request)
    from backend.models import Client, CrmClientProfile
    from backend.simulator_sync_service import build_internal_simulator_prospect_payloads
    from sqlalchemy import select

    stmt = (
        select(Client, CrmClientProfile)
        .join(CrmClientProfile, CrmClientProfile.client_id == Client.id)
        .where(CrmClientProfile.lead_origin == "simulateur-solaire")
        .order_by(CrmClientProfile.date_modification.desc(), CrmClientProfile.date_creation.desc())
        .limit(limit)
    )
    if since:
        try:
            since_value = since.strip()
            if since_value.endswith("Z"):
                since_value = since_value[:-1] + "+00:00"
            since_dt = datetime.fromisoformat(since_value)
            if since_dt.tzinfo is None:
                since_dt = since_dt.replace(tzinfo=timezone.utc)
            else:
                since_dt = since_dt.astimezone(timezone.utc)
            stmt = stmt.where(
                (CrmClientProfile.date_creation >= since_dt)
                | (CrmClientProfile.date_modification >= since_dt)
            )
        except ValueError:
            raise HTTPException(status_code=422, detail="Paramètre 'since' invalide.")

    rows = db.execute(stmt).all()
    prospects = []
    for client, profile in rows:
        prospects.extend(build_internal_simulator_prospect_payloads(client, profile))
    return {"ok": True, "count": len(prospects), "prospects": prospects}


# ── Création prospect ─────────────────────────────────────────────────────────

@router.post("/simulator/prospect", tags=["simulator"], status_code=201)
async def simulator_prospect_route(request: Request, db: Session = Depends(get_db)) -> dict[str, Any]:
    submission_id = f"SIM-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}-{uuid4().hex[:10]}"
    client_ip = request.client.host if request.client else "unknown"
    if _check_rate_limit(client_ip):
        raise HTTPException(status_code=429, detail="Trop de soumissions. Réessayez dans quelques minutes.")

    try:
        body = await request.json()
    except Exception:
        raise HTTPException(status_code=422, detail="Corps JSON invalide.") from None

    if len(str(body)) > 8000:
        raise HTTPException(status_code=413, detail="Payload trop volumineux.")

    if body.get("website") or body.get("url") or body.get("_hp"):
        raise HTTPException(status_code=422, detail="Soumission refusée.")

    first_name = str(body.get("firstName") or "").strip()[:80]
    last_name = str(body.get("lastName") or "").strip()[:80]
    phone = str(body.get("phone") or "").strip()[:30]
    email = str(body.get("email") or "").strip()[:120] or None
    address = str(body.get("address") or "").strip()[:200]
    postal_code = str(body.get("postalCode") or body.get("postcode") or body.get("postal_code") or "").strip()[:16] or None
    city = str(body.get("city") or body.get("municipality") or body.get("locality") or "").strip()[:120] or None
    comment = str(body.get("comment") or "").strip()[:2000]
    callback_requested = bool(body.get("callbackRequested"))
    pdl_prm = str(body.get("pdlPrm") or body.get("pdl_prm") or "").strip()[:64] or None
    enedis_consent = bool(body.get("enedisConsent") or body.get("enedis_consent"))
    enedis_consent_at = datetime.now(timezone.utc).isoformat() if enedis_consent else None

    if phone and not _re.search(r'\d{6,}', phone.replace(" ", "").replace("-", "").replace(".", "")):
        raise HTTPException(status_code=422, detail="Numéro de téléphone invalide.")
    if email and not _re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]{2,}", email):
        raise HTTPException(status_code=422, detail="Adresse email invalide.")
    if not first_name or not phone:
        raise HTTPException(status_code=422, detail="firstName et phone sont obligatoires.")
    if not last_name:
        last_name = "Prospect"

    simulation_snapshot = {
        "createdAt": body.get("createdAt"),
        "address": address,
        "clientComment": comment,
        "latitude": body.get("latitude"),
        "longitude": body.get("longitude"),
        "roofLatitude": body.get("roofLatitude") or body.get("latitude"),
        "roofLongitude": body.get("roofLongitude") or body.get("longitude"),
        "roofMapZoom": body.get("roofMapZoom"),
        "roofMapCenterLatitude": body.get("roofMapCenterLatitude"),
        "roofMapCenterLongitude": body.get("roofMapCenterLongitude"),
        "roofAzimuthDegrees": body.get("roofAzimuthDegrees"),
        "roofOrientationLabel": body.get("roofOrientationLabel"),
        "roofAzimuth": body.get("roofAzimuth") or body.get("roofAzimuthDegrees") or body.get("azimuthDeg"),
        "roofOrientation": body.get("roofOrientation") or body.get("roofOrientationLabel") or body.get("azimuthLabel"),
        "roofPitchDegrees": body.get("roofPitchDegrees"),
        "roofSurface": body.get("roofSurface"),
        "annualConsumptionKwh": 0 if body.get("annualConsumptionKwh") in (None, "") else body.get("annualConsumptionKwh"),
        "monthlyElectricityBillEuro": 0 if body.get("monthlyElectricityBillEuro") in (None, "") else body.get("monthlyElectricityBillEuro"),
        "phasing": body.get("phasing"),
        "roofType": body.get("roofType"),
        "batteryEnabled": body.get("batteryEnabled"),
        "recommendedPowerKwc": body.get("recommendedPowerKwc"),
        "panelProductId": body.get("panelProductId"),
        "panelWp": body.get("panelWp", 500),
        "panelCount": body.get("panelCount"),
        "estimatedProductionKwhYear": body.get("estimatedProductionKwhYear"),
        "energyValueEurPerKwh": body.get("energyValueEurPerKwh", 0.24),
        "potentialAnnualSavingEur": body.get("potentialAnnualSavingEur"),
        "estimatedPriceTtc": body.get("estimatedPriceTtc"),
        "productionSource": body.get("productionSource"),
        "callbackRequested": callback_requested,
        "utmSource": body.get("utmSource"),
        "utmCampaign": body.get("utmCampaign"),
        "utmMedium": body.get("utmMedium"),
        "utmContent": body.get("utmContent"),
        "utmTerm": body.get("utmTerm"),
        "remoteSimulatorProspectId": body.get("prospectId"),
        "powerKwc": body.get("powerKwc") or body.get("recommendedPowerKwc"),
        "annualProductionKwh": body.get("annualProductionKwh") or body.get("estimatedProductionKwhYear"),
        "priceTtc": body.get("priceTtc") or body.get("estimatedPriceTtc"),
        "azimuthDeg": body.get("azimuthDeg") or body.get("roofAzimuthDegrees"),
        "azimuthLabel": body.get("azimuthLabel") or body.get("roofOrientationLabel"),
        "tiltDeg": body.get("tiltDeg") or body.get("roofPitchDegrees"),
        "saving": body.get("saving") or body.get("annualSavingEuro") or body.get("potentialAnnualSavingEur"),
        "postalCode": postal_code,
        "city": city,
        "pdlPrm": pdl_prm,
        "enedisConsent": enedis_consent,
        "enedisConsentAt": enedis_consent_at,
    }

    m = _re.search(r"\b(\d{5})\b\s*([A-Za-zÀ-ÖØ-öø-ÿ'\- ]+)$", address)
    if m and not simulation_snapshot["postalCode"]:
        simulation_snapshot["postalCode"] = m.group(1)
    if m and not simulation_snapshot["city"]:
        simulation_snapshot["city"] = m.group(2).strip()

    sim_notes = (
        f"=== SIMULATION SCTD V40 ===\n"
        f"Source: simulateur-solaire\n"
        f"Adresse: {address or 'Non renseignée'}\n"
        f"GPS adresse: {body.get('latitude')}, {body.get('longitude')}\n"
        f"GPS toiture: {simulation_snapshot.get('roofLatitude')}, {simulation_snapshot.get('roofLongitude')}\n"
        f"Orientation: {simulation_snapshot.get('azimuthLabel')} ({simulation_snapshot.get('azimuthDeg')}°)\n"
        f"Inclinaison: {simulation_snapshot.get('tiltDeg')}°\n"
        f"Puissance: {simulation_snapshot.get('powerKwc')} kWc — {simulation_snapshot.get('panelCount')} panneaux\n"
        f"Projet: {comment or 'Non communiqué'}\n"
        f"Production: {simulation_snapshot.get('annualProductionKwh')} kWh/an\n"
        f"Économie: {simulation_snapshot.get('saving')} €/an\n"
        f"Prix TTC: {simulation_snapshot.get('priceTtc')} €\n"
        f"Consommation: {simulation_snapshot.get('annualConsumptionKwh')} kWh/an\n"
        f"Branchement: {simulation_snapshot.get('phasing')}\n"
        f"Batterie: {'Oui (15,36 kWh)' if simulation_snapshot.get('batteryEnabled') else 'Non'}\n"
        f"Toiture: {simulation_snapshot.get('roofType')}\n"
        f"Rappel demandé: {'OUI' if callback_requested else 'Non'}\n"
        f"Source PVGIS: {body.get('productionSource', 'SCTD-engine')}"
    )

    from backend.models import Client, CrmClientProfile
    from sqlalchemy import select, or_

    possible_duplicate = False
    duplicate_client_id: str | None = None
    if email or phone:
        conditions = []
        if email:
            conditions.append(Client.email_principal == email)
        if phone:
            conditions.append(Client.telephone_principal == phone)
        existing = db.execute(select(Client).where(or_(*conditions)).limit(1)).scalar_one_or_none()
        if existing:
            possible_duplicate = True
            duplicate_client_id = existing.id

    simulation_snapshot["possibleDuplicate"] = possible_duplicate
    simulation_snapshot["duplicateClientId"] = duplicate_client_id

    from backend.schemas import ClientCreate
    from backend.services import create_client
    from backend.models import ClientType as _ClientType

    client_data = ClientCreate(
        prenom=first_name,
        nom=last_name,
        telephone_principal=phone,
        email_principal=email,
        type_client=_ClientType.PARTICULIER,
    )
    try:
        result = create_client(db, client_data)
    except Exception as err:
        raise HTTPException(status_code=500, detail=f"Erreur création prospect CRM: {err}") from None

    client_id = result.id
    project_id: str | None = None
    try:
        project_id = result.etudes[0].projet.id if result.etudes else None
    except Exception:
        pass

    if client_id:
        try:
            profile = db.execute(
                select(CrmClientProfile).where(CrmClientProfile.client_id == client_id).limit(1)
            ).scalar_one_or_none()
            if profile is None:
                profile = CrmClientProfile(client_id=client_id)
                db.add(profile)
            annual_consumption = simulation_snapshot.get("annualConsumptionKwh")
            profile.annual_consumption_kwh = 0 if annual_consumption in (None, "") else int(annual_consumption)
            profile.housing_type = str(simulation_snapshot.get("roofType") or "").capitalize() or None
            profile.meter_type = ("Monophasee" if simulation_snapshot.get("phasing") == "mono"
                                  else "Triphasee" if simulation_snapshot.get("phasing") == "tri" else None)
            profile.notes = sim_notes
            profile.lead_origin = "simulateur-solaire"
            profile.last_updated_by = "simulator-v1"
            profile.workflow_status = "À rappeler" if callback_requested else "Nouveau"
            simulation_snapshot["remoteSimulatorProspectId"] = str(
                simulation_snapshot.get("remoteSimulatorProspectId") or client_id
            )
            profile.validated_fields_json = _json.dumps(
                {**simulation_snapshot, "simulations": [simulation_snapshot]}, ensure_ascii=False)
            profile.date_modification = datetime.now(timezone.utc)
            db.commit()
        except Exception:
            pass

    sms_result = _trigger_simulator_sms_v1(submission_id=submission_id, phone=phone, first_name=first_name)
    logger.info("[SIMULATOR_SUBMISSION] submissionId=%s created=true phonePresent=%s phoneNormalized=%s crmSync=true smsRequested=%s", submission_id, bool(phone), _mask_phone_v1(phone), sms_result.get("status") != "skipped")
    return {
        "ok": True,
        "clientId": client_id,
        "projectId": project_id,
        "isDuplicate": bool(possible_duplicate),
        "possibleDuplicate": bool(possible_duplicate),
        "duplicateClientId": duplicate_client_id,
        "submissionId": submission_id,
        "sms": sms_result,
        "message": f"Prospect {first_name} {last_name} enregistré avec succès.",
        "simulationData": {
            "powerKwc": simulation_snapshot.get("powerKwc"),
            "annualProductionKwh": simulation_snapshot.get("annualProductionKwh"),
            "priceTtc": simulation_snapshot.get("priceTtc"),
        },
    }
