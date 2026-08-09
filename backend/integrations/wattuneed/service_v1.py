"""Wattuneed V1 connector services (read-only supplier sync with dry-run preview)."""

from __future__ import annotations

import base64
import hashlib
import json
import re
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse
from uuid import uuid4

from cryptography.fernet import Fernet
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from backend.config import settings
from backend.models import (
    Client,
    ClientType,
    CrmClientProfile,
    Projet,
    SupplierMatchStatus,
    SupplierOrderDetailHistory,
    SupplierOrder,
    SupplierOrderDocument,
    SupplierOrderItem,
    SupplierRunStatus,
    WattuneedMaterialGap,
    WattuneedMatchDecisionLog,
    WattuneedMatchLearningRule,
    WattuneedSession,
    WattuneedSyncRun,
)
from backend.integrations.wattuneed.match_engine_v1 import MatchEngine
from backend.schemas import AddressUpdate, ClientCreate
from backend.services import create_client, update_project_address

SELECTORS_PATH = Path(__file__).resolve().parent / "wattuneed-selectors.json"


def _utc_now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc_aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _session_cipher() -> Fernet:
    raw = settings.wattuneed_session_encryption_key.encode("utf-8")
    digest = hashlib.sha256(raw).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def _encrypt_storage_state(payload: dict[str, Any]) -> str:
    return _session_cipher().encrypt(json.dumps(payload, ensure_ascii=True).encode("utf-8")).decode("utf-8")


def _decrypt_storage_state(value: str | None) -> dict[str, Any]:
    if not value:
        return {}
    decoded = _session_cipher().decrypt(value.encode("utf-8")).decode("utf-8")
    parsed = json.loads(decoded)
    return parsed if isinstance(parsed, dict) else {}


def _safe_json_dict(value: str | None) -> dict[str, Any]:
    if not value:
        return {}
    try:
        parsed = json.loads(value)
        return parsed if isinstance(parsed, dict) else {}
    except Exception:
        return {}


def _get_or_create_session(db: Session, user_id: str) -> WattuneedSession:
    row = db.execute(select(WattuneedSession).where(WattuneedSession.user_id == user_id).limit(1)).scalar_one_or_none()
    if row is not None:
        return row
    row = WattuneedSession(user_id=user_id)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _load_selectors() -> dict[str, Any]:
    if not SELECTORS_PATH.exists():
        return {}
    raw = SELECTORS_PATH.read_text(encoding="utf-8")
    payload = json.loads(raw)
    return payload if isinstance(payload, dict) else {}


def _normalize_text(value: str | None) -> str:
    return re.sub(r"\s+", " ", str(value or "")).strip()


def _normalize_phone(value: str | None) -> str:
    return re.sub(r"[^0-9+]", "", str(value or ""))


def _normalize_address(value: str | None) -> str:
    cleaned = _normalize_text(value).lower()
    cleaned = cleaned.replace("é", "e").replace("è", "e").replace("ê", "e")
    return re.sub(r"[^a-z0-9 ]", "", cleaned)


def _fold_text(value: str | None) -> str:
    raw = str(value or "")
    folded = unicodedata.normalize("NFKD", raw)
    return "".join(char for char in folded if not unicodedata.combining(char))


def _extract_email_from_text(value: str | None) -> str:
    raw = _normalize_text(value)
    if not raw:
        return ""
    match = re.search(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", raw, flags=re.IGNORECASE)
    return _normalize_text(match.group(0)) if match else ""


def _extract_phone_from_text(value: str | None) -> str:
    raw = str(value or "")
    if not raw:
        return ""
    candidates = re.findall(r"(?:\+?\d[\d\s()./-]{7,}\d)", raw)
    for candidate in candidates:
        digits = re.sub(r"\D", "", candidate)
        if len(digits) >= 8:
            return _normalize_text(candidate)
    return ""


def _parse_delivery_contact_block(value: str | None) -> dict[str, str]:
    prepared = str(value or "")
    for marker in ["Adresse de livraison", "Delivery address", "Adresse de facturation", "Billing address"]:
        prepared = prepared.replace(marker, f"\n{marker} ")

    lines = []
    for raw_line in re.split(r"[\r\n]+", prepared):
        line = _normalize_text(raw_line)
        if not line:
            continue
        folded = _fold_text(line).lower()
        if any(
            token in folded
            for token in [
                "adresse de livraison",
                "delivery address",
                "adresse de facturation",
                "billing address",
                "mon adresse",
                "my address",
            ]
        ):
            continue
        lines.append(line)

    full_name = ""
    address_line_1 = ""
    address_line_2 = ""
    postal_code = ""
    city = ""
    country = ""
    phone = ""

    for line in lines:
        if not phone:
            maybe_phone = _extract_phone_from_text(line)
            if maybe_phone:
                phone = maybe_phone
                continue

        postal_match = re.search(r"\b(\d{4,5})\s+(.+)$", line)
        if postal_match and not postal_code:
            postal_code = _normalize_text(postal_match.group(1))
            city = _normalize_text(postal_match.group(2))
            continue

        if not country and _fold_text(line).lower() in {"france", "belgique", "belgium", "luxembourg"}:
            country = line
            continue

        if not full_name and not re.search(r"\d", line):
            full_name = line
            continue

        if not address_line_1:
            address_line_1 = line
        elif not address_line_2:
            address_line_2 = line

    normalized_address = _normalize_address(" ".join(part for part in [address_line_1, postal_code, city] if part))
    return {
        "fullName": full_name,
        "addressLine1": address_line_1,
        "addressLine2": address_line_2,
        "postalCode": postal_code,
        "city": city,
        "country": country or "France",
        "phone": phone,
        "normalizedAddress": normalized_address,
    }


def _parse_total_from_filename(filename: str) -> float | None:
    amount = re.search(r"(\d+[\.,]\d{2})", filename)
    if not amount:
        return None
    return float(amount.group(1).replace(",", "."))


def _is_logistics_address(address: str) -> bool:
    probe = _normalize_address(address)
    keywords = ["sctd", "depot", "entrepot", "siege", "logistique", "atelier"]
    return any(token in probe for token in keywords)


def _to_iso(value: datetime | None) -> str | None:
    normalized = _as_utc_aware(value)
    return normalized.isoformat() if normalized else None


def _to_datetime(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value)
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _parse_order_date_text(value: str | None) -> str | None:
    raw = _normalize_text(value)
    if not raw:
        return None
    match = re.search(r"(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})", raw)
    if not match:
        return None
    day = int(match.group(1))
    month = int(match.group(2))
    year = int(match.group(3))
    if year < 100:
        year += 2000
    try:
        parsed = datetime(year, month, day, tzinfo=timezone.utc)
        return parsed.isoformat()
    except ValueError:
        return None


def _is_plausible_order_reference(value: str | None) -> bool:
    ref = _normalize_text(value)
    if len(ref) < 5:
        return False
    blocked = ["cookie", "prestashop-#", "historique", "my account", "mon compte"]
    lowered = ref.lower()
    if any(token in lowered for token in blocked):
        return False
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9\-_/ ]{3,120}", ref):
        return False
    return True


def _parse_amount_text(value: str | None) -> float | None:
    raw = _normalize_text(value)
    if not raw:
        return None
    match = re.search(r"([0-9\s\.,]+)", raw)
    if not match:
        return None
    probe = match.group(1).replace(" ", "")
    if probe.count(",") == 1 and probe.count(".") > 1:
        probe = probe.replace(".", "").replace(",", ".")
    elif probe.count(",") == 1 and probe.count(".") == 0:
        probe = probe.replace(",", ".")
    elif probe.count(".") > 1 and probe.count(",") == 0:
        probe = probe.replace(".", "")
    try:
        return float(probe)
    except ValueError:
        return None


def _parse_quantity_text(value: str | None) -> float:
    raw = _normalize_text(value)
    if not raw:
        return 0.0
    parsed = _parse_amount_text(raw)
    if parsed is not None:
        return float(parsed)
    digits = re.search(r"\d+", raw)
    if not digits:
        return 0.0
    try:
        return float(digits.group(0))
    except ValueError:
        return 0.0


MATERIAL_CATEGORIES_V2: list[tuple[str, str]] = [
    ("Panneaux photovoltaiques", "panneau|pv|photovolta|module"),
    ("Onduleur", "onduleur|inverter|hybride"),
    ("Batterie", "batter|lithium|lifepo"),
    ("Coffret AC", "coffret\\s*ac|ac\\s*box"),
    ("Coffret DC", "coffret\\s*dc|dc\\s*box"),
    ("Protections", "disjonct|fusible|parafoudre|protection|sectionneur"),
    ("Structure de fixation", "rail|crochet|bride|fixation|structure|visserie|support"),
    ("Cables", "cable|awg|h07"),
    ("Connecteurs", "connecteur|mc4|connector"),
    ("Compteur", "compteur|meter"),
    ("Passerelle de communication", "gateway|passerelle|datalogger|wifi|monitoring"),
    ("Accessoires", "kit|accessoire|boite|outil"),
]


def _categorize_material_v2(item: dict[str, Any]) -> str:
    probe = " ".join(
        [
            str(item.get("productName") or ""),
            str(item.get("supplierReference") or ""),
            str(item.get("manufacturer") or ""),
            str(item.get("model") or ""),
            str(item.get("category") or ""),
        ]
    )
    normalized = _normalize_text(probe).lower()
    for label, pattern in MATERIAL_CATEGORIES_V2:
        if re.search(pattern, normalized, flags=re.IGNORECASE):
            return label
    return "Autres"


def _parse_vat_rate_text(value: str | None) -> float | None:
    raw = _normalize_text(value)
    if not raw:
        return None
    match = re.search(r"(\d+(?:[\.,]\d+)?)\s*%", raw)
    if not match:
        return None
    try:
        return float(match.group(1).replace(",", "."))
    except ValueError:
        return None


def _extract_potential_sku(value: str | None) -> str:
    raw = _normalize_text(value)
    if not raw:
        return ""
    match = re.search(r"\b([A-Z0-9][A-Z0-9._\-/]{4,})\b", raw)
    return _normalize_text(match.group(1)) if match else ""


def _first_selector(page: Any, selectors: list[str]) -> Any:
    for selector in selectors:
        try:
            locator = page.locator(selector)
            if locator.count() > 0:
                return locator.first
        except Exception:
            continue
    return None


def _first_selector_in_row(row_locator: Any, selectors: list[str]) -> Any:
    for selector in selectors:
        try:
            locator = row_locator.locator(selector)
            if locator.count() > 0:
                return locator.first
        except Exception:
            continue
    return None


def _first_text_in_row(row_locator: Any, selectors: list[str]) -> str:
    node = _first_selector_in_row(row_locator, selectors)
    if node is None:
        return ""
    try:
        return _normalize_text(node.inner_text(timeout=1200))
    except Exception:
        return ""


