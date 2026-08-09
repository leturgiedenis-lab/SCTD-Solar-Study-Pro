from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field


class SingleLineTwinBuildResponseV1(BaseModel):
    projectId: str
    projectReference: str
    stateVersion: int
    digitalTwinVersion: int
    sourceSignature: str
    graph: dict[str, Any] = Field(default_factory=dict)
    topology: dict[str, Any] = Field(default_factory=dict)
    layout: list[dict[str, Any]] = Field(default_factory=list)
    cables: list[dict[str, Any]] = Field(default_factory=list)
    protections: list[dict[str, Any]] = Field(default_factory=list)
    validation: dict[str, Any] = Field(default_factory=dict)
    billOfMaterial: dict[str, Any] = Field(default_factory=dict)
    consuel: dict[str, Any] = Field(default_factory=dict)
    consistency: dict[str, Any] = Field(default_factory=dict)
    diagnostics: dict[str, Any] = Field(default_factory=dict)
    digitalTwinModel: dict[str, Any] = Field(default_factory=dict)
    businessAudit: dict[str, Any] = Field(default_factory=dict)
    dataLineage: list[dict[str, Any]] = Field(default_factory=list)
    schemaBlocked: bool = False
    schemaStatus: str = "OK"
    schemaBlockReasons: list[dict[str, Any]] = Field(default_factory=list)
    conformityReport: dict[str, Any] = Field(default_factory=dict)
    svg: str = ""
    principleSvg: str = ""
    exports: dict[str, Any] = Field(default_factory=dict)


class SingleLineTwinExplainRequestV1(BaseModel):
    actor: str = Field(default="system", min_length=1, max_length=120)
    equipmentId: str = Field(min_length=1, max_length=120)
    question: str = Field(min_length=3, max_length=500)


class SingleLineTwinExplainResponseV1(BaseModel):
    projectId: str
    equipmentId: str
    question: str
    answer: str
    reasoning: list[str] = Field(default_factory=list)


class SingleLineTwinOverridePatchRequestV1(BaseModel):
    actor: str = Field(default="system", min_length=1, max_length=120)
    overrides: dict[str, Any] = Field(default_factory=dict)


class SingleLineTwinOverridePatchResponseV1(BaseModel):
    projectId: str
    version: int
    overrideKeys: list[str] = Field(default_factory=list)


class SingleLineTwinEquipmentResponseV1(BaseModel):
    projectId: str
    equipment: dict[str, Any] = Field(default_factory=dict)
    links: dict[str, Any] = Field(default_factory=dict)


class SingleLineTwinDeliverablesIntegrationResponseV1(BaseModel):
    projectId: str
    projectReference: str = ""
    sourceOfTruth: str = "ElectricalGraph"
    graph: dict[str, Any] = Field(default_factory=dict)
    topology: dict[str, Any] = Field(default_factory=dict)
    validation: dict[str, Any] = Field(default_factory=dict)
    protections: list[dict[str, Any]] = Field(default_factory=list)
    cables: list[dict[str, Any]] = Field(default_factory=list)
    billOfMaterial: dict[str, Any] = Field(default_factory=dict)
    consuel: dict[str, Any] = Field(default_factory=dict)
    artifacts: dict[str, Any] = Field(default_factory=dict)
    digitalTwinModel: dict[str, Any] = Field(default_factory=dict)
    businessAudit: dict[str, Any] = Field(default_factory=dict)
    dataLineage: list[dict[str, Any]] = Field(default_factory=list)
    schemaBlocked: bool = False
    schemaStatus: str = "OK"
    pdf: dict[str, Any] = Field(default_factory=dict)
    crm: dict[str, Any] = Field(default_factory=dict)
    poseur: dict[str, Any] = Field(default_factory=dict)
    wattuneed: dict[str, Any] = Field(default_factory=dict)
    ia: dict[str, Any] = Field(default_factory=dict)
    versioning: dict[str, Any] = Field(default_factory=dict)


class SingleLineTwinSingleSourceValidationResponseV1(BaseModel):
    projectId: str
    sourceOfTruth: str = "ElectricalGraph"
    allConsistent: bool = False
    checks: list[dict[str, Any]] = Field(default_factory=list)
    differences: list[dict[str, Any]] = Field(default_factory=list)
