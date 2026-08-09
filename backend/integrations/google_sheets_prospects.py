from __future__ import annotations

import csv
import io
import re
import threading
import time
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import NAMESPACE_URL, uuid5

from google.oauth2.service_account import Credentials
from google.auth.transport.requests import Request
from googleapiclient.discovery import build
from googleapiclient.errors import HttpError
import httpx
import requests
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from backend.config import settings
from backend.models import Client, ClientType, CrmClientProfile, Etude, Projet
from backend.orchestrator import apply_project_state_patch_v1
from backend.schemas import AddressUpdate, ClientCreate
from backend.services import create_client, update_project_address


class GoogleSheetsProspectsError(RuntimeError):
	"""Raised when Google Sheets prospects integration cannot complete a request."""


TRACKING_COLUMNS = [
	"SCTD_Status",
	"SCTD_Imported",
	"SCTD_ImportedAt",
	"SCTD_ClientId",
	"SCTD_ProjectId",
	"SCTD_Notes",
]

PHASE_ALLOWED = {"Monophasee", "Triphasee", "Je ne sais pas"}
ROOF_ALLOWED = {"Tuile", "Ardoise", "Bac acier", "Toit plat", "Autre", "Je ne sais pas"}
SHEETS_CACHE_TTL_SECONDS = 60
SHEETS_RATE_LIMIT_BACKOFF_SECONDS = (5, 15, 30)
SHEETS_RATE_LIMIT_MESSAGE = "Google Sheets est temporairement limite. Nouvelle tentative dans quelques instants."

_SHEETS_CACHE_LOCK = threading.RLock()
_SHEETS_CACHE: dict[str, Any] = {
	"payload": None,
	"prospects": None,
	"expires_at": 0.0,
}


def _utc_now() -> datetime:
	return datetime.now(timezone.utc)


def _iso_utc_now() -> str:
	return _utc_now().isoformat()


def _normalize_text(value: Any) -> str:
	return str(value or "").strip()


def _normalize_key(value: Any) -> str:
	text = unicodedata.normalize("NFKD", _normalize_text(value))
	text = "".join(ch for ch in text if not unicodedata.combining(ch))
	text = text.lower()
	text = re.sub(r"[^a-z0-9]+", " ", text)
	return " ".join(text.split())


def _normalize_match_text(value: Any) -> str:
	return _normalize_key(value)


def _normalize_phone(value: Any) -> str:
	raw = re.sub(r"[^0-9+]", "", _normalize_text(value))
	if raw.startswith("00"):
		raw = "+" + raw[2:]
	if raw.startswith("0") and len(raw) == 10 and raw[1] in {"6", "7"}:
		return "+33" + raw[1:]
	if raw.startswith("+33") and len(raw) == 12 and raw[3] in {"6", "7"}:
		return raw
	if raw.startswith("+") and len(raw) >= 8:
		return raw
	if len(raw) == 10 and raw.startswith(("06", "07")):
		return "+33" + raw[1:]
	return raw


def _normalize_email(value: Any) -> str | None:
	email = _normalize_text(value).lower()
	return email or None


def _normalize_consumption(value: Any) -> int | None:
	raw = _normalize_text(value).replace(" ", "").replace(",", ".")
	if not raw:
		return None
	try:
		number = float(raw)
	except ValueError:
		return None
	if number <= 0:
		return None
	return int(round(number))


def _normalize_roof(value: Any) -> str | None:
	key = _normalize_key(value)
	if not key:
		return None
	mapping = {
		"tuile": "Tuile",
		"ardoise": "Ardoise",
		"bac acier": "Bac acier",
		"toiture plate": "Toit plat",
		"toit plat": "Toit plat",
		"autre": "Autre",
		"je ne sais pas": "Je ne sais pas",
		"ne sais pas": "Je ne sais pas",
		"incertain": "Je ne sais pas",
	}
	resolved = mapping.get(key)
	if resolved in ROOF_ALLOWED:
		return resolved
	return None


def _normalize_phase(value: Any) -> str | None:
	key = _normalize_key(value)
	if not key:
		return None
	mapping = {
		"monophase": "Monophasee",
		"triphase": "Triphasee",
		"je ne sais pas": "Je ne sais pas",
		"ne sais pas": "Je ne sais pas",
		"inconnu": "Je ne sais pas",
	}
	resolved = mapping.get(key)
	if resolved in PHASE_ALLOWED:
		return resolved
	return None


def _extract_postal_city(address: str) -> tuple[str | None, str | None]:
	text = _normalize_text(address)
	if not text:
		return None, None
	match = re.search(r"\b(\d{5})\b\s*([A-Za-zÀ-ÖØ-öø-ÿ'\- ]+)$", text)
	if not match:
		return None, None
	postal = _normalize_text(match.group(1))
	city = _normalize_text(match.group(2))
	return postal or None, city or None


