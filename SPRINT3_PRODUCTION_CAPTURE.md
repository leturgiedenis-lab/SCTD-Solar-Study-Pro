# SPRINT 3 - Interface plein ecran, production et capture

## Fichiers modifies

- frontend/index.html
- frontend/css/styles.css
- frontend/js/app.js
- SPRINT3_PRODUCTION_CAPTURE.md

## Fonction de production reutilisee

- Fonction principale reutilisee: `calculateProjectProduction()` dans `frontend/js/app.js`.
- Cette fonction continue d'utiliser le pipeline existant:
  - `calculateProductionByRoof()`
  - `aggregateRoofProduction()`
  - `renderProductionResults()`
- Aucune creation d'un second moteur de calcul.

## Methode de capture employee

- Capture reelle de la carte via `html2canvas` dans `captureLiveLayoutMapForReport()`.
- Workflow applique:
  1. Determination des toitures cibles via `getLayoutCaptureTarget()`.
  2. Selection explicite prioritaire: toiture active si elle contient des panneaux; sinon toutes les toitures validees avec panneaux.
  3. `fitBounds` automatique sur les toitures ciblees avant capture.
  4. Attente du chargement des tuiles (`waitForLayoutMapTiles`).
  5. Clonage du conteneur carte et suppression des elements UI/outils temporaires dans le clone.
  6. Capture PNG.
  7. Restauration de la vue precedente (centre/zoom).
- Fallback existant conserve: `captureCleanLayoutForReport()` (capture schematique) si capture reelle indisponible.

## Emplacement de stockage de l'image

- Source canonique conservee: `applicationState.layoutCapture`.
- Metadonnees enrichies:
  - `createdAt`
  - `roofIds`
  - `panelCount`
  - `roofCount`
  - `installedPowerKwp`
  - `width`
  - `height`
  - `projectId`
  - `mimeType`
- Alias de stockage ajoute pour usage etendu:
  - `applicationState.productionLayoutImage`
- Persistance:
  - sauvegarde via `persistProjectState()` apres generation de capture.

## Refonte UI appliquee

- Colonne gauche de commandes retiree de l'affichage (mode plein ecran carte).
- Barre superieure compacte (options carte) ajoutee au-dessus de la carte, avec controles existants conserves (fonds de carte, recentrage, agrandissement).
- Barre inferieure flottante sur 3 lignes:
  - Ligne 1: commandes toiture + resume toiture active.
  - Ligne 2: commandes calepinage (nombre, orientation, pente, actions panneaux, compteur places).
  - Ligne 3: bouton principal `Calculer la production` + statut.
- IDs et evenements existants conserves (pas de doublons sur les controles deplacees).

## Tests reels executes (dans cette session)

- Verification statique sans erreur sur:
  - `frontend/index.html`
  - `frontend/css/styles.css`
  - `frontend/js/app.js`
- Verification d'unicite des IDs critiques de controles deplaces: OK (une occurrence chacun dans `frontend/index.html`).
- Verification absence de modification des fichiers generes Vite:
  - `frontend/.vite/deps/package.json` conserve.

## Tests a valider manuellement

1. Carte agrandie apres suppression de la colonne gauche.
2. Options cartographiques fonctionnelles en haut de la carte.
3. Ligne toiture fonctionnelle.
4. Ligne panneaux fonctionnelle.
5. Portrait/Paysage pris en compte par la generation.
6. Pente prise en compte.
7. Bouton Production desactive sans panneau place.
8. Bouton Production active avec au moins un panneau place.
9. Calcul avec une toiture.
10. Calcul avec plusieurs toitures.
11. Capture limitee aux toitures concernees.
12. Capture visible dans l'etude de production.
13. Capture conservee apres changement de page.
14. Deplacement des panneaux toujours fonctionnel.
15. Aucun bouton duplique.

## Notes

- Aucune modification sur `frontend/.vite/*`, fichiers cache, ou lanceur.
- Les changements portent sur interface, orchestration de capture et enrichissement de metadonnees de stockage, sans creation d'un nouveau moteur de production.
