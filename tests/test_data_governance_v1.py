from datetime import datetime, timezone

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from backend.crm.clients_service_v1 import get_crm_clients_table_v1
from backend.crm.data_governance_service_v1 import (
    build_purge_dry_run_v1,
    delete_quote_business_v1,
    restore_quote_business_v1,
)
from backend.database import Base
from backend.models import SupplierOrder
from backend.orchestrator.project_orchestrator_v1 import apply_project_state_patch_v1, get_project_state_v1
from backend.schemas import ClientCreate
from backend.services import create_client


def make_session() -> Session:
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    return Session(engine)


def _seed_project_with_quote(db: Session) -> tuple[str, str, str, int]:
    client = create_client(
        db,
        ClientCreate(
            type_client="PARTICULIER",
            nom="Durand",
            prenom="Alice",
            email_principal="alice.durand@example.com",
            telephone_principal="+33612345678",
        ),
    )
    project_id = client.etudes[0].projet.id
    quote_id = "DEV-UNIT-001"
    quote_version = 1

    apply_project_state_patch_v1(
        db,
        project_id=project_id,
        source_module="quotation",
        event_type="quotation.validated",
        actor="pytest-user",
        changes={
            "quotation": {
                "quoteId": quote_id,
                "quoteNumber": quote_id,
                "quoteVersion": quote_version,
                "status": "validated",
                "savedQuotes": [
                    {
                        "quoteId": quote_id,
                        "quoteNumber": quote_id,
                        "quoteVersion": quote_version,
                        "status": "validated",
                        "totals": {"totalHt": 1000, "totalVat": 100, "totalTtc": 1100},
                        "summary": {"panelCount": 6, "powerKwc": 3.0},
                        "items": [],
                        "updatedAt": datetime.now(timezone.utc).isoformat(),
                    }
                ],
            }
        },
        payload={"quoteId": quote_id, "quoteVersion": quote_version, "validated": True},
    )

    return client.id, project_id, quote_id, quote_version


def test_crm_clients_table_includes_project_state_quotes() -> None:
    with make_session() as db:
        _seed_project_with_quote(db)

        payload = get_crm_clients_table_v1(db, page=1, page_size=10)
        assert payload["rows"], "Expected at least one CRM row"

        row = payload["rows"][0]
        quotations = row.get("quotations") or []
        assert quotations, "Expected quotations to be populated from project state"
        assert quotations[0]["quoteNumber"] == "DEV-UNIT-001"


def test_purge_dry_run_blocks_when_supplier_data_linked() -> None:
    with make_session() as db:
        client_id, project_id, _, _ = _seed_project_with_quote(db)

        db.add(
            SupplierOrder(
                supplier="wattuneed",
                supplier_order_reference="WTN-UNIT-001",
                client_id=client_id,
                project_id=project_id,
                currency="EUR",
                raw_fingerprint="WTN-UNIT-001",
                imported_at=datetime.now(timezone.utc),
                last_synced_at=datetime.now(timezone.utc),
                match_status="UNMATCHED",
            )
        )
        db.commit()

        report = build_purge_dry_run_v1(
            db,
            actor="pytest-user",
            request_payload={
                "operations": ["quotes", "dp", "project", "client"],
                "projectIds": [project_id],
                "clientIds": [client_id],
            },
        )

        assert report["canExecute"] is False
        assert any(item.get("code") == "SUPPLIER_DATA_PROTECTED" for item in report.get("blockers", []))


def test_delete_and_restore_quote_business_flow() -> None:
    with make_session() as db:
        _, project_id, quote_id, quote_version = _seed_project_with_quote(db)

        deleted = delete_quote_business_v1(
            db,
            project_id=project_id,
            quote_id=quote_id,
            quote_version=quote_version,
            actor="pytest-user",
            dry_run=False,
        )
        assert deleted["removedCount"] == 1

        state_after_delete = get_project_state_v1(db, project_id)
        saved_after_delete = (state_after_delete.get("state", {}).get("quotation", {}) or {}).get("savedQuotes", [])
        assert saved_after_delete == []

        restored = restore_quote_business_v1(
            db,
            project_id=project_id,
            quote_id=quote_id,
            quote_version=quote_version,
            actor="pytest-user",
        )
        assert restored["restored"] is True

        state_after_restore = get_project_state_v1(db, project_id)
        saved_after_restore = (state_after_restore.get("state", {}).get("quotation", {}) or {}).get("savedQuotes", [])
        assert any(str(item.get("quoteId")) == quote_id for item in saved_after_restore)
