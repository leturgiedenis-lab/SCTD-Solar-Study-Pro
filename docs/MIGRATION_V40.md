# Migration V40

## Objectif

Supprimer définitivement le modèle legacy des toitures.

## Architecture actuelle

Leaflet.Draw
↓
Roof V40
↓
Legacy
↓
UI

## Architecture cible

Leaflet.Draw
↓
Roof V40
↓
Calcul
↓
UI

## Phases

### 1. Inventaire

- Identifier tous les points d'entree/sortie du flux toiture.
- Recenser les usages de `roofPolygons` et des etats relies au legacy.
- Lister les ecrans et modules impactes: cartographie, calepinage, production, etude, sauvegarde.
- Cartographier les dependances entre modules V40 et legacy.

### 2. Suppression progressive du legacy

- Introduire un mode de lecture unique base sur le modele Roof V40.
- Isoler puis debrancher les synchronisations legacy en lecture seule (sans rupture fonctionnelle).
- Retirer les ecritures vers les structures legacy sur le parcours principal.
- Supprimer les branches de fallback legacy une fois les remplacements verifies.

### 3. Adaptation des calculs

- Faire porter `area` et `perimeter` uniquement par l'objet Roof V40.
- Garantir que les calculs utilisent la meme geometrie source (points V40) sur tout le cycle.
- Centraliser les regles de calcul et de formatage pour eviter les divergences.
- Verifier la stabilite des valeurs apres edition, validation, reouverture et sauvegarde.

### 4. Adaptation du calepinage

- Basculer toutes les lectures de toiture du calepinage sur Roof V40.
- Aligner la selection active sur `activeRoofId` V40 uniquement.
- Supprimer les transformations intermediaires dependantes du legacy.
- Verifier edition de sommets, duplication, suppression et verrouillage.

### 5. Adaptation production

- Connecter les entrees production directement au modele Roof V40.
- Remplacer les derivees legacy par des derivees V40 (surface, orientation, pente, panneaux).
- Verifier coherences des bilans avant/apres migration.

### 6. Adaptation etude

- Aligner les ecrans d'etude sur les donnees toiture V40 uniquement.
- Verifier les chaines de calcul et d'affichage dependantes de la toiture active.
- Supprimer les references legacy restantes dans le parcours etude.

### 7. Sauvegarde

- Definir un schema de persistence cible centree sur Roof V40.
- Ecrire/relire uniquement les toitures V40 dans le format courant.
- Assurer l'integrite des identifiants, geometries et metadonnees.

### 8. Compatibilite anciens projets

- Ajouter une migration a l'ouverture des projets historiques.
- Convertir une fois les donnees legacy vers Roof V40.
- Conserver des gardes-fous et messages explicites en cas de donnees invalides.
- Eviter toute dependance runtime au legacy apres conversion.

### 9. Tests

- Couvrir les cas triangle, rectangle, polygone 6 sommets.
- Valider draw -> creation -> calcul -> UI sur le modele V40 uniquement.
- Verifier les parcours edition, suppression, duplication, validation et rechargement.
- Ajouter des tests de non-regression sur calepinage, production et etude.

## Checklist de validation

- [ ] Aucun module runtime n'ecrit encore dans un modele legacy toiture.
- [ ] La toiture active est determinee uniquement par `activeRoofId` V40.
- [ ] Les mesures `area`/`perimeter` proviennent du meme objet Roof V40 du debut a la fin.
- [ ] Les mesures affichees en UI restent positives et coherentes apres chaque interaction.
- [ ] Le calepinage fonctionne sans dependance aux structures legacy.
- [ ] Les calculs de production utilisent uniquement les donnees V40.
- [ ] Les ecrans d'etude n'utilisent plus de fallback legacy.
- [ ] La sauvegarde/restauration manipule uniquement le schema V40 cible.
- [ ] Les anciens projets sont convertis a l'ouverture sans perte de donnees critiques.
- [ ] Les tests de non-regression passent sur les scenarios toitures prioritaires.
