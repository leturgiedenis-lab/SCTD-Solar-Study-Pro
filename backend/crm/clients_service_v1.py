from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from backend.models import Client, Etude, GmailImportedDocument, Projet, SupplierOrder, SupplierOrderDocument, SupplierOrderItem


def _iso(value: datetime | None) -> str | None:
    if not value:
        return None
    return value.astimezone(timezone.utc).isoformat()


def _normalize_search_text(value: str) -> str:
    lowered = str(value or "").lower().strip()
    replacements = {
        "a": "àâä",
        "e": "éèêë",
        "i": "îï",
        "o": "ôö",
        "u": "ùûü",
        "c": "ç",
    }
    for plain, group in replacements.items():
        for char in group:
            lowered = lowered.replace(char, plain)
    return " ".join(lowered.split())


def _normalize_phone(value: str | None) -> str:
    return "".join(ch for ch in str(value or "") if ch.isdigit() or ch == "+")


def _safe_number(value: Any) -> float:
    try:
        return float(value or 0)
    except (TypeError, ValueError):
        return 0.0


def _status_label(order_statuses: list[str], has_quote: bool, project_completed: bool = False) -> str:
    normalized = [str(item or "").strip().lower() for item in order_statuses]
    if project_completed:
        return "Termine"
    if any(item in ("delivered", "livre") for item in normalized):
        return "Livre"
    if any(item in ("shipped", "expedie") for item in normalized):
        return "Expedie"
    if normalized:
        if any(item in ("preparation", "processing", "pending") for item in normalized):
            return "En preparation"
        return "Commande"
    if has_quote:
        return "Devis en cours"
    return "Prospect"


def _material_category(name: str) -> str:
    probe = _normalize_search_text(name)
    if "panneau" in probe:
        return "panneaux"
    if "onduleur" in probe:
        return "onduleurs"
    if "batter" in probe:
        return "batteries"
    if "coffret" in probe:
        return "coffrets"
    if "cable" in probe:
        return "cables"
    if "disjonct" in probe:
        return "disjoncteurs"
    if "parafoudre" in probe:
        return "parafoudres"
    if "connect" in probe:
        return "connectiques"
    return "accessoires"


def _looks_like_technical_identifier(value: str) -> bool:
    probe = str(value or "").strip()
    if not probe:
        return False
    if len(probe) < 7 or len(probe) > 20:
        return False
    return probe.isupper() and probe.replace("-", "").replace("_", "").isalnum()


def _summarize_equipment(items: list[dict[str, Any]]) -> str:
    counters: dict[str, float] = {
        "panneaux": 0,
        "onduleurs": 0,
        "batteries": 0,
        "coffrets": 0,
        "accessoires": 0,
    }
    for item in items:
        category = _material_category(str(item.get("productName") or ""))
        quantity = _safe_number(item.get("quantity"))
        if category in counters:
            counters[category] += quantity
        else:
            counters["accessoires"] += quantity

    lines = []
    if counters["panneaux"]:
        lines.append(f"{int(counters['panneaux'])} panneaux")
    if counters["onduleurs"]:
        lines.append(f"{int(counters['onduleurs'])} onduleur")
    if counters["batteries"]:
        lines.append(f"{int(counters['batteries'])} batterie")
    if counters["coffrets"]:
        lines.append(f"{int(counters['coffrets'])} coffrets")
    if not lines:
        lines.append("Materiel non renseigne")
    return " | ".join(lines)


