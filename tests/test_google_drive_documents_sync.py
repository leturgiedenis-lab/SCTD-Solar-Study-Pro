from __future__ import annotations

import json
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import backend.google_drive_documents as drive_docs


def _configure_state_file(monkeypatch, tmp_path: Path) -> Path:
    products_root = tmp_path / "products"
    products_root.mkdir(parents=True, exist_ok=True)
    state_path = products_root / "google_drive_documents_oauth.json"
    monkeypatch.setattr(drive_docs, "PRODUCTS_ROOT", products_root)
    monkeypatch.setattr(drive_docs, "GOOGLE_DRIVE_STATE_PATH", state_path)
    monkeypatch.setattr(drive_docs, "_google_drive_folder_id", lambda: "folder-test-123")
    monkeypatch.setattr(drive_docs, "_assert_oauth_configured", lambda: None)
    monkeypatch.setattr(drive_docs, "_assert_folder_configured", lambda: None)
    monkeypatch.setattr(drive_docs, "_refresh_access_token_if_needed", lambda state: {"access_token": "token"})
    return state_path


def _catalog_store(monkeypatch, initial_products: list[dict] | None = None) -> dict[str, list[dict]]:
    holder = {"products": list(initial_products or [])}

    def load_catalog() -> dict:
        return {"products": holder["products"]}

    def save_catalog(payload: dict) -> dict:
        holder["products"] = list(payload.get("products") or [])
        return payload

    monkeypatch.setattr(drive_docs, "load_catalog_v1", load_catalog)
    monkeypatch.setattr(drive_docs, "save_catalog_v1", save_catalog)
    return holder


def test_build_authorization_url_uses_offline_access(monkeypatch):
    monkeypatch.setattr(drive_docs, "_google_drive_client_id", lambda: "client-id")
    monkeypatch.setattr(drive_docs, "_google_drive_redirect_uri", lambda: "http://127.0.0.1:8000/api/products/v1/resources/google-drive/callback")

    url = drive_docs._build_authorization_url("state-123")
    parsed = urlparse(url)
    query = parse_qs(parsed.query)

    assert parsed.scheme == "https"
    assert query["access_type"] == ["offline"]
    assert query["state"] == ["state-123"]
    assert "https://www.googleapis.com/auth/drive.readonly" in query["scope"][0]


def test_sync_google_drive_creates_new_review_resource(monkeypatch, tmp_path):
    _configure_state_file(monkeypatch, tmp_path)
    holder = _catalog_store(monkeypatch)
    monkeypatch.setattr(
        drive_docs,
        "_list_drive_folder_files",
        lambda access_token, folder_id: [
            {
                "id": "file-001",
                "name": "Guide Batteries.pdf",
                "mimeType": "application/pdf",
                "size": "12345",
                "modifiedTime": "2026-08-06T10:00:00Z",
                "createdTime": "2026-08-06T09:00:00Z",
                "md5Checksum": "md5-001",
                "webViewLink": "https://drive.google.com/file/d/file-001/view",
                "permissions": [{"type": "anyone", "role": "reader", "allowFileDiscovery": False}],
            }
        ],
    )

    payload = drive_docs.sync_google_drive_documents_folder(actor="test")

    assert payload["sync"]["created"] == 1
    assert payload["documents_detected"] == 1
    assert len(holder["products"]) == 1
    created = holder["products"][0]
    assert created["sourceType"] == "google_drive"
    assert created["driveFileId"] == "file-001"
    assert created["designation"] == "Guide Batteries"
    assert created["publicUrl"] == "https://drive.google.com/file/d/file-001/view"
    assert created["active"] is False
    assert created["includeByDefault"] is False
    assert created["syncStatus"] == "synced"


