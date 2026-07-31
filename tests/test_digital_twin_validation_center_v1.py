import json

from fastapi.testclient import TestClient

from backend.app import app
from backend.extensions.single_line_diagram_v2 import validation_center_v1


HEADERS = {
    "X-SCTD-Permissions": "crm.clients.read,crm.clients.update,supplier.wattuneed.read",
    "X-SCTD-User-Id": "dtvc-v1-tester",
}


def _prepare_report(tmp_path):
    report = {
        "summary": {
            "remainingToValidate": 3,
        },
        "cases": [
            {
                "projectReference": "P-001",
                "client": "Client A",
                "target": "mono",
                "gaps": [
                    {
                        "field": "schema_unifilaire",
                        "status": "avertissement",
                        "graph": "SVG-A",
                        "sources": {
                            "pdf": "SVG-B",
                        },
                    },
                    {
                        "field": "puissance_totale_kwc",
                        "status": "bloquant",
                        "graph": 6.0,
                        "sources": {
                            "devis": 5.5,
                            "crm": 5.5,
                        },
                    },
                ],
            },
            {
                "projectReference": "P-002",
                "client": "Client B",
                "target": "hybrid",
                "gaps": [
                    {
                        "field": "bom",
                        "status": "donnee_manquante",
                        "graph": None,
                        "sources": {
                            "devis": "BOM absent",
                        },
                    }
                ],
            },
        ],
    }

    report_path = tmp_path / "report.json"
    state_path = tmp_path / "state.json"
    report_path.write_text(json.dumps(report), encoding="utf-8")

    validation_center_v1._base_report_path = lambda: report_path
    validation_center_v1._state_path = lambda: state_path


def test_validation_center_rows_and_filters(tmp_path):
    _prepare_report(tmp_path)

    with TestClient(app) as client:
        response = client.get("/api/crm/digital-twin/validation-center/v1/rows", headers=HEADERS)
        assert response.status_code == 200
        body = response.json()

        assert body["summary"]["dossiersTestes"] == 2
        assert body["summary"]["totalRows"] == 3
        assert len(body["rows"]) == 3

        filtered = client.get(
            "/api/crm/digital-twin/validation-center/v1/rows?gapType=synchronisation",
            headers=HEADERS,
        )
        assert filtered.status_code == 200
        filtered_body = filtered.json()
        assert len(filtered_body["rows"]) == 2


def test_validation_center_decision_batch_history_and_report(tmp_path):
    _prepare_report(tmp_path)

    with TestClient(app) as client:
        rows = client.get("/api/crm/digital-twin/validation-center/v1/rows", headers=HEADERS).json()["rows"]
        assert rows

        single_row = rows[0]
        decision_payload = {
            "user": "qa-user",
            "oldValue": single_row.get("pdf"),
            "newValue": single_row.get("electricalGraph"),
            "sourceRetained": "ElectricalGraph",
            "justification": "Alignement avec la source de verite.",
            "documentReference": "DOC-REF-1",
            "action": "valider_graph",
            "validationStatus": "CORRECTION_VALIDEE",
            "confirmPropagation": True,
        }
        decision = client.post(
            f"/api/crm/digital-twin/validation-center/v1/rows/{single_row['rowId']}/decision",
            headers=HEADERS,
            json=decision_payload,
        )
        assert decision.status_code == 200

        sync_rows = [row for row in rows if row["gapType"] == "synchronisation" and row["categorie"] == "schema"]
        batch_payload = {
            "rowIds": [row["rowId"] for row in sync_rows],
            "user": "qa-user",
            "oldValue": "legacy",
            "newValue": "graph",
            "sourceRetained": "ElectricalGraph",
            "justification": "Lot de synchronisation confirme.",
            "documentReference": "BATCH-REF-1",
            "action": "synchroniser_depuis_graph",
            "validationStatus": "CONFIRME_CONFORME",
            "confirmPropagation": False,
        }
        batch = client.post(
            "/api/crm/digital-twin/validation-center/v1/batch-decision",
            headers=HEADERS,
            json=batch_payload,
        )
        assert batch.status_code == 200
        assert batch.json()["count"] == len(sync_rows)

        history = client.get("/api/crm/digital-twin/validation-center/v1/history?limit=20", headers=HEADERS)
        assert history.status_code == 200
        assert len(history.json()["rows"]) >= 2

        report_json = client.get("/api/crm/digital-twin/validation-center/v1/report?format=json", headers=HEADERS)
        assert report_json.status_code == 200
        assert report_json.json()["format"] == "json"

        report_html = client.get("/api/crm/digital-twin/validation-center/v1/report?format=html", headers=HEADERS)
        assert report_html.status_code == 200
        assert "<html>" in report_html.json()["content"]
