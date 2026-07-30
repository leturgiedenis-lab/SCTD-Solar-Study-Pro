# SPRINT 3 - Refonte ergonomique Calepinage (UI Layout)

## Objectif atteint

La page Calepinage a ete restructuree pour donner la priorite a la carte:

- barre d'options cartographiques en haut;
- carte en zone centrale dominante, pleine largeur;
- panneau de commandes fixe sous la carte en 3 lignes;
- aucune barre superposee sur la carte.

## Fichiers modifies

- frontend/index.html
- frontend/css/styles.css
- SPRINT3_UI_LAYOUT.md

## Perimetre des changements

- Modifications effectuees uniquement sur:
  - HTML
  - CSS
  - disposition
  - positionnement des controles
- Aucun changement de logique metier dans cette demande.
- IDs des controles conserves pour garder les handlers/evenements existants.

## Organisation finale

### Haut (barre cartographique)

- Fonds de carte conserves avec controles existants (IGN/Google/Apple et autres couches deja presentes).
- Commandes de recentrage/agrandissement conservees.
- Barre compacte, responsive, non superposee a la carte.

### Centre (carte)

- Carte Leaflet sur toute la largeur disponible de la zone de travail.
- Colonne gauche de commandes retiree de l'affichage.
- Aucune barre de commande affichee au-dessus de la carte.
- Les controles Leaflet restent visibles et non masques.

### Bas (panneau fixe sous carte, 3 lignes)

#### Ligne 1 - Gestion des toitures

- Nouvelle toiture
- Modifier
- Valider
- Effacer
- Zoom toiture
- Verrouiller/Deverrouiller

A droite:

- Toiture active
- Surface
- Orientation
- Pente
- Etat

#### Ligne 2 - Calepinage

- Nombre demande
- Maximum possible
- Portrait/Paysage
- Pente
- Generer
- Selection
- Deplacer
- Rotation gauche
- Rotation droite
- Auto-aligner
- Verrouiller
- Deverrouiller
- Supprimer

A droite:

- Places: XX / XX

#### Ligne 3 - Production

- Bouton principal centre: CALCULER LA PRODUCTION
- Zone de statut de production conservee sous le bouton.

## Responsive

- Les 3 lignes basculent automatiquement en multi-lignes lorsque la largeur est insuffisante.
- Les boutons restent accessibles sur petit ecran.

## Verification technique effectuee

- Validation statique sans erreurs sur:
  - frontend/index.html
  - frontend/css/styles.css
- Verification de presence des IDs critiques de controles deplaces.

## Validation manuelle attendue

A verifier manuellement:

1. La carte occupe bien la plus grande surface possible.
2. Aucun controle n'est superpose a la carte.
3. Les barres haut/bas sont fonctionnelles et responsive.
4. Tous les boutons de toiture et calepinage declenchent les actions existantes.
5. Le bouton production reste grise sans panneau et actif avec panneaux.

En attente du test manuel utilisateur avant validation finale.
