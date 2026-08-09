from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any


class SingleLineDiagramRulesV2:
    _ALIASES: dict[str, set[str]] = {
        "panel": {"panel", "pv_module", "module", "panneau", "panneaux"},
        "string": {"string", "pv_string", "chaine", "chain"},
        "dc_protection": {"dc_protection", "dc_box", "coffret_dc", "protection_dc", "sectionneur_dc"},
        "inverter": {"inverter", "hybrid_inverter", "onduleur", "hybride"},
        "battery": {"battery", "batterie", "storage"},
        "ac_protection": {"ac_protection", "ac_box", "coffret_ac", "tableau", "breaker", "disjoncteur", "differentiel"},
        "meter": {"meter", "compteur", "smart_meter"},
        "grid": {"grid", "network", "reseau", "enedis"},
        "earth": {"earth", "ground", "terre"},
    }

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
        order = list(self._rules.get("topologyOrder") or [])
        if "earth" not in order:
            order.append("earth")
        return order

    @property
    def default_sections(self) -> dict[str, float]:
        return dict(self._rules.get("defaultCableSectionsMm2") or {})

    def _normalize_text(self, value: str) -> str:
        token = unicodedata.normalize("NFKD", str(value or ""))
        token = "".join(ch for ch in token if not unicodedata.combining(ch))
        token = token.lower().strip()
        token = re.sub(r"[^a-z0-9]+", " ", token)
        return re.sub(r"\s+", " ", token).strip()

    def normalize_category(self, value: str) -> str:
        token = self._normalize_text(value)
        if not token:
            return "unknown"
        for category, aliases in self._ALIASES.items():
            if token == category:
                return category
            if token in aliases:
                return category
            if token.replace(" ", "_") in aliases:
                return category
        return token

    def is_supported_category(self, value: str) -> bool:
        return self.normalize_category(value) in set(self.topology_order) | {"earth"}

    def detect_category(self, text: str, hinted_category: str = "") -> str:
        hinted = self.normalize_category(hinted_category)
        if hinted in set(self.topology_order) | {"earth"}:
            return hinted

        probe = self._normalize_text(text)
        if not probe:
            return "unknown"

        for category, aliases in self._ALIASES.items():
            for alias in aliases:
                alias_token = self._normalize_text(alias)
                if alias_token and alias_token in probe:
                    return category

        keywords = self._rules.get("categoryKeywords") or {}
        for category, values in keywords.items():
            normalized_category = self.normalize_category(str(category))
            for value in values or []:
                if self._normalize_text(str(value)) in probe:
                    return normalized_category
        return "unknown"
