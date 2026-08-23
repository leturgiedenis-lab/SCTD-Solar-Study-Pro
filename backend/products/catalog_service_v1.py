"""Local product catalog, local photo storage, and Wattuneed photo matching."""

from __future__ import annotations

import hashlib
import json
import re
import shutil
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any

import httpx
from fastapi import HTTPException, UploadFile

try:
    from PIL import Image, ImageOps
except Exception as error:  # pragma: no cover - runtime handled
    Image = None  # type: ignore[assignment]
    ImageOps = None  # type: ignore[assignment]
    _PIL_IMPORT_ERROR = error
else:
    _PIL_IMPORT_ERROR = None


PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent
PRODUCTS_ROOT = PROJECT_ROOT / "database" / "products"
CATALOG_PATH = PRODUCTS_ROOT / "catalog.json"
IMAGES_ROOT = PRODUCTS_ROOT / "images"
RESOURCES_ROOT = PRODUCTS_ROOT / "resources"
PROPOSALS_PATH = PRODUCTS_ROOT / "wattuneed_proposals.json"
BATTERY_FAMILY = "BATTERIE"
BATTERY_QUOTE_SECTION = "BATTERY"
BATTERY_SUBCATEGORIES = {
    "BATTERIES": "Batteries",
    "COFFRETS_BATTERIE": "Coffrets batterie",
    "PROTECTIONS_BATTERIE": "Protections batterie",
    "CABLAGE_BATTERIE": "Câblage batterie",
    "COMMUNICATION_BMS": "Communication / BMS",
    "ACCESSOIRES_BATTERIE": "Accessoires batterie",
    "POSE_MISE_EN_SERVICE_BATTERIE": "Pose / mise en service batterie",
}

