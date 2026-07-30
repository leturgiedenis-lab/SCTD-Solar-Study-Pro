# V33 — stabilisation calepinage

## Capture de l’implantation

- La page `Localisation & calepinage` n’est plus déplacée hors écran pendant la capture.
- La capture est réalisée depuis une copie DOM isolée de la carte Leaflet.
- La capture réelle est prise avant de quitter la page de calepinage.
- Si les tuiles externes empêchent la capture, l’étude conserve la dernière image valable ou utilise le rendu de secours sans vider l’interface.

## Déplacement des panneaux

- Les coordonnées déposées au relâchement sont enregistrées avant le nouveau rendu.
- Le panneau n’est plus remis à son ancienne position uniquement parce qu’il dépasse légèrement la toiture.
- Les panneaux hors contour restent signalés comme invalides, sans annuler automatiquement le déplacement.
- La géométrie des toitures accepte `points`, `pointsLatLng` ou `latlngs` afin d’éviter une base locale vide.

## Vérifications

- Syntaxe JavaScript : valide (`node --check frontend/js/app.js`).
- Les échecs de tests existants concernent principalement d’anciennes attentes de menu, d’ordre de boutons ou de handlers supprimés lors des versions précédentes.