def _slug(text: str) -> str:
	return re.sub(r"[^a-z0-9]", "", _normalize_key(text))


def _column_label(index_zero_based: int) -> str:
	index = int(index_zero_based)
	label = ""
	while index >= 0:
		index, remainder = divmod(index, 26)
		label = chr(65 + remainder) + label
		index -= 1
	return label


def _hashed_stable_id(sheet_id: str, sheet_title: str, row_number: int, timestamp_value: str) -> str:
	seed = f"{sheet_id}|{sheet_title}|{row_number}|{timestamp_value}"
	return str(uuid5(NAMESPACE_URL, seed))


def _ensure_configured() -> None:
	if not settings.google_prospects_sync_enabled:
		raise GoogleSheetsProspectsError("Synchronisation Google Prospects desactivee.")
	if not settings.google_prospects_sheet_id:
		raise GoogleSheetsProspectsError("GOOGLE_PROSPECTS_SHEET_ID manquant.")
	if not settings.google_prospects_service_account_file:
		raise GoogleSheetsProspectsError("GOOGLE_PROSPECTS_SERVICE_ACCOUNT_FILE manquant.")
	if not Path(settings.google_prospects_service_account_file).exists():
		raise GoogleSheetsProspectsError("Fichier compte de service introuvable.")


def _status_from_http_error(error: HttpError) -> int:
	return int(getattr(error, "status_code", None) or getattr(error.resp, "status", 502) or 502)


def _is_sheets_rate_limited(error: HttpError, status: int | None = None) -> bool:
	resolved = int(status or _status_from_http_error(error))
	if resolved == 429:
		return True
	text = _normalize_text(error)
	upper = text.upper()
	return "RATE_LIMIT_EXCEEDED" in upper or "QUOTA" in upper


def _cached_snapshot(*, allow_expired: bool = False) -> tuple[dict[str, Any], list[dict[str, Any]]] | None:
	now = time.monotonic()
	with _SHEETS_CACHE_LOCK:
		payload = _SHEETS_CACHE.get("payload")
		prospects = _SHEETS_CACHE.get("prospects")
		expires_at = float(_SHEETS_CACHE.get("expires_at") or 0.0)
		if not payload or prospects is None:
			return None
		if allow_expired or now < expires_at:
			return payload, list(prospects)
	return None


def _store_cached_snapshot(payload: dict[str, Any], prospects: list[dict[str, Any]]) -> None:
	with _SHEETS_CACHE_LOCK:
		_SHEETS_CACHE["payload"] = payload
		_SHEETS_CACHE["prospects"] = list(prospects)
		_SHEETS_CACHE["expires_at"] = time.monotonic() + SHEETS_CACHE_TTL_SECONDS


def _invalidate_cached_snapshot() -> None:
	with _SHEETS_CACHE_LOCK:
		_SHEETS_CACHE["payload"] = None
		_SHEETS_CACHE["prospects"] = None
		_SHEETS_CACHE["expires_at"] = 0.0


def _sheets_service():
	_ensure_configured()
	creds = Credentials.from_service_account_file(
		settings.google_prospects_service_account_file,
		scopes=["https://www.googleapis.com/auth/spreadsheets"],
	)
	return build("sheets", "v4", credentials=creds, cache_discovery=False)


def _service_account_token(*, scopes: list[str]) -> str:
	creds = Credentials.from_service_account_file(
		settings.google_prospects_service_account_file,
		scopes=scopes,
	)
	creds.refresh(Request())
	token = _normalize_text(creds.token)
	if not token:
		raise GoogleSheetsProspectsError("Impossible d'obtenir un jeton OAuth service account.")
	return token


