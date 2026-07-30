# SPRINT 3 — Refonte ergonomique UI Calepinage

## Fichiers modifies

- frontend/index.html
- frontend/css/styles.css
- frontend/js/app.js

## Perimetre

- Aucun changement metier.
- Aucun changement des calculs de toiture, generation, rotation, verrouillage, suppression ou deplacement.
- Refonte limitee a l'interface (structure HTML, styles CSS, et mise a jour d'affichage UI des informations de la barre flottante).

## Resume des evolutions UI

- Creation d'une barre flottante integree dans la carte, positionnee en bas et centree.
- Barre repliable/depliable via le bouton ▲/▼.
- Organisation en deux lignes:
  - Ligne 1: gestion des toitures (nouvelle, modifier, valider, effacer, zoom, deverrouiller).
  - Ligne 2: gestion du calepinage (nombre demande, maximum possible, generer, selection/deplacer, rotation, auto-aligner, verrouiller, supprimer, compteur places).
- Conservation stricte des IDs et des evenements existants, sans duplication des boutons.
- Comportement responsive pour petits ecrans.

## Etat

En attente de test manuel utilisateur avant validation finale.
