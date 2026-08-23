from __future__ import annotations

from datetime import datetime, time, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.models import CrmClientProfile, CrmClientWorkflowStatus, CrmEditionLeadV1, ClientType, Projet, utc_now
from backend.orchestrator.project_orchestrator_v1 import sync_project_foundation_state_v1
from backend.schemas import AddressUpdate, ClientCreate
from backend.services import apply_project_address_update, create_client_foundation, get_client


def _clean(value: Any) -> str | None:
    text = str(value or "").strip()
    return text or None


def _to_int(value: Any) -> int | None:
    try:
        number = int(float(value))
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def _to_float(value: Any) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    return number if number > 0 else None


def _parse_callback(callback_date: str | None, callback_time: str | None) -> datetime | None:
    date_text = str(callback_date or "").strip()
    time_text = str(callback_time or "").strip()
    if not date_text:
        return None
    try:
        date_value = datetime.fromisoformat(date_text).date()
    except ValueError:
        return None
    try:
        parsed_time = datetime.strptime(time_text or "00:00", "%H:%M").time()
    except ValueError:
        parsed_time = time(0, 0)
    return datetime.combine(date_value, parsed_time, tzinfo=timezone.utc)


def _lead_to_payload(lead: CrmEditionLeadV1) -> dict[str, Any]:
    callback_at = lead.callback_at.astimezone(timezone.utc).isoformat() if lead.callback_at else None
    callback_date = lead.callback_at.astimezone(timezone.utc).date().isoformat() if lead.callback_at else None
    callback_time = lead.callback_at.astimezone(timezone.utc).strftime("%H:%M") if lead.callback_at else None
    return {
        "id": lead.id,
        "createdAt": lead.created_at.astimezone(timezone.utc).isoformat() if lead.created_at else None,
        "updatedAt": lead.updated_at.astimezone(timezone.utc).isoformat() if lead.updated_at else None,
        "firstName": str(lead.first_name or ""),
        "lastName": str(lead.last_name or ""),
        "phone": str(lead.phone or ""),
        "email": str(lead.email or ""),
        "address": str(lead.address or ""),
        "postalCode": str(lead.postal_code or ""),
        "city": str(lead.city or ""),
        "annualConsumptionKwh": lead.annual_consumption_kwh,
        "electricalPhase": str(lead.electrical_phase or ""),
        "batteryRequired": str(lead.battery_required or ""),
        "batteryCapacityKwh": lead.battery_capacity_kwh,
        "desiredPowerKwc": lead.desired_power_kwc,
        "roofType": str(lead.roof_type or ""),
        "roofOrientation": str(lead.roof_orientation or ""),
        "roofSlope": str(lead.roof_slope or ""),
        "notes": str(lead.notes or ""),
        "callbackAt": callback_at,
        "callbackDate": callback_date,
        "callbackTime": callback_time,
        "status": str(lead.status or "Nouveau"),
        "sourceType": str(lead.source_type or ""),
        "sourceProspectId": str(lead.source_prospect_id or ""),
        "convertedAt": lead.converted_at.astimezone(timezone.utc).isoformat() if lead.converted_at else None,
        "studyId": lead.study_id,
        "projectId": lead.project_id,
        "clientId": lead.client_id,
    }


def _apply_lead_mutation(lead: CrmEditionLeadV1, payload: dict[str, Any]) -> None:
    lead.first_name = _clean(payload.get("firstName"))
    lead.last_name = _clean(payload.get("lastName"))
    lead.phone = _clean(payload.get("phone"))
    lead.email = _clean(payload.get("email"))
    lead.address = _clean(payload.get("address"))
    lead.postal_code = _clean(payload.get("postalCode"))
    lead.city = _clean(payload.get("city"))
    lead.annual_consumption_kwh = _to_int(payload.get("annualConsumptionKwh"))
    lead.electrical_phase = _clean(payload.get("electricalPhase"))
    lead.battery_required = _clean(payload.get("batteryRequired"))
    lead.battery_capacity_kwh = _to_float(payload.get("batteryCapacityKwh"))
    lead.desired_power_kwc = _to_float(payload.get("desiredPowerKwc"))
    lead.roof_type = _clean(payload.get("roofType"))
    lead.roof_orientation = _clean(payload.get("roofOrientation"))
    lead.roof_slope = _clean(payload.get("roofSlope"))
    lead.notes = _clean(payload.get("notes"))
    lead.callback_at = _parse_callback(payload.get("callbackDate"), payload.get("callbackTime"))
    lead.status = _clean(payload.get("status")) or "Nouveau"
    lead.source_type = _clean(payload.get("sourceType"))
    lead.source_prospect_id = _clean(payload.get("sourceProspectId"))
    lead.updated_at = utc_now()


def list_active_edition_leads(db: Session) -> dict[str, Any]:
    rows = db.execute(
        select(CrmEditionLeadV1)
        .where(CrmEditionLeadV1.converted_at.is_(None))
        .order_by(CrmEditionLeadV1.updated_at.desc(), CrmEditionLeadV1.created_at.desc())
    ).scalars().all()
    payload_rows = [_lead_to_payload(row) for row in rows]
    return {"rows": payload_rows, "total": len(payload_rows)}


