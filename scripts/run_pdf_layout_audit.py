from __future__ import annotations

import json
from pathlib import Path
from urllib import request

PDF_SERVER_URL = "http://127.0.0.1:4174/api/pdf/generate"
OUTPUT_DIR = Path(__file__).resolve().parents[1] / "debug" / "pdf_layout_audit"

BASE_DATA = {
    "document": {
        "type": "full-report",
        "title": "Etude photovoltaïque personnalisée",
        "reference": "SCTD-AUDIT-20260801",
        "generatedAt": "2026-08-01T00:00:00Z",
        "language": "fr-FR",
    },
    "company": {
        "name": "SCTD INDUSTRIES",
        "address": "699 Route des 4 Marronniers, 74800 Saint-Pierre-en-Faucigny",
        "phone": "04 84 80 01 28",
        "email": "contact@sctd.fr",
        "website": "www.sctd.fr",
        "logoUrl": "/assets/logo-sctd-client.png",
        "siren": "453864829",
        "vatNumber": "FR67453864829",
        "insurance": "Responsabilite civile et decennale",
        "experienceYears": 23,
    },
    "client": {
        "firstName": "Jean",
        "lastName": "Dupont",
        "fullName": "Jean DUPONT",
        "address": "12 rue Exemple",
        "postalCode": "01000",
        "city": "Bourg-en-Bresse",
        "phone": "+33600000000",
        "email": "jean.dupont@example.com",
    },
    "project": {
        "reference": "SCTD-AUDIT-20260801",
        "date": "01/08/2026",
        "installedPowerKwp": 9.0,
        "layoutImageUrl": "/assets/test-900x900.png",
        "roofCount": 2,
        "panelCount": 20,
        "powerKwc": "9.00 kWc",
        "orientation": "Sud",
        "slope": "30 %",
        "hasRenderableLayout": True,
        "roofs": [
            {"name": "Pan Sud", "panelCount": 12, "powerKwc": "5.40 kWc", "orientation": "Sud", "slope": "30 %"},
            {"name": "Pan Ouest", "panelCount": 8, "powerKwc": "3.60 kWc", "orientation": "Ouest", "slope": "25 %"},
        ],
    },
    "production": {
        "available": True,
        "annualKwh": "11200 kWh/an",
        "summaryEstimatedAnnualSavings": "2 688 EUR",
        "specificYield": "1245 kWh/kWc",
        "selfConsumptionRate": "58 %",
        "autonomyRate": "47 %",
        "showFinancialIndicators": True,
        "monthly": [690, 740, 980, 1120, 1210, 1270, 1330, 1280, 1110, 920, 760, 620],
        "charts": [
            {
                "title": "Production mensuelle",
                "svg": "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 760 220'><rect width='100%' height='100%' fill='#fff'/><line x1='20' y1='180' x2='740' y2='180' stroke='#d7e0dc' /><rect x='30' y='120' width='20' height='60' fill='#24a57a'/></svg>",
            }
        ],
    },
    "finance": {
        "available": True,
        "investmentIncludingTax": "18 700 EUR",
        "annualSavings": "2 190 EUR",
        "monthlyPayment": "145 EUR/mois",
        "paybackYears": "8.5 ans",
        "projection": [
            {"year": 1, "annualCostBeforePv": "2750", "annualCostAfterPv": "560", "annualSavingEuro": "2190", "cumulativeSavings": "2190"},
            {"year": 2, "annualCostBeforePv": "2820", "annualCostAfterPv": "590", "annualSavingEuro": "2230", "cumulativeSavings": "4420"},
            {"year": 3, "annualCostBeforePv": "2890", "annualCostAfterPv": "620", "annualSavingEuro": "2270", "cumulativeSavings": "6690"},
        ],
    },
    "quote": {
        "number": "DEV-2026-1001",
        "date": "01/08/2026",
        "validUntil": "31/08/2026",
        "lines": [
            {
                "lineNumber": 1,
                "title": "Kit photovoltaique 9 kWc",
                "reference": "KIT-9KWC",
                "description": "Panneaux, onduleur, structure, protection",
                "bullets": ["Materiel certifie", "Garantie fabricant"],
                "quantity": 1,
                "unit": "u",
                "unitPrice": "14 500 EUR",
                "vatRate": 20,
                "totalExcludingTax": "14 500 EUR",
            },
            {
                "lineNumber": 2,
                "title": "Pose et mise en service",
                "reference": "POSE-MES",
                "description": "Installation complete sur toiture",
                "bullets": ["Equipe qualifiee", "Controle final"],
                "quantity": 1,
                "unit": "u",
                "unitPrice": "1 083 EUR",
                "vatRate": 20,
                "totalExcludingTax": "1 083 EUR",
            },
        ],
        "paymentSchedule": [
            {"label": "Acompte commande", "amount": "30 %"},
            {"label": "Avant pose", "amount": "50 %"},
            {"label": "Solde", "amount": "20 %"},
        ],
        "notes": ["Delai moyen: 6 a 8 semaines", "Validite materiels sous reserve de stock"],
        "subtotalExcludingTax": "15 583 EUR",
        "taxAmount": "3 117 EUR",
        "totalIncludingTax": "18 700 EUR",
        "termsHtml": "<h2>CONDITIONS GENERALES DE VENTE</h2><article class='terms-article'><h3>Article 1</h3><p>Objet et champ d'application.</p></article>",
        "withdrawalFormHtml": "<h2>Bordereau de retractation</h2><p>Conformement aux dispositions legales.</p>",
    },
    "equipment": [
        {"name": "Panneau 450W", "reference": "PV-450", "quantity": 20, "warranty": "25 ans", "characteristics": "Mono PERC"},
        {"name": "Onduleur Hybride", "reference": "INV-8K", "quantity": 1, "warranty": "10 ans", "characteristics": "Monophase"},
    ],
    "annexes": [
        {"title": "Plan de calepinage", "imageUrl": "/assets/test-900x900.png"},
        {"title": "Schema unifilaire", "imageUrl": "/assets/test-900x900.png"},
    ],
    "cover": {
        "enabled": True,
        "variant": "premium",
        "title": "Declaration Prealable",
        "subtitle": "Dossier de presentation mairie",
        "suiteLabel": "SCTD Solar Study Pro",
        "strapline": "Etude, conception et gestion de projets photovoltaiques",
        "softwareDesignStatement": "Logiciel concu et developpe par SCTD INDUSTRIES",
        "companyPresentation": "SCTD INDUSTRIES accompagne ses clients.",
        "logoUrl": "/assets/logo-sctd-client.png",
        "heroImageUrl": "/assets/test-900x900.png",
        "benefits": [
            {"code": "ETUDE", "text": "Projet etudie selon vos objectifs."},
            {"code": "CONCEPTION", "text": "Dimensionnement et document unique."},
            {"code": "DOSSIER", "text": "Pieces coherentes et tracees."},
            {"code": "SUIVI", "text": "Accompagnement jusqu'a la realisation."},
        ],
        "projectBox": {
            "clientLabel": "CLIENT",
            "client": "JEAN DUPONT",
            "projectLabel": "PROJET",
            "project": "Installation photovoltaique 9,00 kWc",
            "addressLabel": "ADRESSE",
            "address": "12 rue Exemple, 01000 Bourg-en-Bresse",
            "referenceLabel": "REFERENCE",
            "reference": "SCTD-AUDIT-20260801",
            "documentLabel": "DOCUMENT",
            "document": "Rapport PDF",
            "versionLabel": "VERSION",
            "version": "V1",
            "dateLabel": "DATE",
            "date": "01/08/2026",
        },
        "options": {
            "withHeroImage": True,
            "showCompanyPresentation": True,
            "showBenefits": True,
            "showSoftwareDesignStatement": True,
        },
    },
}

