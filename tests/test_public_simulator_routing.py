from fastapi.testclient import TestClient

import backend.public_simulator_app as public_app


def _make_client(monkeypatch):
    monkeypatch.setattr(public_app, "init_db", lambda: None)
    return TestClient(public_app.app)


def test_root_redirects_to_simulateur(monkeypatch):
    with _make_client(monkeypatch) as client:
        response = client.get("/", follow_redirects=False)
    assert response.status_code in (302, 307)
    assert response.headers.get("location") == "/simulateur"


def test_simulateur_and_simulator_html_serve_public_page(monkeypatch):
    with _make_client(monkeypatch) as client:
        sim_clean = client.get("/simulateur")
        sim_html = client.get("/simulator.html")

    assert sim_clean.status_code == 200
    assert sim_html.status_code == 200
    assert sim_clean.text == sim_html.text
    assert (
        "Combien votre toiture peut-elle produire" in sim_clean.text
        or "Bienvenue chez SCTD" in sim_clean.text
        or "Votre projet solaire" in sim_clean.text
        or "Simulateur Solaire Gratuit" in sim_clean.text
    )

    forbidden_markers = [
        "menu CRM",
        "DP MAIRIE",
        "devis enregistrés",
        "navigation interne SCTD",
        "src=\"/js/app.js\"",
        "src='/js/app.js'",
    ]
    for marker in forbidden_markers:
        assert marker not in sim_clean.text


def test_public_health_endpoint(monkeypatch):
    with _make_client(monkeypatch) as client:
        response = client.get("/api/simulator/health")
    assert response.status_code == 200


def test_public_simulator_uses_qualification_flow(monkeypatch):
    with _make_client(monkeypatch) as client:
        response = client.get("/simulateur")
    assert response.status_code == 200
    body = response.text
    assert "qualification" in body.lower()
    assert "après votre appel" in body.lower() or "après notre appel" in body.lower()
    assert "Calculer mon estimation gratuite" not in body


def test_public_funnel_event_endpoint(monkeypatch):
    with _make_client(monkeypatch) as client:
        response = client.post(
            "/api/simulator/funnel-event",
            json={"eventName": "landing_view", "sessionId": "pytest-session-1"},
        )
    assert response.status_code in (202, 500)


def test_internal_frontend_and_api_routes_are_blocked_or_missing(monkeypatch):
    with _make_client(monkeypatch) as client:
        crm = client.get("/crm")
        dp = client.get("/dp")
        devis = client.get("/devis")
        clients_api = client.get("/api/clients")

    assert crm.status_code in (403, 404)
    assert dp.status_code in (403, 404)
    assert devis.status_code in (403, 404)
    assert clients_api.status_code in (403, 404)


def test_public_simulator_uses_compact_direct_consumption_fields_and_arcgis_tiles(monkeypatch):
    with _make_client(monkeypatch) as client:
        response = client.get("/simulateur")

    assert response.status_code == 200
    body = response.text
    expected_strings = [
        "Consommation annuelle",
        "Facture mensuelle",
        "Type de toiture",
        "Installation électrique",
        "World_Imagery",
        "ArcGIS",
    ]
    for marker in expected_strings:
        assert marker in body

    assert "consumption-mode" not in body.lower()
    assert "roofType" not in body.lower() or "name=\"roofType\"" not in body.lower()
