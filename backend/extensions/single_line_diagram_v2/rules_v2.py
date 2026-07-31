from __future__ import annotations

import json
from pathlib import Path
from typing import Any


class SingleLineDiagramRulesV2:
    def __init__(self) -> None:
        root = Path(__file__).resolve().parents[3]
        self._config_path = root / "config" / "equipment-mapping-v2.json"
        self._rules = self._load()

    def _load(self) -> dict[str, Any]:
        if not self._config_path.exists():
            return {
                "categoryKeywords": {},
                "topologyOrder": ["panel", "string", "dc_protection", "inverter", "battery", "ac_protection", "meter", "grid"],
                "defaultCableSectionsMm2": {"dc": 6, "ac": 10, "signal": 1.5, "battery": 25, "ground": 16},
            }
        try:
            return json.loads(self._config_path.read_text(encoding="utf-8"))
        except Exception:
            return {
                "categoryKeywords": {},
                "topologyOrder": ["panel", "string", "dc_protection", "inverter", "battery", "ac_protection", "meter", "grid"],
                "defaultCableSectionsMm2": {"dc": 6, "ac": 10, "signal": 1.5, "battery": 25, "ground": 16},
            }

    @property
    def topology_order(self) -> list[str]:
        return list(self._rules.get("topologyOrder") or [])

    @property
    def default_sections(self) -> dict[str, float]:
        return dict(self._rules.get("defaultCableSectionsMm2") or {})

    def detect_category(self, text: str) -> str:
        probe = str(text or "").strip().lower()
        keywords = self._rules.get("categoryKeywords") or {}
        for category, values in keywords.items():
            for value in values or []:
                if str(value).lower() in probe:
                    return str(category)
        return "unknown"