def _parse_order_detail_items(detail_page: Any, detail_selectors: dict[str, Any], site_root: str) -> list[dict[str, Any]]:
    row_candidates = list(detail_selectors.get("productRows") or ["table tbody tr", ".order-lines tr"])
    ref_candidates = list(detail_selectors.get("productReference") or ["td:nth-child(1)"])
    name_candidates = list(detail_selectors.get("productName") or ["td:nth-child(2)"])
    qty_candidates = list(detail_selectors.get("quantity") or ["td:nth-child(3)"])
    qty_shipped_candidates = list(detail_selectors.get("quantityShipped") or ["td:nth-child(4)"])
    qty_delivered_candidates = list(detail_selectors.get("quantityDelivered") or ["td:nth-child(5)"])
    qty_remaining_candidates = list(detail_selectors.get("quantityRemaining") or ["td:nth-child(6)"])
    unit_candidates = list(detail_selectors.get("unitPrice") or ["td:nth-child(4)"])
    total_candidates = list(detail_selectors.get("lineTotal") or ["td:nth-child(5)"])
    sku_candidates = list(detail_selectors.get("sku") or ["td[data-col='sku']"])
    brand_candidates = list(detail_selectors.get("brand") or ["td[data-col='brand']"])
    model_candidates = list(detail_selectors.get("model") or ["td[data-col='model']"])
    category_candidates = list(detail_selectors.get("category") or ["td[data-col='category']"])
    discount_candidates = list(detail_selectors.get("discount") or ["td[data-col='discount']"])
    vat_candidates = list(detail_selectors.get("vat") or ["td[data-col='vat']"])
    total_ttc_candidates = list(detail_selectors.get("totalInclTax") or ["td[data-col='total-ttc']"])
    status_candidates = list(detail_selectors.get("lineStatus") or ["td[data-col='status']"])
    parcel_candidates = list(detail_selectors.get("parcelNumber") or ["td[data-col='parcel']"])
    tracking_candidates = list(detail_selectors.get("trackingNumber") or ["td[data-col='tracking']"])
    serial_candidates = list(detail_selectors.get("serialNumber") or ["td[data-col='serial']"])
    shipped_at_candidates = list(detail_selectors.get("shippedAt") or ["td[data-col='shipped-at']"])

    row_locator = None
    for selector in row_candidates:
        try:
            candidate = detail_page.locator(selector)
            if candidate.count() > 0:
                row_locator = candidate
                break
        except Exception:
            continue
    if row_locator is None:
        return []

    parsed_items: list[dict[str, Any]] = []
    row_count = min(int(row_locator.count()), 120)
    for row_idx in range(row_count):
        row = row_locator.nth(row_idx)
        if _row_cell_count(row) < 2:
            continue

        reference = _first_text_in_row(row, ref_candidates)
        name = _first_text_in_row(row, name_candidates)
        quantity_raw = _first_text_in_row(row, qty_candidates)
        quantity_shipped_raw = _first_text_in_row(row, qty_shipped_candidates)
        quantity_delivered_raw = _first_text_in_row(row, qty_delivered_candidates)
        quantity_remaining_raw = _first_text_in_row(row, qty_remaining_candidates)
        unit_raw = _first_text_in_row(row, unit_candidates)
        total_raw = _first_text_in_row(row, total_candidates)
        sku_raw = _first_text_in_row(row, sku_candidates)
        brand_raw = _first_text_in_row(row, brand_candidates)
        model_raw = _first_text_in_row(row, model_candidates)
        category_raw = _first_text_in_row(row, category_candidates)
        discount_raw = _first_text_in_row(row, discount_candidates)
        vat_raw = _first_text_in_row(row, vat_candidates)
        total_ttc_raw = _first_text_in_row(row, total_ttc_candidates)
        status_raw = _first_text_in_row(row, status_candidates)
        parcel_raw = _first_text_in_row(row, parcel_candidates)
        tracking_raw = _first_text_in_row(row, tracking_candidates)
        serial_raw = _first_text_in_row(row, serial_candidates)
        shipped_at_raw = _first_text_in_row(row, shipped_at_candidates)

        # Ignore header-like rows and empty lines.
        if not (reference or name):
            continue
        if name.lower() in {"produit", "product", "description"}:
            continue

        quantity = _parse_quantity_text(quantity_raw)
        quantity_shipped = _parse_quantity_text(quantity_shipped_raw)
        quantity_delivered = _parse_quantity_text(quantity_delivered_raw)
        quantity_remaining = _parse_quantity_text(quantity_remaining_raw)
        unit_price = _parse_amount_text(unit_raw)
        line_total = _parse_amount_text(total_raw)
        discount_amount = _parse_amount_text(discount_raw)
        vat_rate = _parse_vat_rate_text(vat_raw)
        total_ttc = _parse_amount_text(total_ttc_raw)

        if quantity_remaining <= 0 and quantity > 0 and quantity_delivered > 0 and quantity_delivered < quantity:
            quantity_remaining = quantity - quantity_delivered

        row_text = ""
        try:
            row_text = _normalize_text(row.inner_text(timeout=1200))
        except Exception:
            row_text = ""

        product_url = ""
        image_url = ""
        try:
            href = _normalize_text(row.locator("a[href]").first.get_attribute("href"))
            if href:
                product_url = urljoin(site_root, href)
        except Exception:
            product_url = ""

        try:
            src = _normalize_text(row.locator("img").first.get_attribute("src"))
            if src:
                image_url = urljoin(site_root, src)
        except Exception:
            image_url = ""

        parsed_item = {
            "supplierLineId": str(row_idx + 1),
            "productName": name or reference,
            "manufacturer": brand_raw,
            "sku": sku_raw or _extract_potential_sku(reference),
            "supplierReference": reference,
            "manufacturerReference": "",
            "model": model_raw,
            "quantity": quantity if quantity > 0 else 1.0,
            "quantityShipped": quantity_shipped if quantity_shipped > 0 else None,
            "quantityDelivered": quantity_delivered if quantity_delivered > 0 else None,
            "quantityRemaining": quantity_remaining if quantity_remaining > 0 else None,
            "unitPriceExclTax": unit_price,
            "discountAmount": discount_amount,
            "totalExclTax": line_total,
            "vatRate": vat_rate,
            "totalInclTax": total_ttc,
            "category": category_raw,
            "productStatus": status_raw,
            "parcelNumber": parcel_raw,
            "trackingNumber": tracking_raw,
            "shippedAt": _parse_order_date_text(shipped_at_raw),
            "serialNumber": serial_raw,
            "productUrl": product_url,
            "imageUrl": image_url,
            "rawLinePayload": {"rawText": row_text},
        }
        parsed_item["category"] = _categorize_material_v2(parsed_item)

        parsed_items.append(
            parsed_item
        )

    return parsed_items


def _row_cell_count(row_locator: Any) -> int:
    try:
        return row_locator.locator("td,th").count()
    except Exception:
        return 0


def _first_text_from_page(page: Any, selectors: list[str]) -> str:
    for selector in selectors:
        try:
            locator = page.locator(selector)
            if locator.count() <= 0:
                continue
            text = _normalize_text(locator.first.inner_text(timeout=1200))
            if text:
                return text
        except Exception:
            continue
    return ""


def _first_raw_text_from_page(page: Any, selectors: list[str]) -> str:
    for selector in selectors:
        try:
            locator = page.locator(selector)
            if locator.count() <= 0:
                continue
            text = str(locator.first.inner_text(timeout=1200) or "").strip()
            if _normalize_text(text):
                return text
        except Exception:
            continue
    return ""


def _first_href_from_page(page: Any, selectors: list[str]) -> str:
    for selector in selectors:
        try:
            locator = page.locator(selector)
            if locator.count() <= 0:
                continue
            href = _normalize_text(locator.first.get_attribute("href"))
            if href:
                return href
        except Exception:
            continue
    return ""


def _extract_row_links(row: Any, site_root: str) -> tuple[str, str]:
    detail_url = ""
    invoice_url = ""
    try:
        links = row.locator("a[href]")
        count = min(int(links.count()), 20)
        for idx in range(count):
            href = _normalize_text(links.nth(idx).get_attribute("href"))
            if not href:
                continue
            absolute = urljoin(site_root, href)
            lowered = absolute.lower()
            if not detail_url and ("order-detail" in lowered or "controller=order-detail" in lowered):
                detail_url = absolute
            if not invoice_url and ("pdf-invoice" in lowered or lowered.endswith(".pdf")):
                invoice_url = absolute
    except Exception:
        return detail_url, invoice_url
    return detail_url, invoice_url


def _persist_pdf_from_url(context: Any, url: str, order_reference: str, label: str) -> dict[str, str] | None:
    normalized_url = _normalize_text(url)
    if not normalized_url:
        return None

    try:
        response = context.request.get(normalized_url, timeout=60000)
    except Exception:
        return None

    try:
        ok = bool(response.ok)
    except Exception:
        ok = False
    if not ok:
        return None

    try:
        content = response.body()
    except Exception:
        return None
    if not content:
        return None
    if not (content.startswith(b"%PDF") or normalized_url.lower().endswith(".pdf") or "pdf" in normalized_url.lower()):
        return None

    token = hashlib.sha1(normalized_url.encode("utf-8")).hexdigest()[:10]
    safe_ref = re.sub(r"[^A-Za-z0-9_-]", "", order_reference)[:80] or "wattuneed"
    safe_label = re.sub(r"[^A-Za-z0-9_-]", "", label)[:40] or "document"
    filename = f"{safe_ref}-{safe_label}-{token}.pdf"

    target_dir = Path(settings.wattuneed_storage_dir) / "orders" / safe_ref
    target_dir.mkdir(parents=True, exist_ok=True)
    target_path = target_dir / filename
    try:
        target_path.write_bytes(content)
    except Exception:
        return None

    return {
        "type": "pdf",
        "reference": order_reference,
        "filename": filename,
        "supplierUrl": normalized_url,
        "localPath": str(target_path),
        "localDocumentId": "",
    }


def _parse_name_from_text(value: str) -> tuple[str, str, str]:
    full = _normalize_text(value)
    if not full:
        return "", "", ""
    split = [part for part in full.split(" ") if part]
    if len(split) == 1:
        return "", split[0], split[0]
    first = split[0]
    last = " ".join(split[1:])
    return first, last, full
def _build_order_fingerprint(order: dict[str, Any]) -> str:
    parts = [
        order.get("supplierOrderReference") or "",
        order.get("orderDate") or "",
        str((order.get("totals") or {}).get("totalInclTax") or ""),
    ]
    for item in order.get("items") or []:
        parts.append(str(item.get("supplierReference") or ""))
        parts.append(str(item.get("quantity") or ""))
    return hashlib.sha256("|".join(parts).encode("utf-8")).hexdigest()