def _fetch_csv_export_fallback(*, spreadsheet_id: str, gid: str) -> dict[str, Any]:
	token = _service_account_token(scopes=["https://www.googleapis.com/auth/drive.readonly"])
	url = f"https://docs.google.com/spreadsheets/d/{spreadsheet_id}/export?format=csv&gid={gid}"
	response = None
	for attempt in range(len(SHEETS_RATE_LIMIT_BACKOFF_SECONDS) + 1):
		response = requests.get(url, headers={"Authorization": f"Bearer {token}"}, timeout=30)
		status_code = int(response.status_code)
		if status_code < 400:
			break
		if status_code == 429:
			if attempt < len(SHEETS_RATE_LIMIT_BACKOFF_SECONDS):
				time.sleep(SHEETS_RATE_LIMIT_BACKOFF_SECONDS[attempt])
				continue
			raise GoogleSheetsProspectsError(SHEETS_RATE_LIMIT_MESSAGE)
		raise GoogleSheetsProspectsError(
			f"Lecture export CSV Google Sheets impossible (HTTP {status_code}). Activez Sheets API pour lecture/ecriture complete."
		)

	if response is None:
		raise GoogleSheetsProspectsError("Lecture export CSV Google Sheets impossible.")

	raw = response.content.decode("utf-8-sig", errors="replace")
	rows = list(csv.reader(io.StringIO(raw)))
	headers = rows[0] if rows else []
	row_count = len(rows)
	column_count = max((len(row) for row in rows), default=0)
	sheet_title = _normalize_text(settings.google_prospects_sheet_name) or f"gid:{gid}"

	return {
		"service": None,
		"spreadsheetId": spreadsheet_id,
		"spreadsheetTitle": _normalize_text(settings.google_prospects_sheet_name) or "Google Sheet (API metadata indisponible)",
		"sheetTitle": sheet_title,
		"sheetGid": int(gid or 0),
		"headers": [str(item) for item in headers],
		"rows": rows,
		"rowCount": row_count,
		"columnCount": column_count,
		"httpStatus": 200,
		"readMode": "csv_export_fallback",
	}


def _select_sheet(metadata: dict[str, Any]) -> dict[str, Any]:
	sheets = metadata.get("sheets") if isinstance(metadata.get("sheets"), list) else []
	if not sheets:
		raise GoogleSheetsProspectsError("Aucun onglet disponible dans Google Sheets.")

	expected_gid = _normalize_text(settings.google_prospects_sheet_gid)
	expected_name = _normalize_text(settings.google_prospects_sheet_name)

	if expected_name:
		for sheet in sheets:
			props = sheet.get("properties") if isinstance(sheet.get("properties"), dict) else {}
			if _normalize_text(props.get("title")) == expected_name:
				return sheet

	if expected_gid:
		for sheet in sheets:
			props = sheet.get("properties") if isinstance(sheet.get("properties"), dict) else {}
			if str(props.get("sheetId")) == expected_gid:
				return sheet

	return sheets[0]


def _fetch_sheet_matrix() -> dict[str, Any]:
	service = _sheets_service()
	spreadsheet_id = settings.google_prospects_sheet_id
	expected_gid = _normalize_text(settings.google_prospects_sheet_gid) or "0"
	meta: dict[str, Any] | None = None
	for attempt in range(len(SHEETS_RATE_LIMIT_BACKOFF_SECONDS) + 1):
		try:
			meta = service.spreadsheets().get(spreadsheetId=spreadsheet_id, includeGridData=False).execute()
			break
		except HttpError as error:
			status = _status_from_http_error(error)
			if int(status) == 403:
				return _fetch_csv_export_fallback(spreadsheet_id=spreadsheet_id, gid=expected_gid)
			if _is_sheets_rate_limited(error, status=status):
				if attempt < len(SHEETS_RATE_LIMIT_BACKOFF_SECONDS):
					time.sleep(SHEETS_RATE_LIMIT_BACKOFF_SECONDS[attempt])
					continue
				raise GoogleSheetsProspectsError(SHEETS_RATE_LIMIT_MESSAGE) from None
			raise GoogleSheetsProspectsError(f"Google Sheets metadata HTTP {status}: {error}") from None
	if not isinstance(meta, dict):
		raise GoogleSheetsProspectsError("Lecture metadata Google Sheets impossible.")

	sheet = _select_sheet(meta)
	props = sheet.get("properties") if isinstance(sheet.get("properties"), dict) else {}
	title = _normalize_text(props.get("title"))
	gid = int(props.get("sheetId") or 0)

	values_payload: dict[str, Any] | None = None
	for attempt in range(len(SHEETS_RATE_LIMIT_BACKOFF_SECONDS) + 1):
		try:
			values_payload = service.spreadsheets().values().get(
				spreadsheetId=spreadsheet_id,
				range=f"'{title}'!A:ZZ",
				majorDimension="ROWS",
			).execute()
			break
		except HttpError as error:
			status = _status_from_http_error(error)
			if _is_sheets_rate_limited(error, status=status):
				if attempt < len(SHEETS_RATE_LIMIT_BACKOFF_SECONDS):
					time.sleep(SHEETS_RATE_LIMIT_BACKOFF_SECONDS[attempt])
					continue
				raise GoogleSheetsProspectsError(SHEETS_RATE_LIMIT_MESSAGE) from None
			raise GoogleSheetsProspectsError(f"Google Sheets values HTTP {status}: {error}") from None
	if not isinstance(values_payload, dict):
		raise GoogleSheetsProspectsError("Lecture valeurs Google Sheets impossible.")

	values = values_payload.get("values") if isinstance(values_payload.get("values"), list) else []
	headers = values[0] if values else []
	row_count = len(values)
	column_count = max((len(row) for row in values), default=0)

	return {
		"service": service,
		"spreadsheetId": spreadsheet_id,
		"spreadsheetTitle": _normalize_text(meta.get("properties", {}).get("title")),
		"sheetTitle": title,
		"sheetGid": gid,
		"headers": [str(item) for item in headers],
		"rows": values,
		"rowCount": row_count,
		"columnCount": column_count,
		"httpStatus": 200,
		"readMode": "sheets_api",
	}


