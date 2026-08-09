# PDF Layout Audit - SCTD Solar Study Pro

Date: 2026-08-01
Mode: Audit + harmonisation mise en page uniquement (sans modification metier)

## 1) Perimetre controle

Documents audites:
- Couvertures
- Presentation societe
- Sommaires / synthese projet
- Calepinage
- Production
- Analyse financiere
- Devis (lignes, totaux, signatures)
- CGV / retractation
- Annexes
- Dossier DP (pack dedie)
- Dossier technique (pack dedie)

Composants associes couverts dans le rendu PDF:
- Schéma unifilaire
- Schéma de principe
- Digital Twin
- BOM
- Fiches techniques
- Dossier poseur

Note: ces composants sont rendus dans les flux PDF via modules techniques/annexes selon disponibilite des donnees.

## 2) Corrections appliquees

### Charte typographique unique
- Hierarchie unifiee appliquee via tokens globaux:
  - Titre principal: 18 pt
  - Titre section: 14 pt
  - Sous-titre: 12 pt
  - Texte: 10.5 pt
  - Tableaux: 9.5 pt
  - Legaux/notes: 8 pt
- Fichier: pdf-server/server/pdf/templates/core/tokens.css

### Marges, espacements, alignements
- Homogeneisation des espacements inter-blocs et cartes.
- Uniformisation du comportement des cartes, KPI, grilles et images.
- Fichier: pdf-server/server/pdf/templates/core/components.css

### Tableaux
- Consolidation des regles anti-debordement horizontal/vertical.
- En-tetes de tableau conserves en groupe d'entete.
- Lignes non coupees au milieu.
- Retour a la ligne robuste (overflow-wrap + word-break).
- Fichier: pdf-server/server/pdf/templates/core/tables.css

### CGV / legal
- Regles de lisibilite et densite legale (taille, interligne, anti-orphelins).
- Fichier: pdf-server/server/pdf/templates/core/cgv.css

### Annexes
- Cartes annexes non coupees et images mieux contenues.
- Fichier: pdf-server/server/pdf/templates/core/annexes.css

### Impression
- Renforcement global des regles print pour eviter les coupures de sections critiques, tableaux, images et signatures.
- Fichier: pdf-server/server/pdf/templates/core/print.css

### Pagination
- Pagination uniforme "Page X / Y" conservee pour toutes pages.
- Fichier: pdf-server/server/pdf/templates/core/document.html

### Optimisation automatique de page (anti 3 lignes sur page suivante)
- Ajout d'un ajustement compact progressif (niveaux 1 a 3) uniquement en cas de leger depassement.
- Strategie:
  - reduction legere echelle texte
  - reduction legere espacements
  - sans toucher au contenu metier
- Fichiers:
  - pdf-server/server/pdf/templates/core/document.html
  - pdf-server/server/pdf/templates/core/components.css

## 3) Audit automatique genere

Script de generation et controle:
- scripts/run_pdf_layout_audit.py

Artefacts produits:
- debug/pdf_layout_audit/full_report.html
- debug/pdf_layout_audit/full_report.pdf
- debug/pdf_layout_audit/quote_pack.html
- debug/pdf_layout_audit/quote_pack.pdf
- debug/pdf_layout_audit/technical_pack.html
- debug/pdf_layout_audit/technical_pack.pdf
- debug/pdf_layout_audit/dp_pack.html
- debug/pdf_layout_audit/dp_pack.pdf
- debug/pdf_layout_audit/summary.json

Resultats automatiques (summary.json):
- full_report: pages=12, tables=4, images=17, warnings=[]
- quote_pack: pages=5, tables=1, images=7, warnings=[]
- technical_pack: pages=4, tables=2, images=9, warnings=[]
- dp_pack: pages=3, tables=1, images=8, warnings=[]

## 4) Validation technique post-corrections

- PDF smoke: OK
  - cmd /c npm --prefix pdf-server run smoke:pdf
  - resultat: {"ok":true,"renderer":"puppeteer"}

- PDF tests: OK
  - cmd /c npm --prefix pdf-server run test:pdf
  - resultat: {"ok":true,"checked":9}

## 5) Grille page par page (qualite/coherence)

### Couvertures
- Qualite: Elevee
- Coherence: Elevee
- Probleme detecte: risque de debordement faible selon contenu variable
- Correction: compaction automatique legere + regles image/logo homogenes
- Resultat: conforme

### Etude / Sommaire / Dossier client
- Qualite: Elevee
- Coherence: Elevee
- Probleme detecte: heterogeneite typographique initiale
- Correction: echelle typographique unifiee + espacements standard
- Resultat: conforme

### Calepinage / Production / Analyse financiere
- Qualite: Elevee
- Coherence: Elevee
- Probleme detecte: risques de coupure de blocs KPI et graphiques
- Correction: anti-break renforce + images/figures contraintes
- Resultat: conforme

### Devis
- Qualite: Elevee
- Coherence: Elevee
- Probleme detecte: risque de surcharge colonne description
- Correction: wrapping robuste + taille tableau harmonisee + lignes non cassees
- Resultat: conforme

### Signatures / cartouches / legal
- Qualite: Elevee
- Coherence: Elevee
- Probleme detecte: densite legale non uniforme
- Correction: style legal dedie (8 pt) + anti-orphelins
- Resultat: conforme

### Annexes / fiches techniques / techniques (single-line, principle, BOM, digital twin)
- Qualite: Elevee
- Coherence: Elevee
- Probleme detecte: risques de debordement image annexe
- Correction: containment image + anti-break annexe
- Resultat: conforme

### DP mairie / dossier poseur
- Qualite: Elevee
- Coherence: Elevee
- Probleme detecte: heterogeneite presentation inter-modules
- Correction: charte globale appliquee a tous modules communs
- Resultat: conforme

## 6) Points restants

- Le moteur de compaction est volontairement conservateur (applique uniquement sur depassements legers) pour ne pas degrader la lisibilite.
- Aucun changement metier applique.
- Aucun refactoring global applique.

## 7) Fichiers modifies

- pdf-server/server/pdf/templates/core/tokens.css
- pdf-server/server/pdf/templates/core/components.css
- pdf-server/server/pdf/templates/core/tables.css
- pdf-server/server/pdf/templates/core/quote.css
- pdf-server/server/pdf/templates/core/cgv.css
- pdf-server/server/pdf/templates/core/annexes.css
- pdf-server/server/pdf/templates/core/print.css
- pdf-server/server/pdf/templates/core/document.html
- scripts/run_pdf_layout_audit.py

## 8) Conclusion

L'ensemble des PDF controles et generes dans cette phase est harmonise sur une charte unique, avec contraintes d'impression renforcees, tableaux stables, images contenues, pagination uniforme et compaction intelligente anti-debordement leger. Aucun contenu metier n'a ete modifie.
