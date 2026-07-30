from __future__ import annotations

import json
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from backend.models import AdresseSite, Client, ClientType, CrmClientImportTrace, Projet
from backend.schemas import ClientCreate
from backend.services import create_client


TECHNICAL_ID_RE = re.compile(r"^[A-Z0-9_-]{7,20}$")


@dataclass
class UpsertResult:
    client_id: Optional[str]
    action: str
    confidence: float
    score: int
    duplicates_avoided: int
    created: int
    updated: int
    review_reason: str = ""


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _norm(value: Any) -> str:
    return " ".join(str(value or "").strip().split())


def _norm_l(value: Any) -> str:
    return _norm(value).lower()


def _norm_phone(value: Any) -> str:
    return "".join(ch for ch in str(value or "") if ch.isdigit() or ch == "+")


def _looks_technical(value: str) -> bool:
    probe = _norm(value)
    return bool(probe and TECHNICAL_ID_RE.fullmatch(probe))


def _safe_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=True)


def _extract_identity(imported_data: dict[str, Any]) -> dict[str, str]:
    first_name = _norm(imported_data.get("firstName"))
    last_name = _norm(imported_data.get("lastName"))
    full_name = _norm(imported_data.get("fullName"))
    company = _norm(imported_data.get("company"))

    if full_name and (not first_name or not last_name):
        parts = [part for part in full_name.split(" ") if part]
        if len(parts) >= 2:
            if not first_name:
                first_name = parts[0]
            if not last_name:
                last_name = " ".join(parts[1:])

    if _looks_technical(last_name):
        last_name = ""
    if _looks_technical(first_name):
        first_name = ""
    if _looks_technical(company):
        company = ""

    return {
        "reference": _norm(imported_data.get("clientReference")),
        "firstName": first_name,
        "lastName": last_name,
        "company": company,
        "email": _norm_l(imported_data.get("email")),
        "phone": _norm_phone(imported_data.get("phone")),
        "address": _norm(imported_data.get("address")),
        "postalCode": _norm(imported_data.get("postalCode")),
        "city": _norm(imported_data.get("city")),
        "country": _norm(imported_data.get("country")) or "France",
    }


def _client_payload(client: Client) -> dict[str, str]:
    project = client.projets[0] if client.projets else None
    address = project.adresse_site if project else None
    return {
        "id": client.id,
        "reference": _norm(client.reference),
        "firstName": _norm(client.prenom),
        "lastName": _norm(client.nom),
        "company": _norm(client.raison_sociale),
        "email": _norm_l(client.email_principal),
        "phone": _norm_phone(client.telephone_principal),
        "address": _norm(address.ligne_principale if address else ""),
        "postalCode": _norm(address.code_postal if address else ""),
        "city": _norm(address.commune if address else ""),
    }


def _score_candidate(imported: dict[str, str], candidate: dict[str, str]) -> int:
    score = 0
    if imported["reference"] and imported["reference"].upper() == candidate["reference"].upper():
        score = max(score, 95)
    if imported["email"] and imported["email"] == candidate["email"]:
        score = max(score, 90)
    if imported["phone"] and imported["phone"] == candidate["phone"]:
        score = max(score, 85)

    same_name = imported["firstName"] and imported["lastName"] and imported["firstName"].lower() == candidate["firstName"].lower() and imported["lastName"].lower() == candidate["lastName"].lower()
    if same_name:
        score += 60

    if imported["address"] and imported["address"].lower() == candidate["address"].lower():
        score += 55

    if imported["postalCode"] and imported["city"] and imported["postalCode"].lower() == candidate["postalCode"].lower() and imported["city"].lower() == candidate["city"].lower():
        score += 25

    if imported["company"] and imported["email"] and imported["company"].lower() == candidate["company"].lower() and imported["email"] == candidate["email"]:
        score = max(score, 88)

    if imported["lastName"] and imported["city"] and imported["lastName"].lower() == candidate["lastName"].lower() and imported["city"].lower() == candidate["city"].lower():
        score = max(score, 70)

    return min(score, 100)


def _can_create_client(imported: dict[str, str]) -> tuple[bool, str]:
    has_identity = bool(imported["lastName"] or imported["company"])
    has_contact = bool(imported["email"] or imported["phone"])
    has_address = bool(imported["address"] or imported["postalCode"] or imported["city"])

    if not has_identity:
        return False, "missing_identity"
    if not has_contact and not has_address:
        return False, "missing_contact_or_address"
    return True, ""


