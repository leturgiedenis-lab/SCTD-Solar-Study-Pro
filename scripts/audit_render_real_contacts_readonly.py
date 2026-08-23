import json
import re
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
import sys
from typing import Any

import httpx
from sqlalchemy import select


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
TESTS_DIR = ROOT / "tests"
OUT_JSON = ROOT / "logs" / "audit_render_real_contacts_report.json"
OUT_JSON.parent.mkdir(parents=True, exist_ok=True)

from backend.config import settings
from backend.database import SessionLocal
from backend.models import Client, CrmClientProfile, SimulatorDeletedProspectV1


@dataclass
class TestSignatures:
    names: set[str]
    emails: set[str]
    phones: set[str]
    addresses: set[str]
    literals: set[str]


def _norm_text(value: Any) -> str:
    return re.sub(r"\s+", " ", str(value or "").strip().lower())


def _norm_phone(value: Any) -> str:
    digits = re.sub(r"\D", "", str(value or ""))
    if digits.startswith("33") and len(digits) >= 11:
        digits = "0" + digits[2:]
    return digits


def _collect_test_signatures() -> TestSignatures:
    names: set[str] = set()
    emails: set[str] = set()
    phones: set[str] = set()
    addresses: set[str] = set()
    literals: set[str] = set()

    explicit_literals = {
        "rooffix", "rooffix final", "qa roof validation", "alice fallback", "jean toit", "nouveau client",
        "test", "qa", "dummy", "example.test", "test.local", "localhost"
    }
    literals.update(explicit_literals)

    if not TESTS_DIR.exists():
        return TestSignatures(names, emails, phones, addresses, literals)

    email_re = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
    phone_re = re.compile(r"(?:\+33|0)\s*[1-9](?:[\s.\-]*\d{2}){4}")

    for path in TESTS_DIR.rglob("*"):
        if not path.is_file():
            continue
        if path.suffix.lower() not in {".py", ".js", ".mjs", ".ts", ".json", ".txt", ".md"}:
            continue
        try:
            content = path.read_text(encoding="utf-8", errors="ignore")
        except Exception:
            continue

        low = content.lower()
        for token in [
            "rooffix", "qa roof", "alice fallback", "jean toit", "nouveau client", "simulateur", "prospect", "test"
        ]:
            if token in low:
                literals.add(token)

        for em in email_re.findall(content):
            emails.add(_norm_text(em))

        for ph in phone_re.findall(content):
            n = _norm_phone(ph)
            if n:
                phones.add(n)

        for m in re.findall(r"(?:firstName|prenom|lastName|nom)\s*[:=]\s*[\"']([^\"']+)[\"']", content):
            txt = _norm_text(m)
            if txt:
                names.add(txt)

        for m in re.findall(r"(?:address|adresse|ligne_principale|city|commune)\s*[:=]\s*[\"']([^\"']+)[\"']", content):
            txt = _norm_text(m)
            if txt:
                addresses.add(txt)

    # Ajout explicite des noms de test mentionnés
    names.update({_norm_text(x) for x in ["RoofFix Final", "QA Roof Validation", "Alice Fallback", "Jean Toit", "Nouveau Client"]})

    return TestSignatures(names=names, emails=emails, phones=phones, addresses=addresses, literals=literals)


async def _fetch_render_all() -> list[dict[str, Any]]:
    base = str(settings.simulator_sync_url or "").strip().rstrip("/")
    token = str(settings.internal_api_token or "").strip()
    if not base:
        raise RuntimeError("SCTD_SIMULATOR_SYNC_URL non configurée")
    if not token:
        raise RuntimeError("SCTD_INTERNAL_SYNC_TOKEN non configuré")

    all_rows: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    page_limit = 500

    async with httpx.AsyncClient(timeout=40.0) as client:
        for _ in range(30):
            resp = await client.get(
                f"{base}/api/internal/simulator/prospects",
                params={"limit": page_limit},
                headers={"Authorization": f"Bearer {token}"},
            )
            if resp.status_code != 200:
                raise RuntimeError(f"Render API HTTP {resp.status_code}: {resp.text[:300]}")
            payload = resp.json() if resp.content else {}
            rows = payload.get("prospects") if isinstance(payload, dict) else []
            rows = rows if isinstance(rows, list) else []

            new_count = 0
            for row in rows:
                rid = str(row.get("prospectId") or row.get("clientId") or "").strip()
                if not rid:
                    rid = f"NO_ID::{len(all_rows)}"
                if rid in seen_ids:
                    continue
                seen_ids.add(rid)
                all_rows.append(row)
                new_count += 1

            if len(rows) < page_limit or new_count == 0:
                break

    # Tri récent -> ancien
    def _dt(r: dict[str, Any]) -> str:
        return str(r.get("updatedAt") or r.get("createdAt") or "")

    all_rows.sort(key=_dt, reverse=True)
    return all_rows


