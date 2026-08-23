"""Synchronisation serveur-a-serveur des prospects du simulateur public."""

import hashlib
import json
import re
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy import or_, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from backend.config import settings
from backend.models import Client, ClientType, CrmClientProfile, SimulatorDeletedProspectV1, SimulatorSyncStateV1
from backend.schemas import AddressUpdate, ClientCreate
from backend.services import create_client, update_project_address


def _parse_iso_datetime(value: str | None) -> datetime | None:
    text = str(value or "").strip()
    if not text:
        return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _iso_utc(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc).isoformat()


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _to_optional_float(value: Any) -> float | None:
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


def _to_optional_int(value: Any) -> int | None:
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    digits = "".join(ch for ch in text if ch.isdigit() or ch in {"-", "+"})
    if not digits:
        return None
    try:
        return int(digits)
    except (TypeError, ValueError):
        return None


def _compact(value: Any) -> str:
    text = str(value or "").strip().lower()
    text = re.sub(r"[’'`´]", "", text)
    text = re.sub(r"[^a-z0-9]+", "", text)
    return text


def _extract_postal_city_from_address(address: Any) -> tuple[str | None, str | None]:
    raw = str(address or "").strip()
    if not raw:
        return None, None
    match = re.search(r"\b(\d{5})\b\s*(.+)$", raw)
    if not match:
        return None, None
    postal = str(match.group(1) or "").strip() or None
    city_raw = str(match.group(2) or "").strip()
    # Tolere une ponctuation/guillemets parasites autour du nom de ville (ex: "76290 «Montivilliers").
    city_cleaned = re.sub(r"^[«»\"“”'’.,;:!?()\-]+|[«»\"“”'’.,;:!?()\-]+$", "", city_raw).strip()
    city = city_cleaned if city_cleaned and re.fullmatch(r"[A-Za-zÀ-ÖØ-öø-ÿ'\- ]+", city_cleaned) else None
    return postal, city


def _compose_full_address_line(address: Any, postal_code: Any, city: Any) -> str:
    base = str(address or "").strip()
    cp = str(postal_code or "").strip()
    locality = str(city or "").strip()

    if not base:
        return " ".join([part for part in (cp, locality) if part]).strip()
    if not cp and not locality:
        return base

    tail = f"{cp} {locality}".strip()
    if tail and tail.lower() in base.lower():
        return base
    return f"{base}, {tail}".strip().strip(",")


def _extract_client_comment(payload: dict[str, Any], sim: dict[str, Any]) -> str:
    for source in (sim, payload):
        if not isinstance(source, dict):
            continue
        for key in ("clientComment", "comment", "comments", "commentaire", "message", "customerComment", "projectComment"):
            value = str(source.get(key) or "").strip()
            if value:
                return value[:2000]
    return ""


