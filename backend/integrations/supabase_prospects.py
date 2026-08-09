from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from typing import Any
from urllib import parse, request
from urllib.error import HTTPError, URLError

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from backend.config import settings
from backend.models import Client, ClientType, Etude, Projet
from backend.schemas import AddressUpdate, ClientCreate
from backend.services import create_client, update_project_address


class SupabaseProspectsError(RuntimeError):
    """Raised when Supabase prospects integration cannot complete a request."""


def _normalize_text(value: Any) -> str:
    return str(value or "").strip()


def _normalize_phone(value: Any) -> str:
    return re.sub(r"[^0-9+]", "", _normalize_text(value))


def _normalize_match_text(value: Any) -> str:
    text = _normalize_text(value).lower()
    text = text.replace("\u0153", "oe").replace("\u00e6", "ae")
    replacements = {
        "\u00e0": "a",
        "\u00e1": "a",
        "\u00e2": "a",
        "\u00e4": "a",
        "\u00e7": "c",
        "\u00e8": "e",
        "\u00e9": "e",
        "\u00ea": "e",
        "\u00eb": "e",
        "\u00ee": "i",
        "\u00ef": "i",
        "\u00f4": "o",
        "\u00f6": "o",
        "\u00f9": "u",
        "\u00fa": "u",
        "\u00fb": "u",
        "\u00fc": "u",
        "\u00ff": "y",
    }
    for source, target in replacements.items():
        text = text.replace(source, target)
    text = re.sub(r"\s+", " ", text)
    return text.strip()


def _iso_utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _ensure_supabase_configured() -> None:
    if not settings.supabase_project_url:
        raise SupabaseProspectsError("SUPABASE_PROJECT_URL manquant.")
    if not settings.supabase_secret_key:
        raise SupabaseProspectsError("SUPABASE_SECRET_KEY manquant.")


def _supabase_headers(prefer_representation: bool = True) -> dict[str, str]:
    headers = {
        "apikey": settings.supabase_secret_key,
        "Authorization": f"Bearer {settings.supabase_secret_key}",
        "Content-Type": "application/json",
    }
    if prefer_representation:
        headers["Prefer"] = "return=representation"
    return headers


def _supabase_request(
    method: str,
    path: str,
    *,
    params: dict[str, str] | None = None,
    payload: dict[str, Any] | list[dict[str, Any]] | None = None,
    prefer_representation: bool = True,
) -> Any:
    _ensure_supabase_configured()
    base_url = settings.supabase_project_url.rstrip("/")
    url = f"{base_url}{path}"
    if params:
        url = f"{url}?{parse.urlencode(params)}"

    body = None
    if payload is not None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")

    req = request.Request(
        url=url,
        method=method.upper(),
        headers=_supabase_headers(prefer_representation=prefer_representation),
        data=body,
    )
    try:
        with request.urlopen(req, timeout=25) as response:
            raw = response.read().decode("utf-8")
            if not raw:
                return {}
            try:
                return json.loads(raw)
            except json.JSONDecodeError:
                return {"raw": raw}
    except HTTPError as error:
        details = error.read().decode("utf-8", errors="replace") if hasattr(error, "read") else str(error)
        raise SupabaseProspectsError(f"Supabase HTTP {error.code}: {details}") from None
    except URLError as error:
        raise SupabaseProspectsError(f"Connexion Supabase impossible: {error.reason}") from None


def _clean_candidate(value: Any) -> str | None:
    text = _normalize_text(value)
    return text if text else None