def _aggregate_row_v1(client: dict[str, Any], quotations: list[dict[str, Any]], supplier_orders: list[dict[str, Any]], documents: list[dict[str, Any]]) -> dict[str, Any]:
    valid_quotes = [q for q in quotations if str(q.get("status") or "").lower() not in ("cancelled", "replaced")]
    quotation_ht = sum(_safe_number(q.get("totalHt")) for q in valid_quotes)
    quotation_vat = sum(_safe_number(q.get("totalVat")) for q in valid_quotes)
    quotation_ttc = sum(_safe_number(q.get("totalTtc")) for q in valid_quotes)

    active_supplier = [o for o in supplier_orders if str(o.get("status") or "").lower() != "cancelled"]
    supplier_ht = sum(_safe_number((o.get("totals") or {}).get("subtotalExclTax")) for o in active_supplier)
    supplier_vat = sum(_safe_number((o.get("totals") or {}).get("taxAmount")) for o in active_supplier)
    supplier_ttc = sum(_safe_number((o.get("totals") or {}).get("totalInclTax")) for o in active_supplier)

    refs = [
        str(order.get("supplierOrderReference") or "")
        for order in active_supplier
        if str(order.get("supplier") or "").lower() == "wattuneed"
    ]

    latest_update_candidates = [client.get("updatedAt")]
    latest_update_candidates.extend([order.get("updatedAt") for order in supplier_orders])
    latest_update_candidates.extend([doc.get("date") for doc in documents])
    latest_update = max([value for value in latest_update_candidates if value], default=client.get("updatedAt"))

    vat_breakdown: dict[float, dict[str, float]] = {}
    for quotation in valid_quotes:
        for line in quotation.get("vatBreakdown") or []:
            rate = float(line.get("rate") or 0)
            current = vat_breakdown.setdefault(rate, {"rate": rate, "baseHt": 0.0, "vatAmount": 0.0, "totalTtc": 0.0})
            current["baseHt"] += _safe_number(line.get("baseHt"))
            current["vatAmount"] += _safe_number(line.get("vatAmount"))
            current["totalTtc"] += _safe_number(line.get("totalTtc"))

    sorted_breakdown = [vat_breakdown[key] for key in sorted(vat_breakdown.keys())]

    raw_full_name = " ".join([str(client.get("firstName") or "").strip(), str(client.get("lastName") or "").strip()]).strip()
    fallback_last_name = str(client.get("lastName") or "").strip()
    display_name = raw_full_name or fallback_last_name
    if _looks_like_technical_identifier(display_name):
        display_name = "Client a identifier"

    return {
        "clientId": client.get("id"),
        "clientReference": client.get("reference"),
        "fullName": display_name,
        "firstName": client.get("firstName") or "",
        "lastName": client.get("lastName") or "",
        "company": client.get("company") or "",
        "fullAddress": ", ".join(
            [
                str(client.get("address") or "").strip(),
                str(client.get("postalCode") or "").strip(),
                str(client.get("city") or "").strip(),
            ]
        ).strip(", "),
        "address": client.get("address") or "",
        "postalCode": client.get("postalCode") or "",
        "city": client.get("city") or "",
        "email": client.get("email") or "",
        "phone": client.get("phone") or "",
        "quotationTotals": {
            "ht": quotation_ht,
            "vat": quotation_vat,
            "ttc": quotation_ttc,
        },
        "supplierTotals": {
            "ht": supplier_ht,
            "vat": supplier_vat,
            "ttc": supplier_ttc,
        },
        "marginHt": quotation_ht - supplier_ht,
        "vatBreakdown": sorted_breakdown,
        "wattuneedReferences": refs,
        "equipmentSummary": _summarize_equipment([
            item
            for order in active_supplier
            for item in (order.get("items") or [])
        ]),
        "documentCount": len(documents),
        "status": _status_label([str(order.get("status") or "") for order in active_supplier], bool(valid_quotes), False),
        "updatedAt": latest_update,
        "responsible": client.get("responsible") or "",
        "supplierOrders": active_supplier,
        "documents": documents,
        "quotations": quotations,
    }


