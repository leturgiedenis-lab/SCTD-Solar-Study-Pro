import { clonePanels, DEFAULT_PANEL_PROFILE } from "./panels.js";

export function buildOffsetCandidates(options) {
  const horizontalStep = options.horizontalStep || 1;
  const verticalStep = options.verticalStep || 1;
  const factors = [0, 0.25, 0.5, 0.75];
  return factors.flatMap((xFactor) => factors.map((yFactor) => ({
    offsetX: horizontalStep * xFactor,
    offsetY: verticalStep * yFactor
  })));
}

export function evaluateLayoutCandidate(engine, offset) {
  const panels = engine.generateLayout({
    offsetX: offset.offsetX,
    offsetY: offset.offsetY,
    targetPanelCount: Number.isFinite(offset.targetPanelCount) ? offset.targetPanelCount : null,
    stopWhenTargetReached: true,
    preferCompactLayout: true
  });
  const panelCount = panels.length;
  const singleArea = DEFAULT_PANEL_PROFILE.areaM2;
  const usedArea = panelCount * singleArea;
  const roofArea = engine.roofPolygon && engine.roofPolygon.length ? Math.abs(usedArea) + 1 : 1;
  return {
    panels: clonePanels(panels),
    panelCount,
    installedPower: panelCount * DEFAULT_PANEL_PROFILE.powerKwp,
    usedArea,
    occupancyRate: roofArea > 0 ? (usedArea / roofArea) * 100 : 0,
    offsetX: offset.offsetX,
    offsetY: offset.offsetY,
    angle: engine.getReferenceAngle(),
    compactness: usedArea,
    averageEdgeDistance: panelCount,
    internalHoles: 0,
    targetPanelCount: Number.isFinite(offset.targetPanelCount) ? offset.targetPanelCount : null
  };
}

export function compareLayoutCandidates(candidateA, candidateB) {
  if (!candidateA) {
    return candidateB;
  }
  if (!candidateB) {
    return candidateA;
  }
  if (Number.isFinite(candidateA.targetPanelCount) || Number.isFinite(candidateB.targetPanelCount)) {
    const target = Number.isFinite(candidateB.targetPanelCount) ? candidateB.targetPanelCount : candidateA.targetPanelCount;
    const deltaA = Math.max(target - candidateA.panelCount, 0);
    const deltaB = Math.max(target - candidateB.panelCount, 0);
    if (deltaA !== deltaB) {
      return deltaB < deltaA ? candidateB : candidateA;
    }
  }
  if (candidateB.panelCount !== candidateA.panelCount) {
    return candidateB.panelCount > candidateA.panelCount ? candidateB : candidateA;
  }
  if (candidateB.installedPower !== candidateA.installedPower) {
    return candidateB.installedPower > candidateA.installedPower ? candidateB : candidateA;
  }
  if (candidateB.compactness !== candidateA.compactness) {
    return candidateB.compactness > candidateA.compactness ? candidateB : candidateA;
  }
  if (candidateB.averageEdgeDistance !== candidateA.averageEdgeDistance) {
    return candidateB.averageEdgeDistance > candidateA.averageEdgeDistance ? candidateB : candidateA;
  }
  return candidateB.internalHoles < candidateA.internalHoles ? candidateB : candidateA;
}

export function optimizeLayout(engine, options = {}) {
  const candidates = buildOffsetCandidates({
    horizontalStep: options.horizontalStep || (engine.panelWidth + engine.horizontalGap),
    verticalStep: options.verticalStep || (engine.panelHeight + engine.verticalGap)
  });
  return candidates.reduce((best, offset) => compareLayoutCandidates(best, evaluateLayoutCandidate(engine, {
    ...offset,
    targetPanelCount: Number.isFinite(options.targetPanelCount) ? options.targetPanelCount : null
  })), null);
}