def _build_simulation_snapshot(payload: dict[str, Any]) -> dict[str, Any]:
    sim = payload.get("simulationSnapshot") or payload.get("simulation") or {}
    top_roof_azimuth = payload.get("roofAzimuth") or payload.get("roofAzimuthDegrees") or payload.get("azimuthDeg")
    top_roof_orientation = payload.get("roofOrientation") or payload.get("roofOrientationLabel") or payload.get("azimuthLabel")
    top_roof_lat = payload.get("roofLatitude") or payload.get("latitude")
    top_roof_lon = payload.get("roofLongitude") or payload.get("longitude")
    address_raw = (
        payload.get("address")
        or sim.get("address")
        or sim.get("addressLine")
        or sim.get("formattedAddress")
        or ""
    )
    postal_code = (
        payload.get("postalCode")
        or sim.get("postalCode")
        or sim.get("postcode")
        or sim.get("postal_code")
    )
    city = (
        payload.get("city")
        or sim.get("city")
        or sim.get("municipality")
        or sim.get("locality")
    )

    if not postal_code or not city:
        parsed_postal, parsed_city = _extract_postal_city_from_address(address_raw)
        postal_code = postal_code or parsed_postal
        city = city or parsed_city

    normalized_address = _compose_full_address_line(address_raw, postal_code, city)

    return {
        "powerKwc": sim.get("powerKwc"),
        "clientComment": _extract_client_comment(payload, sim),
        "panelCount": sim.get("panelCount"),
        "annualProductionKwh": sim.get("production") or sim.get("annualProductionKwh") or sim.get("estimatedProductionKwhYear"),
        "saving": sim.get("saving") or sim.get("potentialAnnualSavingEur"),
        "priceTtc": sim.get("price") or sim.get("priceTtc") or sim.get("estimatedPriceTtc"),
        "azimuthLabel": sim.get("azimuthLabel") or sim.get("roofOrientation") or sim.get("roofOrientationLabel") or sim.get("orientation"),
        "azimuthDeg": sim.get("azimuthDeg") or sim.get("roofAzimuth") or sim.get("roofAzimuthDegrees") or sim.get("azimuth"),
        "roofAzimuth": sim.get("roofAzimuth") or sim.get("roofAzimuthDegrees") or sim.get("azimuthDeg") or sim.get("azimuth") or top_roof_azimuth,
        "roofOrientation": sim.get("roofOrientation") or sim.get("roofOrientationLabel") or sim.get("azimuthLabel") or sim.get("orientation") or top_roof_orientation,
        "tiltDeg": sim.get("pitch") or sim.get("tiltDeg") or sim.get("roofPitchDegrees"),
        "phasing": sim.get("electricalPhase"),
        "batteryEnabled": sim.get("batteryRequired"),
        "roofType": sim.get("roofType"),
        "annualConsumptionKwh": sim.get("annualConsumption") or sim.get("annualConsumptionKwh"),
        "latitude": sim.get("latitude") or payload.get("latitude"),
        "longitude": sim.get("longitude") or payload.get("longitude"),
        "roofLatitude": sim.get("roofLatitude") or payload.get("roofLatitude") or sim.get("latitude") or payload.get("latitude") or top_roof_lat,
        "roofLongitude": sim.get("roofLongitude") or payload.get("roofLongitude") or sim.get("longitude") or payload.get("longitude") or top_roof_lon,
        "roofMapZoom": sim.get("roofMapZoom") or payload.get("roofMapZoom"),
        "roofMapCenterLatitude": sim.get("roofMapCenterLatitude") or payload.get("roofMapCenterLatitude"),
        "roofMapCenterLongitude": sim.get("roofMapCenterLongitude") or payload.get("roofMapCenterLongitude"),
        "address": normalized_address,
        "postalCode": str(postal_code or "").strip() or None,
        "city": str(city or "").strip() or None,
        "callbackRequested": bool(payload.get("callbackRequested")),
        "utmSource": payload.get("utmSource"),
        "utmCampaign": payload.get("utmCampaign"),
        "utmMedium": payload.get("utmMedium"),
        "utmContent": payload.get("utmContent"),
        "source": payload.get("source") or "simulateur-solaire",
        "createdAt": payload.get("createdAt") or sim.get("createdAt"),
        "updatedAt": payload.get("updatedAt") or sim.get("updatedAt"),
        "remoteSimulatorProspectId": payload.get("prospectId") or payload.get("clientId") or sim.get("remoteSimulatorProspectId"),
        "pdlPrm": payload.get("pdlPrm") or sim.get("pdlPrm"),
        "enedisConsent": bool(payload.get("enedisConsent") or sim.get("enedisConsent")),
        "enedisConsentAt": payload.get("enedisConsentAt") or sim.get("enedisConsentAt"),
    }


def _remote_site_signature(payload: dict[str, Any]) -> str:
    sim = payload.get("simulationSnapshot") or payload.get("simulation") or {}
    address = _compose_full_address_line(
        payload.get("address") or sim.get("address") or sim.get("addressLine") or sim.get("formattedAddress") or "",
        payload.get("postalCode") or sim.get("postalCode") or sim.get("postcode") or sim.get("postal_code"),
        payload.get("city") or sim.get("city") or sim.get("municipality") or sim.get("locality"),
    )
    roof_lat = sim.get("roofLatitude") or payload.get("roofLatitude") or sim.get("latitude") or payload.get("latitude")
    roof_lon = sim.get("roofLongitude") or payload.get("roofLongitude") or sim.get("longitude") or payload.get("longitude")
    seed = "|".join([
        _compact(address),
        _compact(payload.get("postalCode") or sim.get("postalCode") or ""),
        _compact(payload.get("city") or sim.get("city") or ""),
        str(roof_lat or "").strip(),
        str(roof_lon or "").strip(),
    ])
    return hashlib.sha256(seed.encode("utf-8")).hexdigest()[:16]


