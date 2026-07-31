from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "pytest-user",
}


def _create_project(client: TestClient) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={"type_client": "PARTICULIER", "nom": "ERP", "prenom": "Test", "email_principal": "erp@test.local"},
    )
    assert response.status_code == 201
    payload = response.json()
    return payload["etudes"][0]["projet"]["id"]


def _patch_state(client: TestClient, project_id: str, source: str, event_type: str, changes: dict, payload: dict | None = None) -> dict:
    response = client.patch(
        f"/api/internal/projects/{project_id}/state",
        headers=HEADERS,
        json={
            "sourceModule": source,
            "eventType": event_type,
            "actor": "pytest-user",
            "changes": changes,
            "payload": payload or {},
        },
    )
    assert response.status_code == 200
    return response.json()


def test_project_orchestrator_v1_end_to_end_workflow() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client)

        state_initial = client.get(f"/api/internal/projects/{project_id}/state", headers=HEADERS)
        assert state_initial.status_code == 200
        assert state_initial.json()["projectId"] == project_id

        # Modifier dossier
        update_address = client.patch(
            f"/api/projets/{project_id}/adresse",
            headers=HEADERS,
            json={
                "ligne_principale": "10 Avenue ERP",
                "code_postal": "75001",
                "commune": "Paris",
                "pays": "France",
            },
        )
        assert update_address.status_code == 200

        # Signer devis (rules engine)
        signed = client.post(f"/api/internal/projects/{project_id}/workflow/sign-quote?actor=pytest-user", headers=HEADERS)
        assert signed.status_code == 200
        signed_payload = signed.json()
        assert "planning.created" in signed_payload["actions"]
        assert "supplier.order.requested" in signed_payload["actions"]

        # Commander
        _patch_state(
            client,
            project_id,
            "wattuneed",
            "supplier.order.placed",
            {"wattuneed": {"status": "ORDERED", "orderReference": "WTN-ERP-001"}},
            {"supplier": "Wattuneed"},
        )

        # Recevoir materiel
        _patch_state(
            client,
            project_id,
            "material",
            "material.received",
            {"material": {"received": True, "delivery": "complete"}},
            {"warehouse": "DEPOT-01"},
        )

        # Planifier pose
        _patch_state(
            client,
            project_id,
            "planning",
            "installation.scheduled",
            {"planning": {"date": "2026-08-10", "team": "Equipe A"}},
            {"installer": "Poseur A"},
        )

        # Facturer
        _patch_state(
            client,
            project_id,
            "billing",
            "billing.invoice.created",
            {"billing": {"invoices": [{"reference": "FAC-ERP-001", "amountTtc": 4200.0}]}}
        )

        # Encaisser
        _patch_state(
            client,
            project_id,
            "payments",
            "payment.received",
            {
                "payments": {
                    "entries": [{"reference": "PAY-ERP-001", "amount": 1260.0}],
                    "remaining": 2940.0,
                }
            },
        )

        # Creer SAV
        _patch_state(
            client,
            project_id,
            "sav",
            "sav.ticket.created",
            {"sav": {"tickets": [{"id": "SAV-001", "priority": "HIGH"}]}}
        )

        # Exporter PDF
        _patch_state(
            client,
            project_id,
            "pdfV2",
            "pdf.exported",
            {"pdfV2": {"lastExport": "rapport-client.pdf"}},
        )

        # Synchroniser CRM / Wattuneed / Excel / IA
        _patch_state(client, project_id, "crm", "crm.synced", {"crm": {"lastSync": "ok"}})
        _patch_state(client, project_id, "wattuneed", "wattuneed.synced", {"wattuneed": {"lastSync": "ok"}})
        _patch_state(client, project_id, "excel", "excel.synced", {"documents": {"excel": "ok"}})
        _patch_state(client, project_id, "assistantIa", "assistant.synced", {"assistantIa": {"alerts": []}})

        # Timeline unique + non destructive
        timeline = client.get(f"/api/internal/projects/{project_id}/timeline?limit=500", headers=HEADERS)
        assert timeline.status_code == 200
        timeline_body = timeline.json()
        assert timeline_body["count"] > 12
        event_types = [row["eventType"] for row in timeline_body["rows"]]
        assert "quotation.signed" in event_types
        assert "billing.invoice.created" in event_types
        assert "pdf.exported" in event_types

        # Tasks filtrees par role
        tasks_poseur = client.get(f"/api/internal/projects/{project_id}/tasks?role=POSEUR", headers=HEADERS)
        assert tasks_poseur.status_code == 200
        assert any("dossier poseur" in row["title"].lower() for row in tasks_poseur.json()["rows"])

        # Notifications filtrees
        notifications_direction = client.get(
            f"/api/internal/projects/{project_id}/notifications?role=DIRECTION&only_unread=true",
            headers=HEADERS,
        )
        assert notifications_direction.status_code == 200
        assert notifications_direction.json()["count"] >= 1

        # Dashboard Poseur
        poseur_dashboard = client.get(f"/api/internal/projects/{project_id}/dashboard/poseur", headers=HEADERS)
        assert poseur_dashboard.status_code == 200
        assert poseur_dashboard.json()["address"]["city"] == "Paris"

        # Dashboard Comptabilite
        accounting_dashboard = client.get(f"/api/internal/projects/{project_id}/dashboard/comptabilite", headers=HEADERS)
        assert accounting_dashboard.status_code == 200
        assert len(accounting_dashboard.json()["invoices"]) >= 1

        # Dashboard Direction consolide
        direction_dashboard = client.get("/api/internal/dashboard/direction", headers=HEADERS)
        assert direction_dashboard.status_code == 200
        assert "signatureRate" in direction_dashboard.json()["kpis"]
        assert "wattuneedOrders" in direction_dashboard.json()["kpis"]

        # Documentation technique auto-generatee
        docs = client.get("/api/internal/docs/technical", headers=HEADERS)
        assert docs.status_code == 200
        docs_body = docs.json()
        assert "ProjectStateV1" in docs_body["markdown"]
        assert any(route.startswith("GET /api/internal/projects/") for route in docs_body["api"])
