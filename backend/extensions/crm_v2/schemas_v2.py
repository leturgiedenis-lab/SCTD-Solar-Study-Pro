from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class ClientSheetTabPatchRequestV2(BaseModel):
    actor: str = Field(default="system", min_length=1, max_length=120)
    payload: dict[str, Any] = Field(default_factory=dict)


class ClientSheetTabPatchResponseV2(BaseModel):
    projectId: str
    version: int
    eventType: str
    tabKey: str
    actions: list[str] = Field(default_factory=list)


class ClientSheetReadResponseV2(BaseModel):
    projectId: str
    projectReference: str
    version: int
    header: dict[str, Any] = Field(default_factory=dict)
    sidebar: dict[str, Any] = Field(default_factory=dict)
    tabs: list[dict[str, str]] = Field(default_factory=list)
    data: dict[str, Any] = Field(default_factory=dict)