def get_sheet_status() -> dict[str, Any]:
	payload, _ = _load_prospects(force_refresh=False)
	return {
		"ok": True,
		"httpStatus": payload["httpStatus"],
		"spreadsheetId": payload["spreadsheetId"],
		"spreadsheetTitle": payload["spreadsheetTitle"],
		"sheet": {
			"gid": payload["sheetGid"],
			"title": payload["sheetTitle"],
		},
		"rowCount": payload["rowCount"],
		"columnCount": payload["columnCount"],
		"headers": payload["headers"],
		"readMode": payload.get("readMode") or "sheets_api",
		"cacheTtlSeconds": SHEETS_CACHE_TTL_SECONDS,
	}


def _header_index(headers: list[str]) -> dict[str, int]:
	return {_normalize_text(h): i for i, h in enumerate(headers)}


def _find_column_by_tokens(headers: list[str], *tokens: str) -> int | None:
	for idx, header in enumerate(headers):
		key = _normalize_key(header)
		if all(token in key for token in tokens):
			return idx
	return None


def _build_field_map(headers: list[str]) -> dict[str, int | None]:
	return {
		"timestamp": _find_column_by_tokens(headers, "horodateur") or _find_column_by_tokens(headers, "timestamp"),
		"lastName": _find_column_by_tokens(headers, "nom"),
		"firstName": _find_column_by_tokens(headers, "prenom"),
		"address": _find_column_by_tokens(headers, "adresse"),
		"email": _find_column_by_tokens(headers, "mail") or _find_column_by_tokens(headers, "email"),
		"phone": _find_column_by_tokens(headers, "telephone") or _find_column_by_tokens(headers, "phone"),
		"consumption": _find_column_by_tokens(headers, "consommation"),
		"roof": _find_column_by_tokens(headers, "toiture"),
		"phase": _find_column_by_tokens(headers, "compteur")
		or _find_column_by_tokens(headers, "installation", "electrique")
		or _find_column_by_tokens(headers, "phase"),
		"comment": _find_column_by_tokens(headers, "commentaire") or _find_column_by_tokens(headers, "contraintes"),
		"sctdStatus": _find_column_by_tokens(headers, "sctd", "status"),
		"sctdImported": _find_column_by_tokens(headers, "sctd", "imported"),
		"sctdImportedAt": _find_column_by_tokens(headers, "sctd", "importedat"),
		"sctdClientId": _find_column_by_tokens(headers, "sctd", "clientid"),
		"sctdProjectId": _find_column_by_tokens(headers, "sctd", "projectid"),
		"sctdNotes": _find_column_by_tokens(headers, "sctd", "notes"),
	}


def _row_value(row: list[Any], index: int | None) -> str:
	if index is None or index < 0 or index >= len(row):
		return ""
	return _normalize_text(row[index])


def _is_imported(flag: str) -> bool:
	return _normalize_key(flag) in {"oui", "yes", "true", "1"}


def _prospect_from_row(
	*,
	spreadsheet_id: str,
	sheet_title: str,
	headers: list[str],
	row: list[str],
	row_number: int,
) -> dict[str, Any]:
	mapping = _build_field_map(headers)
	timestamp_raw = _row_value(row, mapping.get("timestamp"))
	stable_id = _hashed_stable_id(spreadsheet_id, sheet_title, row_number, timestamp_raw)

	first_name = _row_value(row, mapping.get("firstName"))
	last_name = _row_value(row, mapping.get("lastName"))
	address = _row_value(row, mapping.get("address"))
	email = _normalize_email(_row_value(row, mapping.get("email")))
	phone_input = _row_value(row, mapping.get("phone"))
	phone_normalized = _normalize_phone(phone_input)
	consumption = _normalize_consumption(_row_value(row, mapping.get("consumption")))
	roof_type = _normalize_roof(_row_value(row, mapping.get("roof")))
	electrical_phase = _normalize_phase(_row_value(row, mapping.get("phase")))
	comment = _row_value(row, mapping.get("comment"))

	postal_code, city = _extract_postal_city(address)
	status = _row_value(row, mapping.get("sctdStatus")) or "Nouveau"
	imported_flag = _row_value(row, mapping.get("sctdImported"))
	imported_at = _row_value(row, mapping.get("sctdImportedAt"))
	client_id = _row_value(row, mapping.get("sctdClientId"))
	project_id = _row_value(row, mapping.get("sctdProjectId"))
	notes = _row_value(row, mapping.get("sctdNotes"))

	return {
		"id": stable_id,
		"source": "google_sheets",
		"sheet_row_number": row_number,
		"created_at": timestamp_raw,
		"status": status,
		"imported_into_sctd": _is_imported(imported_flag),
		"imported_at": imported_at or None,
		"sctd_client_id": client_id or None,
		"sctd_project_id": project_id or None,
		"first_name": first_name,
		"last_name": last_name,
		"name": f"{first_name} {last_name}".strip(),
		"address": address,
		"postal_code": postal_code,
		"city": city,
		"email": email,
		"phone": phone_input,
		"phone_normalized": phone_normalized,
		"annual_consumption_kwh": consumption,
		"roof_type": roof_type,
		"electrical_phase": electrical_phase,
		"comment": comment,
		"sctd_notes": notes,
	}


