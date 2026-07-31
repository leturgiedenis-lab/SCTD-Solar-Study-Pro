from datetime import timedelta, timezone, datetime

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from backend.database import Base
from backend.integrations.wattuneed import service_v1
from backend.integrations.wattuneed.service_v1 import (
    get_wattuneed_order_detail_v1,
    import_wattuneed_manual_detail_v1,
    refresh_wattuneed_order_detail_v1,
)
from backend.models import SupplierOrder, SupplierOrderDetailHistory, SupplierOrderItem, WattuneedSession


def make_session() -> Session:
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    return Session(engine)


def _seed_order(db: Session, reference: str = "WTN-DETAIL-001") -> SupplierOrder:
    order = SupplierOrder(
        supplier="wattuneed",
        supplier_order_id=reference,
        supplier_order_reference=reference,
        status="processing",
        subtotal_excl_tax=1000.0,
        tax_amount=210.0,
        total_incl_tax=1210.0,
        currency="EUR",
        raw_fingerprint=reference,
    )
    db.add(order)
    db.flush()
    db.add(
        SupplierOrderItem(
            supplier_order_id=order.id,
            supplier_line_id="1",
            product_name="Panneau Jinko 500 W",
            supplier_reference="PAN-500",
            quantity=12,
            quantity_shipped=10,
            quantity_delivered=8,
            unit_price_excl_tax=80.0,
            total_excl_tax=960.0,
            category="Panneaux photovoltaiques",
        )
    )
    db.commit()
    db.refresh(order)
    return order


def test_get_order_detail_payload_contains_summary_and_groups() -> None:
    with make_session() as db:
        order = _seed_order(db)

        payload = get_wattuneed_order_detail_v1(db, user_id="pytest-user", supplier_order_reference=order.supplier_order_reference)

        assert payload["order"]["supplierOrderReference"] == "WTN-DETAIL-001"
        assert payload["summary"]["totalReferences"] == 1
        assert payload["summary"]["panelsCount"] == 12
        assert payload["items"][0]["reference"] == "PAN-500"
        assert payload["groupedByCategory"][0]["category"] == "Panneaux photovoltaiques"


def test_manual_import_uses_same_structure_and_writes_history() -> None:
    with make_session() as db:
        payload = import_wattuneed_manual_detail_v1(
            db,
            user_id="pytest-user",
            supplier_order_reference="WTN-MANUAL-001",
            source_type="csv",
            items=[
                {
                    "supplierReference": "INV-6K",
                    "productName": "Onduleur Deye 6kW",
                    "quantity": 1,
                    "unitPriceExclTax": 700.0,
                    "totalExclTax": 700.0,
                }
            ],
            order_date="2026-07-31T10:00:00+00:00",
            totals={"subtotalExclTax": 700.0, "taxAmount": 147.0, "totalInclTax": 847.0},
            actor_user="pytest",
        )

        assert payload["order"]["supplierOrderReference"] == "WTN-MANUAL-001"
        assert len(payload["items"]) == 1
        assert payload["items"][0]["category"] == "Onduleur"

        history = db.execute(select(SupplierOrderDetailHistory).where(SupplierOrderDetailHistory.supplier_order_reference == "WTN-MANUAL-001")).scalar_one_or_none()
        assert history is not None
        assert history.action_origin == "manual-import-csv"


def test_refresh_order_detail_updates_lines_and_history(monkeypatch) -> None:
    with make_session() as db:
        order = _seed_order(db, "WTN-REFRESH-001")

        session = WattuneedSession(
            user_id="pytest-user",
            connected=True,
            encrypted_storage_state="x",
            session_expires_at=datetime.now(timezone.utc) + timedelta(hours=1),
        )
        db.add(session)
        db.commit()

        def fake_fetch(_db: Session, session: WattuneedSession, limit: int = 50):
            _ = _db
            _ = session
            _ = limit
            return [
                {
                    "supplierOrderReference": "WTN-REFRESH-001",
                    "status": "delivered",
                    "totals": {"subtotalExclTax": 1000.0, "taxAmount": 210.0, "totalInclTax": 1210.0},
                    "recipient": {},
                    "shipment": {},
                    "rawFingerprint": "WTN-REFRESH-001-refresh",
                    "items": [
                        {
                            "supplierLineId": "1",
                            "supplierReference": "PAN-500",
                            "productName": "Panneau Jinko 500 W",
                            "quantity": 12,
                            "quantityShipped": 12,
                            "quantityDelivered": 12,
                            "unitPriceExclTax": 80.0,
                            "totalExclTax": 960.0,
                            "category": "Panneaux photovoltaiques",
                        }
                    ],
                }
            ]

        monkeypatch.setattr(service_v1, "_fetch_latest_wattuneed_orders_v1", fake_fetch)

        detail = refresh_wattuneed_order_detail_v1(
            db,
            user_id="pytest-user",
            supplier_order_reference=order.supplier_order_reference,
            actor_user="pytest-refresh",
        )

        assert detail["items"][0]["quantityDelivered"] == 12
        history = db.execute(select(SupplierOrderDetailHistory).where(SupplierOrderDetailHistory.supplier_order_reference == "WTN-REFRESH-001")).scalars().all()
        assert len(history) >= 1
        assert history[-1].actor_user == "pytest-refresh"