def _base_remote_prospect_id(payload: dict[str, Any]) -> str:
    sim = payload.get("simulationSnapshot") or payload.get("simulation") or {}
    return str(
        payload.get("prospectId")
        or payload.get("clientId")
        or sim.get("remoteSimulatorProspectId")
        or ""
    ).strip()


def _fallback_remote_prospect_id(payload: dict[str, Any]) -> str:
    seed = "|".join([
        str(payload.get("prospectId") or payload.get("clientId") or payload.get("firstName") or ""),
        str(payload.get("lastName") or ""),
        str(payload.get("phone") or ""),
        str(payload.get("email") or ""),
        str(payload.get("address") or ""),
        str(payload.get("createdAt") or payload.get("updatedAt") or ""),
    ])
    return f"synthetic:{hashlib.sha256(seed.encode('utf-8')).hexdigest()}"


def _resolve_remote_prospect_id(payload: dict[str, Any], *, force_site_scope: bool = False) -> str:
    raw_id = _base_remote_prospect_id(payload)
    if raw_id:
        if "::site:" in raw_id:
            return raw_id
        return f"{raw_id}::site:{_remote_site_signature(payload)}" if force_site_scope else raw_id
    return _fallback_remote_prospect_id(payload)


def _build_notes(snapshot: dict[str, Any]) -> str:
    return (
        "=== SIMULATION SCTD V40 ===\n"
        "Source: simulateur-solaire\n"
        f"Projet: {snapshot.get('clientComment') or 'Non communiqué'}\n"
        f"Adresse: {snapshot.get('address') or 'Non renseignée'}\n"
        f"GPS adresse: {snapshot.get('latitude')}, {snapshot.get('longitude')}\n"
        f"GPS toiture: {snapshot.get('roofLatitude')}, {snapshot.get('roofLongitude')}\n"
        f"Orientation: {snapshot.get('azimuthLabel')} ({snapshot.get('azimuthDeg')}°)\n"
        f"Inclinaison: {snapshot.get('tiltDeg')}°\n"
        f"Puissance: {snapshot.get('powerKwc')} kWc — {snapshot.get('panelCount')} panneaux\n"
        f"Production: {snapshot.get('annualProductionKwh')} kWh/an\n"
        f"Économie: {snapshot.get('saving')} €/an\n"
        f"Prix TTC: {snapshot.get('priceTtc')} €\n"
        f"Consommation: {snapshot.get('annualConsumptionKwh')} kWh/an\n"
        f"Branchement: {snapshot.get('phasing')}\n"
        f"Batterie: {'Oui (15,36 kWh)' if snapshot.get('batteryEnabled') else 'Non'}\n"
        f"Toiture: {snapshot.get('roofType')}\n"
        f"Rappel demandé: {'OUI' if snapshot.get('callbackRequested') else 'Non'}"
    )


def _snapshot_remote_marker(snapshot: dict[str, Any]) -> str | None:
    return str(snapshot.get("updatedAt") or snapshot.get("createdAt") or "").strip() or None


def _extract_comment_from_notes(notes: Any) -> str:
    """Recupere le commentaire prospect des anciennes notes formatees (ligne 'Projet: ...')."""
    text = str(notes or "")
    if not text:
        return ""
    match = re.search(r"(?:^|\n)Projet:\s*(.+?)(?:\n|$)", text)
    if not match:
        return ""
    value = str(match.group(1) or "").strip()
    if not value or value.lower() in {"non communique", "non communiqué", "-"}:
        return ""
    return value[:2000]


