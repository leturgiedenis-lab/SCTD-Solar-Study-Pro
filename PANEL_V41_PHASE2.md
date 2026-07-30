# PANEL V41 PHASE 2

## Checkpoint pre-modification
- No git repository was available in this workspace.
- File checkpoints were created before phase 2 changes:
  - .checkpoint/app.js.before-panel-v41-20260726-184017.bak
  - .checkpoint/layout-v41.before-panel-v41-20260726-184017/

## Objective
Create a parallel panel engine V41, fully attached to Roof V41 only, with strict isolation from legacy panel flows.

V41 panel pipeline:
1. Toiture V41 active
2. PanelV41Controller
3. PanelV41Manager
4. roof.panels
5. PanelV41Renderer
6. Leaflet

## Files added
- frontend/js/layout-v41/PanelV41Manager.js
- frontend/js/layout-v41/PanelV41Renderer.js
- frontend/js/layout-v41/PanelV41Controller.js
- PANEL_V41_PHASE2.md

## Files modified
- frontend/js/app.js
- frontend/js/layout-v41/RoofV41State.js
- frontend/js/layout-v41/RoofV41Controller.js

## Integration in app.js
Feature flags:
- window.SCTD_USE_PANEL_V41 = true
- window.SCTD_USE_ROOF_V41 = true

V41 panel bootstrap:
- ensurePanelV41Engine()
- bindPanelV41Toolbar()
- generatePanelsOnUserRequest() routes to PanelV41Controller when flag is true.

Legacy guards added to avoid event conflicts while V41 panel engine is active:
- handleMapClickForPanelMove()
- handleMapPointerDownForBoxSelection()

## Panel V41 responsibilities
PanelV41Manager:
- panel generation by active roof and orientation
- geometric validation (inside roof + no overlap)
- selection state (single and multi)
- move/rotate actions with constraints
- lock/unlock and delete
- serialization/deserialization per roof

PanelV41Renderer:
- single dedicated V41 panel group on map
- per-panel layer index by id
- full render and incremental update paths
- selected/locked/normal styles

PanelV41Controller:
- toolbar command handling
- generation trigger
- click selection and rectangle selection
- move/rotate actions
- delete selected
- roof-scoped lock/unlock
- active roof synchronization

## Geometry blocker fixed
Initial issue:
- Generation returned 0 panel even on valid rectangular roofs.
- Validation reason was "outside-roof" for center candidates.

Fixes applied in PanelV41Manager:
- polygon ring normalization and duplicate endpoint sanitization
- robust point-in-polygon edge handling
- consistent projection around roof-local origin
- ring clone corrections preserving x/y projected points

Outcome:
- Generation now places panels correctly on validated Roof V41.

## Persistence
V41 panel data is persisted under roofsV41 through roof.panels.

Per panel persisted fields include:
- id
- roofId
- latLng
- widthM
- heightM
- rotationDeg
- locked
- selected

Reload restores:
- roof geometry and active roof
- panel count
- panel visibility on map
- panel lock/rotation attributes

## Mandatory runtime tests
Executed in browser runtime on http://127.0.0.1:5500/index.html with V41 flags enabled.

Test 1 - Generation on active validated roof
- Result: PASS
- Requested 10, placed 10, maxPossible 190.
- Roof remains visible.
- All generated panels visible and linked to active roofId.

Test 2 - Move one selected panel
- Result: PASS
- Panel moves when displacement satisfies geometry constraints.
- New position persists in manager state.

Test 3 - Multi-select by rectangle
- Result: PASS
- Rectangle selection selects multiple panels in one action.

Test 4 - Rotation and containment
- Result: PASS
- -90 then +90 rotation updates state and returns to original angle.
- Panel remains valid in roof bounds.

Test 5 - Delete selected only
- Result: PASS
- Only selected panels are removed.
- Non-selected panels remain.

Test 6 - Lock/Unlock behavior
- Result: PASS
- Move is blocked while roof panels are locked.
- Move works again after unlock when displacement is valid.

Test 7 - Multi-roof isolation
- Result: PASS
- Operations on roof B do not mutate panel state of roof A.
- Switching active roof preserves each roof panel set.

Test 8 - Persistence restore
- Result: PASS
- roofsV41 payload saved in localStorage.
- Roofs and panels restored after import/reload cycle.
- Lock/rotation metadata preserved.

## Constraints respected
- V40 code path kept intact and available when flags are false.
- No replacement of existing toolbar DOM nodes.
- No forced dependency from V41 panel engine to V40 panel renderer.
- Panel V41 acts only on Roof V41 active context.

## Current status
Phase 2 is functionally operational.
Remaining improvements are optional hardening (additional stress scenarios and UI polish), not blockers for the V41 panel pipeline behavior.