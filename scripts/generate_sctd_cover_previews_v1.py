from __future__ import annotations

import json
from pathlib import Path
from urllib import request

PDF_SERVER_URL = "http://127.0.0.1:4174/api/pdf/generate"
OUTPUT_DIR = Path(__file__).resolve().parents[1]

BASE_DATA = {
    "document": {
        "type": "dp-mairie",
        "title": "Declaration Prealable",
        "reference": "SCTD-2026-XXXX",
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
    },
    "client": {
        "firstName": "Jean",
        "lastName": "Dupont",
        "fullName": "Jean DUPONT",
        "address": "12 rue Exemple",
        "postalCode": "01000",
        "city": "Bourg-en-Bresse",
    },
    "cover": {
        "enabled": True,
        "model": "COVER_DP",
        "title": "Declaration Prealable",
        "subtitle": "Dossier de presentation mairie",
        "suiteLabel": "SCTD Solar Study Pro",
        "strapline": "Etude, conception et gestion de projets photovoltaiques",
        "softwareDesignStatement": "Logiciel concu et developpe par SCTD INDUSTRIES",
        "softwareModule": {
            "title": "SCTD SOLAR STUDY PRO",
            "text": "Une solution metier developpee par SCTD INDUSTRIES pour concevoir, documenter et suivre les projets photovoltaiques.",
            "version": "V40",
        },
        "companyPresentation": (
            "SCTD INDUSTRIES accompagne ses clients dans la conception, l'etude et la realisation de projets photovoltaiques performants.\n\n"
            "Fort de 23 annees d'experience, notre savoir-faire associe expertise terrain, maitrise technique et outils numeriques developpes en interne.\n\n"
            "Ce dossier a ete prepare avec SCTD Solar Study Pro, une solution concue par SCTD INDUSTRIES pour centraliser les donnees du projet, securiser les etudes et produire des documents coherents a chaque etape."
        ),
        "logoUrl": "/assets/logo-sctd-client.png",
        "heroImageUrl": "/assets/test-900x900.png",
        "options": {
            "withHeroImage": True,
            "showCompanyPresentation": True,
            "showBenefits": True,
            "showSoftwareDesignStatement": True,
        },
        "benefits": [
            {
                "code": "ETUDE PERSONNALISEE",
                "text": "Chaque projet est etudie selon le batiment, la consommation et les objectifs du client.",
            },
            {
                "code": "CONCEPTION TECHNIQUE",
                "text": "Calepinage, materiel, production et schemas sont centralises dans un meme environnement.",
            },
            {
                "code": "DOSSIER COHERENT",
                "text": "Les differentes pieces sont generees a partir des memes donnees projet.",
            },
            {
                "code": "SUIVI SCTD INDUSTRIES",
                "text": "Le projet reste organise depuis l'etude jusqu'a la realisation.",
            },
        ],
        "projectBox": {
            "clientLabel": "CLIENT",
            "client": "JEAN DUPONT",
            "projectLabel": "PROJET",
            "project": "Installation photovoltaique 9,00 kWc",
            "addressLabel": "ADRESSE",
            "address": "12 rue Exemple, 01000 Bourg-en-Bresse",
            "referenceLabel": "REFERENCE",
            "reference": "SCTD-2026-XXXX",
            "documentLabel": "DOCUMENT",
            "document": "Declaration Prealable",
            "versionLabel": "VERSION",
            "version": "V1",
            "dateLabel": "DATE",
            "date": "01/08/2026",
        },
    },
    "modules": {
        "cover": True,
        "company": False,
        "summary": False,
        "layout": False,
        "production": False,
        "equipment": False,
        "finance": False,
        "quote": False,
        "annexes": False,
    },
    "project": {"hasRenderableLayout": False},
    "production": {"available": False},
    "equipment": [],
    "quote": {"lines": []},
    "annexes": [],
}

PRESETS = [
    ("premium", "cover_sctd_01_premium"),
    ("institutional", "cover_sctd_02_institutional"),
    ("technical", "cover_sctd_03_technical"),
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


def write_bytes_safe(path: Path, payload: bytes) -> Path:
    try:
        path.write_bytes(payload)
        return path
    except PermissionError:
        alt = path.with_stem(f"{path.stem}_updated")
        alt.write_bytes(payload)
        return alt


def main() -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    for variant, file_stub in PRESETS:
        data = json.loads(json.dumps(BASE_DATA))
        data["cover"]["variant"] = variant
        if variant == "institutional":
            data["cover"]["options"]["withHeroImage"] = False
        if variant == "technical":
            data["cover"]["options"]["showCompanyPresentation"] = False

        html_bytes = post_generate({
            "output": "html",
            "documentType": "dp-mairie",
            "modules": ["cover"],
            "data": data,
            "manifest": {"documentTitle": f"Couverture SCTD {variant}", "modules": ["cover"]},
        })
        pdf_bytes = post_generate({
            "output": "pdf",
            "documentType": "dp-mairie",
            "modules": ["cover"],
            "data": data,
            "manifest": {"documentTitle": f"Couverture SCTD {variant}", "modules": ["cover"]},
        })
        png_bytes = post_generate({
            "output": "png",
            "documentType": "dp-mairie",
            "modules": ["cover"],
            "data": data,
            "manifest": {"documentTitle": f"Couverture SCTD {variant}", "modules": ["cover"]},
        })

        write_bytes_safe(OUTPUT_DIR / f"{file_stub}.html", html_bytes)
        write_bytes_safe(OUTPUT_DIR / f"{file_stub}.pdf", pdf_bytes)
        write_bytes_safe(OUTPUT_DIR / f"{file_stub}.png", png_bytes)

    print("Generated: cover_sctd_01_premium.png, cover_sctd_02_institutional.png, cover_sctd_03_technical.png")


if __name__ == "__main__":
    main()
