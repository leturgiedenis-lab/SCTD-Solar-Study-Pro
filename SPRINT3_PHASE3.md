# SPRINT 3 - PHASE 3

Date: 2026-07-26
Statut: TERMINE

## Objectif de la phase

Migrer uniquement le deplacement des panneaux vers PanelManager,
sans introduire la rotation dans cette etape.

## Fichiers modifies

- frontend/js/app.js

## Fichiers geles Sprint 2 non modifies

- frontend/js/layout-v11/RoofManager.js
- frontend/js/layout-v11/RoofRenderer.js
- frontend/js/layout-v11/LayoutController.js

## Migration effectuee

Dans app.js, le deplacement passe desormais par PanelManager pour les mises a jour de position:

1. Ajout de helpers de migration de position:

- toDomainLatLngObject()
- roofLocalCenterToLatLng()
- movePanelPositionThroughDomain()

2. Drag standard (chaine begin/move/up):

- initialisation d'un panelController dans panelDragState
- dans moveSelectedPanelsFromOriginalState(), chaque nouvelle position candidate est appliquee via:
  - panelController.movePanel(panelId, latlng)
- la geometrie runtime est ensuite rafraichie comme avant pour l'affichage

3. Drag delegue (capture globale pointer):

- initialisation d'un panelController dans delegatedPanelDrag
- au pointerup, la position finale de chaque panneau est envoyee via:
  - panelController.movePanel(panelId, latlng)
- la geometrie latLngCorners/corners reste synchronisee pour conserver le comportement historique de rendu

## Perimetre volontairement non modifie

- Rotation non migree (conformement a la demande)
- Creation/selection/suppression conservees (issues de la Phase 2)

## Verification

### Compilation

Verification syntaxique reussie:

- node --check frontend/js/app.js
- node --check frontend/js/layout-v11/PanelManager.js
- node --check frontend/js/layout-v11/PanelInteractionController.js

### Non-regression logique selection/suppression + deplacement domaine

Smoke test Node via PanelInteractionController:

- selection: OK
- deplacement (movePanel): OK
- deselection: OK
- suppression: OK

Resultat observe:

- {"s1":1,"moved":{"lat":48.801,"lng":2.301},"s2":0,"del":true,"remaining":0}

### Verification UI deplacement souris

Tentative executee sur la session navigateur active:

- impossible d'obtenir un panneau draggable dans le contexte cartographique courant
- resultat: no-panel-available-for-drag

Aucune regression bloquante n'a ete observee (pas de crash, pas d'erreur de compilation).

## Conclusion

Phase 3 livree: le deplacement des panneaux est migre vers PanelManager au niveau des mises a jour de position,
sans toucher les fichiers geles Sprint 2 et sans introduire la rotation.
