from __future__ import annotations

from backend.products.catalog_service_v1 import load_catalog_v1, normalize_catalog_product_v1


def test_battery_product_normalization_uses_structured_fields() -> None:
    product = normalize_catalog_product_v1(
        {
            "productId": "storage-option-x",
            "family": "BATTERIE",
            "subcategory": "BATTERIES",
            "designation": "Stockage option X",
            "vatRate": 5.5,
        }
    )

    assert product["family"] == "BATTERIE"
    assert product["productFamily"] == "battery"
    assert product["subcategory"] == "BATTERIES"
    assert product["subCategory"] == "Batteries"
    assert product["quoteSection"] == "BATTERY"
    assert product["vatRate"] == 20
    assert product["independentOption"] is True


def test_delong_lvm15_is_registered_as_battery() -> None:
    catalog = load_catalog_v1()
    product = next(item for item in catalog["products"] if item.get("productId") == "delong-lvm15")

    assert product["family"] == "BATTERIE"
    assert product["subcategory"] == "BATTERIES"
    assert product["quoteSection"] == "BATTERY"
    assert product["vatRate"] == 20
    assert product["independentOption"] is True
    assert product["brand"] == "DeLong"
    assert product["model"] == "DL-LFP-LVM15"
    assert product["capacityKwh"] == "15,36 kWh"
    assert product["capacityAh"] == "300 Ah"
    assert product["nominalVoltage"] == "51,2 V"
    assert product["communication"] == "RS485 / CAN"
