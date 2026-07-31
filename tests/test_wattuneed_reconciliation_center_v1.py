import json

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from backend.database import Base
from backend.integrations.wattuneed.service_v1 import (
    get_wattuneed_reconciliation_center_v1,
    get_wattuneed_reconciliation_journal_v1,
    import_wattuneed_preview_v1,
)
from backend.models import SupplierOrder, WattuneedMaterialGap, WattuneedMatchDecisionLog, WattuneedSyncRun
from backend.schemas import ClientCreate
from backend.services import create_client


def make_session() -> Session:
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    return Session(engine)


def _order_payload(reference: str, status: str = "pending") -> dict:
    return {
        "supplier": "wattuneed",
        "supplierOrderId": reference,
        "supplierOrderReference": reference,
        "orderDate": "2026-07-20T10:00:00+00:00",
        "status": status,
        "currency": "EUR",
        "totals": {"subtotalExclTax": 1000.0, "taxAmount": 210.0, "totalInclTax": 1210.0},
        "recipient": {
            "company": "",
            "firstName": "Alice",
            "lastName": "Martin",
            "fullName": "Alice Martin",
            "email": "alice@example.com",
            "phone": "+33612345678",
            "addressLine1": "12 rue de la Paix",
            "addressLine2": "",
            "postalCode": "44000",
            "city": "Nantes",
            "country": "France",
            "normalizedAddress": "12 rue de la paix",
        },
        "items": [
            {
                "supplierLineId": "1",
                "productName": "Panneau 500W",
                "manufacturer": "X",
                "supplierReference": "PAN-500",
                "manufacturerReference": "M-PAN-500",
                "quantity": 12,
                "unitPriceExclTax": 80.0,
                "totalExclTax": 960.0,
                "category": "panneaux",
                "productUrl": "",
            }
        ],
        "documents": [],
        "shipment": {},
        "rawFingerprint": reference,
    }


def _preview_row(order: dict, score: int, match_state: str, recommendation: str, proposed_client_id: str | None = None, proposed_client_label: str = "Aucun") -> dict:
    return {
        "order": order,
        "proposedClientId": proposed_client_id,
        "proposedClientLabel": proposed_client_label,
        "proposedProjectId": None,
        "score": score,
        "scoreBand": "95%" if score >= 95 else "90%" if score >= 90 else "80%" if score >= 80 else "<70%",
        "matchState": match_state,
        "differences": [{"field": "email", "orderValue": "a", "clientValue": "b"}],
        "candidates": [{"clientId": proposed_client_id, "clientLabel": proposed_client_label, "score": score, "scoreBand": "95%", "matchState": match_state}],
        "reasons": ["difference email"],
        "recommendation": recommendation,
        "existing": False,
    }


