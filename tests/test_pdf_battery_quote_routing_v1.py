from __future__ import annotations

import json
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
VIEW_MODEL = ROOT / "frontend" / "js" / "pdf-html" / "SctdPdfViewModel.js"
QUOTE_TEMPLATE = ROOT / "pdf-server" / "server" / "pdf" / "templates" / "partials" / "quote.html"
BATTERY_QUOTE_TEMPLATE = ROOT / "pdf-server" / "server" / "pdf" / "templates" / "partials" / "quote-storage.html"


def _build_view_model(quote_payload: dict, document_type: str = "quote-solar") -> dict:
    script = """
globalThis.window = { location: { origin: 'http://127.0.0.1:8000' } };
const payload = JSON.parse(process.argv[1] || '{}');
const modulePath = process.argv[2];
const mod = await import(`file:///${modulePath.replace(/\\\\/g, '/')}`);
const result = mod.buildSctdPdfViewModel({
  allowIncoherentPdf: true,
  client: { firstName: 'Client', lastName: 'Test' },
  quote: payload
}, { documentType: process.argv[3] || 'quote-solar' });
console.log(JSON.stringify({
    documentType: result.document.type,
    modules: result.modules,
  quoteLineTitles: result.quote.lines.map((line) => line.title),
    quotePaymentTerms: result.quote.paymentTerms,
    quotePaymentSchedule: result.quote.paymentSchedule,
    quoteSplitTotals: result.quoteSplitTotals,
  storageEnabled: result.storageQuote.enabled,
  storageLineTitles: result.storageQuote.lines.map((line) => line.title),
    equipmentNames: result.equipment.map((item) => item.name),
    equipmentLinks: result.equipment.map((item) => item.datasheetUrl || item.publicUrl || ''),
    storagePaymentTerms: result.storageQuote.paymentTerms,
    storagePaymentSchedule: result.storageQuote.paymentSchedule,
    storageLineVatRates: result.storageQuote.lines.map((line) => line.vatRate),
  storageVatRate: result.storageQuote.vatRate,
  storageReference: result.storageQuote.number
}));
""".strip()
    completed = subprocess.run(
                ["node", "--input-type=module", "-e", script, json.dumps(quote_payload), str(VIEW_MODEL), document_type],
        check=True,
        capture_output=True,
        text=True,
    )
    return json.loads(completed.stdout.strip() or "{}")


def _quote_with_battery_items() -> dict:
    return {
        "reference": "DEV-42",
        "date": "2026-08-20",
        "items": [
            {"designation": "Panneau PV", "quantity": 1, "unitPriceHt": 100, "vatRate": 5.5, "quoteSection": "SOLAR"},
            {
                "designation": "DeLong LVM15",
                "quantity": 1,
                "unitPriceHt": 1000,
                "vatRate": 5.5,
                "quoteSection": "BATTERY",
                "catalogProductMeta": {"quoteSection": "BATTERY", "family": "BATTERIE"},
            },
            {"designation": "Coffret batterie", "quantity": 1, "unitPriceHt": 200, "vatRate": 0, "quoteSection": "BATTERY"},
            {"designation": "Forfait pose batterie", "quantity": 1, "unitPriceHt": 300, "vatRate": 10, "quoteSection": "BATTERY"},
        ],
        "totals": {},
    }


def test_pdf_solar_quote_excludes_battery_lines() -> None:
    model = _build_view_model(_quote_with_battery_items(), "quote-solar")

    assert model["documentType"] == "quote-solar"
    assert model["modules"]["quote"] is True
    assert model["modules"]["storageQuote"] is True
    assert model["quoteLineTitles"] == ["Panneau PV"]
    assert model["storageEnabled"] is True
    assert model["storageLineTitles"] == ["DeLong LVM15", "Coffret batterie", "Forfait pose batterie"]
    assert model["quoteSplitTotals"]["solarTotalHT"] == 100
    assert model["quoteSplitTotals"]["batteryTotalHT"] == 1500


def test_pdf_battery_quote_is_independent_three_lines_20_percent_vat() -> None:
    model = _build_view_model(_quote_with_battery_items(), "quote-battery")

    assert model["documentType"] == "quote-battery"
    assert model["modules"]["quote"] is False
    assert model["modules"]["storageQuote"] is True
    assert model["storageEnabled"] is True
    assert model["storageLineTitles"] == ["DeLong LVM15", "Coffret batterie", "Forfait pose batterie"]
    assert model["storageLineVatRates"] == [20, 20, 20]
    assert model["storageVatRate"] == 20
    assert model["storageReference"] == "DEV-42-BAT"
    assert model["quoteSplitTotals"]["batteryVAT"] == 300
    assert model["quoteSplitTotals"]["batteryTotalTTC"] == 1800