def _build_local_indexes() -> tuple[dict[str, dict[str, Any]], set[str]]:
    crm_by_remote: dict[str, dict[str, Any]] = {}
    tombstones: set[str] = set()

    with SessionLocal() as db:
        rows = db.execute(
            select(Client, CrmClientProfile)
            .join(CrmClientProfile, CrmClientProfile.client_id == Client.id)
            .where(CrmClientProfile.lead_origin == "simulateur-solaire")
        ).all()

        for client, profile in rows:
            data: dict[str, Any] = {}
            if profile.validated_fields_json:
                try:
                    data = json.loads(profile.validated_fields_json)
                except Exception:
                    data = {}
            rid = str(data.get("remoteSimulatorProspectId") or "").strip()
            if rid:
                crm_by_remote[rid] = {
                    "client_id": client.id,
                    "name": f"{client.prenom or ''} {client.nom or ''}".strip(),
                    "email": client.email_principal,
                    "phone": client.telephone_principal,
                    "status": profile.workflow_status,
                }

        t_rows = db.execute(select(SimulatorDeletedProspectV1.remote_prospect_id)).all()
        for (rid,) in t_rows:
            val = str(rid or "").strip()
            if val:
                tombstones.add(val)

    return crm_by_remote, tombstones


def _is_test_confirmed(row: dict[str, Any], sig: TestSignatures) -> tuple[bool, str]:
    first = _norm_text(row.get("firstName"))
    last = _norm_text(row.get("lastName"))
    full = _norm_text(f"{row.get('firstName') or ''} {row.get('lastName') or ''}")
    email = _norm_text(row.get("email"))
    phone = _norm_phone(row.get("phone"))
    addr = _norm_text(row.get("address"))

    # correspondances fortes explicites
    if full in sig.names or first in sig.names or last in sig.names:
        return True, "Nom correspond à un jeu de test connu"
    if email and (email in sig.emails or email.endswith("@example.test") or email.endswith("@test.local")):
        return True, "Email de test connu"
    if phone and phone in sig.phones:
        return True, "Téléphone utilisé en test"
    if addr and addr in sig.addresses:
        return True, "Adresse utilisée en test"

    combined = " ".join([full, email, addr, str(row.get("source") or "")]).lower()
    if any(tok in combined for tok in ["rooffix", "qa roof", "alice fallback", "jean toit", "nouveau client"]):
        return True, "Mot-clé explicite de scénario de test"

    # faibles signaux tests
    if "test" in combined and (email.endswith("@example.com") or email.endswith("@example.test") or email.endswith("@test.local")):
        return True, "Pattern test explicite (test + domaine)"

    return False, ""


def _classify(row: dict[str, Any], sig: TestSignatures) -> tuple[str, str]:
    is_test, reason = _is_test_confirmed(row, sig)
    if is_test:
        return "C", reason

    first = _norm_text(row.get("firstName"))
    last = _norm_text(row.get("lastName"))
    phone = _norm_phone(row.get("phone"))
    address = _norm_text(row.get("address"))
    email = _norm_text(row.get("email"))

    has_name = bool(first and last)
    has_phone = len(phone) >= 10
    has_contact = has_phone or bool(email)
    has_address = len(address) >= 6

    if has_name and has_contact and has_address:
        return "A", "Données cohérentes, aucune signature de test"

    return "B", "Données incomplètes/ambiguës sans preuve de test"


def _extract_power_price(row: dict[str, Any]) -> tuple[Any, Any]:
    sim = row.get("simulation") if isinstance(row.get("simulation"), dict) else {}
    power = sim.get("powerKwc")
    price = sim.get("price") or sim.get("priceTtc")
    return power, price


def main() -> None:
    sig = _collect_test_signatures()
    render_rows = __import__("asyncio").run(_fetch_render_all())
    crm_by_remote, tombstones = _build_local_indexes()

    report: dict[str, Any] = {
        "generatedAt": datetime.utcnow().isoformat() + "Z",
        "totalRender": 0,
        "counts": {
            "A": 0,
            "B": 0,
            "C": 0,
            "presentInCrm_A_B": 0,
            "missingPotential_A_B": 0,
        },
        "rows": [],
        "missingPotential": [],
    }

    for row in render_rows:
        rid = str(row.get("prospectId") or row.get("clientId") or "").strip()
        cls, reason = _classify(row, sig)
        in_crm = rid in crm_by_remote if rid else False
        has_tombstone = rid in tombstones if rid else False
        power, price = _extract_power_price(row)

        entry = {
            "date": row.get("updatedAt") or row.get("createdAt"),
            "firstName": row.get("firstName"),
            "lastName": row.get("lastName"),
            "phone": row.get("phone"),
            "email": row.get("email"),
            "address": row.get("address"),
            "powerKwc": power,
            "estimatedPrice": price,
            "remoteId": rid,
            "inCrm": in_crm,
            "tombstone": has_tombstone,
            "classification": cls,
            "reason": reason,
        }
        report["rows"].append(entry)

        report["counts"][cls] += 1
        if cls in {"A", "B"} and in_crm:
            report["counts"]["presentInCrm_A_B"] += 1
        if cls in {"A", "B"} and (not in_crm) and (not has_tombstone):
            report["missingPotential"].append(entry)

    report["totalRender"] = len(report["rows"])
    report["counts"]["missingPotential_A_B"] = len(report["missingPotential"])

    def _sort_key(x: dict[str, Any]) -> str:
        return str(x.get("date") or "")

    report["missingPotential"].sort(key=_sort_key, reverse=True)

    OUT_JSON.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Rapport écrit: {OUT_JSON}")
    print(json.dumps({
        "TOTAL": report["totalRender"],
        "A": report["counts"]["A"],
        "B": report["counts"]["B"],
        "C": report["counts"]["C"],
        "A_B_present_CRM": report["counts"]["presentInCrm_A_B"],
        "A_B_missing_potential": report["counts"]["missingPotential_A_B"],
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