def _prospects_from_payload(payload: dict[str, Any]) -> list[dict[str, Any]]:
	headers = payload["headers"]
	rows = payload["rows"]
	prospects: list[dict[str, Any]] = []
	for idx, row in enumerate(rows[1:], start=2):
		if not any(_normalize_text(cell) for cell in row):
			continue
		prospects.append(
			_prospect_from_row(
				spreadsheet_id=payload["spreadsheetId"],
				sheet_title=payload["sheetTitle"],
				headers=headers,
				row=row,
				row_number=idx,
			)
		)
	return prospects


def _load_prospects(*, force_refresh: bool = False) -> tuple[dict[str, Any], list[dict[str, Any]]]:
	if not force_refresh:
		cached = _cached_snapshot(allow_expired=False)
		if cached is not None:
			return cached

	try:
		payload = _fetch_sheet_matrix()
	except GoogleSheetsProspectsError as error:
		if SHEETS_RATE_LIMIT_MESSAGE in _normalize_text(error):
			cached = _cached_snapshot(allow_expired=True)
			if cached is not None:
				return cached
		raise

	prospects = _prospects_from_payload(payload)
	_store_cached_snapshot(payload, prospects)
	return payload, prospects


def _ensure_tracking_columns(payload: dict[str, Any]) -> dict[str, Any]:
	if payload.get("service") is None:
		raise GoogleSheetsProspectsError(
			"Google Sheets API desactivee: lecture seule active via export CSV. "
			"Activez l'API Sheets pour creer/metre a jour les colonnes SCTD."
		)
	headers = list(payload["headers"])
	missing = [col for col in TRACKING_COLUMNS if col not in headers]
	if not missing:
		return payload

	service = payload["service"]
	spreadsheet_id = payload["spreadsheetId"]
	sheet_title = payload["sheetTitle"]
	merged_headers = headers + missing
	end_col = _column_label(len(merged_headers) - 1)
	for attempt in range(len(SHEETS_RATE_LIMIT_BACKOFF_SECONDS) + 1):
		try:
			service.spreadsheets().values().update(
				spreadsheetId=spreadsheet_id,
				range=f"'{sheet_title}'!A1:{end_col}1",
				valueInputOption="RAW",
				body={"values": [merged_headers]},
			).execute()
			break
		except HttpError as error:
			status = _status_from_http_error(error)
			if _is_sheets_rate_limited(error, status=status):
				if attempt < len(SHEETS_RATE_LIMIT_BACKOFF_SECONDS):
					time.sleep(SHEETS_RATE_LIMIT_BACKOFF_SECONDS[attempt])
					continue
				raise GoogleSheetsProspectsError(SHEETS_RATE_LIMIT_MESSAGE) from None
			raise GoogleSheetsProspectsError(f"Google Sheets update headers HTTP {status}: {error}") from None
	_invalidate_cached_snapshot()
	refreshed = _fetch_sheet_matrix()
	return refreshed


def list_new_prospects(*, status_filter: str | None = None, limit: int = 100) -> dict[str, Any]:
	payload, prospects = _load_prospects()
	rows = prospects
	if status_filter:
		wanted = _normalize_key(status_filter)
		rows = [row for row in rows if _normalize_key(row.get("status")) == wanted]

	rows = sorted(rows, key=lambda item: int(item.get("sheet_row_number") or 0), reverse=True)
	rows = rows[: max(1, min(int(limit or 100), 500))]

	return {
		"rows": rows,
		"count": len(rows),
		"syncedAt": _iso_utc_now(),
		"sheet": {
			"title": payload["sheetTitle"],
			"gid": payload["sheetGid"],
			"spreadsheetTitle": payload["spreadsheetTitle"],
		},
	}