def build_internal_simulator_prospect_payload(client: Client, profile: CrmClientProfile) -> dict[str, Any]:
    sim_data: dict[str, Any] = {}
    if profile.validated_fields_json:
        try:
            sim_data = json.loads(profile.validated_fields_json)
        except Exception:
            sim_data = {}

    client_comment = str(sim_data.get("clientComment") or "").strip() or _extract_comment_from_notes(profile.notes)

    created_at = _iso_utc(profile.date_creation)
    updated_at = _iso_utc(profile.date_modification) or created_at
    return {
        "prospectId": str(sim_data.get("remoteSimulatorProspectId") or client.id),
        "createdAt": created_at,
        "updatedAt": updated_at,
        "firstName": client.prenom or "",
        "lastName": client.nom or "",
        "phone": client.telephone_principal or "",
        "email": client.email_principal or "",
        "address": sim_data.get("address") or "",
        "postalCode": sim_data.get("postalCode") or "",
        "city": sim_data.get("city") or "",
        "callbackRequested": bool(sim_data.get("callbackRequested")),
        "comment": client_comment,
        "status": profile.workflow_status or "Nouveau",
        "source": profile.lead_origin or "simulateur-solaire",
        "pdlPrm": sim_data.get("pdlPrm"),
        "enedisConsent": bool(sim_data.get("enedisConsent")),
        "enedisConsentAt": sim_data.get("enedisConsentAt"),
        "simulationSnapshot": {
            "powerKwc": sim_data.get("powerKwc"),
            "clientComment": client_comment,
            "panelCount": sim_data.get("panelCount"),
            "production": sim_data.get("annualProductionKwh"),
            "saving": sim_data.get("saving"),
            "price": sim_data.get("priceTtc"),
            "orientation": sim_data.get("azimuthLabel"),
            "azimuth": sim_data.get("azimuthDeg"),
            "roofOrientation": sim_data.get("roofOrientation") or sim_data.get("azimuthLabel"),
            "roofAzimuth": sim_data.get("roofAzimuth") or sim_data.get("azimuthDeg"),
            "pitch": sim_data.get("tiltDeg"),
            "electricalPhase": sim_data.get("phasing"),
            "batteryRequired": sim_data.get("batteryEnabled"),
            "roofType": sim_data.get("roofType"),
            "annualConsumption": sim_data.get("annualConsumptionKwh"),
            "latitude": sim_data.get("latitude"),
            "longitude": sim_data.get("longitude"),
            "roofLatitude": sim_data.get("roofLatitude"),
            "roofLongitude": sim_data.get("roofLongitude"),
            "roofMapZoom": sim_data.get("roofMapZoom"),
            "roofMapCenterLatitude": sim_data.get("roofMapCenterLatitude"),
            "roofMapCenterLongitude": sim_data.get("roofMapCenterLongitude"),
            "pdlPrm": sim_data.get("pdlPrm"),
            "enedisConsent": bool(sim_data.get("enedisConsent")),
            "enedisConsentAt": sim_data.get("enedisConsentAt"),
        },
        "utmSource": sim_data.get("utmSource"),
        "utmCampaign": sim_data.get("utmCampaign"),
        "utmMedium": sim_data.get("utmMedium"),
        "utmContent": sim_data.get("utmContent"),
    }

def _site_scoped_remote_prospect_id(payload: dict[str, Any]) -> str:
    raw_id = _base_remote_prospect_id(payload)
    if raw_id:
        return raw_id if "::site:" in raw_id else f"{raw_id}::site:{_remote_site_signature(payload)}"
    return _fallback_remote_prospect_id(payload)

