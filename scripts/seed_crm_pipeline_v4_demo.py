from __future__ import annotations

import argparse
import json
import urllib.request


DEFAULT_BASE_URL = "http://127.0.0.1:8000"
HEADERS = {
    "Content-Type": "application/json",
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "seed-script",
}


def _request_json(base_url: str, method: str, path: str, payload: dict | None = None) -> dict:
    url = f"{base_url}{path}"
    body = json.dumps(payload or {}).encode("utf-8") if payload is not None else None
    request = urllib.request.Request(url, data=body, method=method)
    for key, value in HEADERS.items():
        request.add_header(key, value)

    with urllib.request.urlopen(request, timeout=30) as response:
        raw = response.read().decode("utf-8")
        return json.loads(raw) if raw else {}


def _create_client(base_url: str, index: int) -> tuple[str, str]:
    payload = {
        "type_client": "PARTICULIER",
        "nom": f"DemoPipeline{index:02d}",
        "prenom": "CRM",
        "email_principal": f"demo-pipeline-{index:02d}@sctd.local",
    }
    created = _request_json(base_url, "POST", "/api/clients", payload)
    return created["id"], created["reference"]


def _patch_profile(base_url: str, client_id: str, payload: dict) -> None:
    _request_json(base_url, "PATCH", f"/api/crm/clients/v1/{client_id}/profile", {**payload, "userName": "seed-script"})


def seed_pipeline_demo(base_url: str) -> list[dict]:
    stages = [
        ("Prospect", {}),
        ("Étude", {"workflowStatus": "Étude en cours", "installationPowerKwc": 3.2}),
        ("Devis", {"workflowStatus": "Devis envoyé", "quoteTotalTtc": 8200.0}),
        ("Devis signé", {"workflowStatus": "Devis signé", "quoteTotalTtc": 9100.0}),
        ("Commande", {"workflowStatus": "Commande fournisseur passée", "wattuneedReference": "WTN-DEMO-001"}),
        ("Livraison", {"workflowStatus": "Matériel reçu", "wattuneedReference": "WTN-DEMO-002", "supplierOrderStatus": "Livré"}),
        ("Pose", {"workflowStatus": "Pose planifiée", "installationDate": "2026-08-12T09:00:00+00:00"}),
        ("Facturation", {"workflowStatus": "Solde à encaisser", "quoteTotalTtc": 5000.0, "remainingToPay": 4000.0, "paymentStatus": "En attente"}),
        ("Paiement", {"workflowStatus": "Solde à encaisser", "quoteTotalTtc": 5000.0, "remainingToPay": 0.0, "paymentStatus": "Reçu"}),
        ("SAV", {"workflowStatus": "SAV ouvert", "serviceStatus": "Ouvert"}),
        ("Terminé", {"workflowStatus": "Dossier terminé"}),
    ]

    created_rows = []
    for index, (stage, profile_payload) in enumerate(stages, start=1):
        client_id, reference = _create_client(base_url, index)
        if profile_payload:
            _patch_profile(base_url, client_id, profile_payload)
        created_rows.append({"clientId": client_id, "reference": reference, "stage": stage})
    return created_rows


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed demo CRM dossiers for Pipeline V4 columns.")
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL)
    args = parser.parse_args()

    rows = seed_pipeline_demo(args.base_url)
    print("Demo dossiers created:")
    for row in rows:
        print(f"- {row['reference']} -> {row['stage']}")


if __name__ == "__main__":
    main()
