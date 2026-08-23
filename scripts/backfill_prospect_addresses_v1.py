"""Complete les fiches prospects simulateur (code postal / ville) manquantes.

Utilise l'extracteur corrige `_extract_postal_city_from_address` sur l'adresse deja
stockee localement (issue des precedentes synchronisations Render). Ne modifie que
les champs postalCode/city absents; ne touche a aucune autre donnee.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from sqlalchemy import select

from backend.database import SessionLocal
from backend.models import Client, CrmClientProfile
from backend.simulator_sync_service import (
    _compose_full_address_line,
    _extract_postal_city_from_address,
    _update_client_project_address,
)


def main() -> None:
    db = SessionLocal()
    updated = []
    try:
        rows = db.execute(
            select(Client, CrmClientProfile)
            .join(CrmClientProfile, CrmClientProfile.client_id == Client.id)
            .where(CrmClientProfile.lead_origin == "simulateur-solaire")
        ).all()

        for client, profile in rows:
            try:
                sim_data = json.loads(profile.validated_fields_json or "{}")
            except Exception:
                sim_data = {}

            postal_code = str(sim_data.get("postalCode") or "").strip()
            city = str(sim_data.get("city") or "").strip()
            address = str(sim_data.get("address") or "").strip()

            if postal_code and city:
                continue

            parsed_postal, parsed_city = _extract_postal_city_from_address(address)
            new_postal = postal_code or parsed_postal
            new_city = city or parsed_city
            if not new_postal and not new_city:
                continue
            if new_postal == postal_code and new_city == city:
                continue

            sim_data["postalCode"] = new_postal
            sim_data["city"] = new_city
            sim_data["address"] = _compose_full_address_line(address, new_postal, new_city)
            profile.validated_fields_json = json.dumps(sim_data, ensure_ascii=False)

            _update_client_project_address(client, {}, sim_data, db)

            updated.append({
                "client": f"{client.prenom or ''} {client.nom or ''}".strip(),
                "clientId": client.id,
                "postalCode": new_postal,
                "city": new_city,
            })

        db.commit()
    finally:
        db.close()

    print(json.dumps({"updatedCount": len(updated), "updated": updated}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