def _extract_prospect_fields(prospect: dict[str, Any]) -> dict[str, Any]:
    first_name = _clean_candidate(
        prospect.get("first_name")
        or prospect.get("firstName")
        or prospect.get("prenom")
    )
    last_name = _clean_candidate(
        prospect.get("last_name")
        or prospect.get("lastName")
        or prospect.get("nom")
        or prospect.get("name")
    )
    company = _clean_candidate(
        prospect.get("company")
        or prospect.get("company_name")
        or prospect.get("companyName")
        or prospect.get("raison_sociale")
    )
    email = _clean_candidate(
        prospect.get("email")
        or prospect.get("email_address")
        or prospect.get("mail")
    )
    phone = _clean_candidate(
        prospect.get("phone")
        or prospect.get("phone_number")
        or prospect.get("telephone")
        or prospect.get("mobile")
    )
    street = _clean_candidate(
        prospect.get("address")
        or prospect.get("address_line")
        or prospect.get("street")
        or prospect.get("ligne_principale")
    )
    postal_code = _clean_candidate(
        prospect.get("postal_code")
        or prospect.get("postcode")
        or prospect.get("zip")
        or prospect.get("code_postal")
    )
    city = _clean_candidate(
        prospect.get("city")
        or prospect.get("commune")
        or prospect.get("ville")
    )

    if not first_name and not last_name and email:
        first_name = email.split("@", 1)[0][:32]
    if not last_name:
        last_name = company or "Prospect"
    if not first_name:
        first_name = "Nouveau"

    client_type = ClientType.ENTREPRISE if company else ClientType.PARTICULIER
    raison_sociale = company if client_type == ClientType.ENTREPRISE else None

    return {
        "firstName": first_name,
        "lastName": last_name,
        "company": company,
        "email": email,
        "phone": phone,
        "street": street,
        "postalCode": postal_code,
        "city": city,
        "country": "France",
        "clientType": client_type,
        "raisonSociale": raison_sociale,
    }


def list_new_prospects(*, status_filter: str | None = None, limit: int = 100) -> dict[str, Any]:
    params: dict[str, str] = {
        "select": "*",
        "order": "created_at.desc",
        "archived": "eq.false",
        "limit": str(max(1, min(int(limit or 100), 500))),
    }
    if status_filter:
        params["status"] = f"eq.{status_filter}"
    rows = _supabase_request("GET", "/rest/v1/prospects", params=params, prefer_representation=False)
    if not isinstance(rows, list):
        rows = []
    return {
        "rows": rows,
        "count": len(rows),
        "syncedAt": _iso_utc_now(),
    }


def get_prospect(prospect_id: str) -> dict[str, Any]:
    target = _normalize_text(prospect_id)
    if not target:
        raise SupabaseProspectsError("prospect_id manquant.")
    params = {
        "select": "*",
        "id": f"eq.{target}",
        "limit": "1",
    }
    rows = _supabase_request("GET", "/rest/v1/prospects", params=params, prefer_representation=False)
    if not isinstance(rows, list) or not rows:
        raise LookupError("Prospect introuvable.")
    return rows[0]


def update_prospect_status(prospect_id: str, *, status_value: str, note: str | None = None) -> dict[str, Any]:
    target = _normalize_text(prospect_id)
    next_status = _normalize_text(status_value)
    if not target:
        raise SupabaseProspectsError("prospect_id manquant.")
    if not next_status:
        raise SupabaseProspectsError("status obligatoire.")

    payload: dict[str, Any] = {
        "status": next_status,
        "updated_at": _iso_utc_now(),
    }
    if note is not None:
        payload["status_note"] = _normalize_text(note)

    rows = _supabase_request(
        "PATCH",
        "/rest/v1/prospects",
        params={"id": f"eq.{target}"},
        payload=payload,
        prefer_representation=True,
    )
    if not isinstance(rows, list) or not rows:
        raise LookupError("Prospect introuvable pour mise a jour.")
    return rows[0]


def mark_prospect_imported(
    prospect_id: str,
    *,
    sctd_client_id: str,
    sctd_project_id: str,
) -> dict[str, Any]:
    target = _normalize_text(prospect_id)
    if not target:
        raise SupabaseProspectsError("prospect_id manquant.")
    payload = {
        "imported_into_sctd": True,
        "imported_at": _iso_utc_now(),
        "sctd_client_id": _normalize_text(sctd_client_id),
        "sctd_project_id": _normalize_text(sctd_project_id),
        "status": "converted",
        "updated_at": _iso_utc_now(),
    }
    rows = _supabase_request(
        "PATCH",
        "/rest/v1/prospects",
        params={"id": f"eq.{target}"},
        payload=payload,
        prefer_representation=True,
    )
    if not isinstance(rows, list) or not rows:
        raise LookupError("Prospect introuvable pour marquage importe.")
    return rows[0]


def _extract_primary_project(client: Client) -> Projet | None:
    if client.projets:
        return client.projets[0]
    if client.etudes and client.etudes[0].projet:
        return client.etudes[0].projet
    return None


