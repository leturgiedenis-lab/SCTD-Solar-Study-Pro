from __future__ import annotations

from datetime import datetime, timezone
from typing import Any


class VersionEngineV2:
    def __init__(self) -> None:
        self.storage_key = "digitalTwinElectricalV1"

    def now(self) -> str:
        return datetime.now(timezone.utc).isoformat()

    def extract_existing(self, state: dict[str, Any]) -> dict[str, Any]:
        current = state.get(self.storage_key)
        if isinstance(current, dict):
            return current
        return {"activeVersion": 0, "versions": [], "sourceSignature": "", "manualOverrides": {}}

    def build_patch(self, existing: dict[str, Any], *, source_signature: str, snapshot: dict[str, Any], actor: str) -> tuple[dict[str, Any], bool]:
        previous_signature = str(existing.get("sourceSignature") or "")
        changed = previous_signature != source_signature
        active_version = int(existing.get("activeVersion") or 0)
        versions = list(existing.get("versions") or [])

        if changed:
            active_version += 1
            versions.append(
                {
                    "version": active_version,
                    "at": self.now(),
                    "actor": actor,
                    "sourceSignature": source_signature,
                    "snapshot": snapshot,
                }
            )
            versions = versions[-30:]

        patch = {
            self.storage_key: {
                "activeVersion": active_version,
                "sourceSignature": source_signature,
                "versions": versions,
                "manualOverrides": existing.get("manualOverrides") if isinstance(existing.get("manualOverrides"), dict) else {},
                "lastBuiltAt": self.now(),
            }
        }
        return patch, changed
