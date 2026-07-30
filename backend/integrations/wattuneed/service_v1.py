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
    Projet,
    SupplierMatchStatus,
    SupplierOrder,
    SupplierOrderDocument,
    SupplierOrderItem,
    SupplierRunStatus,
    WattuneedSession,
    WattuneedSyncRun,
)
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
    unit_candidates = list(detail_selectors.get("unitPrice") or ["td:nth-child(4)"])
    total_candidates = list(detail_selectors.get("lineTotal") or ["td:nth-child(5)"])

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
        unit_raw = _first_text_in_row(row, unit_candidates)
        total_raw = _first_text_in_row(row, total_candidates)

        # Ignore header-like rows and empty lines.
        if not (reference or name):
            continue
        if name.lower() in {"produit", "product", "description"}:
            continue

        quantity = _parse_quantity_text(quantity_raw)
        unit_price = _parse_amount_text(unit_raw)
        line_total = _parse_amount_text(total_raw)

        product_url = ""
        try:
            href = _normalize_text(row.locator("a[href]").first.get_attribute("href"))
            if href:
                product_url = urljoin(site_root, href)
        except Exception:
            product_url = ""

        parsed_items.append(
            {
                "supplierLineId": str(row_idx + 1),
                "productName": name or reference,
                "manufacturer": "",
                "supplierReference": reference,
                "manufacturerReference": "",
                "quantity": quantity if quantity > 0 else 1.0,
                "unitPriceExclTax": unit_price,
                "totalExclTax": line_total,
                "category": "",
                "productUrl": product_url,
            }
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

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        context = browser.new_context(storage_state=state)
        page = context.new_page()
        last_url = ""
        last_title = ""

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
            browser.close()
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

                        detail_page.close()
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
                    if detail_url and isinstance(parsed_items, list) and parsed_items
                    else [
                        {
                            "supplierLineId": "",
                            "productName": f"Commande {reference}",
                            "manufacturer": "",
                            "supplierReference": reference,
                            "manufacturerReference": "",
                            "quantity": 1,
                            "unitPriceExclTax": None,
                            "totalExclTax": None,
                            "category": "",
                            "productUrl": "",
                        }
                    ],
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

        browser.close()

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


def _score_candidate(order: dict[str, Any], client: Client, project: Projet | None) -> int:
    score = 0
    recipient = order.get("recipient") or {}

    email_order = str(recipient.get("email") or "").strip().lower()
    email_client = str(client.email_principal or "").strip().lower()
    if email_order and email_client and email_order == email_client:
        score += 60

    phone_order = _normalize_phone(recipient.get("phone"))
    phone_client = _normalize_phone(client.telephone_principal)
    if phone_order and phone_client and phone_order == phone_client:
        score += 55

    full_order = _normalize_text(recipient.get("fullName")).lower()
    full_client = _normalize_text(" ".join(part for part in [client.prenom or "", client.nom or ""] if part)).lower()
    if full_order and full_client and full_order == full_client:
        score += 35

    city_order = _normalize_text(recipient.get("city")).lower()
    postal_order = _normalize_text(recipient.get("postalCode")).lower()
    addr_order = _normalize_address(recipient.get("addressLine1"))

    if project and project.adresse_site:
        city_client = _normalize_text(project.adresse_site.commune).lower()
        postal_client = _normalize_text(project.adresse_site.code_postal).lower()
        addr_client = _normalize_address(project.adresse_site.ligne_principale)

        if postal_order and postal_client and postal_order == postal_client:
            score += 15
        if city_order and city_client and city_order == city_client:
            score += 10
        if addr_order and addr_client and addr_order == addr_client:
            score += 40

    return score


def _best_match_v1(db: Session, order: dict[str, Any]) -> tuple[str | None, str | None, int, str]:
    clients = db.execute(select(Client)).scalars().all()
    best_score = -1
    best_client_id = None
    best_project_id = None

    for client in clients:
        project = db.execute(select(Projet).where(Projet.client_id == client.id).limit(1)).scalar_one_or_none()
        score = _score_candidate(order, client, project)
        if score > best_score:
            best_score = score
            best_client_id = client.id
            best_project_id = project.id if project else None

    if best_score >= 85:
        return best_client_id, best_project_id, best_score, "match-existing"
    if best_score >= 60:
        return best_client_id, best_project_id, best_score, "manual-review"

    recipient = order.get("recipient") or {}
    address = " ".join(
        [
            str(recipient.get("addressLine1") or ""),
            str(recipient.get("postalCode") or ""),
            str(recipient.get("city") or ""),
        ]
    ).strip()
    if _is_logistics_address(address):
        return None, None, max(0, best_score), "do-not-create"
    return None, None, max(0, best_score), "create"


def _to_preview_row_v1(order: dict[str, Any], proposed_client_label: str, proposed_client_id: str | None, score: int, rec: str) -> dict[str, Any]:
    recipient = order.get("recipient") or {}
    total = (order.get("totals") or {}).get("totalInclTax")
    material = " | ".join(
        [
            f"{int(float(item.get('quantity') or 0)) if float(item.get('quantity') or 0).is_integer() else float(item.get('quantity') or 0)}x "
            f"{str(item.get('productName') or item.get('supplierReference') or '')}".strip()
            for item in (order.get("items") or [])[:5]
        ]
    )
    match_status = "AUTO" if score >= 85 else "REVIEW" if score >= 60 else "UNMATCHED"
    return {
        "supplierOrderReference": str(order.get("supplierOrderReference") or ""),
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
        "customerCreationRecommendation": rec,
        "matchStatus": match_status,
        "materialSummary": material,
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

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=False)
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
            browser.close()
            raise RuntimeError("Authentification requise: ouvrez le compte Wattuneed puis l'historique des commandes avant de relancer.")

        state = context.storage_state()
        browser.close()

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

        proposed_client_id, proposed_project_id, score, recommendation = _best_match_v1(db, order)
        proposed_client_label = ""
        if proposed_client_id:
            client = db.execute(select(Client).where(Client.id == proposed_client_id).limit(1)).scalar_one_or_none()
            if client:
                proposed_client_label = " ".join(part for part in [client.prenom or "", client.nom or ""] if part).strip() or client.nom

        row = _to_preview_row_v1(order, proposed_client_label or "Aucun", proposed_client_id, score, recommendation)
        preview_rows.append(row)

        if score >= 85:
            auto_matched += 1
            certain.append(row)
        elif score >= 60:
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
        recommendation = str(row.get("recommendation") or "manual-review") if isinstance(row, dict) else "manual-review"

        client_id = None
        project_id = None

        chosen_client_id = str(decision.get("clientId") or "").strip()
        if chosen_client_id:
            client_id = chosen_client_id
            project = db.execute(select(Projet).where(Projet.client_id == client_id).limit(1)).scalar_one_or_none()
            project_id = project.id if project else None
            matched_clients += 1
        elif action in {"create", "confirm-create", "creer", "creer-une-fiche", "force-create"}:
            client, project = _create_client_from_order_recipient(db, order)
            client_id = client.id
            project_id = project.id if project else None
            created_clients += 1
        elif score >= 85 and proposed_client_id and action not in {"ignore", "ignorer"}:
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
                if score >= 85
                else SupplierMatchStatus.REVIEW
                if score >= 60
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
                    if score >= 85
                    else SupplierMatchStatus.REVIEW
                    if score >= 60
                    else SupplierMatchStatus.UNMATCHED
                ),
                imported_at=_utc_now(),
                last_synced_at=_utc_now(),
            )
            db.add(supplier_order)
            db.flush()
            imported_orders += 1

        for item in order.get("items") or []:
            db.add(
                SupplierOrderItem(
                    supplier_order_id=supplier_order.id,
                    supplier_line_id=str(item.get("supplierLineId") or ""),
                    product_name=str(item.get("productName") or ""),
                    manufacturer=str(item.get("manufacturer") or ""),
                    supplier_reference=str(item.get("supplierReference") or ""),
                    manufacturer_reference=str(item.get("manufacturerReference") or ""),
                    quantity=float(item.get("quantity") or 0),
                    unit_price_excl_tax=item.get("unitPriceExclTax"),
                    total_excl_tax=item.get("totalExclTax"),
                    category=str(item.get("category") or ""),
                    product_url=str(item.get("productUrl") or ""),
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


def disconnect_wattuneed_v1(db: Session, user_id: str) -> dict[str, Any]:
    session = _get_or_create_session(db, user_id)
    session.connected = False
    session.account_label = ""
    session.encrypted_storage_state = None
    session.session_expires_at = None
    session.date_modification = _utc_now()
    db.commit()
    return get_wattuneed_status_v1(db, user_id)
