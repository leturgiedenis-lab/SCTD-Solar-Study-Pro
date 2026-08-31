from __future__ import annotations

from backend.app import _is_internal_api, _is_local_app_host


def test_production_runtime_guard_allows_study_send_signature_workflow_v1() -> None:
    assert _is_internal_api("/api/communications/config/status") is False
    assert _is_internal_api("/api/communications/study/preview") is False
    assert _is_internal_api("/api/communications/study/send") is False
    assert _is_internal_api("/api/signature/packages") is False
    assert _is_internal_api("/api/signature/requests") is False
    assert _is_internal_api("/api/signature/public/token") is False


def test_production_runtime_guard_keeps_internal_api_blocked_v1() -> None:
    assert _is_internal_api("/api/internal/projects/123/state") is True
    assert _is_internal_api("/api/crm/clients/v1") is True


def test_production_runtime_guard_recognizes_local_internal_app_hosts_v1() -> None:
    assert _is_local_app_host("127.0.0.1") is True
    assert _is_local_app_host("localhost") is True
    assert _is_local_app_host("127.0.0.1:8000") is True
    assert _is_local_app_host("sctd-simulateur.onrender.com") is False