SCENARIOS = [
    {
        "name": "full_report",
        "documentType": "full-report",
        "modules": ["cover", "company", "summary", "layout", "production", "equipment", "finance", "quote", "annexes"],
        "title": "Audit Full Report",
    },
    {
        "name": "quote_pack",
        "documentType": "quote",
        "modules": ["cover", "quote"],
        "title": "Audit Quote Pack",
    },
    {
        "name": "technical_pack",
        "documentType": "technical-pack",
        "modules": ["cover", "layout", "production", "equipment", "annexes"],
        "title": "Audit Technical Pack",
    },
    {
        "name": "dp_pack",
        "documentType": "dp-mairie",
        "modules": ["cover", "summary", "layout", "annexes"],
        "title": "Audit DP Pack",
    },
]


def post_generate(payload: dict) -> bytes:
    body = json.dumps(payload).encode("utf-8")
    req = request.Request(
        PDF_SERVER_URL,
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with request.urlopen(req, timeout=120) as response:  # nosec - local trusted endpoint
        return response.read()


def analyze_html(html: str) -> dict:
    page_count = html.count('class="pdf-page"')
    cover_count = html.count('class="pdf-page sctd-cover')
    page_number_targets = html.count("data-page-number")
    if "querySelector('[data-page-number]')" in html and page_number_targets > 0:
        page_number_targets -= 1
    table_count = html.count("<table")
    image_count = html.count("<img")

    warnings = []
    expected_number_targets = page_count

    if page_count > 0 and page_number_targets != expected_number_targets:
        warnings.append("Page number placeholders mismatch with page count")

    return {
        "pages": page_count,
        "coverPages": cover_count,
        "pageNumberTargets": page_number_targets,
        "expectedPageNumberTargets": expected_number_targets,
        "tables": table_count,
        "images": image_count,
        "warnings": warnings,
    }


def build_payload(output: str, scenario: dict) -> dict:
    data = json.loads(json.dumps(BASE_DATA))
    data["modules"] = {
        "cover": "cover" in scenario["modules"],
        "company": "company" in scenario["modules"],
        "summary": "summary" in scenario["modules"],
        "layout": "layout" in scenario["modules"],
        "production": "production" in scenario["modules"],
        "equipment": "equipment" in scenario["modules"],
        "finance": "finance" in scenario["modules"],
        "quote": "quote" in scenario["modules"],
        "annexes": "annexes" in scenario["modules"],
    }
    return {
        "output": output,
        "documentType": scenario["documentType"],
        "modules": scenario["modules"],
        "data": data,
        "manifest": {
            "documentTitle": scenario["title"],
            "modules": scenario["modules"],
        },
    }


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    summary = {"scenarios": []}

    for scenario in SCENARIOS:
        html_bytes = post_generate(build_payload("html", scenario))
        pdf_bytes = post_generate(build_payload("pdf", scenario))

        html_path = OUTPUT_DIR / f"{scenario['name']}.html"
        pdf_path = OUTPUT_DIR / f"{scenario['name']}.pdf"
        html_path.write_bytes(html_bytes)
        pdf_path.write_bytes(pdf_bytes)

        html_text = html_bytes.decode("utf-8", errors="replace")
        analysis = analyze_html(html_text)
        summary["scenarios"].append(
            {
                "name": scenario["name"],
                "modules": scenario["modules"],
                "html": str(html_path),
                "pdf": str(pdf_path),
                **analysis,
            }
        )

    summary_path = OUTPUT_DIR / "summary.json"
    summary_path.write_text(json.dumps(summary, indent=2, ensure_ascii=True), encoding="utf-8")
    print(str(summary_path))


if __name__ == "__main__":
    main()