def get_prospect(prospect_id: str) -> dict[str, Any]:
	target = _normalize_text(prospect_id)
	if not target:
		raise GoogleSheetsProspectsError("prospect_id manquant.")
	_, prospects = _load_prospects()
	for row in prospects:
		if _normalize_text(row.get("id")) == target:
			return row
	raise LookupError("Prospect introuvable.")


def _update_sheet_cells(payload: dict[str, Any], row_number: int, updates: dict[str, str]) -> None:
	if payload.get("service") is None:
		raise GoogleSheetsProspectsError(
			"Google Sheets API desactivee: impossible d'ecrire les statuts SCTD en mode lecture seule."
		)
	headers = payload["headers"]
	sheet_title = payload["sheetTitle"]
	spreadsheet_id = payload["spreadsheetId"]
	service = payload["service"]
	header_map = _header_index(headers)

	data: list[dict[str, Any]] = []
	for key, value in updates.items():
		column_index = header_map.get(key)
		if column_index is None:
			continue
		col = _column_label(column_index)
		data.append(
			{
				"range": f"'{sheet_title}'!{col}{row_number}",
				"values": [[_normalize_text(value)]],
			}
		)
	if not data:
		return

	for attempt in range(len(SHEETS_RATE_LIMIT_BACKOFF_SECONDS) + 1):
		try:
			service.spreadsheets().values().batchUpdate(
				spreadsheetId=spreadsheet_id,
				body={
					"valueInputOption": "RAW",
					"data": data,
				},
			).execute()
			_invalidate_cached_snapshot()
			return
		except HttpError as error:
			status = _status_from_http_error(error)
			if _is_sheets_rate_limited(error, status=status):
				if attempt < len(SHEETS_RATE_LIMIT_BACKOFF_SECONDS):
					time.sleep(SHEETS_RATE_LIMIT_BACKOFF_SECONDS[attempt])
					continue
				raise GoogleSheetsProspectsError(SHEETS_RATE_LIMIT_MESSAGE) from None
			raise GoogleSheetsProspectsError(f"Google Sheets update values HTTP {status}: {error}") from None


def _find_prospect_by_id(prospects: list[dict[str, Any]], prospect_id: str) -> dict[str, Any] | None:
	target = _normalize_text(prospect_id)
	if not target:
		return None
	for row in prospects:
		if _normalize_text(row.get("id")) == target:
			return row
	return None


def update_prospect_status(prospect_id: str, *, status_value: str, note: str | None = None) -> dict[str, Any]:
	payload, prospects = _load_prospects(force_refresh=False)
	payload = _ensure_tracking_columns(payload)
	current = _find_prospect_by_id(prospects, prospect_id)
	if not current:
		raise LookupError("Prospect introuvable pour mise a jour.")

	updates = {
		"SCTD_Status": _normalize_text(status_value),
	}
	if note is not None:
		updates["SCTD_Notes"] = _normalize_text(note)
	_update_sheet_cells(payload, int(current["sheet_row_number"]), updates)

	updated = dict(current)
	updated["status"] = _normalize_text(status_value)
	if note is not None:
		updated["sctd_notes"] = _normalize_text(note)
	return updated


def delete_prospect_request(prospect_id: str, *, note: str | None = None) -> dict[str, Any]:
	"""Soft-delete a prospect request by moving it to 'Sans suite'."""
	return update_prospect_status(
		prospect_id,
		status_value="Sans suite",
		note=note if note is not None else "Suppression depuis la liste des demandes recues",
	)


def mark_prospect_imported(
	prospect_id: str,
	*,
	sctd_client_id: str,
	sctd_project_id: str,
	payload: dict[str, Any] | None = None,
	current_prospect: dict[str, Any] | None = None,
) -> dict[str, Any]:
	working_payload, prospects = _load_prospects(force_refresh=False)
	if isinstance(payload, dict):
		working_payload = payload
	working_payload = _ensure_tracking_columns(working_payload)
	current = current_prospect or _find_prospect_by_id(prospects, prospect_id)
	if not current:
		raise LookupError("Prospect introuvable pour marquage importe.")

	imported_at = _iso_utc_now()
	updates = {
		"SCTD_Status": "Converti",
		"SCTD_Imported": "OUI",
		"SCTD_ImportedAt": imported_at,
		"SCTD_ClientId": _normalize_text(sctd_client_id),
		"SCTD_ProjectId": _normalize_text(sctd_project_id),
	}
	_update_sheet_cells(working_payload, int(current["sheet_row_number"]), updates)

	updated = dict(current)
	updated["status"] = "Converti"
	updated["imported_into_sctd"] = True
	updated["imported_at"] = imported_at
	updated["sctd_client_id"] = _normalize_text(sctd_client_id) or None
	updated["sctd_project_id"] = _normalize_text(sctd_project_id) or None
	return updated