def _fetch_latest_wattuneed_orders_from_account_v1(session: WattuneedSession, limit: int = 50) -> list[dict[str, Any]]:
    if not session.encrypted_storage_state:
        raise RuntimeError("Session Wattuneed absente. Reconnectez le compte.")

    try:
        from playwright.sync_api import sync_playwright  # type: ignore
    except Exception as exc:
        raise RuntimeError("Playwright backend indisponible. Installez playwright et Chromium.") from exc

    selectors = _load_selectors()
    order_selectors = selectors.get("orders") or {}
    row_candidates = list(order_selectors.get("orderRows") or ["tbody tr", "table tr"])
    ref_candidates = list(order_selectors.get("orderReference") or ["th:nth-child(1)", "td:nth-child(1)"])
    date_candidates = list(order_selectors.get("orderDate") or ["td:nth-child(2)"])
    status_candidates = list(order_selectors.get("orderStatus") or ["td:nth-child(3)"])
    total_candidates = list(order_selectors.get("orderTotal") or ["td:nth-child(4)"])
    next_candidates = list(order_selectors.get("nextPage") or ["a[rel='next']", ".pagination-next a"])
    link_candidates = list(order_selectors.get("ordersLink") or ["a[href*='order']", "a[href*='history']"])
    detail_selectors = selectors.get("orderDetail") or {}
    detail_doc_selectors = list(detail_selectors.get("documents") or ["a[href$='.pdf']"])
    detail_customer_selectors = list(detail_selectors.get("customerName") or [])
    detail_delivery_selectors = list(detail_selectors.get("deliveryAddress") or [])
    detail_email_selectors = list(detail_selectors.get("email") or [])
    detail_phone_selectors = list(detail_selectors.get("phone") or [])

    base_url = settings.wattuneed_login_url.rstrip("/")
    site_root = urljoin(settings.wattuneed_login_url, "/")
    state = _decrypt_storage_state(session.encrypted_storage_state)
    history_urls = [
        urljoin(base_url, "/fr/historique-commandes"),
        urljoin(base_url, "/historique-commandes"),
        urljoin(base_url, "/index.php?controller=history"),
        urljoin(base_url, "/fr/mon-compte"),
        urljoin(base_url, "/my-account"),
    ]

    collected: list[dict[str, Any]] = []
    seen_refs: set[str] = set()
    debug_stats = {"rows_seen": 0, "refs_accepted": 0, "dates_parsed": 0, "orders_collected": 0}
    last_url = ""
    last_title = ""

    playwright = None
    browser = None
    context = None
    page = None
    child_pages: list[Any] = []

    try:
        playwright = sync_playwright().start()
        browser = playwright.chromium.launch(headless=True)
        context = browser.new_context(storage_state=state)
        page = context.new_page()

        rows_found = False
        for target in history_urls:
            try:
                page.goto(target, wait_until="domcontentloaded", timeout=120000)
            except Exception:
                continue
            last_url = str(page.url or "")
            try:
                last_title = str(page.title() or "")
            except Exception:
                last_title = ""

            try:
                page.wait_for_selector("text=Historique de vos commandes", timeout=15000)
            except Exception:
                pass

            row_ready = False
            for row_selector in row_candidates:
                try:
                    page.wait_for_selector(row_selector, timeout=5000)
                    row_ready = True
                    break
                except Exception:
                    continue

            if not row_ready:
                try:
                    page.wait_for_timeout(1500)
                except Exception:
                    pass

            if "mon-compte" in target or "my-account" in target:
                entry_link = _first_selector(page, link_candidates)
                if entry_link is not None:
                    try:
                        entry_link.click(timeout=8000)
                        page.wait_for_load_state("domcontentloaded", timeout=20000)
                    except Exception:
                        pass

            for row_selector in row_candidates:
                try:
                    if page.locator(row_selector).count() > 0:
                        rows_found = True
                        break
                except Exception:
                    continue
            if rows_found:
                break

        if not rows_found:
            return []

        for _ in range(0, 8):
            row_locator = None
            for row_selector in row_candidates:
                try:
                    candidate = page.locator(row_selector)
                    if candidate.count() > 0:
                        row_locator = candidate
                        break
                except Exception:
                    continue
            if row_locator is None:
                break

            count = row_locator.count()
            for idx in range(count):
                if len(collected) >= limit:
                    break
                debug_stats["rows_seen"] += 1
                row = row_locator.nth(idx)
                if _row_cell_count(row) < 4:
                    continue

                ref_node = _first_selector_in_row(row, ref_candidates)
                if ref_node is None:
                    try:
                        cell_fallback = row.locator("th, td").first
                        if cell_fallback.count() > 0:
                            ref_node = cell_fallback
                    except Exception:
                        ref_node = None
                if ref_node is None:
                    continue
                try:
                    reference = _normalize_text(ref_node.inner_text(timeout=1200))
                except Exception:
                    reference = ""
                if not reference or not _is_plausible_order_reference(reference):
                    continue
                debug_stats["refs_accepted"] += 1
                if reference in seen_refs:
                    continue
                seen_refs.add(reference)

                date_node = _first_selector_in_row(row, date_candidates)
                status_node = _first_selector_in_row(row, status_candidates)
                total_node = _first_selector_in_row(row, total_candidates)

                raw_date = ""
                raw_status = ""
                raw_total = ""
                try:
                    raw_date = _normalize_text(date_node.inner_text(timeout=1200)) if date_node is not None else ""
                except Exception:
                    raw_date = ""
                try:
                    raw_status = _normalize_text(status_node.inner_text(timeout=1200)) if status_node is not None else ""
                except Exception:
                    raw_status = ""
                try:
                    raw_total = _normalize_text(total_node.inner_text(timeout=1200)) if total_node is not None else ""
                except Exception:
                    raw_total = ""

                parsed_total = _parse_amount_text(raw_total)
                parsed_date = _parse_order_date_text(raw_date)
                if not parsed_date:
                    continue
                debug_stats["dates_parsed"] += 1

                if not parsed_total:
                    parsed_total = _parse_amount_text(_normalize_text(row.inner_text(timeout=1200)))

                detail_url, invoice_url = _extract_row_links(row, site_root)
                documents: list[dict[str, str]] = []
                seen_doc_urls: set[str] = set()

                recipient = {
                    "company": "",
                    "firstName": "",
                    "lastName": "",
                    "fullName": "",
                    "email": "",
                    "phone": "",
                    "addressLine1": "",
                    "addressLine2": "",
                    "postalCode": "",
                    "city": "",
                    "country": "France",
                    "normalizedAddress": "",
                }

                parsed_items: list[dict[str, Any]] = []

                if invoice_url:
                    invoice_url_norm = _normalize_text(invoice_url)
                    if invoice_url_norm and invoice_url_norm not in seen_doc_urls:
                        seen_doc_urls.add(invoice_url_norm)
                        invoice_doc = _persist_pdf_from_url(context, invoice_url_norm, reference, "invoice")
                        if invoice_doc:
                            documents.append(invoice_doc)
                        else:
                            documents.append(
                                {
                                    "type": "pdf",
                                    "reference": reference,
                                    "filename": f"{reference}-invoice.pdf",
                                    "supplierUrl": invoice_url_norm,
                                    "localPath": "",
                                    "localDocumentId": "",
                                }
                            )

                if detail_url:
                    try:
                        detail_page = context.new_page()
                        child_pages.append(detail_page)
                        detail_page.goto(detail_url, wait_until="domcontentloaded", timeout=60000)

                        parsed_items = _parse_order_detail_items(detail_page, detail_selectors, site_root)

                        customer_text = _first_text_from_page(detail_page, detail_customer_selectors)
                        first_name, last_name, full_name = _parse_name_from_text(customer_text)
                        recipient["firstName"] = first_name
                        recipient["lastName"] = last_name
                        recipient["fullName"] = full_name

                        delivery_text = _first_raw_text_from_page(detail_page, detail_delivery_selectors)
                        delivery_payload = _parse_delivery_contact_block(delivery_text)

                        if delivery_payload.get("fullName"):
                            parsed_first, parsed_last, parsed_full = _parse_name_from_text(delivery_payload.get("fullName", ""))
                            if parsed_full:
                                recipient["firstName"] = parsed_first
                                recipient["lastName"] = parsed_last
                                recipient["fullName"] = parsed_full

                        recipient["addressLine1"] = delivery_payload.get("addressLine1") or _normalize_text(delivery_text)
                        recipient["addressLine2"] = delivery_payload.get("addressLine2") or ""
                        recipient["postalCode"] = delivery_payload.get("postalCode") or ""
                        recipient["city"] = delivery_payload.get("city") or ""
                        recipient["country"] = delivery_payload.get("country") or "France"
                        recipient["normalizedAddress"] = delivery_payload.get("normalizedAddress") or _normalize_address(delivery_text)

                        email_href = _first_href_from_page(detail_page, detail_email_selectors)
                        phone_href = _first_href_from_page(detail_page, detail_phone_selectors)
                        recipient["email"] = _normalize_text(email_href.replace("mailto:", "")) if email_href else ""
                        recipient["phone"] = _normalize_text(phone_href.replace("tel:", "")) if phone_href else ""

                        if not recipient["email"]:
                            recipient["email"] = _extract_email_from_text(delivery_text)
                        if not recipient["phone"]:
                            recipient["phone"] = delivery_payload.get("phone") or _extract_phone_from_text(delivery_text)

                        for selector in detail_doc_selectors:
                            try:
                                pdf_links = detail_page.locator(selector)
                                pdf_count = min(int(pdf_links.count()), 20)
                                for pdf_idx in range(pdf_count):
                                    href = _normalize_text(pdf_links.nth(pdf_idx).get_attribute("href"))
                                    if not href:
                                        continue
                                    absolute_pdf = urljoin(site_root, href)
                                    absolute_pdf_norm = _normalize_text(absolute_pdf)
                                    if not absolute_pdf_norm or absolute_pdf_norm in seen_doc_urls:
                                        continue
                                    seen_doc_urls.add(absolute_pdf_norm)
                                    saved_doc = _persist_pdf_from_url(context, absolute_pdf_norm, reference, "order")
                                    if saved_doc:
                                        documents.append(saved_doc)
                                    else:
                                        documents.append(
                                            {
                                                "type": "pdf",
                                                "reference": reference,
                                                "filename": f"{reference}-order.pdf",
                                                "supplierUrl": absolute_pdf_norm,
                                                "localPath": "",
                                                "localDocumentId": "",
                                            }
                                        )
                            except Exception:
                                continue

                        try:
                            detail_page.close()
                        except Exception:
                            pass
                        finally:
                            if detail_page in child_pages:
                                child_pages.remove(detail_page)
                    except Exception:
                        pass

                order = {
                    "supplier": "wattuneed",
                    "supplierOrderId": reference,
                    "supplierOrderReference": reference,
                    "orderDate": parsed_date,
                    "status": raw_status or "history",
                    "currency": "EUR",
                    "totals": {
                        "subtotalExclTax": None,
                        "taxAmount": None,
                        "totalInclTax": parsed_total,
                    },
                    "recipient": recipient,
                    "items": parsed_items
                    if detail_url and isinstance(parsed_items, list)
                    else [],
                    "shipment": {
                        "carrier": "",
                        "trackingNumber": "",
                        "shippedAt": "",
                        "deliveredAt": "",
                    },
                    "documents": documents,
                    "importedAt": _utc_now().isoformat(),
                    "rawFingerprint": "",
                }
                order["rawFingerprint"] = _build_order_fingerprint(order)
                collected.append(order)
                debug_stats["orders_collected"] = len(collected)

            if len(collected) >= limit:
                break

            next_button = _first_selector(page, next_candidates)
            if next_button is None:
                break
            try:
                disabled_attr = str(next_button.get_attribute("disabled") or "").strip().lower()
                classes = str(next_button.get_attribute("class") or "").lower()
                if disabled_attr or "disabled" in classes:
                    break
                next_button.click(timeout=5000)
                page.wait_for_load_state("domcontentloaded", timeout=20000)
            except Exception:
                break

    finally:
        for child_page in reversed(child_pages):
            try:
                child_page.close()
            except Exception:
                pass

        if page is not None:
            try:
                page.close()
            except Exception:
                pass

        if context is not None:
            try:
                context.close()
            except Exception:
                pass

        if browser is not None:
            try:
                browser.close()
            except Exception:
                pass

        if playwright is not None:
            try:
                playwright.stop()
            except Exception:
                pass

    if not collected:
        raise RuntimeError(
            f"Aucune ligne exploitable detectee dans l'historique Wattuneed. Debug: {json.dumps(debug_stats, ensure_ascii=True)}; "
            f"url={last_url}; title={last_title}"
        )

    return collected[:limit]


def _fetch_latest_wattuneed_orders_v1(db: Session, session: WattuneedSession, limit: int = 50) -> list[dict[str, Any]]:
    try:
        account_orders = _fetch_latest_wattuneed_orders_from_account_v1(session, limit=limit)
    except Exception as exc:
        raise RuntimeError(
            "Lecture historique Wattuneed impossible. Ouvrez CRM > Fournisseurs > Reconnecter, "
            f"connectez-vous puis relancez la synchronisation depuis l'historique des commandes. Detail: {exc}"
        ) from exc

    if not account_orders:
        raise RuntimeError(
            "Aucune commande detectee dans l'onglet historique des commandes Wattuneed. "
            "Verifiez que le compte est connecte et que l'historique contient des commandes."
        )
    return account_orders


def _products_summary_from_items(items: list[dict[str, Any]]) -> str:
    details = [
        (
            f"{int(float(item.get('quantity') or 0)) if float(item.get('quantity') or 0).is_integer() else float(item.get('quantity') or 0)}x "
            f"{str(item.get('productName') or item.get('supplierReference') or '-') }"
        ).strip()
        for item in (items or [])
        if isinstance(item, dict)
    ]
    return " | ".join(details[:8])


def _extract_order_power_kwc(order: dict[str, Any]) -> float:
    candidates = []
    for item in order.get("items") or []:
        if not isinstance(item, dict):
            continue
        text = " ".join(
            [
                str(item.get("productName") or ""),
                str(item.get("supplierReference") or ""),
                str(item.get("manufacturerReference") or ""),
            ]
        )
        for raw in re.findall(r"(\d+(?:[\.,]\d+)?)\s*k(?:w|wc)", text, flags=re.IGNORECASE):
            try:
                candidates.append(float(raw.replace(",", ".")))
            except ValueError:
                continue
    return max(candidates) if candidates else 0.0


def _extract_order_battery_label(order: dict[str, Any]) -> str:
    labels = []
    for item in order.get("items") or []:
        if not isinstance(item, dict):
            continue
        probe = " ".join(
            [
                str(item.get("productName") or ""),
                str(item.get("supplierReference") or ""),
            ]
        )
        if "batter" in _normalize_text(probe):
            labels.append(str(item.get("productName") or item.get("supplierReference") or "Batterie"))
    return labels[0] if labels else "Sans batterie"


def _extract_order_quote_reference(order: dict[str, Any]) -> str:
    ref = str(order.get("supplierOrderReference") or "")
    matches = re.findall(r"(?:DV|DEV|QUOTE|QTE)[-_ ]?\d{2,}", ref, flags=re.IGNORECASE)
    if matches:
        return matches[0].upper()
    for item in order.get("items") or []:
        if not isinstance(item, dict):
            continue
        probe = " ".join([str(item.get("supplierReference") or ""), str(item.get("manufacturerReference") or "")])
        found = re.findall(r"(?:DV|DEV|QUOTE|QTE)[-_ ]?\d{2,}", probe, flags=re.IGNORECASE)
        if found:
            return found[0].upper()
    return ""


def _build_order_match_payload(order: dict[str, Any]) -> dict[str, Any]:
    recipient = order.get("recipient") or {}
    return {
        "reference": str(order.get("supplierOrderReference") or ""),
        "fullName": str(recipient.get("fullName") or recipient.get("company") or ""),
        "firstName": str(recipient.get("firstName") or ""),
        "lastName": str(recipient.get("lastName") or ""),
        "phone": str(recipient.get("phone") or ""),
        "email": str(recipient.get("email") or ""),
        "address": str(recipient.get("addressLine1") or ""),
        "postalCode": str(recipient.get("postalCode") or ""),
        "city": str(recipient.get("city") or ""),
        "quoteReference": _extract_order_quote_reference(order),
        "amount": float((order.get("totals") or {}).get("totalInclTax") or 0),
        "date": str(order.get("orderDate") or ""),
        "powerKwc": _extract_order_power_kwc(order),
        "batteryLabel": _extract_order_battery_label(order),
        "productsSummary": _products_summary_from_items(order.get("items") or []),
    }