_GENERIC_TOKENS = {
    "photo", "image", "produit", "produits", "materiel", "materiels", "equipement", "equipements",
    "kit", "ensemble", "complet", "standard", "pack", "systeme", "système", "type", "modele", "model",
    "version", "serie", "solar", "solaire", "photovoltaique", "photovoltaïque", "watt", "wattc", "wc",
    "kw", "kwc", "kva", "pv", "new", "neo", "bifacial", "double", "verre", "hybride", "lithium",
    "stockage", "structure", "coffret", "protection", "plus", "pro",
}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _slug(value: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", str(value or "").lower()).strip("-") or "product"


def _normalize_text(value: Any) -> str:
    text = str(value or "").lower().strip().replace("×", "x")
    text = re.sub(r"[’'`´]", "", text)
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def _compact(value: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "", _normalize_text(value))


def _tokens(value: Any) -> list[str]:
    tokens = []
    for token in _normalize_text(value).split():
        if len(token) < 2 or token in _GENERIC_TOKENS:
            continue
        tokens.append(token)
    return tokens


def _dedupe(values: list[str]) -> list[str]:
    seen = set()
    ordered: list[str] = []
    for value in values:
        if not value or value in seen:
            continue
        seen.add(value)
        ordered.append(value)
    return ordered


def _normalize_family_token(value: Any) -> str:
    return _normalize_text(value).replace(" ", "_").upper()


def is_battery_product_v1(product: dict[str, Any]) -> bool:
    family_token = _normalize_family_token(product.get("family") or product.get("productFamily"))
    quote_section = _normalize_family_token(product.get("quoteSection"))
    subcategory_token = _normalize_family_token(product.get("subcategory") or product.get("subCategory"))
    category_token = _normalize_family_token(product.get("category"))
    return (
        family_token in {BATTERY_FAMILY, "BATTERY"}
        or quote_section == BATTERY_QUOTE_SECTION
        or subcategory_token in BATTERY_SUBCATEGORIES
        or category_token == BATTERY_FAMILY
    )


def normalize_battery_product_v1(product: dict[str, Any]) -> dict[str, Any]:
    normalized = dict(product)
    if not is_battery_product_v1(normalized):
        return normalized

    subcategory_token = _normalize_family_token(normalized.get("subcategory") or normalized.get("subCategory"))
    subcategory = subcategory_token if subcategory_token in BATTERY_SUBCATEGORIES else "BATTERIES"
    normalized["family"] = BATTERY_FAMILY
    normalized["productFamily"] = "battery"
    normalized["category"] = BATTERY_FAMILY
    normalized["subcategory"] = subcategory
    normalized["subCategory"] = BATTERY_SUBCATEGORIES[subcategory]
    normalized["quoteSection"] = BATTERY_QUOTE_SECTION
    normalized["vatRate"] = 20
    normalized["independentOption"] = True
    return normalized


def normalize_catalog_product_v1(product: dict[str, Any]) -> dict[str, Any]:
    normalized = dict(product)
    if "subcategory" in normalized and "subCategory" not in normalized:
        normalized["subCategory"] = normalized.get("subcategory")
    return normalize_battery_product_v1(normalized)


def _product_dir(product_id: str) -> Path:
    return _storage_root_for_id(product_id) / _slug(product_id)


def _metadata_path(product_id: str) -> Path:
    return _product_dir(product_id) / "metadata.json"


def _catalog_entry_for_id(product_id: str) -> dict[str, Any] | None:
    normalized = _slug(product_id)
    catalog = load_catalog_v1()
    for product in catalog.get("products", []):
        if _slug(product.get("productId") or "") == normalized:
            return product
    return None


def _storage_root_for_id(product_id: str) -> Path:
    product = _catalog_entry_for_id(product_id)
    if product and bool(product.get("isResource")):
        return RESOURCES_ROOT
    return IMAGES_ROOT


def _ensure_catalog_file() -> None:
    PRODUCTS_ROOT.mkdir(parents=True, exist_ok=True)
    IMAGES_ROOT.mkdir(parents=True, exist_ok=True)
    RESOURCES_ROOT.mkdir(parents=True, exist_ok=True)
    if CATALOG_PATH.exists():
        return

    now = _now_iso()
    catalog = {
        "updatedAt": now,
        "products": [
            {
                "productId": "panel-jinko-tiger-neo-500w",
                "internalReference": "SCTD-PV-JINKO-500W",
                "supplierReference": "JKM495-525N-54HL4M-BDV-Z1-EU-1",
                "sku": "JKM495-525N-54HL4M-BDV-Z1-EU-1",
                "brand": "Jinko Solar",
                "model": "Tiger Neo 500 Wc",
                "category": "Panneaux",
                "designation": "Panneau photovoltaïque Jinko Solar Tiger Neo 500 Wc",
                "description": "Panneau photovoltaïque Jinko Solar Tiger Neo 500 Wc N-Type TOPCon bifacial double verre.",
                "power": "500 Wc",
                "capacity": "",
                "dimensions": "1961 × 1134 × 30 mm",
                "priceHt": 149.64,
                "vatRate": 5.5,
                "availability": "Disponible",
                "supplier": "Wattuneed",
                "mainPhoto": None,
                "secondaryPhotos": [],
                "datasheetPdf": "",
                "source": "catalogue interne SCTD",
                "updatedAt": now,
                "active": True,
                "photoMatchStatus": "Photo manquante",
            },
            {
                "productId": "inverter-deye-hybrid-6kva",
                "internalReference": "SCTD-INV-DEYE-6KVA",
                "supplierReference": "DEYE-SUN-6K-SG03LP1-EU",
                "sku": "DEYE-SUN-6K-SG03LP1-EU",
                "brand": "DEYE",
                "model": "SUN-6K-SG03LP1-EU",
                "category": "Onduleurs",
                "designation": "Onduleur hybride DEYE 6 kVA monophasé",
                "description": "Onduleur hybride DEYE 6 kVA monophasé, double MPPT, supervision Wi-Fi/Ethernet.",
                "power": "6 kVA",
                "capacity": "",
                "dimensions": "",
                "priceHt": 2123.0,
                "vatRate": 5.5,
                "availability": "Disponible",
                "supplier": "Wattuneed",
                "mainPhoto": None,
                "secondaryPhotos": [],
                "datasheetPdf": "",
                "source": "catalogue interne SCTD",
                "updatedAt": now,
                "active": True,
                "photoMatchStatus": "Photo manquante",
            },
            {
                "productId": "battery-delong-5-12kwh",
                "internalReference": "SCTD-BAT-DELONG-0512",
                "supplierReference": "BATTERIE_DELONG_5.12_KWH",
                "sku": "BATTERIE_DELONG_5.12_KWH",
                "brand": "Delong",
                "model": "5,12 kWh",
                "category": "Batteries",
                "designation": "Batterie lithium Delong 5,12 kWh",
                "description": "Batterie lithium basse tension 5,12 kWh.",
                "power": "",
                "capacity": "5,12 kWh",
                "dimensions": "",
                "priceHt": 2490.0,
                "vatRate": 5.5,
                "availability": "Sur commande",
                "supplier": "Wattuneed",
                "mainPhoto": None,
                "secondaryPhotos": [],
                "datasheetPdf": "",
                "source": "catalogue interne SCTD",
                "updatedAt": now,
                "active": True,
                "photoMatchStatus": "Photo manquante",
            },
            {
                "productId": "battery-delong-10-24kwh",
                "internalReference": "SCTD-BAT-DELONG-1024",
                "supplierReference": "BATTERIE_DELONG_10.24_KWH",
                "sku": "BATTERIE_DELONG_10.24_KWH",
                "brand": "Delong",
                "model": "10,24 kWh",
                "category": "Batteries",
                "designation": "Batterie lithium Delong 10,24 kWh",
                "description": "Batterie lithium 10,24 kWh.",
                "power": "",
                "capacity": "10,24 kWh",
                "dimensions": "",
                "priceHt": 4200.0,
                "vatRate": 5.5,
                "availability": "Sur commande",
                "supplier": "Wattuneed",
                "mainPhoto": None,
                "secondaryPhotos": [],
                "datasheetPdf": "",
                "source": "catalogue interne SCTD",
                "updatedAt": now,
                "active": True,
                "photoMatchStatus": "Photo manquante",
            },
            {
                "productId": "battery-delong-15-36kwh",
                "internalReference": "SCTD-BAT-DELONG-1536",
                "supplierReference": "BATTERIE_DELONG_15.36_KWH",
                "sku": "BATTERIE_DELONG_15.36_KWH",
                "brand": "Delong",
                "model": "15,36 kWh",
                "category": "Batteries",
                "designation": "Batterie lithium Delong 15,36 kWh",
                "description": "Batterie lithium 15,36 kWh.",
                "power": "",
                "capacity": "15,36 kWh",
                "dimensions": "",
                "priceHt": 6240.0,
                "vatRate": 5.5,
                "availability": "Sur commande",
                "supplier": "Wattuneed",
                "mainPhoto": None,
                "secondaryPhotos": [],
                "datasheetPdf": "",
                "source": "catalogue interne SCTD",
                "updatedAt": now,
                "active": True,
                "photoMatchStatus": "Photo manquante",
            },
            {
                "productId": "ac-protection-kit",
                "internalReference": "SCTD-AC-BOX-001",
                "supplierReference": "COFFRET_AC_COMPLET",
                "sku": "COFFRET_AC_COMPLET",
                "brand": "SCTD",
                "model": "Coffret AC complet",
                "category": "Coffrets",
                "designation": "Ensemble de protection AC complet",
                "description": "Coffret AC IP65 pré-câblé.",
                "power": "",
                "capacity": "",
                "dimensions": "",
                "priceHt": 896.0,
                "vatRate": 5.5,
                "availability": "Disponible",
                "supplier": "SCTD",
                "mainPhoto": None,
                "secondaryPhotos": [],
                "datasheetPdf": "",
                "source": "catalogue interne SCTD",
                "updatedAt": now,
                "active": True,
                "photoMatchStatus": "Photo manquante",
            },
            {
                "productId": "dc-protection-kit",
                "internalReference": "SCTD-DC-BOX-001",
                "supplierReference": "COFFRET_DC_COMPLET",
                "sku": "COFFRET_DC_COMPLET",
                "brand": "SCTD",
                "model": "Coffret DC complet",
                "category": "Coffrets",
                "designation": "Ensemble de protection DC complet",
                "description": "Coffret DC IP65.",
                "power": "",
                "capacity": "",
                "dimensions": "",
                "priceHt": 807.75,
                "vatRate": 5.5,
                "availability": "Disponible",
                "supplier": "SCTD",
                "mainPhoto": None,
                "secondaryPhotos": [],
                "datasheetPdf": "",
                "source": "catalogue interne SCTD",
                "updatedAt": now,
                "active": True,
                "photoMatchStatus": "Photo manquante",
            },
            {
                "productId": "fixation-roof-structure",
                "internalReference": "SCTD-FIX-STRUCT-001",
                "supplierReference": "STRUCTURE_FIXATION_TOITURE",
                "sku": "STRUCTURE_FIXATION_TOITURE",
                "brand": "SCTD",
                "model": "Structure toiture",
                "category": "Structures",
                "designation": "Structure de pose toiture",
                "description": "Structure aluminium, rails et crochets.",
                "power": "",
                "capacity": "",
                "dimensions": "",
                "priceHt": 92.23,
                "vatRate": 5.5,
                "availability": "Disponible",
                "supplier": "SCTD",
                "mainPhoto": None,
                "secondaryPhotos": [],
                "datasheetPdf": "",
                "source": "catalogue interne SCTD",
                "updatedAt": now,
                "active": True,
                "photoMatchStatus": "Photo manquante",
            },
            {
                "productId": "gateway-communication",
                "internalReference": "SCTD-GW-COM-001",
                "supplierReference": "PASSERELLE_COMMUNICATION",
                "sku": "PASSERELLE_COMMUNICATION",
                "brand": "SCTD",
                "model": "Passerelle de communication",
                "category": "Passerelles",
                "designation": "Passerelle de communication",
                "description": "Passerelle de supervision.",
                "power": "",
                "capacity": "",
                "dimensions": "",
                "priceHt": 275.0,
                "vatRate": 5.5,
                "availability": "Disponible",
                "supplier": "SCTD",
                "mainPhoto": None,
                "secondaryPhotos": [],
                "datasheetPdf": "",
                "source": "catalogue interne SCTD",
                "updatedAt": now,
                "active": True,
                "photoMatchStatus": "Photo manquante",
            },
        ],
    }
    CATALOG_PATH.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")


def load_catalog_v1() -> dict[str, Any]:
    _ensure_catalog_file()
    payload = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise HTTPException(status_code=500, detail="Format catalogue produit invalide")
    payload["products"] = [normalize_catalog_product_v1(product) for product in list(payload.get("products") or []) if isinstance(product, dict)]
    payload.setdefault("updatedAt", _now_iso())
    return payload


def save_catalog_v1(payload: dict[str, Any]) -> dict[str, Any]:
    normalized = {
        "updatedAt": _now_iso(),
        "products": [normalize_catalog_product_v1(product) for product in list(payload.get("products") or []) if isinstance(product, dict)],
    }
    CATALOG_PATH.write_text(json.dumps(normalized, ensure_ascii=False, indent=2), encoding="utf-8")
    return normalized


def _photo_url(product_id: str, filename: str | None) -> str:
    return f"/api/products/v1/{_slug(product_id)}/images/{filename}" if filename else ""


def _datasheet_url(product_id: str, filename: str | None) -> str:
    return f"/api/products/v1/{_slug(product_id)}/datasheet/{filename}" if filename else ""


def _datasheet_filename(product: dict[str, Any]) -> str | None:
    value = product.get("datasheetPdf")
    if isinstance(value, dict):
        name = str(value.get("fileName") or value.get("filename") or "").strip()
        return name or None
    if isinstance(value, str):
        name = value.strip()
        return name or None
    return None


def _hydrate_product(product: dict[str, Any]) -> dict[str, Any]:
    product_id = str(product.get("productId") or "").strip()
    photo = product.get("mainPhoto") or {}
    storage_root = _storage_root_for_id(product_id)
    storage_slug = _slug(product_id)
    enriched = dict(product)
    enriched["priceTtc"] = round(float(product.get("priceHt") or 0) * (1 + float(product.get("vatRate") or 0) / 100), 2)
    if isinstance(photo, dict):
        main_filename = photo.get("webpFileName") or photo.get("mainFile") or "main.webp"
        thumbnail_filename = photo.get("thumbnailFileName") or photo.get("thumbnailFile") or "thumbnail.webp"
    else:
        main_filename = None
        thumbnail_filename = None
    enriched["mainPhotoUrl"] = _photo_url(product_id, main_filename)
    enriched["thumbnailUrl"] = _photo_url(product_id, thumbnail_filename)
    enriched["secondaryPhotoUrls"] = [_photo_url(product_id, item.get("webpFileName")) for item in list(product.get("secondaryPhotos") or []) if isinstance(item, dict)]
    enriched.setdefault("photoMatchStatus", "Photo manquante")
    datasheet_filename = _datasheet_filename(product)
    source_type = str(product.get("sourceType") or "").strip()
    drive_public_url = str(product.get("publicUrl") or product.get("webViewLink") or "").strip()
    drive_sync_status = str(product.get("syncStatus") or "").strip()
    if source_type == "google_drive":
        enriched["datasheetFileName"] = str(product.get("driveFileName") or datasheet_filename or "").strip()
        enriched["datasheetUrl"] = drive_public_url if drive_sync_status == "synced" and drive_public_url else ""
        enriched["hasDatasheet"] = bool(enriched["datasheetUrl"])
    else:
        enriched["datasheetFileName"] = datasheet_filename or ""
        enriched["datasheetUrl"] = _datasheet_url(product_id, datasheet_filename)
        enriched["hasDatasheet"] = bool(datasheet_filename)
    for key in (
        "sourceType",
        "driveFileId",
        "driveFolderId",
        "driveFileName",
        "mimeType",
        "sizeBytes",
        "modifiedTime",
        "createdTime",
        "checksum",
        "webViewLink",
        "webContentLink",
        "syncStatus",
        "syncMessage",
        "lastSyncedAt",
    ):
        enriched[key] = product.get(key)
    enriched["storageRoot"] = str(storage_root / storage_slug)
    return enriched


def list_products_v1(include_inactive: bool = True) -> list[dict[str, Any]]:
    catalog = load_catalog_v1()
    return [_hydrate_product(product) for product in catalog.get("products", []) if include_inactive or product.get("active", True)]


def get_product_v1(product_id: str) -> dict[str, Any]:
    normalized = _slug(product_id)
    for product in list_products_v1(include_inactive=True):
        if _slug(product.get("productId") or "") == normalized:
            return product
    raise HTTPException(status_code=404, detail="Produit introuvable")


def create_product_v1(payload: dict[str, Any], *, actor: str = "system") -> dict[str, Any]:
    catalog = load_catalog_v1()
    now = _now_iso()
    product_id = str(payload.get("productId") or "").strip()
    if not product_id:
        seed = payload.get("designation") or payload.get("model") or payload.get("brand") or f"product-{int(datetime.now(timezone.utc).timestamp())}"
        product_id = _slug(seed)
    normalized = _slug(product_id)
    if any(_slug(row.get("productId") or "") == normalized for row in catalog.get("products", [])):
        raise HTTPException(status_code=409, detail="Un produit avec cet identifiant existe deja")

    is_resource = bool(payload.get("isResource"))
    is_product = not is_resource
    created = {
        "productId": product_id,
        "internalReference": str(payload.get("internalReference") or "").strip(),
        "supplierReference": str(payload.get("supplierReference") or "").strip(),
        "sku": str(payload.get("sku") or "").strip(),
        "productFamily": str(payload.get("productFamily") or "").strip(),
        "family": str(payload.get("family") or "").strip(),
        "quoteSection": str(payload.get("quoteSection") or "").strip(),
        "independentOption": bool(payload.get("independentOption")),
        "brand": str(payload.get("brand") or "").strip(),
        "model": str(payload.get("model") or "").strip(),
        "category": str(payload.get("category") or "").strip(),
        "subcategory": str(payload.get("subcategory") or payload.get("subCategory") or "").strip(),
        "subCategory": str(payload.get("subCategory") or "").strip(),
        "designation": str(payload.get("designation") or payload.get("productName") or payload.get("model") or product_id).strip(),
        "description": str(payload.get("description") or "").strip(),
        "resourceType": str(payload.get("resourceType") or "").strip(),
        "publicUrl": str(payload.get("publicUrl") or "").strip(),
        "productIds": list(payload.get("productIds") or []),
        "productFamilies": list(payload.get("productFamilies") or []),
        "brands": list(payload.get("brands") or []),
        "models": list(payload.get("models") or []),
        "includeByDefault": bool(payload.get("includeByDefault")),
        "displayOrder": int(payload.get("displayOrder") or 0),
        "power": str(payload.get("power") or "").strip(),
        "capacity": str(payload.get("capacity") or "").strip(),
        "capacityKwh": str(payload.get("capacityKwh") or "").strip(),
        "capacityAh": str(payload.get("capacityAh") or "").strip(),
        "nominalVoltage": str(payload.get("nominalVoltage") or "").strip(),
        "maxChargeCurrent": str(payload.get("maxChargeCurrent") or "").strip(),
        "maxDischargeCurrent": str(payload.get("maxDischargeCurrent") or "").strip(),
        "technology": str(payload.get("technology") or "").strip(),
        "communication": str(payload.get("communication") or "").strip(),
        "bms": str(payload.get("bms") or "").strip(),
        "depthOfDischarge": str(payload.get("depthOfDischarge") or "").strip(),
        "cycles": str(payload.get("cycles") or "").strip(),
        "warranty": str(payload.get("warranty") or "").strip(),
        "dimensions": str(payload.get("dimensions") or "").strip(),
        "weight": str(payload.get("weight") or "").strip(),
        "purchasePriceHt": float(payload.get("purchasePriceHt") or 0),
        "salePriceHt": float(payload.get("salePriceHt") or payload.get("priceHt") or 0),
        "compatibleInverters": list(payload.get("compatibleInverters") or []),
        "productDocuments": dict(payload.get("productDocuments") or {}),
        "priceHt": float(payload.get("priceHt") or 0),
        "vatRate": float(payload.get("vatRate") or 0),
        "availability": str(payload.get("availability") or "Disponible").strip(),
        "supplier": str(payload.get("supplier") or "").strip(),
        "mainPhoto": None,
        "secondaryPhotos": [],
        "datasheetPdf": "",
        "source": str(payload.get("source") or "catalogue manuel").strip(),
        "sourceType": str(payload.get("sourceType") or "").strip(),
        "driveFileId": str(payload.get("driveFileId") or "").strip(),
        "driveFolderId": str(payload.get("driveFolderId") or "").strip(),
        "driveFileName": str(payload.get("driveFileName") or "").strip(),
        "mimeType": str(payload.get("mimeType") or "").strip(),
        "sizeBytes": int(payload.get("sizeBytes") or 0),
        "modifiedTime": str(payload.get("modifiedTime") or "").strip(),
        "createdTime": str(payload.get("createdTime") or "").strip(),
        "checksum": str(payload.get("checksum") or "").strip(),
        "webViewLink": str(payload.get("webViewLink") or "").strip(),
        "webContentLink": str(payload.get("webContentLink") or "").strip(),
        "syncStatus": str(payload.get("syncStatus") or "").strip(),
        "syncMessage": str(payload.get("syncMessage") or "").strip(),
        "lastSyncedAt": str(payload.get("lastSyncedAt") or "").strip(),
        "updatedAt": now,
        "updatedBy": actor,
        "active": True,
        "photoMatchStatus": "Photo manquante",
        "isProduct": is_product,
        "isResource": is_resource,
    }
    catalog.setdefault("products", []).append(created)
    save_catalog_v1(catalog)
    return _hydrate_product(created)


def delete_product_v1(product_id: str, *, actor: str = "system") -> dict[str, Any]:
    del actor
    catalog = load_catalog_v1()
    normalized = _slug(product_id)
    products = list(catalog.get("products", []))
    target = next((row for row in products if _slug(row.get("productId") or "") == normalized), None)
    if target is None:
        raise HTTPException(status_code=404, detail="Produit introuvable")
    next_products = [row for row in products if _slug(row.get("productId") or "") != normalized]
    catalog["products"] = next_products
    save_catalog_v1(catalog)
    product_dir = _product_dir(product_id)
    if product_dir.exists():
        shutil.rmtree(product_dir, ignore_errors=True)
    return {"deleted": True, "productId": target.get("productId")}


def update_product_v1(product_id: str, patch: dict[str, Any], *, actor: str = "system") -> dict[str, Any]:
    catalog = load_catalog_v1()
    updated_products: list[dict[str, Any]] = []
    updated_product: dict[str, Any] | None = None
    target_id = _slug(product_id)

    for product in catalog.get("products", []):
        if _slug(product.get("productId") or "") != target_id:
            updated_products.append(product)
            continue
        next_product = dict(product)
        for key in (
            "internalReference",
            "supplierReference",
            "sku",
            "productFamily",
            "family",
            "quoteSection",
            "independentOption",
            "brand",
            "model",
            "category",
            "subcategory",
            "subCategory",
            "designation",
            "description",
            "resourceType",
            "publicUrl",
            "sourceType",
            "driveFileId",
            "driveFolderId",
            "driveFileName",
            "mimeType",
            "sizeBytes",
            "modifiedTime",
            "createdTime",
            "checksum",
            "webViewLink",
            "webContentLink",
            "syncStatus",
            "syncMessage",
            "lastSyncedAt",
            "productIds",
            "productFamilies",
            "brands",
            "models",
            "includeByDefault",
            "displayOrder",
            "power",
            "capacity",
            "capacityKwh",
            "capacityAh",
            "nominalVoltage",
            "maxChargeCurrent",
            "maxDischargeCurrent",
            "technology",
            "communication",
            "bms",
            "depthOfDischarge",
            "cycles",
            "warranty",
            "dimensions",
            "weight",
            "purchasePriceHt",
            "salePriceHt",
            "compatibleInverters",
            "productDocuments",
            "priceHt",
            "vatRate",
            "availability",
            "supplier",
            "datasheetPdf",
            "active",
        ):
            if key in patch:
                next_product[key] = patch[key]
        next_product["updatedAt"] = _now_iso()
        next_product["updatedBy"] = actor
        updated_products.append(next_product)
        updated_product = next_product

    if updated_product is None:
        raise HTTPException(status_code=404, detail="Produit introuvable")

    save_catalog_v1({"products": updated_products})
    return _hydrate_product(updated_product)


def _read_upload_bytes(upload: UploadFile) -> bytes:
    data = upload.file.read()
    if not data:
        raise HTTPException(status_code=400, detail="Fichier image vide")
    return data


def _read_upload_file_bytes(upload: UploadFile, *, empty_message: str) -> bytes:
    data = upload.file.read()
    if not data:
        raise HTTPException(status_code=400, detail=empty_message)
    return data


def _normalize_image_bytes(source_bytes: bytes) -> tuple[bytes, bytes, bytes, dict[str, Any]]:
    if Image is None or ImageOps is None:
        raise HTTPException(status_code=500, detail=f"Pillow indisponible: {_PIL_IMPORT_ERROR}")
    with Image.open(BytesIO(source_bytes)) as image:
        original_width, original_height = image.size
        image = ImageOps.exif_transpose(image)
        if image.mode in {"RGBA", "LA"} or (image.mode == "P" and "transparency" in image.info):
            base = Image.new("RGBA", image.size, (255, 255, 255, 255))
            base.alpha_composite(image.convert("RGBA"))
            image = base.convert("RGB")
        else:
            image = image.convert("RGB")
        if image.width < 800 or image.height < 800:
            raise HTTPException(status_code=400, detail="Résolution insuffisante: minimum 800 × 800 px recommandé")
        main = image.copy()
        main.thumbnail((1200, 1200), Image.Resampling.LANCZOS)
        main_buf = BytesIO()
        main.save(main_buf, format="WEBP", quality=88, method=6)
        thumbnail = image.copy()
        thumbnail.thumbnail((320, 320), Image.Resampling.LANCZOS)
        thumb_canvas = Image.new("RGB", (320, 320), (255, 255, 255))
        thumb_canvas.paste(thumbnail, ((320 - thumbnail.size[0]) // 2, (320 - thumbnail.size[1]) // 2))
        thumb_buf = BytesIO()
        thumb_canvas.save(thumb_buf, format="WEBP", quality=86, method=6)
        original_buf = BytesIO()
        original_buf.write(source_bytes)
    return original_buf.getvalue(), main_buf.getvalue(), thumb_buf.getvalue(), {"width": original_width, "height": original_height}


def _store_image_files(product: dict[str, Any], source_bytes: bytes, original_name: str, sha256: str) -> dict[str, Any]:
    original_bytes, main_bytes, thumbnail_bytes, image_size = _normalize_image_bytes(source_bytes)
    product_dir = _product_dir(str(product.get("productId") or "product"))
    product_dir.mkdir(parents=True, exist_ok=True)
    suffix = Path(original_name or "photo.jpg").suffix.lower().lstrip(".") or "jpg"
    original_file = product_dir / f"original.{suffix}"
    main_file = product_dir / "main.webp"
    thumbnail_file = product_dir / "thumbnail.webp"
    original_file.write_bytes(original_bytes)
    main_file.write_bytes(main_bytes)
    thumbnail_file.write_bytes(thumbnail_bytes)
    return {"originalFile": original_file.name, "mainFile": main_file.name, "thumbnailFile": thumbnail_file.name, "width": image_size["width"], "height": image_size["height"]}


def import_product_photo_v1(product_id: str, upload: UploadFile, *, source: str = "manual", source_url: str = "", license_label: str = "", actor: str = "system", slot: str = "main") -> dict[str, Any]:
    catalog = load_catalog_v1()
    product = next((entry for entry in catalog.get("products", []) if _slug(entry.get("productId") or "") == _slug(product_id)), None)
    if product is None:
        raise HTTPException(status_code=404, detail="Produit introuvable")
    raw_bytes = _read_upload_bytes(upload)
    sha256 = hashlib.sha256(raw_bytes).hexdigest()
    files = _store_image_files(product, raw_bytes, upload.filename or "photo.jpg", sha256)
    now = _now_iso()
    metadata = {
        "sourceFilename": upload.filename or files["originalFile"],
        "category": product.get("category") or "",
        "subCategory": product.get("subCategory") or "",
        "brand": product.get("brand") or "",
        "model": product.get("model") or "",
        "productName": product.get("designation") or product.get("model") or product.get("productId") or "",
        "sourceType": "user_upload",
        "sha256": sha256,
        "importedAt": now,
        "originalWidth": files["width"],
        "originalHeight": files["height"],
        "mainImagePath": files["mainFile"],
        "thumbnailPath": files["thumbnailFile"],
        "isProduct": bool(product.get("isProduct", not product.get("isResource"))),
        "isResource": bool(product.get("isResource")),
        "validated": True,
    }
    _metadata_path(product_id).write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
    product["mainPhoto"] = {
        "fileName": files["mainFile"],
        "thumbnailFileName": files["thumbnailFile"],
        "webpFileName": files["mainFile"],
        "source": source,
        "sourceUrl": source_url,
        "sha256": sha256,
        "importedAt": now,
        "importedBy": actor,
        "license": license_label,
        "matchingMethod": source,
        "status": "Photo validée",
        "width": files["width"],
        "height": files["height"],
        "slot": slot,
    }
    product["photoMatchStatus"] = "Photo validée"
    product["updatedAt"] = now
    product["updatedBy"] = actor
    save_catalog_v1(catalog)
    return _hydrate_product(product)


def remove_product_photo_v1(product_id: str, *, actor: str = "system") -> dict[str, Any]:
    catalog = load_catalog_v1()
    product = next((entry for entry in catalog.get("products", []) if _slug(entry.get("productId") or "") == _slug(product_id)), None)
    if product is None:
        raise HTTPException(status_code=404, detail="Produit introuvable")
    product_dir = _product_dir(product_id)
    if product_dir.exists():
        for child in list(product_dir.iterdir()):
            if child.is_dir():
                shutil.rmtree(child)
            else:
                child.unlink(missing_ok=True)
    product["mainPhoto"] = None
    product["secondaryPhotos"] = []
    product["photoMatchStatus"] = "Photo manquante"
    product["updatedAt"] = _now_iso()
    product["updatedBy"] = actor
    save_catalog_v1(catalog)
    return _hydrate_product(product)


def import_product_datasheet_v1(product_id: str, upload: UploadFile, *, actor: str = "system") -> dict[str, Any]:
    catalog = load_catalog_v1()
    product = next((entry for entry in catalog.get("products", []) if _slug(entry.get("productId") or "") == _slug(product_id)), None)
    if product is None:
        raise HTTPException(status_code=404, detail="Produit introuvable")
    raw_bytes = _read_upload_file_bytes(upload, empty_message="Fichier fiche technique vide")
    suffix = Path(upload.filename or "datasheet.pdf").suffix.lower().lstrip(".")
    if suffix != "pdf":
        raise HTTPException(status_code=400, detail="La fiche technique doit etre un fichier PDF")
    product_dir = _product_dir(product_id)
    product_dir.mkdir(parents=True, exist_ok=True)
    file_name = "datasheet.pdf"
    datasheet_file = product_dir / file_name
    datasheet_file.write_bytes(raw_bytes)
    product["datasheetPdf"] = file_name
    product["updatedAt"] = _now_iso()
    product["updatedBy"] = actor
    save_catalog_v1(catalog)
    return _hydrate_product(product)


def remove_product_datasheet_v1(product_id: str, *, actor: str = "system") -> dict[str, Any]:
    catalog = load_catalog_v1()
    product = next((entry for entry in catalog.get("products", []) if _slug(entry.get("productId") or "") == _slug(product_id)), None)
    if product is None:
        raise HTTPException(status_code=404, detail="Produit introuvable")
    file_name = _datasheet_filename(product)
    if file_name:
        file_path = _product_dir(product_id) / file_name
        file_path.unlink(missing_ok=True)
    product["datasheetPdf"] = ""
    product["updatedAt"] = _now_iso()
    product["updatedBy"] = actor
    save_catalog_v1(catalog)
    return _hydrate_product(product)


def resolve_product_datasheet_path_v1(product_id: str, filename: str) -> Path:
    product = get_product_v1(product_id)
    expected = _datasheet_filename(product)
    if not expected:
        raise HTTPException(status_code=404, detail="Fiche technique introuvable")
    if filename != expected:
        raise HTTPException(status_code=404, detail="Fiche technique introuvable")
    product_root = _product_dir(product_id).resolve()
    resolved = (product_root / filename).resolve()
    if product_root not in resolved.parents and resolved != product_root:
        raise HTTPException(status_code=400, detail="Chemin fiche technique invalide")
    if not resolved.exists() or not resolved.is_file():
        raise HTTPException(status_code=404, detail="Fiche technique introuvable")
    return resolved


def resolve_product_image_path_v1(product_id: str, filename: str) -> Path:
    product_root = _product_dir(product_id).resolve()
    resolved = (product_root / filename).resolve()
    if product_root not in resolved.parents and resolved != product_root:
        raise HTTPException(status_code=400, detail="Chemin image invalide")
    if not resolved.exists() or not resolved.is_file():
        raise HTTPException(status_code=404, detail="Image introuvable")
    return resolved


def _product_terms(product: dict[str, Any]) -> dict[str, list[str]]:
    exact = _dedupe([
        _compact(product.get("sku")),
        _compact(product.get("supplierReference")),
        _compact(product.get("manufacturerReference")),
        _compact(product.get("internalReference")),
        _compact(product.get("designation")),
    ])
    strong = _dedupe([token for token in (_tokens(product.get("brand")) + _tokens(product.get("model")) + _tokens(product.get("designation")) + _tokens(product.get("category")) + _tokens(product.get("power")) + _tokens(product.get("capacity"))) if token not in _GENERIC_TOKENS])
    return {"exact": exact, "strong": strong}


def _row_terms(row: Any) -> dict[str, list[str]]:
    exact = _dedupe([
        _compact(getattr(row, "sku", None)),
        _compact(getattr(row, "supplier_reference", None)),
        _compact(getattr(row, "manufacturer_reference", None)),
        _compact(getattr(row, "product_name", None)),
        _compact(getattr(row, "manufacturer", None)),
        _compact(getattr(row, "model", None)),
    ])
    strong = _dedupe([token for token in (_tokens(getattr(row, "manufacturer", None)) + _tokens(getattr(row, "model", None)) + _tokens(getattr(row, "product_name", None)) + _tokens(getattr(row, "supplier_reference", None)) + _tokens(getattr(row, "manufacturer_reference", None)) + _tokens(getattr(row, "sku", None))) if token not in _GENERIC_TOKENS])
    return {"exact": exact, "strong": strong}


def _score_match(product: dict[str, Any], row: Any) -> dict[str, Any]:
    p_terms = _product_terms(product)
    r_terms = _row_terms(row)
    exact_overlap = sorted(set(p_terms["exact"]).intersection(r_terms["exact"]))
    strong_overlap = sorted(set(p_terms["strong"]).intersection(r_terms["strong"]))
    reasons: list[str] = []
    score = 0
    status = "Aucune correspondance"
    if exact_overlap:
        score = 100
        status = "Correspondance exacte"
        reasons.append(f"Identifiant exact: {exact_overlap[0]}")
    elif _compact(product.get("designation")) and _compact(product.get("designation")) in {_compact(getattr(row, "product_name", None)), _compact(getattr(row, "model", None))}:
        score = 96
        status = "Correspondance exacte"
        reasons.append("Désignation exacte")
    elif len(strong_overlap) >= 3:
        score = 90
        status = "Correspondance probable"
        reasons.append(f"Trois indices forts: {', '.join(strong_overlap[:3])}")
    elif len(strong_overlap) >= 2:
        score = 82
        status = "Correspondance probable"
        reasons.append(f"Deux indices forts: {', '.join(strong_overlap[:2])}")
    elif len(strong_overlap) == 1:
        score = 67
        status = "À vérifier"
        reasons.append(f"Indice unique: {strong_overlap[0]}")
    else:
        reasons.append("Aucun identifiant utile commun")
    return {"score": score, "status": status, "reasons": reasons}


def _proposal_id_for_row(row: Any) -> str:
    seed = "|".join(str(value or "") for value in (getattr(row, "supplier_order_id", None), getattr(row, "supplier_line_id", None), getattr(row, "sku", None), getattr(row, "supplier_reference", None), getattr(row, "manufacturer_reference", None), getattr(row, "image_url", None)))
    return hashlib.sha256(seed.encode("utf-8")).hexdigest()[:16]


def _load_proposals_store() -> dict[str, Any]:
    if not PROPOSALS_PATH.exists():
        return {"updatedAt": _now_iso(), "proposals": []}
    try:
        payload = json.loads(PROPOSALS_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {"updatedAt": _now_iso(), "proposals": []}
    if not isinstance(payload, dict):
        return {"updatedAt": _now_iso(), "proposals": []}
    payload.setdefault("proposals", [])
    payload.setdefault("updatedAt", _now_iso())
    return payload


def _save_proposals_store(proposals: list[dict[str, Any]]) -> dict[str, Any]:
    payload = {"updatedAt": _now_iso(), "proposals": proposals}
    PROPOSALS_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return payload


def _build_product_index(products: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [{"product": product, **_product_terms(product)} for product in products]


def _best_match_for_row(product_index: list[dict[str, Any]], row: Any) -> dict[str, Any]:
    best: dict[str, Any] | None = None
    for entry in product_index:
        score_data = _score_match(entry["product"], row)
        if best is None or score_data["score"] > best["score"]:
            best = {**score_data, "product": entry["product"]}
    return best or {"score": 0, "status": "Aucune correspondance", "reasons": ["Aucun produit candidat"], "product": None}


def _normalize_row(row: Any, order_reference: str) -> dict[str, Any]:
    return {
        "supplierOrderId": str(getattr(row, "supplier_order_id", None) or ""),
        "supplierLineId": str(getattr(row, "supplier_line_id", None) or ""),
        "productName": str(getattr(row, "product_name", None) or ""),
        "manufacturer": str(getattr(row, "manufacturer", None) or ""),
        "sku": str(getattr(row, "sku", None) or ""),
        "supplierReference": str(getattr(row, "supplier_reference", None) or ""),
        "manufacturerReference": str(getattr(row, "manufacturer_reference", None) or ""),
        "model": str(getattr(row, "model", None) or ""),
        "imageUrl": str(getattr(row, "image_url", None) or ""),
        "productUrl": str(getattr(row, "product_url", None) or ""),
        "orderReference": str(order_reference or ""),
    }


def _fetch_image_bytes(url: str) -> bytes:
    if not url:
        raise HTTPException(status_code=400, detail="URL image manquante")
    response = httpx.get(url, timeout=30.0, follow_redirects=True)
    response.raise_for_status()
    if not response.content:
        raise HTTPException(status_code=400, detail="Image vide")
    return response.content


def _write_photo_metadata(
    product: dict[str, Any],
    *,
    source_url: str,
    order_reference: str,
    source_reference: str,
    matching_method: str,
    validator: str,
    sha256: str,
    original_filename: str,
    files: dict[str, Any],
    status: str,
    source: str = "wattuneed",
) -> dict[str, Any]:
    now = _now_iso()
    metadata = {
        "productId": product.get("productId"),
        "referenceProduit": product.get("sku") or product.get("supplierReference") or product.get("internalReference") or "",
        "source": source,
        "sourceWattuneed": source,
        "commandeOrigine": order_reference,
        "sourceUrl": source_url,
        "sourceReferenceProduit": source_reference,
        "sha256": sha256,
        "fileName": original_filename,
        "originalFile": files["originalFile"],
        "mainFile": files["mainFile"],
        "thumbnailFile": files["thumbnailFile"],
        "importedAt": now,
        "matchingMethod": matching_method,
        "validatedBy": validator,
        "status": status,
        "width": files["width"],
        "height": files["height"],
    }
    _metadata_path(str(product.get("productId") or "product")).write_text(json.dumps(metadata, ensure_ascii=False, indent=2), encoding="utf-8")
    product["mainPhoto"] = {
        "fileName": files["mainFile"],
        "thumbnailFileName": files["thumbnailFile"],
        "webpFileName": files["mainFile"],
        "source": source,
        "sourceUrl": source_url,
        "sourceReferenceProduit": source_reference,
        "sha256": sha256,
        "importedAt": now,
        "importedBy": validator,
        "matchingMethod": matching_method,
        "status": status,
        "width": files["width"],
        "height": files["height"],
    }
    product["photoMatchStatus"] = status
    product["updatedAt"] = now
    product["updatedBy"] = validator
    return product


def find_missing_photo_products_v1() -> list[dict[str, Any]]:
    return [product for product in list_products_v1(include_inactive=False) if not product.get("mainPhotoUrl")]


def sync_wattuneed_photo_matches_v1(db_session: Any, *, actor: str = "system", limit: int | None = None) -> dict[str, Any]:
    from backend.models import SupplierOrder, SupplierOrderItem

    catalog = load_catalog_v1()
    products = [product for product in catalog.get("products", []) if product.get("active", True)]
    product_index = _build_product_index(products)

    query = db_session.query(SupplierOrderItem, SupplierOrder.supplier_order_reference).join(SupplierOrder, SupplierOrder.id == SupplierOrderItem.supplier_order_id).filter(
        SupplierOrder.supplier == "wattuneed",
        SupplierOrderItem.image_url.is_not(None),
    )
    if limit and limit > 0:
        query = query.limit(limit)

    proposals = list(_load_proposals_store().get("proposals") or [])
    proposals_by_id = {str(item.get("proposalId") or ""): item for item in proposals if isinstance(item, dict)}
    exact_associations = 0
    probable_count = 0
    review_count = 0
    none_count = 0

    for row, order_reference in query.all():
        row_payload = _normalize_row(row, str(order_reference or ""))
        best = _best_match_for_row(product_index, row)
        product = best.get("product")
        status = str(best.get("status") or "Aucune correspondance")
        score = int(best.get("score") or 0)
        proposal_id = _proposal_id_for_row(row)

        if status == "Correspondance exacte" and product:
            if not get_product_v1(str(product.get("productId") or "")).get("mainPhotoUrl"):
                source_bytes = _fetch_image_bytes(row_payload["imageUrl"])
                sha256 = hashlib.sha256(source_bytes).hexdigest()
                files = _store_image_files(product, source_bytes, Path(row_payload["imageUrl"] or f"{proposal_id}.jpg").name, sha256)
                _write_photo_metadata(
                    product,
                    source_url=row_payload["imageUrl"],
                    order_reference=row_payload["orderReference"],
                    source_reference=row_payload["supplierReference"] or row_payload["manufacturerReference"] or row_payload["sku"],
                    matching_method="exact",
                    validator=actor,
                    sha256=sha256,
                    original_filename=Path(row_payload["imageUrl"] or f"{proposal_id}.jpg").name,
                    files=files,
                    status="Correspondance exacte",
                )
                for index, existing in enumerate(catalog.get("products", [])):
                    if _slug(existing.get("productId") or "") == _slug(product.get("productId") or ""):
                        catalog["products"][index] = product
                        break
                save_catalog_v1(catalog)
            exact_associations += 1
            continue

        if status == "Correspondance probable" and product:
            probable_count += 1
        elif status == "À vérifier":
            review_count += 1
        else:
            none_count += 1

        if status in {"Correspondance probable", "À vérifier"}:
            proposals_by_id[proposal_id] = {
                **row_payload,
                "proposalId": proposal_id,
                "productId": product.get("productId") if product else None,
                "productLabel": product.get("designation") if product else None,
                "score": score,
                "status": status,
                "source": "Wattuneed",
                "reason": list(best.get("reasons") or []),
                "decisionState": "open",
            }

    proposals = sorted(proposals_by_id.values(), key=lambda item: (-int(item.get("score") or 0), str(item.get("orderReference") or ""), str(item.get("proposalId") or "")))
    _save_proposals_store(proposals)
    return {
        "updatedAt": _now_iso(),
        "counts": {
            "exact": exact_associations,
            "probable": probable_count,
            "review": review_count,
            "none": none_count,
            "withPhoto": len([product for product in list_products_v1(include_inactive=False) if product.get("mainPhotoUrl")]),
            "withoutPhoto": len(find_missing_photo_products_v1()),
            "proposals": len([item for item in proposals if str(item.get("decisionState") or "open") == "open"]),
        },
        "proposals": [item for item in proposals if str(item.get("decisionState") or "open") == "open"],
    }


def list_wattuneed_photo_proposals_v1() -> dict[str, Any]:
    store = _load_proposals_store()
    proposals = [proposal for proposal in list(store.get("proposals") or []) if str(proposal.get("decisionState") or "open") == "open"]
    proposals.sort(key=lambda item: (-int(item.get("score") or 0), str(item.get("orderReference") or ""), str(item.get("proposalId") or "")))
    return {"updatedAt": store.get("updatedAt"), "proposals": proposals, "count": len(proposals)}


def _mark_proposal_decision(proposal_id: str, decision: str, actor: str) -> dict[str, Any]:
    store = _load_proposals_store()
    proposals = list(store.get("proposals") or [])
    for proposal in proposals:
        if str(proposal.get("proposalId") or "") == proposal_id:
            proposal["decisionState"] = decision
            proposal["decidedAt"] = _now_iso()
            proposal["decidedBy"] = actor
            _save_proposals_store(proposals)
            return proposal
    raise HTTPException(status_code=404, detail="Proposition introuvable")


def validate_wattuneed_photo_proposal_v1(db_session: Any, proposal_id: str, *, actor: str = "system", overwrite: bool = False) -> dict[str, Any]:
    from backend.models import SupplierOrder, SupplierOrderItem

    store = _load_proposals_store()
    proposal = next((item for item in list(store.get("proposals") or []) if str(item.get("proposalId") or "") == proposal_id), None)
    if proposal is None:
        raise HTTPException(status_code=404, detail="Proposition introuvable")

    product = get_product_v1(str(proposal.get("productId") or ""))
    if product.get("mainPhotoUrl") and not overwrite:
        raise HTTPException(status_code=409, detail="Photo déjà validée. Confirmation requise pour remplacer.")

    row = db_session.query(SupplierOrderItem, SupplierOrder.supplier_order_reference).join(SupplierOrder, SupplierOrder.id == SupplierOrderItem.supplier_order_id).filter(
        SupplierOrder.supplier == "wattuneed",
        SupplierOrderItem.supplier_order_id == proposal.get("supplierOrderId"),
        SupplierOrderItem.supplier_line_id == proposal.get("supplierLineId"),
    ).first()
    if not row:
        raise HTTPException(status_code=404, detail="Commande source introuvable")

    item, order_reference = row
    source_bytes = _fetch_image_bytes(str(item.image_url or proposal.get("imageUrl") or ""))
    sha256 = hashlib.sha256(source_bytes).hexdigest()
    files = _store_image_files(product, source_bytes, Path(str(item.image_url or proposal.get("imageUrl") or "photo.jpg")).name or "photo.jpg", sha256)
    _write_photo_metadata(
        product,
        source_url=str(item.image_url or proposal.get("imageUrl") or ""),
        order_reference=str(order_reference or proposal.get("orderReference") or ""),
        source_reference=str(proposal.get("supplierReference") or proposal.get("manufacturerReference") or proposal.get("sku") or ""),
        matching_method=str(proposal.get("status") or "Correspondance probable").lower().replace(" ", "-"),
        validator=actor,
        sha256=sha256,
        original_filename=Path(str(item.image_url or proposal.get("imageUrl") or "photo.jpg")).name or "photo.jpg",
        files=files,
        status="Correspondance exacte" if str(proposal.get("status") or "") == "Correspondance exacte" else "Correspondance validée",
    )
    catalog = load_catalog_v1()
    for index, existing in enumerate(catalog.get("products", [])):
        if _slug(existing.get("productId") or "") == _slug(product.get("productId") or ""):
            catalog["products"][index] = product
            break
    save_catalog_v1(catalog)
    proposal = _mark_proposal_decision(proposal_id, "validated", actor)
    return {"product": _hydrate_product(product), "proposal": proposal}


def reject_wattuneed_photo_proposal_v1(proposal_id: str, *, actor: str = "system") -> dict[str, Any]:
    return {"proposal": _mark_proposal_decision(proposal_id, "rejected", actor)}


def build_photo_workspace_summary_v1() -> dict[str, Any]:
    products = list_products_v1(include_inactive=False)
    proposals = list_wattuneed_photo_proposals_v1().get("proposals") or []
    return {
        "productsWithPhoto": len([product for product in products if product.get("mainPhotoUrl")]),
        "productsWithoutPhoto": len([product for product in products if not product.get("mainPhotoUrl")]),
        "photosToVerify": len(proposals),
        "updatedAt": _now_iso(),
    }


def find_wattuneed_photo_candidates_v1(product_id: str, db_session: Any) -> list[dict[str, Any]]:
    from backend.models import SupplierOrder, SupplierOrderItem

    product = get_product_v1(product_id)
    query = db_session.query(SupplierOrderItem, SupplierOrder.supplier_order_reference).join(SupplierOrder, SupplierOrder.id == SupplierOrderItem.supplier_order_id).filter(
        SupplierOrder.supplier == "wattuneed",
        SupplierOrderItem.image_url.is_not(None),
    )

    candidates: list[dict[str, Any]] = []
    for row, order_reference in query.all():
        score_data = _score_match(product, row)
        if score_data["status"] == "Aucune correspondance":
            continue
        if score_data["status"] == "Correspondance exacte" and score_data["score"] < 95:
            continue
        candidates.append({
            "proposalId": _proposal_id_for_row(row),
            "supplierOrderId": str(getattr(row, "supplier_order_id", None) or ""),
            "orderReference": str(order_reference or ""),
            "supplierReference": str(getattr(row, "supplier_reference", None) or ""),
            "manufacturerReference": str(getattr(row, "manufacturer_reference", None) or ""),
            "sku": str(getattr(row, "sku", None) or ""),
            "productName": str(getattr(row, "product_name", None) or ""),
            "manufacturer": str(getattr(row, "manufacturer", None) or ""),
            "model": str(getattr(row, "model", None) or ""),
            "imageUrl": str(getattr(row, "image_url", None) or ""),
            "productUrl": str(getattr(row, "product_url", None) or ""),
            "score": int(score_data["score"]),
            "status": score_data["status"],
            "source": "Wattuneed",
            "reason": list(score_data["reasons"]),
            "productId": product.get("productId"),
            "productLabel": product.get("designation") or product.get("model") or product.get("productId"),
        })
    candidates.sort(key=lambda item: (-int(item.get("score") or 0), str(item.get("orderReference") or ""), str(item.get("proposalId") or "")))
    return candidates