def _build_duplicate_candidates(db: Session, normalized: dict[str, Any]) -> list[dict[str, Any]]:
    rows = db.execute(
        select(Client)
        .options(joinedload(Client.projets).joinedload(Projet.adresse_site), joinedload(Client.etudes).joinedload(Etude.projet).joinedload(Projet.adresse_site))
    ).unique().scalars().all()

    wanted_email = _normalize_match_text(normalized.get("email"))
    wanted_phone = _normalize_phone(normalized.get("phone"))
    wanted_name = _normalize_match_text(f"{normalized.get('firstName') or ''} {normalized.get('lastName') or ''}")
    wanted_city = _normalize_match_text(normalized.get("city"))

    candidates: list[dict[str, Any]] = []
    for client in rows:
        client_email = _normalize_match_text(client.email_principal)
        client_phone = _normalize_phone(client.telephone_principal)
        client_name = _normalize_match_text(f"{client.prenom or ''} {client.nom or ''}")
        project = _extract_primary_project(client)
        address = project.adresse_site if project and project.adresse_site else None
        client_city = _normalize_match_text(address.commune if address else "")

        reasons: list[str] = []
        if wanted_email and client_email and wanted_email == client_email:
            reasons.append("email_exact")
        if wanted_phone and client_phone and wanted_phone == client_phone:
            reasons.append("phone_exact")
        if wanted_name and client_name and wanted_name == client_name and wanted_city and client_city and wanted_city == client_city:
            reasons.append("name_city_exact")

        if not reasons:
            continue

        candidates.append(
            {
                "clientId": client.id,
                "clientReference": client.reference,
                "fullName": f"{_normalize_text(client.prenom)} {_normalize_text(client.nom)}".strip() or _normalize_text(client.nom),
                "email": client.email_principal or "",
                "phone": client.telephone_principal or "",
                "projectId": project.id if project else None,
                "projectReference": project.reference if project else None,
                "reasons": reasons,
            }
        )

    return candidates


def convert_prospect_to_client(
    db: Session,
    *,
    prospect_id: str,
    force_create: bool = False,
) -> dict[str, Any]:
    prospect = get_prospect(prospect_id)
    normalized = _extract_prospect_fields(prospect)
    duplicates = _build_duplicate_candidates(db, normalized)
    if duplicates and not force_create:
        return {
            "ok": False,
            "requiresDecision": True,
            "reason": "duplicates_detected",
            "duplicates": duplicates,
            "prospect": prospect,
        }

    payload = ClientCreate(
        type_client=normalized["clientType"],
        nom=normalized["lastName"] or "Prospect",
        prenom=normalized["firstName"] if normalized["clientType"] == ClientType.PARTICULIER else None,
        raison_sociale=normalized["raisonSociale"] if normalized["clientType"] == ClientType.ENTREPRISE else None,
        email_principal=normalized["email"],
        telephone_principal=normalized["phone"],
    )
    created_client = create_client(db, payload)

    project = _extract_primary_project(created_client)
    if project and any([normalized.get("street"), normalized.get("postalCode"), normalized.get("city")]):
        update_project_address(
            db,
            project.id,
            AddressUpdate(
                ligne_principale=normalized.get("street"),
                code_postal=normalized.get("postalCode"),
                commune=normalized.get("city"),
                pays=normalized.get("country") or "France",
            ),
        )
        db.refresh(created_client)

    project = _extract_primary_project(created_client)
    imported = mark_prospect_imported(
        prospect_id,
        sctd_client_id=created_client.id,
        sctd_project_id=project.id if project else "",
    )

    return {
        "ok": True,
        "requiresDecision": False,
        "client": {
            "clientId": created_client.id,
            "clientReference": created_client.reference,
            "projectId": project.id if project else None,
            "projectReference": project.reference if project else None,
        },
        "prospect": imported,
        "duplicates": duplicates,
    }


def prospects_counts() -> dict[str, Any]:
    rows = _supabase_request(
        "GET",
        "/rest/v1/prospects",
        params={"select": "status,imported_into_sctd,archived", "archived": "eq.false", "limit": "1000"},
        prefer_representation=False,
    )
    if not isinstance(rows, list):
        rows = []
    counts: dict[str, int] = {
        "total": len(rows),
        "imported": 0,
        "new": 0,
        "in_progress": 0,
        "converted": 0,
    }
    for row in rows:
        if bool(row.get("imported_into_sctd")):
            counts["imported"] += 1
        status_value = _normalize_match_text(row.get("status") or "new")
        if status_value in counts:
            counts[status_value] += 1
    return {"counts": counts, "syncedAt": _iso_utc_now()}