def _load_learning_bonus_map(db: Session) -> dict[tuple[str, str, str], int]:
    rows = db.execute(select(WattuneedMatchLearningRule)).scalars().all()
    payload: dict[tuple[str, str, str], int] = {}
    for row in rows:
        key = (str(row.field_key), str(row.order_value_norm), str(row.client_value_norm))
        payload[key] = max(0, int(row.success_count or 0) - int(row.failure_count or 0))
    return payload


def _build_client_match_payload(db: Session, client: Client, project: Projet | None) -> dict[str, Any]:
    profile = db.execute(select(CrmClientProfile).where(CrmClientProfile.client_id == client.id).limit(1)).scalar_one_or_none()

    related_orders = db.execute(
        select(SupplierOrder).where(SupplierOrder.client_id == client.id).where(SupplierOrder.supplier == "wattuneed")
    ).scalars().all()
    product_fragments: list[str] = []
    for related in related_orders[:3]:
        related_items = db.execute(select(SupplierOrderItem).where(SupplierOrderItem.supplier_order_id == related.id)).scalars().all()
        for item in related_items[:4]:
            product_fragments.append(str(item.product_name or item.supplier_reference or ""))

    full_name = " ".join(part for part in [client.prenom or "", client.nom or ""] if part).strip() or str(client.nom or "")
    return {
        "clientId": client.id,
        "fullName": full_name,
        "firstName": str(client.prenom or ""),
        "lastName": str(client.nom or ""),
        "phone": str(client.telephone_principal or ""),
        "email": str(client.email_principal or ""),
        "address": str(project.adresse_site.ligne_principale or "") if project and project.adresse_site else "",
        "postalCode": str(project.adresse_site.code_postal or "") if project and project.adresse_site else "",
        "city": str(project.adresse_site.commune or "") if project and project.adresse_site else "",
        "quoteReference": str(profile.wattuneed_reference or "") if profile else "",
        "amount": float(profile.quote_total_ttc or 0) if profile else 0.0,
        "date": _to_iso(profile.installation_date) if profile else None,
        "powerKwc": float(profile.installation_power_kwc or 0) if profile else 0.0,
        "batteryLabel": str(profile.battery_label or "Sans batterie") if profile else "Sans batterie",
        "productsSummary": " | ".join([chunk for chunk in product_fragments if chunk])[:1000],
    }


def _evaluate_order_candidates_v2(
    db: Session,
    order: dict[str, Any],
    learning_bonus: dict[tuple[str, str, str], int],
) -> dict[str, Any]:
    clients = db.execute(select(Client)).scalars().all()
    order_payload = _build_order_match_payload(order)

    ranked: list[dict[str, Any]] = []
    for client in clients:
        project = db.execute(select(Projet).where(Projet.client_id == client.id).limit(1)).scalar_one_or_none()
        client_payload = _build_client_match_payload(db, client, project)
        result = MatchEngine.score_candidate(order_payload, client_payload, learning_bonus)
        ranked.append(
            {
                "clientId": client.id,
                "projectId": project.id if project else None,
                "clientLabel": client_payload.get("fullName") or "Client",
                "score": result["score"],
                "scoreBand": result["scoreBand"],
                "matchState": result["matchState"],
                "recommendation": result["recommendation"],
                "differences": result["differences"],
                "reasons": result["reasons"],
            }
        )

    ranked.sort(key=lambda item: int(item.get("score") or 0), reverse=True)
    best = ranked[0] if ranked else None

    if best:
        decision = MatchEngine.decision_from_score(int(best.get("score") or 0))
        recommendation = "match-existing" if decision["allowAutoAttach"] else "propose-existing" if decision["requiresProposal"] else "create"
    else:
        decision = MatchEngine.decision_from_score(0)
        recommendation = "create"

    recipient = order.get("recipient") or {}
    address = " ".join([str(recipient.get("addressLine1") or ""), str(recipient.get("postalCode") or ""), str(recipient.get("city") or "")]).strip()
    if recommendation == "create" and _is_logistics_address(address):
        recommendation = "do-not-create"

    return {
        "bestClientId": best.get("clientId") if best else None,
        "bestProjectId": best.get("projectId") if best else None,
        "bestScore": int(best.get("score") or 0) if best else 0,
        "bestState": best.get("matchState") if best else "UNMATCHED",
        "bestBand": best.get("scoreBand") if best else "<70%",
        "recommendation": recommendation,
        "candidates": ranked[:5],
        "differences": best.get("differences") if best else [],
        "reasons": best.get("reasons") if best else ["Aucun client proche"],
    }


def _to_preview_row_v1(
    order: dict[str, Any],
    proposed_client_label: str,
    proposed_client_id: str | None,
    score: int,
    rec: str,
    *,
    match_state: str,
    score_band: str,
    differences: list[dict[str, Any]] | None = None,
    candidates: list[dict[str, Any]] | None = None,
    reasons: list[str] | None = None,
) -> dict[str, Any]:
    recipient = order.get("recipient") or {}
    total = (order.get("totals") or {}).get("totalInclTax")
    material = _products_summary_from_items(order.get("items") or [])
    order_status = str(order.get("status") or "")
    status_norm = _normalize_text(order_status)
    preparation_state = "En attente"
    shipping_state = "Non expedie"
    delivery_state = "En attente"
    if any(token in status_norm for token in ["prep", "prepar", "processing"]):
        preparation_state = "En preparation"
    if any(token in status_norm for token in ["exped", "shipped", "shipping"]):
        shipping_state = "Expedie"
    if any(token in status_norm for token in ["livr", "deliver", "delivered", "recu", "received"]):
        delivery_state = "Livree"

    payment_state = "Inconnu"
    if any(token in status_norm for token in ["paid", "paye", "regle"]):
        payment_state = "Regle"
    elif any(token in status_norm for token in ["pending", "attente", "unpaid", "impaye"]):
        payment_state = "En attente"

    top_suggestions = [
        {
            "clientId": item.get("clientId"),
            "clientLabel": item.get("clientLabel"),
            "score": item.get("score"),
            "scoreBand": item.get("scoreBand"),
            "matchState": item.get("matchState"),
        }
        for item in (candidates or [])[:3]
    ]
    canonical_status = "MATCHED" if match_state == "MATCHED" else "PROBABLE" if match_state == "PROBABLE" else "A_VERIFIER" if match_state == "A_VERIFIER" else "UNMATCHED"
    ai_why = "; ".join((reasons or [])[:4])
    return {
        "supplierOrderReference": str(order.get("supplierOrderReference") or ""),
        "supplierName": "Wattuneed",
        "orderDate": str(order.get("orderDate") or ""),
        "recipientLabel": str(recipient.get("fullName") or recipient.get("company") or "Destinataire non renseigne"),
        "addressLabel": " ".join(
            [
                str(recipient.get("addressLine1") or ""),
                str(recipient.get("postalCode") or ""),
                str(recipient.get("city") or ""),
            ]
        ).strip(),
        "totalInclTax": float(total) if isinstance(total, (int, float)) else None,
        "proposedClientLabel": proposed_client_label,
        "proposedClientId": proposed_client_id,
        "score": int(score),
        "scoreBand": score_band,
        "customerCreationRecommendation": rec,
        "matchStatus": canonical_status,
        "matchState": canonical_status,
        "preparationState": preparation_state,
        "shippingState": shipping_state,
        "deliveryState": delivery_state,
        "paymentState": payment_state,
        "itemsCount": len(order.get("items") or []),
        "materialSummary": material,
        "differences": differences or [],
        "candidates": candidates or [],
        "suggestions": top_suggestions,
        "aiWhyUnmatched": ai_why,
    }


def _new_sync_run(db: Session, user_id: str, requested_limit: int) -> WattuneedSyncRun:
    run = WattuneedSyncRun(user_id=user_id, requested_limit=requested_limit)
    db.add(run)
    db.commit()
    db.refresh(run)
    return run


def get_wattuneed_status_v1(db: Session, user_id: str) -> dict[str, Any]:
    session = _get_or_create_session(db, user_id)
    now = _utc_now()
    session_expires_at = _as_utc_aware(session.session_expires_at)
    expired = bool(session_expires_at and session_expires_at <= now)
    connected = bool(session.connected and not expired)
    return {
        "connected": connected,
        "accountLabel": session.account_label or "",
        "lastSuccessfulSyncAt": _to_iso(session.last_successful_sync_at),
        "sessionExpiresAt": _to_iso(session_expires_at),
        "requiresLogin": not connected,
    }


def connect_wattuneed_account_v1(db: Session, user_id: str) -> dict[str, Any]:
    if not settings.wattuneed_session_encryption_key:
        raise RuntimeError("WATTUNEED_SESSION_ENCRYPTION_KEY manquant cote serveur.")

    selectors = _load_selectors()
    markers = ((selectors.get("login") or {}).get("authenticatedMarkers") or [])
    if not markers:
        raise RuntimeError("Configuration des selecteurs Wattuneed incomplete.")

    try:
        from playwright.sync_api import sync_playwright  # type: ignore
    except Exception as exc:
        raise RuntimeError("Playwright backend indisponible. Installez playwright et le navigateur Chromium.") from exc

    playwright = None
    browser = None
    context = None
    page = None
    state = None

    try:
        playwright = sync_playwright().start()
        browser = playwright.chromium.launch(headless=False)
        context = browser.new_context()
        page = context.new_page()
        page.goto(urljoin(settings.wattuneed_login_url, "/fr/historique-commandes"), wait_until="domcontentloaded", timeout=120000)

        authenticated = False
        deadline = _utc_now() + timedelta(minutes=5)
        while _utc_now() < deadline:
            current_url = str(page.url or "")
            history_url_visible = "historique-commandes" in current_url

            order_history_visible = False
            for marker in markers:
                try:
                    if page.locator(marker).count() > 0:
                        order_history_visible = True
                        break
                except Exception:
                    continue

            if history_url_visible and order_history_visible:
                authenticated = True
                break

            try:
                if page.locator("text=Historique de vos commandes").count() > 0:
                    authenticated = True
                    break
            except Exception:
                pass

            page.wait_for_timeout(1000)

        if not authenticated:
            raise RuntimeError("Authentification requise: ouvrez le compte Wattuneed puis l'historique des commandes avant de relancer.")

        state = context.storage_state()
    finally:
        if page is not None:
            try:
                page.close()
            except Exception:
                pass

        if context is not None:
            try:
                context.close()
            except Exception:
                pass

        if browser is not None:
            try:
                browser.close()
            except Exception:
                pass

        if playwright is not None:
            try:
                playwright.stop()
            except Exception:
                pass

    if not state:
        raise RuntimeError("Authentification Wattuneed: etat de session introuvable apres connexion.")

    session = _get_or_create_session(db, user_id)
    session.account_label = "Compte Wattuneed connecte"
    session.encrypted_storage_state = _encrypt_storage_state(state)
    session.session_expires_at = _utc_now() + timedelta(hours=12)
    session.connected = True
    session.date_modification = _utc_now()
    db.commit()

    return get_wattuneed_status_v1(db, user_id)