def build_internal_simulator_prospect_payloads(client: Client, profile: CrmClientProfile) -> list[dict[str, Any]]:
    base_payload = build_internal_simulator_prospect_payload(client, profile)
    base_snapshot = base_payload.get("simulationSnapshot") if isinstance(base_payload.get("simulationSnapshot"), dict) else {}
    simulations = base_snapshot.get("simulations") if isinstance(base_snapshot.get("simulations"), list) else []
    if len(simulations) <= 1:
        return [base_payload]

    rows: list[dict[str, Any]] = []
    seen: set[str] = set()
    for index, simulation in enumerate(simulations):
        if not isinstance(simulation, dict):
            continue
        snapshot = {**base_snapshot, **simulation}
        row = {
            **base_payload,
            "prospectId": str(base_payload.get("prospectId") or client.id),
            "createdAt": snapshot.get("createdAt") or base_payload.get("createdAt"),
            "updatedAt": snapshot.get("updatedAt") or base_payload.get("updatedAt"),
            "address": snapshot.get("address") or base_payload.get("address"),
            "postalCode": snapshot.get("postalCode") or base_payload.get("postalCode"),
            "city": snapshot.get("city") or base_payload.get("city"),
            "comment": snapshot.get("clientComment") or base_payload.get("comment"),
            "simulationSnapshot": snapshot,
        }
        row["prospectId"] = _site_scoped_remote_prospect_id(row)
        if not row["prospectId"] or row["prospectId"] in seen:
            row["prospectId"] = f"{base_payload.get('prospectId') or client.id}::simulation:{index}"
        seen.add(str(row["prospectId"]))
        row["simulationSnapshot"]["remoteSimulatorProspectId"] = row["prospectId"]
        rows.append(row)

    return rows or [base_payload]

def get_last_simulator_sync_at(db: Session) -> str | None:
    profiles = db.execute(
        select(CrmClientProfile).where(CrmClientProfile.lead_origin == "simulateur-solaire")
    ).scalars().all()
    latest: datetime | None = None
    for profile in profiles:
        data: dict[str, Any] = {}
        if profile.validated_fields_json:
            try:
                data = json.loads(profile.validated_fields_json)
            except Exception:
                data = {}
        candidate = _parse_iso_datetime(data.get("updatedAt") or data.get("createdAt"))
        if candidate and (latest is None or candidate > latest):
            latest = candidate
    return _iso_utc(latest)


def get_last_simulator_sync_attempt_at(db: Session) -> str | None:
    try:
        row = db.execute(
            select(SimulatorSyncStateV1)
            .where(SimulatorSyncStateV1.sync_key == "crm-simulator-sync")
            .limit(1)
        ).scalar_one_or_none()
    except OperationalError:
        SimulatorSyncStateV1.__table__.create(bind=db.get_bind(), checkfirst=True)
        row = db.execute(
            select(SimulatorSyncStateV1)
            .where(SimulatorSyncStateV1.sync_key == "crm-simulator-sync")
            .limit(1)
        ).scalar_one_or_none()
    return _iso_utc(row.last_successful_sync_at) if row and row.last_successful_sync_at else None


def mark_simulator_sync_attempt_success(db: Session, synced_at: datetime | None = None) -> str:
    sync_time = synced_at.astimezone(timezone.utc) if synced_at and synced_at.tzinfo else (synced_at.replace(tzinfo=timezone.utc) if synced_at else datetime.now(timezone.utc))
    try:
        row = db.execute(
            select(SimulatorSyncStateV1)
            .where(SimulatorSyncStateV1.sync_key == "crm-simulator-sync")
            .limit(1)
        ).scalar_one_or_none()
    except OperationalError:
        SimulatorSyncStateV1.__table__.create(bind=db.get_bind(), checkfirst=True)
        row = db.execute(
            select(SimulatorSyncStateV1)
            .where(SimulatorSyncStateV1.sync_key == "crm-simulator-sync")
            .limit(1)
        ).scalar_one_or_none()

    if row is None:
        row = SimulatorSyncStateV1(sync_key="crm-simulator-sync")
        db.add(row)
    row.last_successful_sync_at = sync_time
    db.commit()
    return _iso_utc(sync_time) or datetime.now(timezone.utc).isoformat()


def _load_existing_remote_index(db: Session) -> dict[str, tuple[Client, CrmClientProfile, dict[str, Any]]]:
    rows = db.execute(
        select(Client, CrmClientProfile)
        .join(CrmClientProfile, CrmClientProfile.client_id == Client.id)
        .where(CrmClientProfile.lead_origin == "simulateur-solaire")
    ).all()
    index: dict[str, tuple[Client, CrmClientProfile, dict[str, Any]]] = {}
    for client, profile in rows:
        data: dict[str, Any] = {}
        if profile.validated_fields_json:
            try:
                data = json.loads(profile.validated_fields_json)
            except Exception:
                data = {}
        remote_id = str(data.get("remoteSimulatorProspectId") or "").strip()
        if remote_id:
            index[remote_id] = (client, profile, data)
            if "::site:" not in remote_id:
                scoped_id = f"{remote_id}::site:{_remote_site_signature(data)}"
                index.setdefault(scoped_id, (client, profile, data))
    return index


