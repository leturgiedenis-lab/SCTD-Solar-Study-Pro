from __future__ import annotations

from pathlib import Path
import re
import unicodedata


FRONTEND = Path(__file__).parents[1] / "frontend"
SHARED_STATUS_JS = FRONTEND / "js" / "shared" / "quoteStatus.js"
DP_WORKSPACE_JS = FRONTEND / "js" / "dp-mairie" / "DpMairieWorkspace.js"
SAVED_QUOTES_JS = FRONTEND / "js" / "study-quote" / "SavedQuotesWorkspace.js"


def _read(path: Path) -> str:
    return path.read_text(encoding="utf-8")


def _extract_set_tokens(source: str, const_name: str) -> set[str]:
    pattern = rf"const\s+{const_name}\s*=\s*new\s+Set\(\[(.*?)\]\);"
    match = re.search(pattern, source, flags=re.S)
    assert match, f"Set declaration not found: {const_name}"
    body = match.group(1)
    return set(re.findall(r'"([a-z0-9_]+)"', body))


def _normalize_raw_token(value: str | None) -> str:
    text = str(value or "")
    text = unicodedata.normalize("NFD", text)
    text = "".join(ch for ch in text if unicodedata.category(ch) != "Mn")
    text = text.lower().strip()
    token = re.sub(r"[^a-z0-9]+", "_", text)
    token = re.sub(r"_+", "_", token)
    return token.strip("_")


def _normalize_status_from_shared(status: str, shared_source: str) -> str:
    validated_tokens = _extract_set_tokens(shared_source, "VALIDATED_TOKENS")
    draft_tokens = _extract_set_tokens(shared_source, "DRAFT_TOKENS")
    cancelled_tokens = _extract_set_tokens(shared_source, "CANCELLED_TOKENS")

    token = _normalize_raw_token(status)
    if token in validated_tokens:
        return "validated"
    if token in draft_tokens:
        return "draft"
    if token in cancelled_tokens:
        return "cancelled"
    return "draft"


def _visible_in_main_lists(status: str, include_drafts: bool, shared_source: str) -> bool:
    normalized = _normalize_status_from_shared(status, shared_source)
    if normalized == "validated":
        return True
    if normalized == "draft" and include_drafts:
        return True
    return False


def _screen_projection(rows: list[dict[str, str]], include_drafts: bool, shared_source: str) -> list[tuple[str, str]]:
    visible: list[tuple[str, str]] = []
    for row in rows:
        status = row["status"]
        if _visible_in_main_lists(status, include_drafts, shared_source):
            visible.append((row["reference"], _normalize_status_from_shared(status, shared_source)))
    return visible


def test_saved_quotes_and_dp_use_central_status_function() -> None:
    dp_source = _read(DP_WORKSPACE_JS)
    saved_source = _read(SAVED_QUOTES_JS)

    assert 'import { isQuoteVisibleInMainLists } from "../shared/quoteStatus.js";' in dp_source
    assert 'import { isQuoteVisibleInMainLists, quoteStatusLabelFromLifecycle } from "../shared/quoteStatus.js";' in saved_source

    assert "function normalizeQuoteStatusForDp" not in dp_source
    assert "return isQuoteVisibleInMainLists(quote?.status || quote?.statusRaw, includeDrafts);" in dp_source
    assert "if (!isQuoteVisibleInMainLists(row.statusRaw, state.filters.includeDrafts === true)) return false;" in saved_source


def test_saved_quotes_dp_frontend_parity_for_status_filters() -> None:
    shared_source = _read(SHARED_STATUS_JS)

    dataset = [
        {"reference": "DEV-001", "status": "draft"},
        {"reference": "DEV-002", "status": "validated"},
        {"reference": "DEV-003", "status": "signed"},
        {"reference": "DEV-004", "status": "accepted"},
        {"reference": "DEV-005", "status": "cancelled"},
    ]

    # Case 1: include drafts unchecked.
    dp_unchecked = _screen_projection(dataset, include_drafts=False, shared_source=shared_source)
    saved_unchecked = _screen_projection(dataset, include_drafts=False, shared_source=shared_source)
    expected_unchecked = [
        ("DEV-002", "validated"),
        ("DEV-003", "validated"),
        ("DEV-004", "validated"),
    ]

    assert dp_unchecked == expected_unchecked
    assert saved_unchecked == expected_unchecked
    assert dp_unchecked == saved_unchecked, "Parity failed (unchecked drafts): count/reference/order/status differ"

    # Case 2: include drafts checked.
    dp_checked = _screen_projection(dataset, include_drafts=True, shared_source=shared_source)
    saved_checked = _screen_projection(dataset, include_drafts=True, shared_source=shared_source)
    expected_checked = [
        ("DEV-001", "draft"),
        ("DEV-002", "validated"),
        ("DEV-003", "validated"),
        ("DEV-004", "validated"),
    ]

    assert dp_checked == expected_checked
    assert saved_checked == expected_checked
    assert dp_checked == saved_checked, "Parity failed (checked drafts): count/reference/order/status differ"

    normalized = [_normalize_status_from_shared(item["status"], shared_source) for item in dataset]
    assert normalized == ["draft", "validated", "validated", "validated", "cancelled"]