def sync_wattuneed_orders_v1(db: Session, user_id: str, limit: int = 50, dry_run: bool = True) -> dict[str, Any]:
    session = _get_or_create_session(db, user_id)
    session_expires_at = _as_utc_aware(session.session_expires_at)
    if not session.connected or (session_expires_at and session_expires_at <= _utc_now()):
        raise RuntimeError("Connexion Wattuneed expiree. Authentification requise.")

    run = _new_sync_run(db, user_id=user_id, requested_limit=limit)

    orders = _fetch_latest_wattuneed_orders_v1(db, session=session, limit=limit)
    preview_rows: list[dict[str, Any]] = []
    certain: list[dict[str, Any]] = []
    review: list[dict[str, Any]] = []
    proposed: list[dict[str, Any]] = []
    unmatched: list[dict[str, Any]] = []

    new_orders = 0
    existing_orders = 0
    auto_matched = 0
    to_review = 0
    proposed_clients = 0
    unresolved = 0

    enriched_orders: list[dict[str, Any]] = []

    learning_bonus = _load_learning_bonus_map(db)

    for order in orders:
        existing = db.execute(
            select(SupplierOrder).where(
                SupplierOrder.supplier == "wattuneed",
                SupplierOrder.supplier_order_reference == str(order.get("supplierOrderReference") or ""),
            )
        ).scalar_one_or_none()
        if existing:
            existing_orders += 1
        else:
            new_orders += 1

        evaluation = _evaluate_order_candidates_v2(db, order, learning_bonus)
        proposed_client_id = evaluation.get("bestClientId")
        proposed_project_id = evaluation.get("bestProjectId")
        score = int(evaluation.get("bestScore") or 0)
        recommendation = str(evaluation.get("recommendation") or "create")
        match_state = str(evaluation.get("bestState") or "UNMATCHED")
        score_band = str(evaluation.get("bestBand") or "<70%")
        differences = evaluation.get("differences") or []
        candidates = evaluation.get("candidates") or []
        reasons = evaluation.get("reasons") or []
        proposed_client_label = ""
        if proposed_client_id:
            client = db.execute(select(Client).where(Client.id == proposed_client_id).limit(1)).scalar_one_or_none()
            if client:
                proposed_client_label = " ".join(part for part in [client.prenom or "", client.nom or ""] if part).strip() or client.nom

        row = _to_preview_row_v1(
            order,
            proposed_client_label or "Aucun",
            proposed_client_id,
            score,
            recommendation,
            match_state=match_state,
            score_band=score_band,
            differences=differences,
            candidates=candidates,
            reasons=reasons,
        )
        preview_rows.append(row)

        if score >= 95:
            auto_matched += 1
            certain.append(row)
        elif score >= 80:
            to_review += 1
            review.append(row)
        elif recommendation == "create":
            proposed_clients += 1
            proposed.append(row)
        else:
            unresolved += 1
            unmatched.append(row)

        enriched_orders.append(
            {
                "order": order,
                "proposedClientId": proposed_client_id,
                "proposedProjectId": proposed_project_id,
                "score": score,
                "matchState": match_state,
                "scoreBand": score_band,
                "differences": differences,
                "candidates": candidates,
                "reasons": reasons,
                "recommendation": recommendation,
                "existing": bool(existing),
            }
        )

    summary = {
        "runId": run.id,
        "dryRun": bool(dry_run),
        "requestedLimit": int(limit),
        "commandesAnalysees": len(orders),
        "nouvellesCommandes": new_orders,
        "commandesDejaPresentes": existing_orders,
        "clientsAssociesAutomatiquement": auto_matched,
        "associationsAVerifier": to_review,
        "nouvellesFichesProposees": proposed_clients,
        "commandesSansClientIdentifiable": unresolved,
        "tauxReconnaissanceAuto": round((auto_matched / len(orders) * 100) if orders else 0.0, 2),
        "objectif95Atteint": bool(((auto_matched / len(orders)) >= 0.95) if orders else False),
        "erreurs": 0,
        "associationsCertaines": certain,
        "associationsAVerifierList": review,
        "nouveauxClientsProposes": proposed,
        "commandesNonRapprochees": unmatched,
    }

    run.fetched_count = len(orders)
    run.unresolved_count = unresolved
    run.warning_count = to_review
    run.error_count = 0
    run.status = SupplierRunStatus.PREVIEW
    run.preview_payload_json = json.dumps(
        {
            "summary": summary,
            "orders": enriched_orders,
        },
        ensure_ascii=True,
    )
    run.completed_at = _utc_now()
    db.commit()

    return summary


def _find_latest_preview_run(db: Session, user_id: str) -> WattuneedSyncRun | None:
    return (
        db.execute(
            select(WattuneedSyncRun)
            .where(WattuneedSyncRun.user_id == user_id)
            .order_by(WattuneedSyncRun.started_at.desc())
            .limit(1)
        )
        .scalars()
        .first()
    )


def _create_client_from_order_recipient(db: Session, order: dict[str, Any]) -> tuple[Client, Projet | None]:
    recipient = order.get("recipient") or {}
    company = _normalize_text(recipient.get("company")) or None
    first_name = _normalize_text(recipient.get("firstName")) or None
    last_name = _normalize_text(recipient.get("lastName")) or None
    if not last_name:
        full = _normalize_text(recipient.get("fullName"))
        if full:
            split = full.split(" ")
            first_name = split[0] if len(split) > 1 else None
            last_name = " ".join(split[1:]) if len(split) > 1 else split[0]

    reference_hint = _normalize_text(order.get("supplierOrderReference")) or "Wattuneed"
    if company and not first_name and not last_name:
        payload = ClientCreate(
            type_client=ClientType.ENTREPRISE,
            nom=company,
            raison_sociale=company,
            email_principal=_normalize_text(recipient.get("email")) or None,
            telephone_principal=_normalize_text(recipient.get("phone")) or None,
        )
    else:
        if not last_name:
            last_name = f"Client {reference_hint}".strip()
        if not first_name:
            first_name = "Wattuneed"
        payload = ClientCreate(
            type_client=ClientType.PARTICULIER,
            nom=last_name,
            prenom=first_name,
            email_principal=_normalize_text(recipient.get("email")) or None,
            telephone_principal=_normalize_text(recipient.get("phone")) or None,
        )

    client = create_client(db, payload)
    project = db.execute(select(Projet).where(Projet.client_id == client.id).limit(1)).scalar_one_or_none()

    if project and any(_normalize_text(recipient.get(k)) for k in ["addressLine1", "postalCode", "city"]):
        update_project_address(
            db,
            project.id,
            AddressUpdate(
                ligne_principale=_normalize_text(recipient.get("addressLine1")) or None,
                code_postal=_normalize_text(recipient.get("postalCode")) or None,
                commune=_normalize_text(recipient.get("city")) or None,
                pays=_normalize_text(recipient.get("country")) or "France",
            ),
        )
    return client, project


def _upsert_learning_rule(db: Session, field_key: str, order_value: str, client_value: str) -> None:
    order_norm = _normalize_text(order_value)
    client_norm = _normalize_text(client_value)
    if not order_norm or not client_norm:
        return
    row = db.execute(
        select(WattuneedMatchLearningRule)
        .where(WattuneedMatchLearningRule.field_key == field_key)
        .where(WattuneedMatchLearningRule.order_value_norm == order_norm)
        .where(WattuneedMatchLearningRule.client_value_norm == client_norm)
        .limit(1)
    ).scalar_one_or_none()
    if row is None:
        row = WattuneedMatchLearningRule(
            field_key=field_key,
            order_value_norm=order_norm,
            client_value_norm=client_norm,
            success_count=1,
            failure_count=0,
            last_used_at=_utc_now(),
        )
        db.add(row)
    else:
        row.success_count = int(row.success_count or 0) + 1
        row.last_used_at = _utc_now()


def _learn_from_validated_match(db: Session, order: dict[str, Any], client: Client, project: Projet | None) -> None:
    recipient = order.get("recipient") or {}
    order_payload = _build_order_match_payload(order)
    client_payload = _build_client_match_payload(db, client, project)

    field_pairs = [
        ("full_name", str(order_payload.get("fullName") or ""), str(client_payload.get("fullName") or "")),
        ("first_name", str(order_payload.get("firstName") or ""), str(client_payload.get("firstName") or "")),
        ("last_name", str(order_payload.get("lastName") or ""), str(client_payload.get("lastName") or "")),
        ("phone", _normalize_phone(str(recipient.get("phone") or "")), _normalize_phone(str(client.telephone_principal or ""))),
        ("email", str(recipient.get("email") or ""), str(client.email_principal or "")),
        ("address", str(recipient.get("addressLine1") or ""), str(project.adresse_site.ligne_principale or "") if project and project.adresse_site else ""),
        ("postal_code", str(recipient.get("postalCode") or ""), str(project.adresse_site.code_postal or "") if project and project.adresse_site else ""),
        ("city", str(recipient.get("city") or ""), str(project.adresse_site.commune or "") if project and project.adresse_site else ""),
        ("quote_reference", str(order_payload.get("quoteReference") or ""), str(client_payload.get("quoteReference") or "")),
        ("battery", str(order_payload.get("batteryLabel") or ""), str(client_payload.get("batteryLabel") or "")),
    ]
    for field_key, order_value, client_value in field_pairs:
        _upsert_learning_rule(db, field_key, order_value, client_value)


def _material_totals_from_order_items(items: list[dict[str, Any]]) -> dict[str, float]:
    totals: dict[str, float] = {}
    for item in items:
        if not isinstance(item, dict):
            continue
        name = _normalize_text(str(item.get("productName") or item.get("supplierReference") or "materiel"))
        key = name[:120] or "materiel"
        totals[key] = totals.get(key, 0.0) + float(item.get("quantity") or 0)
    return totals


def _compute_material_gap_for_association(
    db: Session,
    *,
    supplier_order_reference: str,
    order: dict[str, Any],
    client_id: str | None,
    order_status: str,
) -> dict[str, Any]:
    ordered = _material_totals_from_order_items(order.get("items") or [])

    planned: dict[str, float] = {}
    if client_id:
        linked_orders = db.execute(
            select(SupplierOrder)
            .where(SupplierOrder.client_id == client_id)
            .where(SupplierOrder.supplier == "wattuneed")
        ).scalars().all()
        for linked in linked_orders:
            linked_items = db.execute(select(SupplierOrderItem).where(SupplierOrderItem.supplier_order_id == linked.id)).scalars().all()
            for item in linked_items:
                key = _normalize_text(str(item.product_name or item.supplier_reference or "materiel"))[:120] or "materiel"
                planned[key] = planned.get(key, 0.0) + float(item.quantity or 0)

    status_norm = _normalize_text(order_status)
    received = ordered if any(token in status_norm for token in ["livr", "deliver", "recu", "received"]) else {}

    installed = {}
    if client_id:
        latest_planning = db.execute(
            select(CrmClientProfile).where(CrmClientProfile.client_id == client_id).limit(1)
        ).scalar_one_or_none()
        workflow_status = _normalize_text(latest_planning.workflow_status) if latest_planning else ""
        if "pose terminee" in workflow_status or "dossier termine" in workflow_status:
            installed = ordered

    keys = sorted(set(planned.keys()) | set(ordered.keys()) | set(received.keys()) | set(installed.keys()))
    gaps = []
    for key in keys:
        planned_qty = float(planned.get(key, 0))
        ordered_qty = float(ordered.get(key, 0))
        received_qty = float(received.get(key, 0))
        installed_qty = float(installed.get(key, 0))
        gaps.append(
            {
                "product": key,
                "planned": planned_qty,
                "ordered": ordered_qty,
                "received": received_qty,
                "installed": installed_qty,
                "deltaPlannedVsOrdered": round(planned_qty - ordered_qty, 4),
                "deltaOrderedVsReceived": round(ordered_qty - received_qty, 4),
                "deltaReceivedVsInstalled": round(received_qty - installed_qty, 4),
            }
        )

    db.add(
        WattuneedMaterialGap(
            supplier_order_reference=supplier_order_reference,
            client_id=client_id,
            planned_json=json.dumps(planned, ensure_ascii=True),
            ordered_json=json.dumps(ordered, ensure_ascii=True),
            received_json=json.dumps(received, ensure_ascii=True),
            installed_json=json.dumps(installed, ensure_ascii=True),
            gaps_json=json.dumps(gaps, ensure_ascii=True),
        )
    )
    return {
        "planned": planned,
        "ordered": ordered,
        "received": received,
        "installed": installed,
        "gaps": gaps,
    }