def _load_deleted_remote_ids(db: Session) -> dict[str, datetime | None]:
    try:
        rows = db.execute(select(SimulatorDeletedProspectV1.remote_prospect_id)).all()
    except OperationalError:
        # Compatibilité: certaines bases locales/tests n'ont pas encore la table.
        SimulatorDeletedProspectV1.__table__.create(bind=db.get_bind(), checkfirst=True)
        rows = db.execute(select(SimulatorDeletedProspectV1.remote_prospect_id)).all()
    deleted_index: dict[str, datetime | None] = {}
    tombstones = db.execute(select(SimulatorDeletedProspectV1)).scalars().all()
    for tombstone in tombstones:
        remote_id = str(tombstone.remote_prospect_id or "").strip()
        if not remote_id:
            continue
        deleted_index[remote_id] = _as_utc(tombstone.deleted_at)
    return deleted_index


def _find_existing_client(db: Session, payload: dict[str, Any]) -> Client | None:
    """On ne réutilise plus un client local uniquement par téléphone/email pour les prospects Render.
    Les remote IDs distincts doivent rester distincts, même si le contact est identique.
    La synchronisation est pilotée par l'identifiant remote et non par la simple ressemblance.
    """
    return None


def _upsert_profile(
    db: Session,
    client: Client,
    profile: CrmClientProfile | None,
    payload: dict[str, Any],
    snapshot: dict[str, Any],
    remote_id_override: str | None = None,
) -> CrmClientProfile:
    remote_id = str(remote_id_override or _resolve_remote_prospect_id(payload)).strip()
    if profile is None:
        profile = CrmClientProfile(client_id=client.id)
        db.add(profile)

    existing_data: dict[str, Any] = {}
    if profile.validated_fields_json:
        try:
            existing_data = json.loads(profile.validated_fields_json)
        except Exception:
            existing_data = {}

    simulations = existing_data.get("simulations") if isinstance(existing_data.get("simulations"), list) else []
    remote_updated_at = snapshot.get("updatedAt") or snapshot.get("createdAt")
    last_known_update = existing_data.get("updatedAt") or existing_data.get("createdAt")
    if not simulations or remote_updated_at != last_known_update:
        simulations.append(snapshot)

    merged = {**existing_data, **snapshot, "simulations": simulations, "remoteSimulatorProspectId": remote_id}
    # Un commentaire prospect deja stocke ne doit jamais etre efface par une synchro sans commentaire.
    effective_comment = str(snapshot.get("clientComment") or "").strip() or str(existing_data.get("clientComment") or "").strip()
    merged["clientComment"] = effective_comment
    profile.validated_fields_json = json.dumps(merged, ensure_ascii=False)
    profile.lead_origin = "simulateur-solaire"
    profile.last_updated_by = "simulator-sync"
    existing_status = str(profile.workflow_status or "").strip()
    if existing_status != "Sans suite":
        profile.workflow_status = str(payload.get("status") or ("À rappeler" if payload.get("callbackRequested") else "Nouveau"))
    profile.notes = _build_notes({**snapshot, "clientComment": effective_comment})
    profile.annual_consumption_kwh = _to_optional_int(snapshot.get("annualConsumptionKwh"))
    profile.housing_type = str(snapshot.get("roofType") or "").capitalize() or None
    phase = str(snapshot.get("phasing") or "").strip().lower()
    profile.meter_type = "Monophasee" if phase == "mono" else "Triphasee" if phase == "tri" else None
    remote_created = _parse_iso_datetime(payload.get("createdAt"))
    remote_updated = _parse_iso_datetime(payload.get("updatedAt"))
    if remote_created:
        profile.date_creation = remote_created
    if remote_updated:
        profile.date_modification = remote_updated
    return profile


