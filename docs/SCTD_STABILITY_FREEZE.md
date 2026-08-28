# SCTD Stability Freeze

## PRE-ESIGN FREEZE - 2026-08-28

Jalon local: `STABILITY_FREEZE_PRE_ESIGN_2026_08_28`

Cette reference est creee avant toute integration de signature electronique. Aucun code e-signature n'est inclus dans ce gel.

### Etat metier attendu

- Ordre canonique: 01 Coordonnees client, 02 Profil client, 03 Localisation et calepinage, 04 Production solaire, 05 Consommation et autoconsommation, 06 Devis, 07 Rentabilite financiere, 08 Schema unifilaire, 09 Donnees financieres / generation PDF.
- PAGE02 est la source de consommation. PAGE01 ne contient plus de saisie annuelle.
- Les profils standard, MONTHLY_ACTUAL et Linky/Enedis alimentent la simulation horaire.
- Le cas temoin permanent est 8 500 kWh/an; la somme de la serie 8760 h doit rester a 8 500 kWh/an.
- ZERO_EXPORT SCTD reste actif: `gridExport = 0`.
- Le moteur batterie reste chronologique et borne par SOC 15 % / 100 %.
- Sans batterie: devis solaire uniquement et aucun contenu batterie.
- Avec batterie: devis solaire et devis batterie independant suffixe `-B`.
- Les champs devis designation, description, quantite, unite, prix et TVA restent editables; les totaux sont calcules automatiquement.
- PAGE09 conserve les cases de modules, Tout selectionner, Tout deselectionner et la selection stricte.
- PAGE08 preview et PDF utilisent le meme chemin de schema A4 portrait actuellement valide.
- PAGE03 conserve les providers cartographiques existants sans mutation Roof/Panel/Strings.

### BASELINE PRE-ESIGN

- Tests JavaScript energie + devis: 43 passes.
- Tests Python PDF/finance/production/manifest/electrique: 22 passes.
- Syntaxe des modules critiques: valide.
- `npm run test:stability`: smoke permanent ajoute avec fixture moteur 8 500 kWh.

### GELÉ / VALIDÉ

- Contrat du moteur 8760 h, conservation energie, ZERO_EXPORT, SOC 15-100.
- Routage et separation logique des devis solaire/batterie.
- Edition et persistance des lignes devis couvertes par les tests QuoteTemplate.
- PAGE09 selection PDF et contrats PDF cibles.
- Source mensuelle reelle et conservation de chaque mois.
- Source canonique PAGE02 et suppression du champ PAGE01.
- Providers cartographiques et isolation de l'etat Roof/Panel lors des changements de couche, validee par smoke navigateur precedent.
- Navigation canonique statique et tests unitaires/integres deja executes.

### EN COURS / NON GELÉ

- Parcours navigateur complet automatise 01->09, 09->01, menu direct et Ctrl+F5: controle manuel execute, pas encore un test CI permanent.
- Generation de deux fixtures navigateur anonymes A/B/C avec verification PDF physique: non automatisee.
- Renderer historique exact du schema fourni par capture: fichier source historique exact non retrouve; seul le renderer A4 actuel est couvert.
- Audit materials complet: le script historique `scripts/pdf_materials_real_check.mjs` est absent.
- Absence de tous les 404 externes d'images de catalogue: depend des ressources externes/locales disponibles.
- Signature electronique: pas commencee.

### FICHIERS CRITIQUES

- Navigation: `frontend/js/app.js`, `frontend/index.html`
- Profil et sources: `frontend/js/client-profile/ClientProfilePageV1.js`, `frontend/js/client-profile/ConsumptionProfileEngineV1.js`
- Simulation: `frontend/js/client-profile/AnnualEnergySimulationV1.js`
- PVGIS: `frontend/js/app.js`, `backend/routes.py`
- Devis: `frontend/js/app.js`, `frontend/js/study-quote/QuoteSectionRoutingV1.js`
- Schema: `frontend/js/diagrams/unifilar-v1/ElectricalSchemaWorkspaceV1.js`, `ElectricalSchemaSceneV1.js`, `ElectricalSchemaSvgRendererV1.js`
- PDF: `frontend/js/pdf/ExportSelectionV1.js`, `frontend/js/pdf-html/SctdPdfViewModel.js`, `frontend/js/pdf-v2/PdfRenderer.js`, templates PDF
- Smoke: `scripts/sctd_stability_smoke.mjs`

### Regle de changement future

Avant toute mission: lancer `npm run test:stability`.
Apres toute mission: relancer `npm run test:stability`.

Tout changement d'un fichier critique doit etre justifie dans le rapport:

- FICHIERS ATTENDUS MODIFIÉS
- FICHIERS GELÉS MODIFIÉS
- FICHIERS HORS PÉRIMÈTRE

Si un test vert devient rouge, l'integration suivante est bloquee jusqu'a correction.