def import_wattuneed_preview_v1(db: Session, user_id: str, run_id: str | None, decisions: list[dict[str, Any]]) -> dict[str, Any]:
    run = None
    if run_id:
        run = db.execute(select(WattuneedSyncRun).where(WattuneedSyncRun.id == run_id).limit(1)).scalar_one_or_none()
    if run is None:
        run = _find_latest_preview_run(db, user_id)
    if run is None or not run.preview_payload_json:
        raise LookupError("Aucun apercu Wattuneed disponible.")

    payload = json.loads(run.preview_payload_json)
    enriched_orders = payload.get("orders") if isinstance(payload, dict) else []
    if not isinstance(enriched_orders, list):
        raise RuntimeError("Apercu Wattuneed invalide.")

    decisions_by_ref = {
        str(item.get("supplierOrderReference") or ""): item
        for item in decisions
        if isinstance(item, dict)
    }

    imported_orders = 0
    updated_orders = 0
    created_clients = 0
    matched_clients = 0
    unresolved = 0

    for row in enriched_orders:
        order = row.get("order") if isinstance(row, dict) else None
        if not isinstance(order, dict):
            continue

        reference = str(order.get("supplierOrderReference") or "")
        decision = decisions_by_ref.get(reference, {})
        action = str(decision.get("action") or "confirm").strip().lower().replace(" ", "-")

        existing = db.execute(
            select(SupplierOrder).where(
                SupplierOrder.supplier == "wattuneed",
                SupplierOrder.supplier_order_reference == reference,
            )
        ).scalar_one_or_none()

        proposed_client_id = row.get("proposedClientId") if isinstance(row, dict) else None
        proposed_project_id = row.get("proposedProjectId") if isinstance(row, dict) else None
        score = int(row.get("score") or 0) if isinstance(row, dict) else 0
        recommendation = str(row.get("recommendation") or "propose-existing") if isinstance(row, dict) else "propose-existing"
        match_state = str(row.get("matchState") or MatchEngine.decision_from_score(score).get("matchState") or "UNMATCHED")
        differences = row.get("differences") if isinstance(row, dict) else []
        reasons = row.get("reasons") if isinstance(row, dict) else []

        client_id = None
        project_id = None

        chosen_client_id = str(decision.get("clientId") or "").strip()
        if action in {"ignore", "ignorer"}:
            unresolved += 1
        elif chosen_client_id:
            client_id = chosen_client_id
            project = db.execute(select(Projet).where(Projet.client_id == client_id).limit(1)).scalar_one_or_none()
            project_id = project.id if project else None
            matched_clients += 1
        elif action in {"create", "confirm-create", "creer", "creer-une-fiche", "force-create"}:
            client, project = _create_client_from_order_recipient(db, order)
            client_id = client.id
            project_id = project.id if project else None
            created_clients += 1
        elif score >= 95 and proposed_client_id and action not in {"ignore", "ignorer"}:
            client_id = proposed_client_id
            project_id = proposed_project_id
            matched_clients += 1
        elif recommendation == "create" and action in {"confirm", "confirmer", "auto"}:
            client, project = _create_client_from_order_recipient(db, order)
            client_id = client.id
            project_id = project.id if project else None
            created_clients += 1
        elif recommendation == "do-not-create":
            unresolved += 1
        else:
            unresolved += 1

        order_date = _to_datetime(str(order.get("orderDate") or ""))
        totals = order.get("totals") or {}

        if existing:
            previous_client_id = existing.client_id
            existing.status = str(order.get("status") or existing.status)
            existing.subtotal_excl_tax = totals.get("subtotalExclTax")
            existing.tax_amount = totals.get("taxAmount")
            existing.total_incl_tax = totals.get("totalInclTax")
            existing.currency = str(order.get("currency") or existing.currency or "EUR")
            existing.delivery_address_json = json.dumps(order.get("recipient") or {}, ensure_ascii=True)
            existing.billing_address_json = json.dumps(order.get("recipient") or {}, ensure_ascii=True)
            existing.shipment_json = json.dumps(order.get("shipment") or {}, ensure_ascii=True)
            existing.raw_fingerprint = str(order.get("rawFingerprint") or existing.raw_fingerprint)
            existing.match_score = score
            existing.match_status = (
                SupplierMatchStatus.AUTO
                if score >= 95
                else SupplierMatchStatus.REVIEW
                if score >= 80
                else SupplierMatchStatus.UNMATCHED
            )
            existing.client_id = client_id
            existing.project_id = project_id
            existing.last_synced_at = _utc_now()
            updated_orders += 1
            supplier_order = existing

            # Replace item snapshot on each sync to keep a fresh material detail list.
            db.execute(delete(SupplierOrderItem).where(SupplierOrderItem.supplier_order_id == supplier_order.id))
        else:
            previous_client_id = None
            supplier_order = SupplierOrder(
                supplier="wattuneed",
                supplier_order_id=str(order.get("supplierOrderId") or ""),
                supplier_order_reference=reference,
                client_id=client_id,
                project_id=project_id,
                order_date=order_date,
                status=str(order.get("status") or ""),
                subtotal_excl_tax=totals.get("subtotalExclTax"),
                tax_amount=totals.get("taxAmount"),
                total_incl_tax=totals.get("totalInclTax"),
                currency=str(order.get("currency") or "EUR"),
                delivery_address_json=json.dumps(order.get("recipient") or {}, ensure_ascii=True),
                billing_address_json=json.dumps(order.get("recipient") or {}, ensure_ascii=True),
                shipment_json=json.dumps(order.get("shipment") or {}, ensure_ascii=True),
                raw_fingerprint=str(order.get("rawFingerprint") or ""),
                match_score=score,
                match_status=(
                    SupplierMatchStatus.AUTO
                    if score >= 95
                    else SupplierMatchStatus.REVIEW
                    if score >= 80
                    else SupplierMatchStatus.UNMATCHED
                ),
                imported_at=_utc_now(),
                last_synced_at=_utc_now(),
            )
            db.add(supplier_order)
            db.flush()
            imported_orders += 1

        for item in order.get("items") or []:
            quantity = float(item.get("quantity") or 0)
            quantity_shipped = item.get("quantityShipped")
            quantity_delivered = item.get("quantityDelivered")
            quantity_remaining = item.get("quantityRemaining")
            if quantity_remaining in (None, "") and isinstance(quantity_delivered, (int, float)):
                quantity_remaining = max(0.0, quantity - float(quantity_delivered))
            db.add(
                SupplierOrderItem(
                    supplier_order_id=supplier_order.id,
                    supplier_line_id=str(item.get("supplierLineId") or ""),
                    product_name=str(item.get("productName") or ""),
                    manufacturer=str(item.get("manufacturer") or ""),
                    sku=str(item.get("sku") or ""),
                    supplier_reference=str(item.get("supplierReference") or ""),
                    manufacturer_reference=str(item.get("manufacturerReference") or ""),
                    model=str(item.get("model") or ""),
                    quantity=quantity,
                    quantity_shipped=float(quantity_shipped) if isinstance(quantity_shipped, (int, float)) else None,
                    quantity_delivered=float(quantity_delivered) if isinstance(quantity_delivered, (int, float)) else None,
                    quantity_remaining=float(quantity_remaining) if isinstance(quantity_remaining, (int, float)) else None,
                    unit_price_excl_tax=item.get("unitPriceExclTax"),
                    discount_amount=item.get("discountAmount"),
                    total_excl_tax=item.get("totalExclTax"),
                    vat_rate=item.get("vatRate"),
                    total_incl_tax=item.get("totalInclTax"),
                    category=_categorize_material_v2(item),
                    product_status=str(item.get("productStatus") or ""),
                    parcel_number=str(item.get("parcelNumber") or ""),
                    tracking_number=str(item.get("trackingNumber") or ""),
                    shipped_at=_to_datetime(str(item.get("shippedAt") or "")),
                    serial_number=str(item.get("serialNumber") or ""),
                    product_url=str(item.get("productUrl") or ""),
                    image_url=str(item.get("imageUrl") or ""),
                    raw_line_payload_json=json.dumps(item.get("rawLinePayload") or {}, ensure_ascii=True),
                )
            )

        for doc in order.get("documents") or []:
            exists_doc = db.execute(
                select(SupplierOrderDocument).where(
                    SupplierOrderDocument.supplier_order_id == supplier_order.id,
                    SupplierOrderDocument.filename == str(doc.get("filename") or ""),
                )
            ).scalar_one_or_none()
            if exists_doc:
                continue
            db.add(
                SupplierOrderDocument(
                    supplier_order_id=supplier_order.id,
                    type=str(doc.get("type") or ""),
                    reference=str(doc.get("reference") or ""),
                    filename=str(doc.get("filename") or ""),
                    local_path_or_storage_id=str(doc.get("localPath") or doc.get("localDocumentId") or doc.get("supplierUrl") or ""),
                )
            )

        if client_id:
            selected_client = db.execute(select(Client).where(Client.id == client_id).limit(1)).scalar_one_or_none()
            selected_project = db.execute(select(Projet).where(Projet.client_id == client_id).limit(1)).scalar_one_or_none()
            if selected_client:
                _learn_from_validated_match(db, order, selected_client, selected_project)

        material_gap = _compute_material_gap_for_association(
            db,
            supplier_order_reference=reference,
            order=order,
            client_id=client_id,
            order_status=str(order.get("status") or ""),
        )

        db.add(
            WattuneedMatchDecisionLog(
                run_id=run.id,
                supplier_order_reference=reference,
                actor_user=user_id,
                action=action,
                old_client_id=previous_client_id,
                new_client_id=client_id,
                client_id=client_id,
                score=score,
                match_state=match_state,
                reason_text=(reasons[0] if reasons else recommendation),
                reasons_json=json.dumps(reasons or [], ensure_ascii=True),
                differences_json=json.dumps((differences or []) + [{"field": "material_gap", "value": material_gap}], ensure_ascii=True),
            )
        )

    run.completed_at = _utc_now()
    run.created_order_count = imported_orders
    run.updated_order_count = updated_orders
    run.created_client_count = created_clients
    run.matched_client_count = matched_clients
    run.unresolved_count = unresolved
    run.warning_count = unresolved
    run.error_count = 0
    run.status = SupplierRunStatus.IMPORTED

    session = _get_or_create_session(db, user_id)
    session.last_successful_sync_at = _utc_now()
    session.date_modification = _utc_now()

    db.commit()

    return {
        "runId": run.id,
        "importedOrders": imported_orders,
        "updatedOrders": updated_orders,
        "createdClients": created_clients,
        "matchedClients": matched_clients,
        "unresolvedOrders": unresolved,
        "warnings": unresolved,
        "errors": 0,
        "status": str(run.status),
    }


def _serialize_supplier_item_row(row: SupplierOrderItem) -> dict[str, Any]:
    qty = float(row.quantity or 0)
    qty_shipped = float(row.quantity_shipped or 0)
    qty_delivered = float(row.quantity_delivered or 0)
    qty_remaining = row.quantity_remaining
    if qty_remaining is None:
        qty_remaining = max(0.0, qty - qty_delivered)

    return {
        "supplierOrderItemId": row.id,
        "supplierLineId": row.supplier_line_id or "",
        "reference": row.supplier_reference or "",
        "supplierReference": row.supplier_reference or "",
        "sku": row.sku or "",
        "designation": row.product_name or "",
        "productName": row.product_name or "",
        "brand": row.manufacturer or "",
        "manufacturer": row.manufacturer or "",
        "model": row.model or "",
        "category": row.category or "Autres",
        "quantityOrdered": qty,
        "quantityShipped": qty_shipped,
        "quantityDelivered": qty_delivered,
        "quantityRemaining": float(qty_remaining or 0),
        "unitPriceExclTax": row.unit_price_excl_tax,
        "discount": row.discount_amount,
        "totalExclTax": row.total_excl_tax,
        "vatRate": row.vat_rate,
        "totalInclTax": row.total_incl_tax,
        "status": row.product_status or "",
        "parcelNumber": row.parcel_number or "",
        "trackingNumber": row.tracking_number or "",
        "shippedAt": _to_iso(row.shipped_at),
        "serialNumber": row.serial_number or "",
        "productUrl": row.product_url or "",
        "imageUrl": row.image_url or "",
    }


def _line_identity(item: dict[str, Any]) -> str:
    return _normalize_text(
        "|".join(
            [
                str(item.get("reference") or item.get("supplierReference") or ""),
                str(item.get("sku") or ""),
                str(item.get("designation") or item.get("productName") or ""),
                str(item.get("model") or ""),
            ]
        )
    )


def _diff_item_snapshots(old_items: list[dict[str, Any]], new_items: list[dict[str, Any]]) -> dict[str, Any]:
    old_map = {_line_identity(item): item for item in old_items if _line_identity(item)}
    new_map = {_line_identity(item): item for item in new_items if _line_identity(item)}

    added = [new_map[key] for key in new_map.keys() - old_map.keys()]
    removed = [old_map[key] for key in old_map.keys() - new_map.keys()]

    quantity_changes = []
    status_changes = []
    for key in old_map.keys() & new_map.keys():
        before = old_map[key]
        after = new_map[key]
        if float(before.get("quantityOrdered") or 0) != float(after.get("quantityOrdered") or 0):
            quantity_changes.append(
                {
                    "line": key,
                    "old": before.get("quantityOrdered"),
                    "new": after.get("quantityOrdered"),
                }
            )
        if _normalize_text(before.get("status")) != _normalize_text(after.get("status")):
            status_changes.append(
                {
                    "line": key,
                    "old": before.get("status"),
                    "new": after.get("status"),
                }
            )

    return {
        "added": added,
        "removed": removed,
        "quantityChanges": quantity_changes,
        "statusChanges": status_changes,
    }