def _extract_primary_project(client: Client) -> Projet | None:
	if client.projets:
		return client.projets[0]
	if client.etudes and client.etudes[0].projet:
		return client.etudes[0].projet
	return None


def _build_duplicate_candidates(db: Session, prospect: dict[str, Any]) -> list[dict[str, Any]]:
	rows = db.execute(
		select(Client)
		.options(joinedload(Client.projets).joinedload(Projet.adresse_site), joinedload(Client.etudes).joinedload(Etude.projet).joinedload(Projet.adresse_site))
	).unique().scalars().all()

	wanted_email = _normalize_match_text(prospect.get("email"))
	wanted_phone = _normalize_phone(prospect.get("phone"))
	wanted_name = _normalize_match_text(f"{prospect.get('first_name') or ''} {prospect.get('last_name') or ''}")
	wanted_address = _normalize_match_text(prospect.get("address"))

	candidates: list[dict[str, Any]] = []
	for client in rows:
		client_email = _normalize_match_text(client.email_principal)
		client_phone = _normalize_phone(client.telephone_principal)
		client_name = _normalize_match_text(f"{client.prenom or ''} {client.nom or ''}")
		project = _extract_primary_project(client)
		address = project.adresse_site if project and project.adresse_site else None
		client_address = _normalize_match_text(
			" ".join(
				part for part in [
					address.ligne_principale if address else "",
					address.code_postal if address else "",
					address.commune if address else "",
				] if _normalize_text(part)
			)
		)

		reasons: list[str] = []
		if wanted_email and client_email and wanted_email == client_email:
			reasons.append("email_exact")
		if wanted_phone and client_phone and wanted_phone == client_phone:
			reasons.append("phone_exact")
		if wanted_name and client_name and wanted_name == client_name and wanted_address and client_address and wanted_address == client_address:
			reasons.append("name_address_exact")

		if not reasons:
			continue

		candidates.append(
			{
				"clientId": client.id,
				"clientReference": client.reference,
				"fullName": f"{_normalize_text(client.prenom)} {_normalize_text(client.nom)}".strip() or _normalize_text(client.nom),
				"email": client.email_principal or "",
				"phone": client.telephone_principal or "",
				"projectId": project.id if project else None,
				"projectReference": project.reference if project else None,
				"reasons": reasons,
			}
		)

	return candidates


def _set_client_profile_from_prospect(db: Session, client_id: str, prospect: dict[str, Any]) -> None:
	profile = db.execute(select(CrmClientProfile).where(CrmClientProfile.client_id == client_id).limit(1)).scalar_one_or_none()
	if profile is None:
		profile = CrmClientProfile(client_id=client_id)
		db.add(profile)

	profile.annual_consumption_kwh = int(prospect["annual_consumption_kwh"]) if prospect.get("annual_consumption_kwh") else None
	profile.housing_type = prospect.get("roof_type") or profile.housing_type
	profile.meter_type = prospect.get("electrical_phase") or profile.meter_type
	note_parts = [
		_normalize_text(prospect.get("comment")),
		f"Toiture: {prospect.get('roof_type')}" if prospect.get("roof_type") else "",
		f"Phase: {prospect.get('electrical_phase')}" if prospect.get("electrical_phase") else "",
		"Source prospect: Google Sheets",
	]
	merged_note = "\n".join(part for part in note_parts if _normalize_text(part))
	if merged_note:
		profile.notes = merged_note
	profile.lead_origin = "Google Sheets"
	profile.last_updated_by = "google-prospects-sync"
	profile.date_modification = _utc_now()
	db.flush()


def _patch_project_state_from_prospect(db: Session, project_id: str, prospect: dict[str, Any]) -> None:
	annual = prospect.get("annual_consumption_kwh")
	changes: dict[str, Any] = {
		"crm": {
			"annualConsumptionKwh": annual,
			"client": {
				"firstName": prospect.get("first_name") or "",
				"lastName": prospect.get("last_name") or "",
				"address": prospect.get("address") or "",
				"postalCode": prospect.get("postal_code") or "",
				"city": prospect.get("city") or "",
				"email": prospect.get("email") or "",
				"phone": prospect.get("phone") or "",
			},
		},
		"study": {
			"annualConsumptionKwh": annual,
			"roofType": prospect.get("roof_type") or None,
			"electricalPhase": prospect.get("electrical_phase") or None,
			"comment": prospect.get("comment") or None,
		},
	}

	apply_project_state_patch_v1(
		db,
		project_id=project_id,
		source_module="crm-prospects-google-sheets",
		event_type="crm.prospect.converted",
		actor="system",
		changes=changes,
		payload={
			"prospectSource": "google_sheets",
			"prospectId": prospect.get("id"),
		},
	)