def _apply_client_identity(client: Client, payload: dict[str, Any]) -> None:
    first_name = str(payload.get("firstName") or "").strip()
    last_name = str(payload.get("lastName") or "").strip()
    email = str(payload.get("email") or "").strip()
    phone = str(payload.get("phone") or "").strip()
    if first_name:
        client.prenom = first_name
    if last_name:
        client.nom = last_name
    if email:
        client.email_principal = email
    if phone:
        client.telephone_principal = phone


def _update_client_project_address(client: Client, payload: dict[str, Any], snapshot: dict[str, Any], db: Session) -> None:
    try:
        project_id = client.etudes[0].projet.id if client.etudes else None
    except Exception:
        project_id = None
    if not project_id:
        return
    address = str(payload.get("address") or snapshot.get("address") or "").strip()
    if not address:
        return
    update_project_address(
        db,
        project_id,
        AddressUpdate(
            ligne_principale=address,
            code_postal=str(payload.get("postalCode") or snapshot.get("postalCode") or "").strip() or None,
            commune=str(payload.get("city") or snapshot.get("city") or "").strip() or None,
            latitude=_to_optional_float(snapshot.get("latitude")),
            longitude=_to_optional_float(snapshot.get("longitude")),
        ),
    )


async def fetch_remote_simulator_prospects(since: str | None = None, limit: int = 200) -> dict[str, Any]:
    sync_url = str(settings.simulator_sync_url or "").strip().rstrip("/")
    token = str(settings.internal_api_token or "").strip()
    if not sync_url:
        raise RuntimeError("SCTD_SIMULATOR_SYNC_URL non configurée.")
    if not token:
        raise RuntimeError("SCTD_INTERNAL_SYNC_TOKEN non configuré.")

    params: dict[str, Any] = {"limit": min(max(int(limit), 1), 500)}
    if since:
        params["since"] = since

    async with httpx.AsyncClient(timeout=25.0) as client:
        response = await client.get(
            f"{sync_url}/api/internal/simulator/prospects",
            params=params,
            headers={"Authorization": f"Bearer {token}"},
        )
        if response.status_code == 401:
            raise PermissionError("Token de synchronisation absent.")
        if response.status_code == 403:
            raise PermissionError("Token de synchronisation invalide.")
        response.raise_for_status()
        payload = response.json()

        if since and isinstance(payload, dict):
            # Backfill défensif: fusionner l'incrémental avec une lecture sans `since`
            # pour éviter les trous historiques non encore importés localement.
            incremental_rows = payload.get("prospects") if isinstance(payload.get("prospects"), list) else []
            backfill_response = await client.get(
                f"{sync_url}/api/internal/simulator/prospects",
                params={"limit": params["limit"]},
                headers={"Authorization": f"Bearer {token}"},
            )
            if backfill_response.status_code == 200:
                backfill_payload = backfill_response.json()
                backfill_rows = backfill_payload.get("prospects") if isinstance(backfill_payload, dict) and isinstance(backfill_payload.get("prospects"), list) else []

                seen_ids: set[str] = set()
                merged_rows: list[dict[str, Any]] = []

                def _append_unique(rows: list[dict[str, Any]]) -> None:
                    for row in rows:
                        if not isinstance(row, dict):
                            continue
                        base_rid = _base_remote_prospect_id(row)
                        rid = f"{base_rid}::site:{_remote_site_signature(row)}" if base_rid else _resolve_remote_prospect_id(row)
                        key = rid or json.dumps(row, sort_keys=True, ensure_ascii=False)
                        if key in seen_ids:
                            continue
                        seen_ids.add(key)
                        merged_rows.append(row)

                _append_unique(incremental_rows)
                _append_unique(backfill_rows)

                if merged_rows:
                    payload["prospects"] = merged_rows
                    payload["count"] = len(merged_rows)

    return payload