def _compute_detail_summary(items: list[dict[str, Any]]) -> dict[str, Any]:
    total_articles = sum(float(item.get("quantityOrdered") or 0) for item in items)
    total_references = len(items)
    total_parcels = len({str(item.get("parcelNumber") or "").strip() for item in items if str(item.get("parcelNumber") or "").strip()})
    delivered_count = sum(1 for item in items if float(item.get("quantityDelivered") or 0) >= float(item.get("quantityOrdered") or 0) > 0)
    missing_count = sum(1 for item in items if float(item.get("quantityDelivered") or 0) <= 0 and float(item.get("quantityOrdered") or 0) > 0)
    backorder_count = sum(1 for item in items if 0 < float(item.get("quantityDelivered") or 0) < float(item.get("quantityOrdered") or 0))

    panels_qty = 0.0
    panels_power_w = 0.0
    battery_capacity_kwh = 0.0
    inverter_count = 0
    for item in items:
        category = str(item.get("category") or "")
        qty = float(item.get("quantityOrdered") or 0)
        designation = str(item.get("designation") or item.get("productName") or "")
        if category == "Panneaux photovoltaiques":
            panels_qty += qty
            match_power = re.search(r"(\d+(?:[\.,]\d+)?)\s*w", designation, flags=re.IGNORECASE)
            if match_power:
                panels_power_w += qty * float(match_power.group(1).replace(",", "."))
        if category == "Batterie":
            match_kwh = re.search(r"(\d+(?:[\.,]\d+)?)\s*kwh", designation, flags=re.IGNORECASE)
            if match_kwh:
                battery_capacity_kwh += qty * float(match_kwh.group(1).replace(",", "."))
        if category == "Onduleur":
            inverter_count += int(qty)

    return {
        "totalArticles": total_articles,
        "totalReferences": total_references,
        "panelsCount": panels_qty,
        "panelsPowerTotalW": round(panels_power_w, 2),
        "batteryCapacityTotalKwh": round(battery_capacity_kwh, 2),
        "invertersCount": inverter_count,
        "parcelCount": total_parcels,
        "deliveredItems": delivered_count,
        "missingItems": missing_count,
        "backorderItems": backorder_count,
    }


