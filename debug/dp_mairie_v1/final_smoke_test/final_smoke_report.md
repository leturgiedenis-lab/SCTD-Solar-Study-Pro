# Final Smoke Report - DP Mairie V1

- Date: 2026-07-31T10:41:24.959441+00:00
- URL locale: http://127.0.0.1:8000
- GET /api/health: 200 -> {'status': 'ok', 'service': 'sctd-solar-study-pro', 'timestamp': '2026-07-31T10:41:22.662845+00:00'}

## Projet complet
- projectId: d1d78b1e-e3d0-42b0-9933-c89bdd71ef80
- POST generate status: 200
- version: V1
- outputDir: C:\Users\PC\Downloads\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE\database\dp_mairie_v1\SCTD-2026-6924D96D\V1
- CERFA seul: C:\Users\PC\Downloads\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE\database\dp_mairie_v1\SCTD-2026-6924D96D\V1\cerfa_officiel_dp_v1.pdf
- PDF mairie complet: C:\Users\PC\Downloads\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE\database\dp_mairie_v1\SCTD-2026-6924D96D\V1\dp_mairie_complet_v1.pdf
- ZIP: C:\Users\PC\Downloads\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE\SCTD-Solar-Study-Pro-V40-BASE-OFFICIELLE\database\dp_mairie_v1\SCTD-2026-6924D96D\V1\dp_mairie_complet_v1.zip
- depositReadiness: {'status': 'READY', 'blockers': [], 'readyToDeposit': True}
- missingInputs: []
- alerts: []
- cerfaMetadata: {'cerfaNumber': '16702', 'revision': '03', 'label': 'Declaration prealable constructions et travaux non soumis a permis de construire', 'officialSourceUrl': 'https://www.formulaires.service-public.gouv.fr/gf/getfile.do?cerfaNumber=16702&cerfaVersion=03', 'sourceOrganization': 'service-public.gouv.fr / Ministere charge de l urbanisme', 'retrievedAt': '2026-07-31T10:01:37Z', 'fileName': 'cerfa_16702-03_officiel.pdf', 'sha256': 'A6FBB8D3797D768E3D4A181BABD619C939F67D699B93DFE748304761DFFCAEA1', 'notes': ['PDF officiel conserve sans modification dans ce dossier.', 'Utilisation en mode AcroForm lorsque les champs sont detectes.']}
- cerfaSha256: A6FBB8D3797D768E3D4A181BABD619C939F67D699B93DFE748304761DFFCAEA1
- cerfaPages: 20
- manualFields: []

## CERFA visuel (proxy technique)
- Fond officiel conserve: True
- Toutes les pages presentes: True
- Aucun PDF blanc: True
- Signature manuelle conservee: True

## PDF mairie complet
- Ordre attendu: ['CERFA', 'DP1', 'DP2', 'DP3(si necessaire)', 'DP4', 'DP5', 'DP6', 'DP7', 'DP8', 'DP11']
- Pieces annoncees: ['DP1', 'DP2', 'DP3', 'DP4', 'DP5', 'DP6', 'DP7', 'DP8', 'DP11']
- Aucun PDF blanc: True

## ZIP
- CERFA separe: True
- Pieces DP separees: True
- PDF complet: True
- manifest: True
- rapport validation: True

## Projet incomplet
- projectId: 7e0ef053-682a-4411-91e5-91504b64f69c
- status generate: 200
- depositReadiness: {'status': 'BLOCKED', 'blockers': ['CERFA_REQUIRED_FIELDS_MISSING', 'PROJECTSTATE_REQUIRED_INPUTS_MISSING', 'CERFA_SIGNATURE_REQUIRED_NOT_VALIDATED'], 'readyToDeposit': False}
- blocage cadastre: True
- blocage signature: True

## Limites
- Les controles visuels sont techniques (pages/champs/streams), pas une lecture humaine pixel-par-pixel.