def _row_search_blob(row: dict[str, Any]) -> str:
    base_tokens = [
        row.get("fullName"),
        row.get("firstName"),
        row.get("lastName"),
        row.get("company"),
        row.get("address"),
        row.get("postalCode"),
        row.get("city"),
        row.get("phone"),
        row.get("email"),
        row.get("clientReference"),
    ]
    for ref in row.get("wattuneedReferences") or []:
        base_tokens.append(ref)
    for order in row.get("supplierOrders") or []:
        for item in order.get("items") or []:
            base_tokens.extend([item.get("supplierReference"), item.get("manufacturer"), item.get("productName")])
    return _normalize_search_text(" ".join([str(token or "") for token in base_tokens]))


def get_crm_clients_table_v1(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 50,
    search: str = "",
    status: str | None = None,
    city: str | None = None,
    vat_rate: float | None = None,
    with_battery: bool | None = None,
    sort_by: str = "updatedAt",
    sort_dir: str = "desc",
) -> dict[str, Any]:
    client_rows = db.execute(
        select(Client).options(joinedload(Client.projets).joinedload(Projet.adresse_site))
    ).unique().scalars().all()

    orders = db.execute(select(SupplierOrder).where(SupplierOrder.supplier == "wattuneed")).scalars().all()
    order_ids = [order.id for order in orders]
    items = db.execute(select(SupplierOrderItem).where(SupplierOrderItem.supplier_order_id.in_(order_ids))).scalars().all() if order_ids else []
    docs = db.execute(select(SupplierOrderDocument).where(SupplierOrderDocument.supplier_order_id.in_(order_ids))).scalars().all() if order_ids else []

    items_by_order: dict[str, list[SupplierOrderItem]] = {}
    for item in items:
        items_by_order.setdefault(item.supplier_order_id, []).append(item)

    docs_by_order: dict[str, list[SupplierOrderDocument]] = {}
    for doc in docs:
        docs_by_order.setdefault(doc.supplier_order_id, []).append(doc)

    gmail_docs = db.execute(select(GmailImportedDocument)).scalars().all()
    gmail_docs_by_client: dict[str, list[GmailImportedDocument]] = {}
    for doc in gmail_docs:
        if doc.client_id:
            gmail_docs_by_client.setdefault(doc.client_id, []).append(doc)

    orders_by_client: dict[str, list[dict[str, Any]]] = {}
    latest_sync_at: datetime | None = None
    for order in orders:
        if order.last_synced_at and (latest_sync_at is None or order.last_synced_at > latest_sync_at):
            latest_sync_at = order.last_synced_at
        if not order.client_id:
            continue
        rows_items = [
            {
                "supplierOrderItemId": row.id,
                "productName": row.product_name or "",
                "manufacturer": row.manufacturer or "",
                "supplierReference": row.supplier_reference or "",
                "manufacturerReference": row.manufacturer_reference or "",
                "quantity": row.quantity,
                "unitPriceExclTax": row.unit_price_excl_tax,
                "totalExclTax": row.total_excl_tax,
                "category": row.category or "",
            }
            for row in items_by_order.get(order.id, [])
        ]
        rows_docs = [
            {
                "documentId": row.id,
                "documentType": row.type or "autre",
                "reference": row.reference or "",
                "filename": row.filename or "",
                "storageId": row.local_path_or_storage_id or "",
                "source": "wattuneed",
                "date": _iso(row.imported_at),
            }
            for row in docs_by_order.get(order.id, [])
        ]
        orders_by_client.setdefault(order.client_id, []).append(
            {
                "supplierOrderId": order.id,
                "supplier": order.supplier,
                "supplierOrderReference": order.supplier_order_reference,
                "orderDate": _iso(order.order_date),
                "status": order.status or "",
                "matchStatus": order.match_status,
                "totals": {
                    "subtotalExclTax": order.subtotal_excl_tax,
                    "taxAmount": order.tax_amount,
                    "totalInclTax": order.total_incl_tax,
                },
                "items": rows_items,
                "documents": rows_docs,
                "shipment": order.shipment_json,
                "updatedAt": _iso(order.last_synced_at),
            }
        )

    rows: list[dict[str, Any]] = []
    for client in client_rows:
        project = client.projets[0] if client.projets else None
        address = project.adresse_site if project and project.adresse_site else None
        client_payload = {
            "id": client.id,
            "reference": client.reference,
            "firstName": client.prenom or "",
            "lastName": client.nom or "",
            "company": client.raison_sociale or "",
            "email": client.email_principal or "",
            "phone": client.telephone_principal or "",
            "address": address.ligne_principale if address else "",
            "postalCode": address.code_postal if address else "",
            "city": address.commune if address else "",
            "responsible": "",
            "updatedAt": _iso(client.date_modification),
        }

        row_documents = [
            {
                "documentId": doc.id,
                "documentType": "document-mail",
                "reference": doc.gmail_message_id,
                "filename": doc.filename,
                "storageId": doc.saved_path,
                "source": "gmail",
                "date": _iso(doc.imported_at),
            }
            for doc in gmail_docs_by_client.get(client.id, [])
        ]

        supplier_rows = sorted(
            orders_by_client.get(client.id, []),
            key=lambda item: item.get("orderDate") or "",
            reverse=True,
        )

        rows.append(_aggregate_row_v1(client_payload, [], supplier_rows, row_documents))

    search_token = _normalize_search_text(search)
    if search_token:
        rows = [row for row in rows if search_token in _row_search_blob(row)]

    if status:
        filter_value = _normalize_search_text(status)
        rows = [row for row in rows if _normalize_search_text(row.get("status")) == filter_value]

    if city:
        city_token = _normalize_search_text(city)
        rows = [row for row in rows if city_token in _normalize_search_text(row.get("city"))]

    if vat_rate is not None:
        rows = [
            row
            for row in rows
            if any(abs(float(item.get("rate") or 0) - float(vat_rate)) < 0.001 for item in (row.get("vatBreakdown") or []))
        ]

    if with_battery is not None:
        def has_battery(row: dict[str, Any]) -> bool:
            for order in row.get("supplierOrders") or []:
                for item in order.get("items") or []:
                    if "batter" in _normalize_search_text(item.get("productName")):
                        return True
            return False

        rows = [row for row in rows if has_battery(row) == bool(with_battery)]

    reverse = str(sort_dir or "desc").lower() != "asc"

    def sort_key(item: dict[str, Any]):
        if sort_by == "name":
            return (_normalize_search_text(item.get("fullName")), item.get("clientId"))
        if sort_by == "city":
            return (_normalize_search_text(item.get("city")), item.get("clientId"))
        if sort_by == "quotationTtc":
            return (_safe_number((item.get("quotationTotals") or {}).get("ttc")), item.get("clientId"))
        if sort_by == "supplierTtc":
            return (_safe_number((item.get("supplierTotals") or {}).get("ttc")), item.get("clientId"))
        if sort_by == "vat":
            return (_safe_number((item.get("quotationTotals") or {}).get("vat")), item.get("clientId"))
        if sort_by == "status":
            return (_normalize_search_text(item.get("status")), item.get("clientId"))
        if sort_by == "orderDate":
            first_order = (item.get("supplierOrders") or [{}])[0]
            return (str(first_order.get("orderDate") or ""), item.get("clientId"))
        return (str(item.get("updatedAt") or ""), item.get("clientId"))

    rows = sorted(rows, key=sort_key, reverse=reverse)

    total = len(rows)
    safe_page_size = max(1, min(200, int(page_size or 50)))
    safe_page = max(1, int(page or 1))
    start = (safe_page - 1) * safe_page_size
    end = start + safe_page_size

    return {
        "rows": rows[start:end],
        "total": total,
        "page": safe_page,
        "pageSize": safe_page_size,
        "lastSyncAt": _iso(latest_sync_at),
    }


