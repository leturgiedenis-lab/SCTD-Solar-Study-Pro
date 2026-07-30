# ROOF V41 PHASE 1

## Checkpoint pre-modification
- No git repository was available in this workspace.
- A file checkpoint was created before code changes:
  - .checkpoint/app.js.before-v41-20260726-182141.bak
  - .checkpoint/index.html.before-v41-20260726-182141.bak

## Architecture created
New parallel roof engine V41 has been added and isolated from V40 roof pipeline.

V41 pipeline:
1. Leaflet.Draw
2. RoofV41Controller
3. RoofV41Manager
4. layoutV41State.roofs
5. RoofV41Renderer
6. Leaflet

Isolation constraints implemented in V41 modules:
- No call to renderDrawnObjects().
- No call to syncLegacyState().
- No use of drawingState.roofPolygons.
- No call to refreshRoofUiAfterCanonicalChange().
- No dependency on V40 MapRenderer / V40 LayoutController for V41 operations.

## Files added
- frontend/js/layout-v41/RoofV41State.js
- frontend/js/layout-v41/RoofV41Manager.js
- frontend/js/layout-v41/RoofV41Renderer.js
- frontend/js/layout-v41/RoofV41Controller.js
- ROOF_V41_PHASE1.md

## Files modified
- frontend/js/app.js

## V41 state model
State object:
- roofs: []
- activeRoofId: null
- drawing: false
- editing: false

Implemented state methods:
- addRoof()
- getRoofById()
- getActiveRoof()
- setActiveRoof()
- updateRoof()
- validateRoof()
- deleteRoof()
- clearRoofs()
- serialize()
- deserialize()

Roof V41 schema enforced:
- id
- pointsLatLng (canonical geometry)
- validated
- locked
- slopePercent
- azimuthDeg
- area
- perimeter
- panels (initialized to [])

## Manager V41 responsibilities
RoofV41Manager handles only:
- roof creation
- point updates
- area calculation (m2)
- perimeter calculation (m)
- validation
- lock/unlock
- delete
- active selection
- serialization/deserialization

It does not create Leaflet layers.

## Renderer V41 responsibilities
RoofV41Renderer is the only V41 roof drawing path.

Implemented:
- roofV41LayerGroup (single permanent group)
- roofV41LayersById (Map)
- renderAll()
- renderRoof(roof)
- removeRoofLayer(roofId)
- clear()
- setSelectedStyle(roofId)
- setValidatedStyle(roofId)
- getLayerByRoofId(roofId)

Rules implemented:
- V41 roofs are not rendered in drawingLayerGroup.
- V41 roofs are not rendered through legacy roof groups.
- renderAll() does not mutate business state.
- each layer gets roofId.
- layer presence is verified in group and on map.

Styles implemented:
- Draw/selected style:
  - color: #064e3b
  - weight: 3
  - opacity: 1
  - fillColor: #16a34a
  - fillOpacity: 0.28
- Validated style:
  - color: #166534
  - weight: 2
  - opacity: 0.95
  - fillColor: #22c55e
  - fillOpacity: 0.16

## Controller V41 responsibilities
RoofV41Controller handles only:
- Leaflet.Draw start
- draw:created
- selection
- edit mode toggle
- validation
- delete
- zoom
- lock/unlock toggle

Mandatory draw:created flow implemented:
1. read event.layer.getLatLngs()
2. normalize to flat LatLng array
3. create V41 roof
4. add roof into layoutV41State.roofs
5. set activeRoofId
6. call RoofV41Renderer.renderRoof(roof)
7. verify permanent layer exists in group and map
8. disable Leaflet.Draw and clean temporary artifacts after verification

No permanent layer is removed in stop drawing mode.

## Existing toolbar binding with flag
Activation flag in app.js:
- window.SCTD_USE_ROOF_V41 = true

When flag is true:
- V41 draw events are bound.
- bindRoofV41Toolbar() is used.
- existing roof toolbar buttons are routed to V41 controller.

Buttons covered:
- Nouvelle toiture
- Modifier
- Valider
- Effacer
- Zoom
- Verrouiller / Deverrouiller (via unlock-roof-button toggle)

Constraints respected:
- no cloneNode()
- no replaceWith()
- no listener duplication (data attribute guards + single bind function)

When flag is false:
- legacy V40 path remains in place.

## Persistence V41
Added dedicated payload key:
- roofsV41

Saved fields per roof:
- id
- pointsLatLng
- validated
- locked
- slopePercent
- azimuthDeg
- area
- perimeter
- panels

Also saved:
- activeRoofId for restore

Reload behavior:
- parsed roofsV41 is staged if map is not ready
- on map availability, V41 state is restored
- RoofV41Renderer.renderAll() is called

V40 persistence keys remain unchanged.

## Tests executed
Tests were executed in the running browser session using the V41 controller and Leaflet runtime.

Test 1 - drawing (4 vertices, closure)
- Result: PASS
- Permanent polygon present in V41 layer group and on Leaflet map.

Test 2 - validation
- Result: PASS
- Polygon remains visible.
- validated=true.
- pointsLatLng preserved.
- area > 0 and perimeter > 0.
- validated style applied.

Test 3 - editing
- Result: PASS
- Edit mode entered and committed.
- geometry updated.
- area/perimeter recomputed.
- polygon remains visible.

Test 4 - multi-roofs
- Result: PASS
- Two roofs created.
- Independent selection and validation.
- No disappearance detected.

Test 5 - persistence
- Result: PASS
- roofsV41 key present in saved payload.
- roof count restored.
- activeRoofId restored.
- layers visible after restore.
- metrics preserved after export/import cycle.

## Remaining limitations
- V41 is intentionally limited to roof engine scope in this phase.
- Panels, production, and study modules are not migrated to V41.
- V41 and V40 coexist; V40 remains loaded and available when the flag is false.