def get_edition_lead(db: Session, lead_id: str) -> dict[str, Any]:
    lead = db.execute(select(CrmEditionLeadV1).where(CrmEditionLeadV1.id == lead_id).limit(1)).scalar_one_or_none()
    if lead is None:
        raise LookupError("Fiche Édition introuvable.")
    return _lead_to_payload(lead)


def find_active_edition_lead_by_source(db: Session, source_type: str | None, source_prospect_id: str | None) -> CrmEditionLeadV1 | None:
    source_type_value = _clean(source_type)
    source_id_value = _clean(source_prospect_id)
    if not source_type_value or not source_id_value:
        return None
    return db.execute(
        select(CrmEditionLeadV1)
        .where(CrmEditionLeadV1.converted_at.is_(None))
        .where(CrmEditionLeadV1.source_type == source_type_value)
        .where(CrmEditionLeadV1.source_prospect_id == source_id_value)
        .limit(1)
    ).scalar_one_or_none()


def create_edition_lead(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    existing = find_active_edition_lead_by_source(db, payload.get("sourceType"), payload.get("sourceProspectId"))
    if existing is not None:
        _apply_lead_mutation(existing, {**_lead_to_payload(existing), **payload})
        db.commit()
        db.refresh(existing)
        return _lead_to_payload(existing)

    lead = CrmEditionLeadV1()
    _apply_lead_mutation(lead, payload)
    db.add(lead)
    db.commit()
    db.refresh(lead)
    return _lead_to_payload(lead)


def update_edition_lead(db: Session, lead_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    lead = db.execute(select(CrmEditionLeadV1).where(CrmEditionLeadV1.id == lead_id).limit(1)).scalar_one_or_none()
    if lead is None:
        raise LookupError("Fiche Édition introuvable.")
    _apply_lead_mutation(lead, {**_lead_to_payload(lead), **payload})
    db.commit()
    db.refresh(lead)
    return _lead_to_payload(lead)


def delete_edition_lead(db: Session, lead_id: str) -> dict[str, Any]:
    lead = db.execute(select(CrmEditionLeadV1).where(CrmEditionLeadV1.id == lead_id).limit(1)).scalar_one_or_none()
    if lead is None:
        raise LookupError("Fiche Édition introuvable.")
    db.delete(lead)
    db.commit()
    return {"ok": True, "deleted": True, "id": lead_id}


def create_study_from_edition_lead(db: Session, lead_id: str, actor_user: str = "crm-ui", force_error: bool = False) -> dict[str, Any]:
    lead = db.execute(select(CrmEditionLeadV1).where(CrmEditionLeadV1.id == lead_id).limit(1)).scalar_one_or_none()
    if lead is None:
        raise LookupError("Fiche Édition introuvable.")
    if lead.converted_at is not None and lead.project_id and lead.study_id and lead.client_id:
        return {
            "ok": True,
            "alreadyConverted": True,
            "lead": _lead_to_payload(lead),
            "client": {"clientId": lead.client_id, "projectId": lead.project_id, "studyId": lead.study_id},
        }

    last_name = _clean(lead.last_name) or _clean(lead.first_name) or "Client Édition"
    first_name = _clean(lead.first_name) or "Client"

    payload = ClientCreate(
        type_client=ClientType.PARTICULIER,
        nom=last_name,
        prenom=first_name,
        email_principal=_clean(lead.email),
        telephone_principal=_clean(lead.phone),
    )

    try:
        client, etude, projet = create_client_foundation(db, payload)

        if any([lead.address, lead.postal_code, lead.city]):
            apply_project_address_update(
                projet,
                AddressUpdate(
                    ligne_principale=_clean(lead.address),
                    code_postal=_clean(lead.postal_code),
                    commune=_clean(lead.city),
                    pays="France",
                ),
            )

        profile = CrmClientProfile(
            client_id=client.id,
            workflow_status=CrmClientWorkflowStatus.STUDY_IN_PROGRESS,
            installation_power_kwc=lead.desired_power_kwc,
            battery_label=_clean(lead.battery_required),
            annual_consumption_kwh=lead.annual_consumption_kwh,
            meter_type=_clean(lead.electrical_phase),
            housing_type=_clean(lead.roof_type),
            notes=_clean(lead.notes),
            lead_origin=_clean(lead.source_type) or "crm-edition",
            last_updated_by=actor_user,
            validated_fields_json="{}",
        )
        db.add(profile)

        if force_error:
            raise RuntimeError("Erreur forcée de test avant validation de la conversion.")

        lead.converted_at = utc_now()
        lead.status = "Converti"
        lead.study_id = etude.id
        lead.project_id = projet.id
        lead.client_id = client.id
        lead.updated_at = utc_now()

        db.commit()
        sync_project_foundation_state_v1(db, project_id=projet.id, actor=actor_user, event_type="project.created")

        client_fresh = get_client(db, client.id)
        project = client_fresh.etudes[0].projet if client_fresh.etudes else projet

        return {
            "ok": True,
            "lead": _lead_to_payload(lead),
            "client": {
                "clientId": client_fresh.id,
                "clientReference": client_fresh.reference,
                "studyId": client_fresh.etudes[0].id if client_fresh.etudes else etude.id,
                "studyReference": client_fresh.etudes[0].reference if client_fresh.etudes else etude.reference,
                "projectId": project.id,
                "projectReference": project.reference,
            },
        }
    except Exception:
        db.rollback()
        raise