def _create_preview_run(db: Session, user_id: str, rows: list[dict]) -> WattuneedSyncRun:
    run = WattuneedSyncRun(
        user_id=user_id,
        requested_limit=len(rows),
        fetched_count=len(rows),
        status="PREVIEW",
        preview_payload_json=json.dumps({"summary": {}, "orders": rows}, ensure_ascii=True),
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


def test_import_associate_existing_logs_journal_and_material_gap() -> None:
    with make_session() as db:
        user_id = "pytest-user"
        client = create_client(db, ClientCreate(type_client="PARTICULIER", nom="Martin", prenom="Alice", email_principal="alice@example.com", telephone_principal="+33612345678"))

        order = _order_payload("WTN-ASSOC-001", status="delivered")
        run = _create_preview_run(db, user_id, [_preview_row(order, 97, "MATCHED", "match-existing", client.id, "Alice Martin")])

        result = import_wattuneed_preview_v1(
            db,
            user_id=user_id,
            run_id=run.id,
            decisions=[{"supplierOrderReference": "WTN-ASSOC-001", "action": "confirm", "clientId": client.id}],
        )

        assert result["matchedClients"] == 1
        supplier_order = db.execute(select(SupplierOrder).where(SupplierOrder.supplier_order_reference == "WTN-ASSOC-001")).scalar_one()
        assert supplier_order.client_id == client.id

        gap = db.execute(select(WattuneedMaterialGap).where(WattuneedMaterialGap.supplier_order_reference == "WTN-ASSOC-001")).scalar_one_or_none()
        assert gap is not None

        log = db.execute(select(WattuneedMatchDecisionLog).where(WattuneedMatchDecisionLog.supplier_order_reference == "WTN-ASSOC-001")).scalar_one_or_none()
        assert log is not None
        assert log.actor_user == user_id
        assert log.old_client_id is None
        assert log.new_client_id == client.id


def test_import_create_and_ignore_paths() -> None:
    with make_session() as db:
        user_id = "pytest-user"
        order_create = _order_payload("WTN-CREATE-001", status="pending")
        order_ignore = _order_payload("WTN-IGNORE-001", status="pending")
        run = _create_preview_run(
            db,
            user_id,
            [
                _preview_row(order_create, 70, "UNMATCHED", "create", None, "Aucun"),
                _preview_row(order_ignore, 72, "UNMATCHED", "create", None, "Aucun"),
            ],
        )

        result = import_wattuneed_preview_v1(
            db,
            user_id=user_id,
            run_id=run.id,
            decisions=[
                {"supplierOrderReference": "WTN-CREATE-001", "action": "create"},
                {"supplierOrderReference": "WTN-IGNORE-001", "action": "ignore"},
            ],
        )

        assert result["createdClients"] >= 1
        assert result["unresolvedOrders"] >= 1

        created_order = db.execute(select(SupplierOrder).where(SupplierOrder.supplier_order_reference == "WTN-CREATE-001")).scalar_one()
        ignored_order = db.execute(select(SupplierOrder).where(SupplierOrder.supplier_order_reference == "WTN-IGNORE-001")).scalar_one()
        assert created_order.client_id is not None
        assert ignored_order.client_id is None


def test_reconciliation_center_filters_states_and_dashboard() -> None:
    with make_session() as db:
        user_id = "pytest-user"
        rows = [
            _preview_row(_order_payload("WTN-MATCHED"), 97, "MATCHED", "match-existing"),
            _preview_row(_order_payload("WTN-PROBABLE"), 92, "PROBABLE", "propose-existing"),
            _preview_row(_order_payload("WTN-CHECK"), 84, "A_VERIFIER", "propose-existing"),
            _preview_row(_order_payload("WTN-UNMATCHED"), 60, "UNMATCHED", "create"),
        ]
        _create_preview_run(db, user_id, rows)

        center = get_wattuneed_reconciliation_center_v1(db, user_id)

        assert len(center["rows"]) == 3
        refs = {row["supplierOrderReference"] for row in center["rows"]}
        assert "WTN-PROBABLE" in refs
        assert "WTN-CHECK" in refs
        assert "WTN-UNMATCHED" in refs

        dash = center["dashboard"]
        assert dash["recognized"] == 1
        assert dash["toReview"] == 2
        assert dash["unrecognized"] == 1


def test_reconciliation_journal_read_contract() -> None:
    with make_session() as db:
        user_id = "pytest-user"
        order = _order_payload("WTN-JOURNAL-001", status="pending")
        run = _create_preview_run(db, user_id, [_preview_row(order, 88, "A_VERIFIER", "propose-existing", None, "Aucun")])

        import_wattuneed_preview_v1(
            db,
            user_id=user_id,
            run_id=run.id,
            decisions=[{"supplierOrderReference": "WTN-JOURNAL-001", "action": "ignore"}],
        )

        journal = get_wattuneed_reconciliation_journal_v1(db, user_id, limit=20)
        assert journal["count"] >= 1
        first = journal["rows"][0]
        assert "date" in first
        assert "utilisateur" in first
        assert "ancienneAssociation" in first
        assert "nouvelleAssociation" in first
        assert "raison" in first
