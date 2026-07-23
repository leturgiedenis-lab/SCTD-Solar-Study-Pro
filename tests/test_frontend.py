from pathlib import Path


FRONTEND = Path(__file__).parents[1] / "frontend"


def test_cartography_screen_contains_project_and_gps_controls() -> None:
	markup = (FRONTEND / "index.html").read_text(encoding="utf-8")

	for control in ("project-heading", "site-address", "gps-status", "latitude", "longitude", "correct-button", "validate-button", "cancel-button", "map-placeholder"):
		assert f'id="{control}"' in markup

	for label in ("Plan IGN", "Orthophoto IGN", "Cadastre", "Google Satellite", "Street View"):
		assert label in markup


def test_frontend_has_no_external_map_integration() -> None:
	javascript = (FRONTEND / "js" / "app.js").read_text(encoding="utf-8")

	assert "google.com" not in javascript
	assert "geoportail" not in javascript.lower()
	assert "geocode" not in javascript.lower()