def _group_items_by_category(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    grouped: dict[str, list[dict[str, Any]]] = {}
    for item in items:
        category = str(item.get("category") or "Autres")
        grouped.setdefault(category, []).append(item)
    return [{"category": category, "items": rows} for category, rows in grouped.items()]


def _compute_quote_comparison_v1(items: list[dict[str, Any]], has_crm_link: bool) -> dict[str, Any]:
    ordered_map = {_line_identity(item): float(item.get("quantityOrdered") or 0) for item in items}
    shipped_map = {_line_identity(item): float(item.get("quantityShipped") or 0) for item in items}
    delivered_map = {_line_identity(item): float(item.get("quantityDelivered") or 0) for item in items}

    if not has_crm_link:
        return {
            "planned": {},
            "ordered": ordered_map,
            "shipped": shipped_map,
            "delivered": delivered_map,
            "gaps": [{"type": "reference-inconnue", "line": key, "message": "Commande non associee a un client CRM"} for key in ordered_map.keys()],
        }

    gaps = []
    for key, qty in ordered_map.items():
        shipped = shipped_map.get(key, 0)
        delivered = delivered_map.get(key, 0)
        if shipped < qty:
            gaps.append({"type": "quantite-insuffisante", "line": key, "ordered": qty, "shipped": shipped})
        if delivered < qty:
            gaps.append({"type": "manquant", "line": key, "ordered": qty, "delivered": delivered})

    return {
        "planned": ordered_map,
        "ordered": ordered_map,
        "shipped": shipped_map,
        "delivered": delivered_map,
        "gaps": gaps,
    }


def _build_order_detail_payload(db: Session, order: SupplierOrder) -> dict[str, Any]:
    client_label = ""
    if order.client_id:
        client = db.execute(select(Client).where(Client.id == order.client_id).limit(1)).scalar_one_or_none()
        if client:
            client_label = " ".join(part for part in [client.prenom or "", client.nom or ""] if part).strip() or str(client.nom or "")

    items_rows = db.execute(select(SupplierOrderItem).where(SupplierOrderItem.supplier_order_id == order.id)).scalars().all()
    items = [_serialize_supplier_item_row(row) for row in items_rows]

    shipment = _safe_json_dict(order.shipment_json) if isinstance(order.shipment_json, str) else {}
    docs = db.execute(select(SupplierOrderDocument).where(SupplierOrderDocument.supplier_order_id == order.id)).scalars().all()
    last_history = db.execute(
        select(SupplierOrderDetailHistory)
        .where(SupplierOrderDetailHistory.supplier_order_id == order.id)
        .order_by(SupplierOrderDetailHistory.refreshed_at.desc())
        .limit(1)
    ).scalar_one_or_none()

    detail = {
        "order": {
            "supplierOrderId": order.id,
            "supplierOrderReference": order.supplier_order_reference,
            "supplierName": "Wattuneed",
            "wattuneedClient": _safe_json_dict(order.delivery_address_json).get("fullName") or "",
            "crmClient": client_label,
            "orderDate": _to_iso(order.order_date),
            "amountHt": order.subtotal_excl_tax,
            "vatAmount": order.tax_amount,
            "amountTtc": order.total_incl_tax,
            "paymentState": order.status or "",
            "preparationState": order.status or "",
            "shippingState": order.status or "",
            "deliveryState": order.status or "",
            "carrierTracking": _normalize_text(str(shipment.get("trackingNumber") or "")),
            "lastSyncedAt": _to_iso(order.last_synced_at),
            "reconciliationState": order.match_status,
        },
        "summary": _compute_detail_summary(items),
        "items": items,
        "groupedByCategory": _group_items_by_category(items),
        "documents": [
            {
                "type": row.type or "",
                "reference": row.reference or "",
                "filename": row.filename or "",
                "location": row.local_path_or_storage_id or "",
            }
            for row in docs
        ],
        "comparisonWithQuote": _compute_quote_comparison_v1(items, bool(order.client_id)),
        "history": {
            "lastRefreshedAt": _to_iso(last_history.refreshed_at) if last_history else None,
            "lastRetrievedAt": _to_iso(last_history.retrieved_at) if last_history else None,
            "lastActor": last_history.actor_user if last_history else None,
        },
        "availableActions": [
            "Voir sur Wattuneed",
            "Actualiser le detail",
            "Associer a un client",
            "Comparer au devis",
            "Generer le dossier materiel",
            "Exporter en Excel",
            "Imprimer la liste",
            "Signaler un article manquant",
        ],
    }
    return detail


def _upsert_order_detail_from_payload(db: Session, order: SupplierOrder, payload_order: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    previous_rows = db.execute(select(SupplierOrderItem).where(SupplierOrderItem.supplier_order_id == order.id)).scalars().all()
    old_items = [_serialize_supplier_item_row(row) for row in previous_rows]

    totals = payload_order.get("totals") or {}
    order.status = str(payload_order.get("status") or order.status or "")
    order.subtotal_excl_tax = totals.get("subtotalExclTax")
    order.tax_amount = totals.get("taxAmount")
    order.total_incl_tax = totals.get("totalInclTax")
    order.delivery_address_json = json.dumps(payload_order.get("recipient") or {}, ensure_ascii=True)
    order.shipment_json = json.dumps(payload_order.get("shipment") or {}, ensure_ascii=True)
    order.raw_fingerprint = str(payload_order.get("rawFingerprint") or order.raw_fingerprint)
    order.last_synced_at = _utc_now()

    db.execute(delete(SupplierOrderItem).where(SupplierOrderItem.supplier_order_id == order.id))
    for item in payload_order.get("items") or []:
        qty = float(item.get("quantity") or 0)
        qty_shipped = item.get("quantityShipped")
        qty_delivered = item.get("quantityDelivered")
        qty_remaining = item.get("quantityRemaining")
        if qty_remaining in (None, "") and isinstance(qty_delivered, (int, float)):
            qty_remaining = max(0.0, qty - float(qty_delivered))
        db.add(
            SupplierOrderItem(
                supplier_order_id=order.id,
                supplier_line_id=str(item.get("supplierLineId") or ""),
                product_name=str(item.get("productName") or ""),
                manufacturer=str(item.get("manufacturer") or ""),
                sku=str(item.get("sku") or ""),
                supplier_reference=str(item.get("supplierReference") or ""),
                manufacturer_reference=str(item.get("manufacturerReference") or ""),
                model=str(item.get("model") or ""),
                quantity=qty,
                quantity_shipped=float(qty_shipped) if isinstance(qty_shipped, (int, float)) else None,
                quantity_delivered=float(qty_delivered) if isinstance(qty_delivered, (int, float)) else None,
                quantity_remaining=float(qty_remaining) if isinstance(qty_remaining, (int, float)) else None,
                unit_price_excl_tax=item.get("unitPriceExclTax"),
                discount_amount=item.get("discountAmount"),
                total_excl_tax=item.get("totalExclTax"),
                vat_rate=item.get("vatRate"),
                total_incl_tax=item.get("totalInclTax"),
                category=_categorize_material_v2(item),
                product_status=str(item.get("productStatus") or ""),
                parcel_number=str(item.get("parcelNumber") or ""),
                tracking_number=str(item.get("trackingNumber") or ""),
                shipped_at=_to_datetime(str(item.get("shippedAt") or "")),
                serial_number=str(item.get("serialNumber") or ""),
                product_url=str(item.get("productUrl") or ""),
                image_url=str(item.get("imageUrl") or ""),
                raw_line_payload_json=json.dumps(item.get("rawLinePayload") or {}, ensure_ascii=True),
            )
        )

    db.flush()
    new_rows = db.execute(select(SupplierOrderItem).where(SupplierOrderItem.supplier_order_id == order.id)).scalars().all()
    new_items = [_serialize_supplier_item_row(row) for row in new_rows]
    return old_items, new_items


def get_wattuneed_order_detail_v1(db: Session, user_id: str, supplier_order_reference: str) -> dict[str, Any]:
    _ = user_id
    reference = _normalize_text(supplier_order_reference)
    if not reference:
        raise ValueError("Reference commande obligatoire.")
    order = db.execute(
        select(SupplierOrder)
        .where(SupplierOrder.supplier == "wattuneed")
        .where(SupplierOrder.supplier_order_reference == reference)
        .limit(1)
    ).scalar_one_or_none()
    if order is None:
        raise LookupError("Commande fournisseur introuvable.")
    return _build_order_detail_payload(db, order)


def refresh_wattuneed_order_detail_v1(db: Session, user_id: str, supplier_order_reference: str, actor_user: str) -> dict[str, Any]:
    reference = _normalize_text(supplier_order_reference)
    if not reference:
        raise ValueError("Reference commande obligatoire.")

    session = _get_or_create_session(db, user_id)
    session_expires_at = _as_utc_aware(session.session_expires_at)
    if not session.connected or (session_expires_at and session_expires_at <= _utc_now()):
        raise RuntimeError("Connexion Wattuneed expiree. Authentification requise.")

    fetched = _fetch_latest_wattuneed_orders_v1(db, session=session, limit=200)
    source = next((item for item in fetched if _normalize_text(item.get("supplierOrderReference")) == reference), None)
    if source is None:
        raise LookupError("Commande absente de la fenetre de synchronisation Wattuneed. Augmentez la profondeur de lecture.")

    order = db.execute(
        select(SupplierOrder)
        .where(SupplierOrder.supplier == "wattuneed")
        .where(SupplierOrder.supplier_order_reference == reference)
        .limit(1)
    ).scalar_one_or_none()
    if order is None:
        order = SupplierOrder(
            supplier="wattuneed",
            supplier_order_id=str(source.get("supplierOrderId") or reference),
            supplier_order_reference=reference,
            order_date=_to_datetime(str(source.get("orderDate") or "")),
            status=str(source.get("status") or ""),
            subtotal_excl_tax=(source.get("totals") or {}).get("subtotalExclTax"),
            tax_amount=(source.get("totals") or {}).get("taxAmount"),
            total_incl_tax=(source.get("totals") or {}).get("totalInclTax"),
            currency=str(source.get("currency") or "EUR"),
            raw_fingerprint=str(source.get("rawFingerprint") or ""),
            imported_at=_utc_now(),
            last_synced_at=_utc_now(),
        )
        db.add(order)
        db.flush()

    old_items, new_items = _upsert_order_detail_from_payload(db, order, source)
    changes = _diff_item_snapshots(old_items, new_items)
    db.add(
        SupplierOrderDetailHistory(
            supplier_order_id=order.id,
            supplier_order_reference=order.supplier_order_reference,
            action_origin="refresh-detail",
            actor_user=str(actor_user or user_id or "system"),
            retrieved_at=_utc_now(),
            refreshed_at=_utc_now(),
            old_items_json=json.dumps(old_items, ensure_ascii=True),
            new_items_json=json.dumps(new_items, ensure_ascii=True),
            quantity_changes_json=json.dumps(changes.get("quantityChanges") or [], ensure_ascii=True),
            status_changes_json=json.dumps(changes.get("statusChanges") or [], ensure_ascii=True),
            added_items_json=json.dumps(changes.get("added") or [], ensure_ascii=True),
            removed_items_json=json.dumps(changes.get("removed") or [], ensure_ascii=True),
        )
    )
    db.commit()
    return _build_order_detail_payload(db, order)


def import_wattuneed_manual_detail_v1(
    db: Session,
    user_id: str,
    supplier_order_reference: str,
    source_type: str,
    items: list[dict[str, Any]],
    order_date: str | None,
    totals: dict[str, Any] | None,
    actor_user: str,
) -> dict[str, Any]:
    reference = _normalize_text(supplier_order_reference)
    if not reference:
        raise ValueError("Reference commande obligatoire.")
    normalized_items = []
    for idx, item in enumerate(items or []):
        line = dict(item)
        line.setdefault("supplierLineId", str(idx + 1))
        line["category"] = _categorize_material_v2(line)
        normalized_items.append(line)

    order = db.execute(
        select(SupplierOrder)
        .where(SupplierOrder.supplier == "wattuneed")
        .where(SupplierOrder.supplier_order_reference == reference)
        .limit(1)
    ).scalar_one_or_none()
    if order is None:
        order = SupplierOrder(
            supplier="wattuneed",
            supplier_order_id=reference,
            supplier_order_reference=reference,
            order_date=_to_datetime(str(order_date or "")),
            status=f"manual-{_normalize_text(source_type).lower()}",
            subtotal_excl_tax=(totals or {}).get("subtotalExclTax"),
            tax_amount=(totals or {}).get("taxAmount"),
            total_incl_tax=(totals or {}).get("totalInclTax"),
            currency="EUR",
            raw_fingerprint=hashlib.sha256(reference.encode("utf-8")).hexdigest(),
            imported_at=_utc_now(),
            last_synced_at=_utc_now(),
        )
        db.add(order)
        db.flush()

    source_payload = {
        "supplierOrderReference": reference,
        "status": f"manual-{_normalize_text(source_type).lower()}",
        "totals": totals or {},
        "recipient": {},
        "shipment": {},
        "rawFingerprint": hashlib.sha256(f"{reference}:{source_type}:{len(normalized_items)}".encode("utf-8")).hexdigest(),
        "items": normalized_items,
    }
    old_items, new_items = _upsert_order_detail_from_payload(db, order, source_payload)
    changes = _diff_item_snapshots(old_items, new_items)

    db.add(
        SupplierOrderDetailHistory(
            supplier_order_id=order.id,
            supplier_order_reference=order.supplier_order_reference,
            action_origin=f"manual-import-{_normalize_text(source_type).lower()}",
            actor_user=str(actor_user or user_id or "system"),
            retrieved_at=_utc_now(),
            refreshed_at=_utc_now(),
            old_items_json=json.dumps(old_items, ensure_ascii=True),
            new_items_json=json.dumps(new_items, ensure_ascii=True),
            quantity_changes_json=json.dumps(changes.get("quantityChanges") or [], ensure_ascii=True),
            status_changes_json=json.dumps(changes.get("statusChanges") or [], ensure_ascii=True),
            added_items_json=json.dumps(changes.get("added") or [], ensure_ascii=True),
            removed_items_json=json.dumps(changes.get("removed") or [], ensure_ascii=True),
        )
    )
    db.commit()
    return _build_order_detail_payload(db, order)


def get_wattuneed_orders_v1(db: Session, user_id: str) -> dict[str, Any]:
    latest_run = (
        db.execute(
            select(WattuneedSyncRun)
            .where(WattuneedSyncRun.user_id == user_id)
            .where(WattuneedSyncRun.preview_payload_json.is_not(None))
            .order_by(WattuneedSyncRun.started_at.desc())
            .limit(1)
        )
        .scalars()
        .first()
    )

    if latest_run and latest_run.preview_payload_json:
        try:
            preview_payload = json.loads(latest_run.preview_payload_json)
            preview_orders = preview_payload.get("orders") if isinstance(preview_payload, dict) else []
            if isinstance(preview_orders, list):
                orders_from_preview: list[dict[str, Any]] = []
                for order in preview_orders:
                    if not isinstance(order, dict):
                        continue
                    source_order = order.get("order") if isinstance(order.get("order"), dict) else order
                    recipient = source_order.get("recipient") or {}
                    items = source_order.get("items") or []
                    client_label = str(recipient.get("fullName") or recipient.get("company") or "-")
                    material_details = [
                        (
                            f"{int(float(item.get('quantity') or 0)) if float(item.get('quantity') or 0).is_integer() else float(item.get('quantity') or 0)}x "
                            f"{str(item.get('productName') or item.get('supplierReference') or '-') }"
                        ).strip()
                        for item in items
                        if isinstance(item, dict)
                    ]
                    material_summary = " | ".join(material_details[:5])
                    orders_from_preview.append(
                        {
                            "supplierOrderReference": str(source_order.get("supplierOrderReference") or order.get("supplierOrderReference") or ""),
                            "orderDate": _to_iso(_to_datetime(str(source_order.get("orderDate") or order.get("orderDate") or ""))),
                            "clientLabel": client_label,
                            "materialSummary": material_summary,
                            "materialDetails": material_details,
                            "totalInclTax": (source_order.get("totals") or {}).get("totalInclTax"),
                            "status": str(source_order.get("status") or order.get("status") or "history"),
                            "matchStatus": str(order.get("matchStatus") or source_order.get("matchStatus") or "UNMATCHED"),
                        }
                    )
                return {"rows": orders_from_preview}
        except Exception:
            pass

    orders = db.execute(
        select(SupplierOrder)
        .where(SupplierOrder.supplier == "wattuneed")
        .where(SupplierOrder.status != "imported-from-mail")
        .order_by(SupplierOrder.last_synced_at.desc())
        .limit(200)
    ).scalars().all()

    rows: list[dict[str, Any]] = []
    for order in orders:
        client_label = "-"
        if order.client_id:
            client = db.execute(select(Client).where(Client.id == order.client_id).limit(1)).scalar_one_or_none()
            if client:
                client_label = " ".join(part for part in [client.prenom or "", client.nom or ""] if part).strip() or client.nom

        items = db.execute(
            select(SupplierOrderItem).where(SupplierOrderItem.supplier_order_id == order.id)
        ).scalars().all()
        material_details = [
            (
                f"{int(item.quantity) if float(item.quantity).is_integer() else float(item.quantity)}x "
                f"{str(item.product_name or item.supplier_reference or '-') }"
            ).strip()
            for item in items
        ]
        material_summary = " | ".join(material_details[:5])

        rows.append(
            {
                "supplierOrderReference": order.supplier_order_reference,
                "orderDate": _to_iso(order.order_date),
                "clientLabel": client_label,
                "materialSummary": material_summary,
                "materialDetails": material_details,
                "totalInclTax": order.total_incl_tax,
                "status": order.status or "",
                "matchStatus": order.match_status,
            }
        )

    return {"rows": rows}


def get_wattuneed_match_details_v1(db: Session, user_id: str, supplier_order_reference: str) -> dict[str, Any]:
    reference = str(supplier_order_reference or "").strip()
    if not reference:
        raise ValueError("Reference commande obligatoire.")

    latest_run = _find_latest_preview_run(db, user_id)
    if latest_run is None or not latest_run.preview_payload_json:
        raise LookupError("Aucun apercu Wattuneed disponible pour expliquer le rapprochement.")

    payload = json.loads(latest_run.preview_payload_json)
    rows = payload.get("orders") if isinstance(payload, dict) else []
    if not isinstance(rows, list):
        raise RuntimeError("Apercu Wattuneed invalide.")

    target = None
    for row in rows:
        if not isinstance(row, dict):
            continue
        source_order = row.get("order") if isinstance(row.get("order"), dict) else {}
        if str(source_order.get("supplierOrderReference") or "") == reference:
            target = row
            break

    if target is None:
        raise LookupError("Commande introuvable dans le dernier apercu.")

    gaps = db.execute(
        select(WattuneedMaterialGap)
        .where(WattuneedMaterialGap.supplier_order_reference == reference)
        .order_by(WattuneedMaterialGap.created_at.desc())
        .limit(1)
    ).scalar_one_or_none()

    score = int(target.get("score") or 0)
    decision = MatchEngine.decision_from_score(score)
    candidates = target.get("candidates") if isinstance(target.get("candidates"), list) else []
    best = candidates[0] if candidates else None

    return {
        "supplierOrderReference": reference,
        "score": score,
        "scoreBand": target.get("scoreBand") or decision.get("scoreBand"),
        "matchState": target.get("matchState") or decision.get("matchState"),
        "whyNotAssociated": "; ".join(target.get("reasons") or ["Score insuffisant ou validation manuelle requise."]),
        "bestCandidate": best,
        "similarClients": candidates,
        "differences": target.get("differences") or [],
        "materialGap": json.loads(gaps.gaps_json or "[]") if gaps else [],
        "rules": {
            "allowAutoAttach": bool(decision.get("allowAutoAttach")),
            "requiresProposal": bool(decision.get("requiresProposal")),
            "suggestCreateClient": bool(decision.get("suggestCreateClient")),
        },
    }


def get_wattuneed_reconciliation_center_v1(db: Session, user_id: str) -> dict[str, Any]:
    latest_run = _find_latest_preview_run(db, user_id)
    if latest_run is None or not latest_run.preview_payload_json:
        return {
            "rows": [],
            "dashboard": {
                "recognized": 0,
                "toReview": 0,
                "unrecognized": 0,
                "recognitionRate": 0.0,
                "target95": False,
            },
        }

    payload = json.loads(latest_run.preview_payload_json)
    orders = payload.get("orders") if isinstance(payload, dict) else []
    if not isinstance(orders, list):
        orders = []

    rows: list[dict[str, Any]] = []
    recognized = 0
    to_review = 0
    unrecognized = 0

    for item in orders:
        if not isinstance(item, dict):
            continue
        source_order = item.get("order") if isinstance(item.get("order"), dict) else None
        if not source_order:
            continue

        state = str(item.get("matchState") or MatchEngine.decision_from_score(int(item.get("score") or 0)).get("matchState") or "UNMATCHED")
        if state == "MATCHED":
            recognized += 1
        elif state in {"PROBABLE", "A_VERIFIER"}:
            to_review += 1
        else:
            unrecognized += 1

        # Centre page shows unresolved states only.
        if state not in {"UNMATCHED", "A_VERIFIER", "PROBABLE"}:
            continue

        row = _to_preview_row_v1(
            source_order,
            str(item.get("proposedClientLabel") or "Aucun"),
            item.get("proposedClientId"),
            int(item.get("score") or 0),
            str(item.get("recommendation") or "create"),
            match_state=state,
            score_band=str(item.get("scoreBand") or MatchEngine.decision_from_score(int(item.get("score") or 0)).get("scoreBand") or "<70%"),
            differences=item.get("differences") if isinstance(item.get("differences"), list) else [],
            candidates=item.get("candidates") if isinstance(item.get("candidates"), list) else [],
            reasons=item.get("reasons") if isinstance(item.get("reasons"), list) else [],
        )

        if row.get("proposedClientId"):
            client = db.execute(select(Client).where(Client.id == row.get("proposedClientId")).limit(1)).scalar_one_or_none()
            if client:
                row["proposedClientLabel"] = " ".join(part for part in [client.prenom or "", client.nom or ""] if part).strip() or client.nom
        rows.append(row)

    total = len(orders)
    recognition_rate = round((recognized / total * 100) if total else 0.0, 2)

    return {
        "rows": rows,
        "dashboard": {
            "recognized": recognized,
            "toReview": to_review,
            "unrecognized": unrecognized,
            "recognitionRate": recognition_rate,
            "target95": bool((recognized / total) >= 0.95) if total else False,
        },
    }


def get_wattuneed_reconciliation_journal_v1(db: Session, user_id: str, limit: int = 100) -> dict[str, Any]:
    rows = db.execute(
        select(WattuneedMatchDecisionLog)
        .order_by(WattuneedMatchDecisionLog.created_at.desc())
        .limit(max(1, min(500, int(limit or 100))))
    ).scalars().all()

    payload = []
    for row in rows:
        payload.append(
            {
                "date": _to_iso(row.created_at),
                "utilisateur": row.actor_user,
                "reference": row.supplier_order_reference,
                "ancienneAssociation": row.old_client_id,
                "nouvelleAssociation": row.new_client_id,
                "raison": row.reason_text or "; ".join(json.loads(row.reasons_json or "[]")[:2]) if row.reasons_json else "",
                "action": row.action,
                "score": row.score,
                "etat": row.match_state,
            }
        )

    return {
        "rows": payload,
        "count": len(payload),
    }


def disconnect_wattuneed_v1(db: Session, user_id: str) -> dict[str, Any]:
    session = _get_or_create_session(db, user_id)
    session.connected = False
    session.account_label = ""
    session.encrypted_storage_state = None
    session.session_expires_at = None
    session.date_modification = _utc_now()
    db.commit()
    return get_wattuneed_status_v1(db, user_id)
