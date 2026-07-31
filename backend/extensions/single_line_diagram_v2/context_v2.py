from __future__ import annotations

import hashlib
from dataclasses import dataclass
from typing import Any


@dataclass
class SingleLineDiagramContextV2:
    project_id: str
    project_reference: str
    state_version: int
    quote_lines: list[dict[str, Any]]
    wattuneed_lines: list[dict[str, Any]]
    installer_lines: list[dict[str, Any]]
    photo_lines: list[dict[str, Any]]
    docs: list[dict[str, Any]]
    metadata: dict[str, Any]

    def source_signature(self) -> str:
        payload = {
            "quote": self.quote_lines,
            "wattuneed": self.wattuneed_lines,
            "installer": self.installer_lines,
            "photos": self.photo_lines,
            "metadata": self.metadata,
        }
        raw = str(payload).encode("utf-8", errors="ignore")
        return hashlib.sha1(raw).hexdigest()


def _normalize_lines(lines: Any) -> list[dict[str, Any]]:
    if not isinstance(lines, list):
        return []
    return [item for item in lines if isinstance(item, dict)]


def build_single_line_context_v2(project_payload: dict[str, Any]) -> SingleLineDiagramContextV2:
    state = project_payload.get("state", {}) if isinstance(project_payload, dict) else {}

    quotation = state.get("quotation", {}) if isinstance(state.get("quotation"), dict) else {}
    wattuneed = state.get("wattuneed", {}) if isinstance(state.get("wattuneed"), dict) else {}
    installation = state.get("installation", {}) if isinstance(state.get("installation"), dict) else {}
    material = state.get("material", {}) if isinstance(state.get("material"), dict) else {}
    documents = state.get("documents", {}) if isinstance(state.get("documents"), dict) else {}

    quote_lines = _normalize_lines(quotation.get("items") or quotation.get("lines") or [])

    wattuneed_orders = _normalize_lines(wattuneed.get("orders") or [])
    wattuneed_lines: list[dict[str, Any]] = []
    for order in wattuneed_orders:
        for line in _normalize_lines(order.get("items") or order.get("lines") or []):
            enriched = dict(line)
            enriched.setdefault("orderReference", order.get("orderReference") or order.get("reference"))
            wattuneed_lines.append(enriched)
    if not wattuneed_lines:
        wattuneed_lines = _normalize_lines(material.get("lines") or wattuneed.get("items") or [])

    installer_lines = _normalize_lines(installation.get("materialLines") or installation.get("materials") or [])
    photo_lines = _normalize_lines(installation.get("photos") or [])
    docs = _normalize_lines(documents.get("technicalDocs") or documents.get("items") or [])

    return SingleLineDiagramContextV2(
        project_id=str(project_payload.get("projectId") or ""),
        project_reference=str(project_payload.get("projectReference") or ""),
        state_version=int(project_payload.get("version") or 0),
        quote_lines=quote_lines,
        wattuneed_lines=wattuneed_lines,
        installer_lines=installer_lines,
        photo_lines=photo_lines,
        docs=docs,
        metadata={
            "lastEventType": project_payload.get("lastEventType"),
            "updatedAt": project_payload.get("updatedAt"),
        },
    )