def convert_prospect_to_client(
	db: Session,
	*,
	prospect_id: str,
	force_create: bool = False,
) -> dict[str, Any]:
	matrix, prospects = _load_prospects(force_refresh=False)
	if matrix.get("service") is None:
		raise GoogleSheetsProspectsError(
			"Conversion bloquee: Google Sheets API est desactivee. "
			"Activez l'API Sheets pour ecrire SCTD_Status/SCTD_ClientId/SCTD_ProjectId."
		)

	prospect = _find_prospect_by_id(prospects, prospect_id)
	if not prospect:
		raise LookupError("Prospect introuvable.")

	if prospect.get("imported_into_sctd") and prospect.get("sctd_project_id"):
		return {
			"ok": True,
			"requiresDecision": False,
			"alreadyConverted": True,
			"client": {
				"clientId": prospect.get("sctd_client_id"),
				"projectId": prospect.get("sctd_project_id"),
			},
			"prospect": prospect,
			"duplicates": [],
		}

	duplicates = _build_duplicate_candidates(db, prospect)
	if duplicates and not force_create:
		return {
			"ok": False,
			"requiresDecision": True,
			"reason": "duplicates_detected",
			"duplicates": duplicates,
			"prospect": prospect,
		}

	payload = ClientCreate(
		type_client=ClientType.PARTICULIER,
		nom=prospect.get("last_name") or "Prospect",
		prenom=prospect.get("first_name") or None,
		raison_sociale=None,
		email_principal=prospect.get("email") or None,
		telephone_principal=prospect.get("phone") or None,
	)
	created_client = create_client(db, payload)

	project = _extract_primary_project(created_client)
	if project and any([prospect.get("address"), prospect.get("postal_code"), prospect.get("city")]):
		update_project_address(
			db,
			project.id,
			AddressUpdate(
				ligne_principale=prospect.get("address") or None,
				code_postal=prospect.get("postal_code") or None,
				commune=prospect.get("city") or None,
				pays="France",
			),
		)

	_set_client_profile_from_prospect(db, created_client.id, prospect)

	if project:
		_patch_project_state_from_prospect(db, project.id, prospect)
	db.commit()
	db.refresh(created_client)

	project = _extract_primary_project(created_client)
	imported = mark_prospect_imported(
		prospect_id,
		sctd_client_id=created_client.id,
		sctd_project_id=project.id if project else "",
		payload=matrix,
		current_prospect=prospect,
	)

	return {
		"ok": True,
		"requiresDecision": False,
		"client": {
			"clientId": created_client.id,
			"clientReference": created_client.reference,
			"projectId": project.id if project else None,
			"projectReference": project.reference if project else None,
		},
		"prospect": imported,
		"duplicates": duplicates,
	}


def prospects_counts() -> dict[str, Any]:
	payload, rows = _load_prospects()
	counts = {
		"total": len(rows),
		"imported": 0,
		"new": 0,
		"in_progress": 0,
		"converted": 0,
		"to_call": 0,
		"contacted": 0,
		"study_created": 0,
		"without_follow_up": 0,
	}

	for row in rows:
		status_key = _normalize_key(row.get("status"))
		if row.get("imported_into_sctd"):
			counts["imported"] += 1
		if status_key in {"nouveau", "new", ""}:
			counts["new"] += 1
		elif status_key in {"a rappeler", "a rappelee", "en cours", "in progress", "inprogress"}:
			counts["in_progress"] += 1
		elif status_key in {"converti", "converted", "etude creee"}:
			counts["converted"] += 1

		if status_key in {"a rappeler", "a rappelee"}:
			counts["to_call"] += 1
		if status_key in {"contacte", "contactee", "contacted"}:
			counts["contacted"] += 1
		if status_key in {"converti", "etude creee", "study created"}:
			counts["study_created"] += 1
		if status_key in {"sans suite", "archive", "archived"}:
			counts["without_follow_up"] += 1

	return {
		"counts": counts,
		"syncedAt": _iso_utc_now(),
		"sheet": {
			"title": payload["sheetTitle"],
			"gid": payload["sheetGid"],
			"spreadsheetTitle": payload["spreadsheetTitle"],
		},
	}


def get_first_response_snapshot() -> dict[str, Any]:
	_, rows = _load_prospects()
	first = rows[0] if rows else None
	if not first:
		return {"ok": True, "first": None}
	return {
		"ok": True,
		"first": {
			"Nom": first.get("last_name") or "",
			"Prenom": first.get("first_name") or "",
			"Adresse": first.get("address") or "",
			"Telephone": first.get("phone") or "",
			"Mail": first.get("email") or "",
			"Consommation": first.get("annual_consumption_kwh"),
			"Toiture": first.get("roof_type"),
			"Phase": first.get("electrical_phase"),
		},
	}