def test_pdf_main_quote_excludes_battery_and_creates_storage_quote() -> None:
    model = _build_view_model(
        {
            "reference": "DEV-42",
            "date": "2026-08-20",
            "items": [
                {"designation": "Panneau PV", "quantity": 1, "unitPriceHt": 100, "vatRate": 5.5, "quoteSection": "SOLAR"},
                {
                    "designation": "DeLong LVM15",
                    "quantity": 1,
                    "unitPriceHt": 1000,
                    "vatRate": 20,
                    "quoteSection": "BATTERY",
                    "catalogProductMeta": {"quoteSection": "BATTERY", "family": "BATTERIE"},
                },
            ],
            "totals": {},
        },
        "quote-battery",
    )

    assert model["storageEnabled"] is True
    assert model["storageLineTitles"] == ["DeLong LVM15"]
    assert model["storageVatRate"] == 20
    assert model["storageReference"] == "DEV-42-BAT"


def test_pdf_without_battery_has_no_storage_quote() -> None:
    model = _build_view_model(
        {
            "reference": "DEV-43",
            "date": "2026-08-20",
            "items": [
                {"designation": "Panneau PV", "quantity": 1, "unitPriceHt": 100, "vatRate": 5.5, "quoteSection": "MAIN"},
            ],
            "totals": {},
        }
    )

    assert model["quoteLineTitles"] == ["Panneau PV"]
    assert model["storageEnabled"] is False
    assert model["storageLineTitles"] == []


def test_payment_terms_are_shared_between_solar_and_battery_quotes() -> None:
    quote = _quote_with_battery_items()
    quote["paymentTerms"] = {
        "percentages": [40, 40, 20],
        "labels": ["40 % à la commande", "40 % livraison matériel", "20 % solde mise en service"],
        "paymentMethod": "virement bancaire",
        "balanceTerms": "solde mise en service",
    }

    solar = _build_view_model(quote, "quote-solar")
    battery = _build_view_model(quote, "quote-battery")

    assert battery["storagePaymentTerms"] == solar["quotePaymentTerms"]
    assert [item["label"] for item in battery["storagePaymentSchedule"]] == [item["label"] for item in solar["quotePaymentSchedule"]]
    assert [item["percent"] for item in battery["storagePaymentSchedule"]] == [40, 40, 20]


def test_payment_terms_update_in_solar_quote_updates_battery_quote() -> None:
    quote = _quote_with_battery_items()
    quote["paymentTerms"] = {"percentages": [50, 30, 20], "labels": ["50 % commande", "30 % livraison", "20 % solde"]}
    first = _build_view_model(quote, "quote-battery")

    quote["paymentTerms"] = {"percentages": [10, 80, 10], "labels": ["10 % commande", "80 % livraison", "10 % solde"]}
    second = _build_view_model(quote, "quote-battery")

    assert [item["percent"] for item in first["storagePaymentSchedule"]] == [50, 30, 20]
    assert [item["percent"] for item in second["storagePaymentSchedule"]] == [10, 80, 10]


def test_battery_pdf_uses_same_payment_terms_block_title_as_solar_pdf() -> None:
    quote_template = QUOTE_TEMPLATE.read_text(encoding="utf-8")
    battery_template = BATTERY_QUOTE_TEMPLATE.read_text(encoding="utf-8")

    assert "CONDITIONS DE RÈGLEMENT" in quote_template
    assert "CONDITIONS DE RÈGLEMENT" in battery_template
    assert 'class="quote-payment"' in quote_template
    assert 'class="quote-payment"' in battery_template


def test_battery_equipment_visible_only_when_storage_quote_is_generated() -> None:
    quote = _quote_with_battery_items()
    quote["items"][1]["selectedProductId"] = "delong-lvm15"
    quote["items"][1]["catalogProductMeta"] = {
        "quoteSection": "BATTERY",
        "family": "BATTERIE",
        "publicUrl": "https://example.test/delong-lvm15.pdf",
    }

    with_storage = _build_view_model(quote, "quote-solar")
    without_storage = _build_view_model({**quote, "items": [quote["items"][0]]}, "quote-solar")

    assert "DeLong LVM15" in with_storage["equipmentNames"]
    assert "https://example.test/delong-lvm15.pdf" in with_storage["equipmentLinks"]
    assert "DeLong LVM15" not in without_storage["equipmentNames"]