def _fill_empty_fields(client: Client, imported: dict[str, str]) -> int:
    changed = 0

    def set_if_empty(current: Optional[str], incoming: str) -> tuple[Optional[str], int]:
        if current and _norm(current):
            return current, 0
        if not incoming:
            return current, 0
        return incoming, 1

    client.prenom, delta = set_if_empty(client.prenom, imported["firstName"])
    changed += delta
    client.nom, delta = set_if_empty(client.nom, imported["lastName"] or imported["company"] or "Client")
    changed += delta
    client.raison_sociale, delta = set_if_empty(client.raison_sociale, imported["company"])
    changed += delta
    client.email_principal, delta = set_if_empty(client.email_principal, imported["email"])
    changed += delta
    client.telephone_principal, delta = set_if_empty(client.telephone_principal, imported["phone"])
    changed += delta

    project = client.projets[0] if client.projets else None
    if project is not None:
        if project.adresse_site is None:
            project.adresse_site = AdresseSite(projet_id=project.id)
        address = project.adresse_site
        address.ligne_principale, delta = set_if_empty(address.ligne_principale, imported["address"])
        changed += delta
        address.code_postal, delta = set_if_empty(address.code_postal, imported["postalCode"])
        changed += delta
        address.commune, delta = set_if_empty(address.commune, imported["city"])
        changed += delta
        address.pays, delta = set_if_empty(address.pays, imported["country"])
        changed += delta

    if changed > 0:
        client.date_modification = _utc_now()
    return changed


def upsert_client_from_imported_data(
    db: Session,
    imported_data: dict[str, Any],
    source_context: dict[str, str],
    *,
    dry_run: bool = False,
) -> UpsertResult:
    source_type = _norm(source_context.get("sourceType") or "UNKNOWN")
    source_id = _norm(source_context.get("sourceId") or "")

    if not source_id:
        return UpsertResult(None, "REVIEW", 0.0, 0, 0, 0, 0, review_reason="missing_source_id")

    existing_trace = db.execute(
        select(CrmClientImportTrace).where(
            CrmClientImportTrace.source_type == source_type,
            CrmClientImportTrace.source_id == source_id,
        )
    ).scalar_one_or_none()

    if existing_trace and existing_trace.client_id:
        return UpsertResult(
            existing_trace.client_id,
            existing_trace.decision,
            float(existing_trace.confidence or 0),
            int(existing_trace.score or 0),
            1,
            0,
            0,
        )

    imported = _extract_identity(imported_data)

    clients = db.execute(
        select(Client).options(joinedload(Client.projets).joinedload(Projet.adresse_site))
    ).unique().scalars().all()

    scored: list[tuple[int, Client]] = []
    for client in clients:
        score = _score_candidate(imported, _client_payload(client))
        if score > 0:
            scored.append((score, client))

    scored.sort(key=lambda item: item[0], reverse=True)
    best_score = scored[0][0] if scored else 0
    best_client = scored[0][1] if scored else None
    second_score = scored[1][0] if len(scored) > 1 else 0

    if best_client and best_score >= 90:
        updated = _fill_empty_fields(best_client, imported)
        if not dry_run:
            trace = existing_trace or CrmClientImportTrace(source_type=source_type, source_id=source_id)
            trace.client_id = best_client.id
            trace.decision = "AUTO_MATCH"
            trace.confidence = round(best_score / 100.0, 3)
            trace.score = best_score
            trace.raw_payload_json = _safe_json(imported_data)
            db.add(trace)
        return UpsertResult(best_client.id, "AUTO_MATCH", round(best_score / 100.0, 3), best_score, 1, 0, 1 if updated else 0)

    if best_client and 65 <= best_score < 90:
        if second_score >= 65:
            return UpsertResult(None, "REVIEW", round(best_score / 100.0, 3), best_score, 1, 0, 0, review_reason="ambiguous_matches")
        return UpsertResult(None, "REVIEW", round(best_score / 100.0, 3), best_score, 1, 0, 0, review_reason="manual_validation_required")

    can_create, reason = _can_create_client(imported)
    if not can_create:
        return UpsertResult(None, "REVIEW", 0.0, 0, 0, 0, 0, review_reason=reason)

    inferred_company = imported["company"] or imported["lastName"]
    client_type = ClientType.ENTREPRISE if not imported["firstName"] else ClientType.PARTICULIER
    if client_type == ClientType.PARTICULIER and not imported["lastName"]:
        return UpsertResult(None, "REVIEW", 0.0, 0, 0, 0, 0, review_reason="missing_last_name")
    if client_type == ClientType.ENTREPRISE and not imported["company"]:
        return UpsertResult(None, "REVIEW", 0.0, 0, 0, 0, 0, review_reason="missing_company")

    if not dry_run:
        payload = ClientCreate(
            type_client=client_type,
            nom=imported["lastName"] or imported["company"] or "Client",
            prenom=imported["firstName"] if client_type == ClientType.PARTICULIER else None,
            raison_sociale=inferred_company if client_type == ClientType.ENTREPRISE else None,
            email_principal=imported["email"] or None,
            telephone_principal=imported["phone"] or None,
        )
        created = create_client(db, payload)
        _fill_empty_fields(created, imported)
        trace = existing_trace or CrmClientImportTrace(source_type=source_type, source_id=source_id)
        trace.client_id = created.id
        trace.decision = "CREATED"
        trace.confidence = 1.0
        trace.score = 100
        trace.raw_payload_json = _safe_json(imported_data)
        db.add(trace)
        return UpsertResult(created.id, "CREATED", 1.0, 100, 0, 1, 0)

    return UpsertResult(None, "CREATE_CANDIDATE", 1.0, 100, 0, 1, 0)
