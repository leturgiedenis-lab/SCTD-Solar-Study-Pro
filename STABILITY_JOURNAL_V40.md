# SCTD V40 Stability Journal

This journal records each user-validated feature milestone.

## Milestone Format
- Milestone ID: V40-STABLE-XXX
- Validation source: User validation in Chrome
- Snapshot mode:
  - Git commit if a Git repository is available
  - Dated file backup under stability_milestones/ if Git is unavailable

## Entries

### Template
- Milestone ID:
- Feature validated:
- Date:
- Internal version:
- Files modified:
- Functions modified:
- Snapshot mode: Git commit | Dated backup
- Snapshot location:
- Notes:

---

- Milestone ID: V40-STABLE-001
- Feature validated: Double-clic toiture non destructif + re-selection panneau possible apres clic toiture post-deplacement
- Date: 2026-07-28
- Internal version: 20260728-roof-click-preserve-panels-1
- Files modified:
  - frontend/js/app.js
  - frontend/js/layout-v41/PanelV41Controller.js
  - frontend/index.html
- Functions modified:
  - handleEmptyMapClickV41
  - setActiveRoof
  - map click binding handler (legacy guard V41) in app.js
- Snapshot mode: Dated backup
- Snapshot location: stability_milestones/20260728_V40-STABLE-001_roof-click-panel-reselect/
- Notes: Feature verrouillee apres validation Chrome utilisateur. Ne pas modifier ce flux sans regression prouvee.

- Milestone ID: V40-STABLE-002
- Feature validated: Orientation toiture auto basee sur la 2e ligne tracee depuis le faitage pour affichage et calcul de production
- Date: 2026-07-28
- Internal version: 20260728-roof-orientation-second-line-1
- Files modified:
  - frontend/js/app.js
  - frontend/js/layout-v11/RoofGeometry.js
  - frontend/index.html
- Functions modified:
  - calculateRoofAzimuthFromGeometry
  - calculateRoofAzimuthAutomatic
- Snapshot mode: Dated backup
- Snapshot location: stability_milestones/20260728_V40-STABLE-002_roof-orientation-second-line/
- Notes: Feature verrouillee apres validation Chrome utilisateur. Ne pas modifier ce flux sans regression prouvee.

- Milestone ID: V40-STABLE-003
- Feature validated: Navigation page 1 vers page 2 retablie apres suppression du token syntaxique invalide "??" dans app.js
- Date: 2026-07-28
- Internal version: 20260728-page2-nav-syntax-fix-1
- Files modified:
  - frontend/js/app.js
- Functions modified:
  - switchToRoof (bloc selection de toiture active)
- Snapshot mode: Dated backup
- Snapshot location: stability_milestones/20260728_V40-STABLE-003_page2-nav-syntax-fix/
- Notes: Feature verrouillee apres validation Chrome utilisateur. Ne pas modifier ce flux sans regression prouvee.

- Milestone ID: V40-STABLE-004
- Feature validated: Barre outils panneaux compacte + calcul production/image integre + rotation groupe et rotation precise panneau/groupe
- Date: 2026-07-29
- Internal version: 20260729-precise-rotate-v2
- Files modified:
  - frontend/index.html
  - frontend/css/styles.css
  - frontend/js/app.js
  - frontend/js/layout-v41/PanelV41Manager.js
  - frontend/js/layout-v41/PanelV41Controller.js
- Functions modified:
  - getCurrentProject
  - ensureProductionLayoutCapture
  - rotatePanels
  - rotateSelectedPanels
  - resolveRotationStepDegV41
  - updateToolbarUiTexts
  - bindToolbar
- Snapshot mode: Dated backup
- Snapshot location: stability_milestones/20260729_V40-STABLE-004_panel-toolbar-production-group-precise-rotation/
- Notes: Milestone fige sur validation utilisateur. Ne pas modifier ces flux sans demande explicite utilisateur ou regression prouvee.

- Milestone ID: V40-STABLE-005
- Feature validated: Remplissage automatique nom/prenom fiabilise + validation nom/prenom stricte + stabilisation zoom page 2 (fin de recentrage en boucle)
- Date: 2026-07-29
- Internal version: 20260729-client-identity-autofill-zoom-stability-1
- Files modified:
  - frontend/js/app.js
  - frontend/index.html
  - frontend/css/style.css
- Functions modified:
  - pickLabeledValue
  - inferNameParts
  - parseRawClientText
  - restoreClientFormFieldsFromState
  - updateClientIdentityFieldState
  - validateClientContactData
  - updateFieldValueIfChanged
  - verifyAndCorrectClientAddress
- Snapshot mode: Dated backup
- Snapshot location: stability_milestones/20260729_V40-STABLE-005_client-identity-autofill-and-layout-zoom-stability/
- Notes: Milestone verrouille sur validation utilisateur. Eviter toute modification de ces flux sans regression prouvee.