def test_sync_google_drive_updates_existing_without_duplicate_and_preserves_manual_metadata(monkeypatch, tmp_path):
    _configure_state_file(monkeypatch, tmp_path)
    holder = _catalog_store(
        monkeypatch,
        initial_products=[
            {
                "productId": "drive-doc-guide-batteries-file001",
                "designation": "Titre manuel",
                "description": "Description manuelle",
                "category": "Guides validés",
                "subCategory": "Documents supplémentaires",
                "resourceType": "guide",
                "isProduct": False,
                "isResource": True,
                "active": True,
                "includeByDefault": True,
                "sourceType": "google_drive",
                "driveFileId": "file-001",
                "driveFolderId": "folder-test-123",
                "driveFileName": "Ancien nom.pdf",
                "publicUrl": "https://drive.google.com/file/d/file-001/view",
                "syncStatus": "synced",
            }
        ],
    )
    monkeypatch.setattr(
        drive_docs,
        "_list_drive_folder_files",
        lambda access_token, folder_id: [
            {
                "id": "file-001",
                "name": "Nouveau nom.pdf",
                "mimeType": "application/pdf",
                "size": "45678",
                "modifiedTime": "2026-08-06T11:00:00Z",
                "createdTime": "2026-08-06T09:00:00Z",
                "md5Checksum": "md5-updated",
                "webViewLink": "https://drive.google.com/file/d/file-001/view",
                "permissions": [{"type": "anyone", "role": "reader"}],
            }
        ],
    )

    payload = drive_docs.sync_google_drive_documents_folder(actor="test")

    assert payload["sync"]["created"] == 0
    assert payload["sync"]["updated"] == 1
    assert len(holder["products"]) == 1
    updated = holder["products"][0]
    assert updated["designation"] == "Titre manuel"
    assert updated["description"] == "Description manuelle"
    assert updated["category"] == "Guides validés"
    assert updated["driveFileName"] == "Nouveau nom.pdf"
    assert updated["checksum"] == "md5-updated"
    assert updated["active"] is True


def test_sync_google_drive_marks_private_and_missing(monkeypatch, tmp_path):
    _configure_state_file(monkeypatch, tmp_path)
    holder = _catalog_store(
        monkeypatch,
        initial_products=[
            {
                "productId": "drive-doc-public-file1",
                "designation": "Doc public",
                "subCategory": "Documents supplémentaires",
                "isProduct": False,
                "isResource": True,
                "active": True,
                "sourceType": "google_drive",
                "driveFileId": "file-001",
                "driveFolderId": "folder-test-123",
                "publicUrl": "https://drive.google.com/file/d/file-001/view",
                "syncStatus": "synced",
            },
            {
                "productId": "drive-doc-missing-file2",
                "designation": "Doc missing",
                "subCategory": "Documents supplémentaires",
                "isProduct": False,
                "isResource": True,
                "active": True,
                "sourceType": "google_drive",
                "driveFileId": "file-002",
                "driveFolderId": "folder-test-123",
                "publicUrl": "https://drive.google.com/file/d/file-002/view",
                "syncStatus": "synced",
            },
        ],
    )
    monkeypatch.setattr(
        drive_docs,
        "_list_drive_folder_files",
        lambda access_token, folder_id: [
            {
                "id": "file-001",
                "name": "Doc public.pdf",
                "mimeType": "application/pdf",
                "size": "100",
                "modifiedTime": "2026-08-06T11:00:00Z",
                "createdTime": "2026-08-06T09:00:00Z",
                "md5Checksum": "private-hash",
                "webViewLink": "https://drive.google.com/file/d/file-001/view",
                "permissions": [],
            }
        ],
    )

    payload = drive_docs.sync_google_drive_documents_folder(actor="test")

    assert payload["sync"]["private"] == 1
    assert payload["sync"]["missing"] == 1
    by_id = {entry["driveFileId"]: entry for entry in holder["products"]}
    assert by_id["file-001"]["syncStatus"] == "private"
    assert by_id["file-001"]["active"] is False
    assert by_id["file-002"]["syncStatus"] == "missing"
    assert by_id["file-002"]["active"] is False