def get_crm_client_folder_v1(db: Session, client_id: str) -> dict[str, Any]:
    data = get_crm_clients_table_v1(db, page=1, page_size=500)
    target = next((row for row in data["rows"] if row.get("clientId") == client_id), None)
    if target is None:
        raise LookupError("Client introuvable pour le dossier CRM V1.")

    equipment_rows: list[dict[str, Any]] = []
    for order in target.get("supplierOrders") or []:
        for item in order.get("items") or []:
            equipment_rows.append(
                {
                    "category": _material_category(item.get("productName") or ""),
                    "product": item.get("productName") or "",
                    "manufacturer": item.get("manufacturer") or "",
                    "supplierReference": item.get("supplierReference") or "",
                    "quantity": item.get("quantity") or 0,
                    "supplierOrderId": order.get("supplierOrderId"),
                    "supplierOrderReference": order.get("supplierOrderReference"),
                    "status": order.get("status") or "",
                }
            )

    anomalies = []
    if (target.get("quotationTotals") or {}).get("ttc", 0) > 0 and not (target.get("supplierOrders") or []):
        anomalies.append("devis signe sans commande")
    if target.get("supplierOrders") and not any(order.get("totals", {}).get("totalInclTax") for order in target.get("supplierOrders") or []):
        anomalies.append("montant commande absent")
    if any(not item.get("supplierReference") for item in equipment_rows):
        anomalies.append("materiel sans reference")

    return {
        "clientId": target.get("clientId"),
        "clientReference": target.get("clientReference"),
        "header": {
            "fullName": target.get("fullName"),
            "company": target.get("company"),
            "address": target.get("fullAddress"),
            "phone": target.get("phone"),
            "email": target.get("email"),
            "status": target.get("status"),
            "createdAt": "",
            "responsible": target.get("responsible") or "",
        },
        "overview": {
            "quotationTtc": (target.get("quotationTotals") or {}).get("ttc", 0),
            "quotationVat": (target.get("quotationTotals") or {}).get("vat", 0),
            "supplierTtc": (target.get("supplierTotals") or {}).get("ttc", 0),
            "supplierHt": (target.get("supplierTotals") or {}).get("ht", 0),
            "marginHt": target.get("marginHt", 0),
            "orderCount": len(target.get("supplierOrders") or []),
            "documentCount": target.get("documentCount", 0),
            "projectStatus": target.get("status"),
            "nextAction": "Verifier les anomalies" if anomalies else "Suivi standard",
            "vatBreakdown": target.get("vatBreakdown") or [],
        },
        "supplierOrders": target.get("supplierOrders") or [],
        "equipment": equipment_rows,
        "documents": target.get("documents") or [],
        "anomalies": anomalies,
        "history": [
            {
                "date": target.get("updatedAt"),
                "label": "Derniere mise a jour du dossier CRM",
            }
        ],
    }


def delete_crm_client_v1(db: Session, client_id: str) -> dict[str, Any]:
    client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
    if client is None:
        raise LookupError("Client introuvable.")

    projects = db.execute(select(Projet).where(Projet.client_id == client_id)).scalars().all()
    project_ids = [project.id for project in projects]
    study_ids = [project.etude_id for project in projects if project.etude_id]

    supplier_orders = db.execute(select(SupplierOrder).where(SupplierOrder.client_id == client_id)).scalars().all()
    for order in supplier_orders:
        order.client_id = None
        if order.project_id in project_ids:
            order.project_id = None

    gmail_docs = db.execute(select(GmailImportedDocument).where(GmailImportedDocument.client_id == client_id)).scalars().all()
    for document in gmail_docs:
        document.client_id = None
        if document.project_id in project_ids:
            document.project_id = None

    for project in projects:
        db.delete(project)

    if study_ids:
        studies = db.execute(select(Etude).where(Etude.id.in_(study_ids))).scalars().all()
        for study in studies:
            db.delete(study)

    db.delete(client)
    db.commit()

    return {
        "deleted": True,
        "clientId": client_id,
    }
