from fastapi.testclient import TestClient

from backend.app import app


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "erp-freeze-tester",
}


def _create_project(client: TestClient) -> str:
    response = client.post(
        "/api/clients",
        headers=HEADERS,
        json={"type_client": "PARTICULIER", "nom": "Freeze", "prenom": "Core"},
    )
    assert response.status_code == 201
    payload = response.json()
    return payload["etudes"][0]["projet"]["id"]


def _emit(client: TestClient, project_id: str, event_type: str, changes: dict, payload: dict | None = None) -> None:
    response = client.patch(
        f"/api/internal/projects/{project_id}/state",
        headers=HEADERS,
        json={
            "sourceModule": "workflow",
            "eventType": event_type,
            "actor": "erp-freeze-tester",
            "changes": changes,
            "payload": payload or {},
        },
    )
    assert response.status_code == 200


def test_erp_core_journey_transitions_emit_expected_events() -> None:
    with TestClient(app) as client:
        project_id = _create_project(client)

        transitions = [
            ("PROSPECT", {"crm": {"status": "PROSPECT"}}, {}),
            ("STUDY_STARTED", {"study": {"status": "IN_PROGRESS"}}, {}),
            ("QUOTE_SENT", {"quotation": {"status": "SENT"}}, {}),
            ("QUOTE_SIGNED", {"quotation": {"status": "SIGNED", "signed": True}}, {"signed": True}),
            ("ORDER_IMPORTED", {"wattuneed": {"order": "WTN-001", "status": "IMPORTED"}}, {}),
            ("ORDER_MATCHED", {"wattuneed": {"matched": True}}, {}),
            ("MATERIAL_RECEIVED", {"material": {"status": "RECEIVED"}}, {}),
            ("INSTALL_PLANNED", {"planning": {"status": "PLANNED"}}, {}),
            ("INSTALL_DONE", {"installation": {"status": "DONE"}}, {}),
            ("INVOICE_CREATED", {"billing": {"invoices": [{"reference": "FAC-001", "amount": 1000}]}}, {}),
            ("PAYMENT_RECEIVED", {"payments": {"entries": [{"reference": "PAY-001", "amount": 1000}]}}, {}),
            ("SAV_CREATED", {"sav": {"tickets": [{"id": "SAV-001"}]}}, {}),
        ]

        for event_type, changes, payload in transitions:
            _emit(client, project_id, event_type, changes, payload)

        timeline = client.get(f"/api/internal/projects/{project_id}/timeline?limit=500", headers=HEADERS)
        assert timeline.status_code == 200
        events = {row["eventType"] for row in timeline.json()["rows"]}

        for event_type, _, _ in transitions:
            assert event_type in events

        # Rules engine side effects expected at quote signature.
        assert "installer.folder.created" in events
        assert "planning.created" in events
        assert "payment.schedule.created" in events
        assert "supplier.order.requested" in events
        assert "billing.deposit.prepared" in events

        tasks_poseur = client.get(f"/api/internal/projects/{project_id}/tasks?role=POSEUR", headers=HEADERS)
        assert tasks_poseur.status_code == 200
        assert any("dossier poseur" in row["title"].lower() for row in tasks_poseur.json()["rows"])

        notifications_direction = client.get(
            f"/api/internal/projects/{project_id}/notifications?role=DIRECTION&only_unread=true",
            headers=HEADERS,
        )
        assert notifications_direction.status_code == 200
        assert notifications_direction.json()["count"] >= 1
