from pathlib import Path


def test_erp_event_catalog_documents_required_events() -> None:
    doc = Path("docs/ERP_CORE_V1_EVENTBUS.md").read_text(encoding="utf-8")
    required = [
        "CLIENT_UPDATED",
        "QUOTE_SIGNED",
        "ORDER_IMPORTED",
        "ORDER_MATCHED",
        "MATERIAL_RECEIVED",
        "INSTALL_PLANNED",
        "INSTALL_DONE",
        "INVOICE_CREATED",
        "PAYMENT_RECEIVED",
        "SAV_CREATED",
    ]

    for event in required:
        assert event in doc