def sync_remote_simulator_prospects(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    remote_rows = payload.get("prospects") if isinstance(payload.get("prospects"), list) else []
    base_id_counts: dict[str, int] = {}
    for row in remote_rows:
        if not isinstance(row, dict):
            continue
        base_id = _base_remote_prospect_id(row)
        if base_id:
            base_id_counts[base_id] = base_id_counts.get(base_id, 0) + 1
    existing_by_remote_id = _load_existing_remote_index(db)
    deleted_remote_ids = _load_deleted_remote_ids(db)
    imported = 0
    updated = 0
    unchanged = 0
    ignored_deleted = 0
    errors = 0
    latest_remote_ts: datetime | None = None

    for row in remote_rows:
        try:
            if not isinstance(row, dict):
                continue
            base_remote_id = _base_remote_prospect_id(row)
            snapshot = _build_simulation_snapshot(row)
            remote_id = _resolve_remote_prospect_id(
                {**row, "simulationSnapshot": snapshot},
                force_site_scope=bool(base_remote_id and base_id_counts.get(base_remote_id, 0) > 1),
            )
            if not remote_id:
                continue
            remote_dt = _as_utc(_parse_iso_datetime(row.get("updatedAt") or row.get("createdAt")))
            deleted_at = _as_utc(deleted_remote_ids.get(remote_id))
            if deleted_at is not None and remote_dt is not None and remote_dt <= deleted_at:
                ignored_deleted += 1
                continue
            if deleted_at is not None and remote_dt is None:
                ignored_deleted += 1
                continue
            if deleted_at is not None and remote_dt is not None and remote_dt > deleted_at:
                tombstone = db.execute(
                    select(SimulatorDeletedProspectV1)
                    .where(SimulatorDeletedProspectV1.remote_prospect_id == remote_id)
                    .limit(1)
                ).scalar_one_or_none()
                if tombstone is not None:
                    db.delete(tombstone)
                    db.flush()
                deleted_remote_ids.pop(remote_id, None)

            if remote_dt and (latest_remote_ts is None or remote_dt > latest_remote_ts):
                latest_remote_ts = remote_dt

            existing_entry = existing_by_remote_id.get(remote_id)
            if existing_entry:
                client, profile, existing_data = existing_entry
                # Un commentaire nouvellement disponible doit passer meme si le marqueur distant n'a pas bouge.
                comment_to_recover = bool(
                    str(snapshot.get("clientComment") or "").strip()
                    and not str(existing_data.get("clientComment") or "").strip()
                )
                if _snapshot_remote_marker(existing_data) == _snapshot_remote_marker(snapshot) and not comment_to_recover:
                    unchanged += 1
                    continue
                _apply_client_identity(client, row)
                _upsert_profile(db, client, profile, row, snapshot, remote_id_override=remote_id)
                updated += 1
                existing_by_remote_id[remote_id] = (client, profile, snapshot)
                continue

            client = _find_existing_client(db, row)
            profile = None
            if client is None:
                client = create_client(
                    db,
                    ClientCreate(
                        prenom=str(row.get("firstName") or "").strip() or None,
                        nom=str(row.get("lastName") or "").strip() or "Prospect simulateur",
                        telephone_principal=str(row.get("phone") or "").strip() or None,
                        email_principal=str(row.get("email") or "").strip() or None,
                        type_client=ClientType.PARTICULIER,
                    ),
                )
                imported += 1
            else:
                profile = db.execute(
                    select(CrmClientProfile).where(CrmClientProfile.client_id == client.id).limit(1)
                ).scalar_one_or_none()
                updated += 1

            _apply_client_identity(client, row)
            profile = _upsert_profile(db, client, profile, row, snapshot, remote_id_override=remote_id)
            db.commit()
            db.refresh(client)
            _update_client_project_address(client, row, snapshot, db)
            existing_by_remote_id[remote_id] = (client, profile, snapshot)
        except Exception:
            db.rollback()
            errors += 1
            continue

    db.commit()
    return {
        "ok": True,
        "fetched": len(remote_rows),
        "created": imported,
        "imported": imported,
        "existing": unchanged,
        "updated": updated,
        "unchanged": unchanged,
        "ignored_deleted": ignored_deleted,
        "errors": errors,
        "count": len(remote_rows),
        "lastSimulatorSyncAt": _iso_utc(latest_remote_ts),
    }