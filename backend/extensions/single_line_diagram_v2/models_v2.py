from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class EquipmentNodeV2:
    uuid: str
    reference: str
    sku: str
    brand: str
    model: str
    category: str
    power: float | None
    technical: dict[str, Any] = field(default_factory=dict)
    quoteLink: dict[str, Any] | None = None
    wattuneedLink: dict[str, Any] | None = None
    installerLink: dict[str, Any] | None = None
    documentation: list[dict[str, Any]] = field(default_factory=list)
    photos: list[dict[str, Any]] = field(default_factory=list)
    history: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class EquipmentEdgeV2:
    source: str
    destination: str
    relation: str


@dataclass
class ElectricalGraphV2:
    nodes: list[EquipmentNodeV2] = field(default_factory=list)
    edges: list[EquipmentEdgeV2] = field(default_factory=list)


@dataclass
class LayoutNodeV2:
    uuid: str
    x: float
    y: float
    width: float
    height: float


@dataclass
class CableV2:
    origin: str
    destination: str
    sectionMm2: float
    cableType: str
    estimatedLengthM: float
    marker: str
