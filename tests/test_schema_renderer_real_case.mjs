import { renderElectricalSchemaSvgV1 } from "../frontend/js/diagrams/unifilar-v1/ElectricalSchemaSvgRendererV1.js?fixture=20260816";

const checks = [];
function assert(name, condition, detail = "") {
  checks.push({ name, ok: Boolean(condition), detail });
}
function count(value, pattern) {
  return [...String(value).matchAll(pattern)].length;
}
function paths(markup) {
  return [...String(markup).matchAll(/<g class="es-path" data-path-id="([^"]+)"[\s\S]*?<path[^>]*stroke="([^"]+)"[^>]*d="([^"]+)"/g)].map((match) => ({ id: match[1], stroke: match[2], d: match[3] }));
}
function pathPoints(path) {
  const values = [...String(path?.d || "").matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
  return values.reduce((points, value, index) => index % 2 === 0 ? [...points, { x: value, y: values[index + 1] }] : points, []);
}
function routingShape(path) {
  const points = pathPoints(path);
  return points.slice(1).map((point, index) => ({ x: point.x - points[index].x, y: point.y - points[index].y }));
}
function hasDiagonal(path) {
  const values = [...String(path.d).matchAll(/-?\d+(?:\.\d+)?/g)].map((match) => Number(match[0]));
  for (let index = 2; index < values.length; index += 2) {
    if (values[index] !== values[index - 2] && values[index + 1] !== values[index - 1]) return true;
  }
  return false;
}
function buildFixture(count1, count2) {
  const strings = [
    { index: 1, stringId: "S1", label: `S1 - ${count1} panneaux`, panelIds: Array.from({ length: count1 }, (_, i) => `roof-1-panel-${i + 1}`), panelCount: count1 },
    { index: 2, stringId: "S2", label: `S2 - ${count2} panneaux`, panelIds: Array.from({ length: count2 }, (_, i) => `roof-1-panel-${count1 + i + 1}`), panelCount: count2 }
  ];
  const blocks = [
    ...strings.map((string, index) => ({ id: `pv-group-${index + 1}`, kind: "roofStringGroup", stringId: string.stringId, label: string.label })),
    { id: "dc", kind: "dcCabinet" },
    { id: "inverter", kind: "deyeInverter", label: "fixture label" },
    { id: "battery", kind: "batteryCabinet" },
    { id: "ac", kind: "acCabinetTri" },
    { id: "table", kind: "mainBoard" },
    { id: "agcp", kind: "agcp" },
    { id: "linky", kind: "linky" }
  ];
  const symbols = strings.flatMap((string) => string.panelIds.map((panelId) => ({ id: `${panelId}-module`, panelId, stringId: string.stringId, kind: "panel-module-v10" })));
  return {
    meta: {
      layoutMode: "a4-portrait",
      projectId: "TEST-SCHEMA-12",
      projectReference: "TEST-SCHEMA-12",
      phase: "triphase",
      panelProduct: { brand: "Jinko Solar", model: "Jinko Tiger Neo TEST", powerWp: 500 },
      inverterProduct: { brand: "Deye", model: "SUN-10K-SG05LP3-EU-SM2", powerKw: 10, phase: "triphase" }
    },
    blocks,
    symbols,
    renderStrings: strings,
    texts: [
      { text: "S1 -> MPPT 1" },
      { text: "S2 -> MPPT 2" },
      { text: "5G? mm2" }
    ],
    paths: []
  };
}

function buildRealShapeFixture(count1, count2) {
  const scene = buildFixture(count1, count2);
  scene.meta = { ...scene.meta };
  delete scene.meta.panelProduct;
  delete scene.meta.inverterProduct;
  scene.products = {
    panel: { brand: "Jinko Solar", designation: "Jinko Tiger Neo REAL-SHAPE", powerWp: 500 },
    inverter: { manufacturer: "Deye", reference: "SUN-10K-SG05LP3-EU-SM2", powerKw: 10, phase: "triphase" }
  };
  return scene;
}

for (const [count1, count2] of [[6, 6], [8, 8], [9, 7], [3, 9], [11, 6]]) {
  const markup = renderElectricalSchemaSvgV1(buildFixture(count1, count2));
  const renderedPaths = paths(markup);
  const labels = [...markup.matchAll(/<text[^>]*>([^<]+)<\/text>/g)].map((match) => match[1]);
  const stringGroups = [...markup.matchAll(/<g class="es-roof-group"[\s\S]*?<\/g>/g)].map((match) => match[0]);
  const inverterGroup = markup.match(/<g class="es-device es-device-inverter"[\s\S]*?<\/g>/)?.[0] || "";
  assert(`${count1}/${count2}: viewBox A4`, markup.includes('viewBox="0 0 210 297"'));
  assert(`${count1}/${count2}: external MPPT labels absent`, !/S\d+\s*(?:→|->)\s*MPPT\s*\d+/i.test(markup));
  assert(`${count1}/${count2}: unknown 5G absent`, !/5G\??\s*mm/i.test(markup));
  assert(`${count1}/${count2}: two internal 2 x 4 labels`, count(markup, /2 × 4 mm²/g) === 2);
  assert(`${count1}/${count2}: 2 x 4 labels inside strings`, stringGroups.every((group) => group.includes("2 × 4 mm²")));
  assert(`${count1}/${count2}: panel reference visible twice`, count(markup, /Jinko Tiger Neo TEST/g) === 2);
  assert(`${count1}/${count2}: panel manufacturer visible twice`, count(markup, /Jinko Solar/g) === 2);
  assert(`${count1}/${count2}: panel power visible twice`, count(markup, /500 Wc/g) === 2);
  assert(`${count1}/${count2}: inverter model dynamic`, inverterGroup.includes("SUN-10K-SG05LP3-EU-SM2"));
  assert(`${count1}/${count2}: inverter brand and model dynamic`, inverterGroup.includes("DEYE") && inverterGroup.includes("SUN-10K-SG05LP3-EU-SM2"));
  assert(`${count1}/${count2}: inverter power and phase dynamic`, inverterGroup.includes("10 kW — TRIPHASÉ") || inverterGroup.includes("10 kW - TRIPHASÉ"));
  assert(`${count1}/${count2}: MPPT labels in inverter`, count(inverterGroup, /MPPT1/g) === 1 && count(inverterGroup, /MPPT2/g) === 1);
  assert(`${count1}/${count2}: battery plus/minus paths`, renderedPaths.filter((path) => path.id === "battery-plus").length === 1 && renderedPaths.filter((path) => path.id === "battery-minus").length === 1);
  assert(`${count1}/${count2}: battery PE absent`, !renderedPaths.some((path) => /battery/i.test(path.id) && /earth|pe|ground/i.test(path.id)));
  assert(`${count1}/${count2}: one battery section`, count(markup, /2 × 50 mm²/g) === 1);
  const mppt1Red = renderedPaths.find((path) => path.id === "dc-mppt-plus-1");
  const mppt1Black = renderedPaths.find((path) => path.id === "dc-mppt-minus-1");
  const mppt2Red = renderedPaths.find((path) => path.id === "dc-mppt-plus-2");
  const mppt2Black = renderedPaths.find((path) => path.id === "dc-mppt-minus-2");
  const batteryRed = renderedPaths.find((path) => path.id === "battery-plus");
  const batteryBlack = renderedPaths.find((path) => path.id === "battery-minus");
  assert(`${count1}/${count2}: MPPT1 one red and one black`, mppt1Red?.stroke === "#c62828" && mppt1Black?.stroke === "#111827");
  assert(`${count1}/${count2}: MPPT2 one red and one black`, mppt2Red?.stroke === "#c62828" && mppt2Black?.stroke === "#111827");
  assert(`${count1}/${count2}: MPPT routing symmetric`, JSON.stringify(routingShape(mppt1Red)) === JSON.stringify(routingShape(mppt2Red)) && JSON.stringify(routingShape(mppt1Black)) === JSON.stringify(routingShape(mppt2Black)));
  assert(`${count1}/${count2}: MPPT pair gaps equal`, pathPoints(mppt1Black)[0]?.x - pathPoints(mppt1Red)[0]?.x === pathPoints(mppt2Black)[0]?.x - pathPoints(mppt2Red)[0]?.x);
  assert(`${count1}/${count2}: battery pair horizontal and parallel`, pathPoints(batteryRed).length === 2 && pathPoints(batteryBlack).length === 2 && pathPoints(batteryRed)[0]?.y === pathPoints(batteryRed)[1]?.y && pathPoints(batteryBlack)[0]?.y === pathPoints(batteryBlack)[1]?.y && pathPoints(batteryRed)[0]?.x === pathPoints(batteryBlack)[0]?.x && pathPoints(batteryRed)[1]?.x === pathPoints(batteryBlack)[1]?.x);
  assert(`${count1}/${count2}: battery gap at least 12 mm`, pathPoints(batteryRed)[1]?.x - pathPoints(batteryRed)[0]?.x >= 12);
  assert(`${count1}/${count2}: no diagonal paths`, renderedPaths.every((path) => !hasDiagonal(path)));
  assert(`${count1}/${count2}: green only PE`, renderedPaths.filter((path) => /green|#218a42/i.test(path.stroke)).every((path) => /earth/i.test(path.id)));
  assert(`${count1}/${count2}: panel symbol count`, count(markup, /class="es-panel-module"/g) === count1 + count2);
}

const realCaseMarkup = renderElectricalSchemaSvgV1(buildFixture(6, 2));
const realCaseGroups = [...realCaseMarkup.matchAll(/<g class="es-roof-group"[^>]*data-string-id="([^"]+)"[\s\S]*?<\/g>/g)];
const s1Markup = realCaseGroups.find((match) => match[1] === "S1")?.[0] || "";
const s1Panels = [...s1Markup.matchAll(/class="es-panel-module" x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g)].map((match) => ({ x: Number(match[1]), y: Number(match[2]), width: Number(match[3]), height: Number(match[4]) }));
assert("6/2: S1 is a non-overlapping 3 x 2 grid", s1Panels.length === 6 && new Set(s1Panels.map((panel) => panel.x)).size === 3 && new Set(s1Panels.map((panel) => panel.y)).size === 2 && s1Panels.every((panel, index) => s1Panels.slice(index + 1).every((other) => panel.x + panel.width <= other.x || other.x + other.width <= panel.x || panel.y + panel.height <= other.y || other.y + other.height <= panel.y)));

const realShapeMarkup = renderElectricalSchemaSvgV1(buildRealShapeFixture(6, 6));
assert("real-shape: panel reference visible twice", count(realShapeMarkup, /Jinko Tiger Neo REAL-SHAPE/g) === 2);
assert("real-shape: inverter reference visible", realShapeMarkup.includes("SUN-10K-SG05LP3-EU-SM2"));
assert("real-shape: no external MPPT labels", !/S\d+\s*(?:→|->)\s*MPPT\s*\d+/i.test(realShapeMarkup));
const failed = checks.filter((check) => !check.ok);
for (const check of checks) console.log(`${check.ok ? "PASS" : "FAIL"} ${check.name}${check.detail ? `: ${check.detail}` : ""}`);
console.log(`SCHEMA_RENDERER_FIXTURE_RESULT ${checks.length - failed.length}/${checks.length}`);
console.log(`SCHEMA_RENDERER_REAL_SHAPE_RESULT ${checks.slice(-3).filter((check) => check.ok).length}/3`);
if (failed.length) process.exit(1);
