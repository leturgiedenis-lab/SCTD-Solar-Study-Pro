# Validation metier Digital Twin - Dossiers reels V1

- Date: 2026-07-31T07:53:32.744299+00:00
- Dossiers testes: 5
- Tests executes: Digital twin deliverables rebuild, Cross-source field comparison, Gap severity classification, Synchronization-only auto-correction
- Notes selection:
  - Aucun dossier strictement conforme au profil '6 kWc sans batterie'.
  - Aucun dossier strictement conforme au profil '6 kWc avec batterie'.
  - Aucun dossier strictement conforme au profil '9 kWc avec batterie'.
  - Aucun dossier strictement conforme au profil 'Installation triphasée'.
  - Aucun dossier strictement conforme au profil 'Installation avec backup'.

## Conformite par dossier

| Dossier | Profil cible | Conforme | Avertissements | Bloquants | Donnees manquantes | Corrections sync |
|---|---:|---:|---:|---:|---:|---:|
| SCTD-2026-C800D097 | 6 kWc sans batterie | 9 | 3 | 6 | 0 | 0 |
| SCTD-2026-088D6E8F | 6 kWc avec batterie | 9 | 3 | 6 | 0 | 0 |
| SCTD-2026-89E01252 | 9 kWc avec batterie | 7 | 5 | 5 | 1 | 0 |
| SCTD-2026-D4419E53 | Installation triphasée | 7 | 5 | 5 | 1 | 0 |
| SCTD-2026-225088D4 | Installation avec backup | 7 | 5 | 5 | 1 | 0 |

## Ecarts detectes

### SCTD-2026-C800D097 - 6 kWc sans batterie

| Champ | Statut | Commentaire |
|---|---|---|
| nombre_panneaux | bloquant | devis: nombre_panneaux: écart 1.0000. / wattuneed: nombre_panneaux: écart 1.0000. / crm: nombre_panneaux: valeurs identiques. |
| puissance_totale_kwc | bloquant | devis: puissance_totale_kwc: écart 0.5000. |
| nombre_strings | conforme | consuel: nombre_strings: valeurs identiques. |
| affectation_mppt | bloquant | devis_capacity: affectation_mppt: écart 3.0000. / graph_capacity: affectation_mppt: écart 3.0000. |
| modele_onduleur | conforme | devis: modele_onduleur: valeurs identiques. / wattuneed: modele_onduleur: valeurs identiques. |
| capacite_batterie_kwh | conforme | devis: capacite_batterie_kwh: valeurs identiques. / wattuneed: capacite_batterie_kwh: valeurs identiques. |
| protections_dc | avertissement | consuel: protections_dc: écart 4.0000. |
| protections_ac | avertissement | crm: protections_ac: écart 4.0000. |
| sections_cables | conforme | consuel: sections_cables: valeurs identiques. |
| coffrets | conforme | crm: coffrets: valeurs identiques. |
| mise_a_la_terre | conforme | poseur: mise_a_la_terre: valeurs identiques. |
| bom | bloquant | pdf: bom: valeurs identiques. / poseur: bom: écart 5.0000. |
| schema_unifilaire | bloquant | pdf: schema_unifilaire: valeurs identiques. / poseur: schema_unifilaire: écart 1.0000. |
| schema_principe | avertissement | pdf: schema_principe: valeurs identiques. / poseur: schema_principe: léger écart (1.0000). |
| consuel | conforme | consuel: consuel: valeurs identiques. |
| pdf | conforme | pdf: pdf: valeurs identiques. |
| dossier_poseur | bloquant | poseur: dossier_poseur: écart 1.0000. |
| commande_wattuneed | conforme | wattuneed: commande_wattuneed: valeurs identiques. |

### SCTD-2026-088D6E8F - 6 kWc avec batterie

| Champ | Statut | Commentaire |
|---|---|---|
| nombre_panneaux | bloquant | devis: nombre_panneaux: écart 1.0000. / wattuneed: nombre_panneaux: écart 1.0000. / crm: nombre_panneaux: valeurs identiques. |
| puissance_totale_kwc | bloquant | devis: puissance_totale_kwc: écart 0.5000. |
| nombre_strings | conforme | consuel: nombre_strings: valeurs identiques. |
| affectation_mppt | bloquant | devis_capacity: affectation_mppt: écart 3.0000. / graph_capacity: affectation_mppt: écart 3.0000. |
| modele_onduleur | conforme | devis: modele_onduleur: valeurs identiques. / wattuneed: modele_onduleur: valeurs identiques. |
| capacite_batterie_kwh | conforme | devis: capacite_batterie_kwh: valeurs identiques. / wattuneed: capacite_batterie_kwh: valeurs identiques. |
| protections_dc | avertissement | consuel: protections_dc: écart 4.0000. |
| protections_ac | avertissement | crm: protections_ac: écart 4.0000. |
| sections_cables | conforme | consuel: sections_cables: valeurs identiques. |
| coffrets | conforme | crm: coffrets: valeurs identiques. |
| mise_a_la_terre | conforme | poseur: mise_a_la_terre: valeurs identiques. |
| bom | bloquant | pdf: bom: valeurs identiques. / poseur: bom: écart 5.0000. |
| schema_unifilaire | bloquant | pdf: schema_unifilaire: valeurs identiques. / poseur: schema_unifilaire: écart 1.0000. |
| schema_principe | avertissement | pdf: schema_principe: valeurs identiques. / poseur: schema_principe: léger écart (1.0000). |
| consuel | conforme | consuel: consuel: valeurs identiques. |
| pdf | conforme | pdf: pdf: valeurs identiques. |
| dossier_poseur | bloquant | poseur: dossier_poseur: écart 1.0000. |
| commande_wattuneed | conforme | wattuneed: commande_wattuneed: valeurs identiques. |

### SCTD-2026-89E01252 - 9 kWc avec batterie

| Champ | Statut | Commentaire |
|---|---|---|
| nombre_panneaux | bloquant | devis: nombre_panneaux: écart 1.0000. / wattuneed: nombre_panneaux: écart 1.0000. / crm: nombre_panneaux: valeurs identiques. |
| puissance_totale_kwc | conforme | devis: puissance_totale_kwc: valeurs identiques. |
| nombre_strings | avertissement | consuel: nombre_strings: léger écart (1.0000). |
| affectation_mppt | bloquant | devis_capacity: affectation_mppt: écart 1.0000. / graph_capacity: affectation_mppt: écart 1.0000. |
| modele_onduleur | donnee_manquante | devis: modele_onduleur: valeurs identiques. / wattuneed: modele_onduleur: valeur absente dans une source. |
| capacite_batterie_kwh | avertissement | devis: capacite_batterie_kwh: écart 5.0000. / wattuneed: capacite_batterie_kwh: valeurs identiques. |
| protections_dc | avertissement | consuel: protections_dc: écart 2.0000. |
| protections_ac | avertissement | crm: protections_ac: écart 2.0000. |
| sections_cables | conforme | consuel: sections_cables: valeurs identiques. |
| coffrets | conforme | crm: coffrets: valeurs identiques. |
| mise_a_la_terre | conforme | poseur: mise_a_la_terre: valeurs identiques. |
| bom | bloquant | pdf: bom: valeurs identiques. / poseur: bom: écart 5.0000. |
| schema_unifilaire | bloquant | pdf: schema_unifilaire: valeurs identiques. / poseur: schema_unifilaire: écart 1.0000. |
| schema_principe | avertissement | pdf: schema_principe: valeurs identiques. / poseur: schema_principe: léger écart (1.0000). |
| consuel | conforme | consuel: consuel: valeurs identiques. |
| pdf | conforme | pdf: pdf: valeurs identiques. |
| dossier_poseur | bloquant | poseur: dossier_poseur: écart 1.0000. |
| commande_wattuneed | conforme | wattuneed: commande_wattuneed: valeurs identiques. |

### SCTD-2026-D4419E53 - Installation triphasée

| Champ | Statut | Commentaire |
|---|---|---|
| nombre_panneaux | bloquant | devis: nombre_panneaux: écart 1.0000. / wattuneed: nombre_panneaux: écart 1.0000. / crm: nombre_panneaux: valeurs identiques. |
| puissance_totale_kwc | conforme | devis: puissance_totale_kwc: valeurs identiques. |
| nombre_strings | avertissement | consuel: nombre_strings: léger écart (1.0000). |
| affectation_mppt | bloquant | devis_capacity: affectation_mppt: écart 1.0000. / graph_capacity: affectation_mppt: écart 1.0000. |
| modele_onduleur | donnee_manquante | devis: modele_onduleur: valeurs identiques. / wattuneed: modele_onduleur: valeur absente dans une source. |
| capacite_batterie_kwh | avertissement | devis: capacite_batterie_kwh: écart 5.0000. / wattuneed: capacite_batterie_kwh: valeurs identiques. |
| protections_dc | avertissement | consuel: protections_dc: écart 2.0000. |
| protections_ac | avertissement | crm: protections_ac: écart 2.0000. |
| sections_cables | conforme | consuel: sections_cables: valeurs identiques. |
| coffrets | conforme | crm: coffrets: valeurs identiques. |
| mise_a_la_terre | conforme | poseur: mise_a_la_terre: valeurs identiques. |
| bom | bloquant | pdf: bom: valeurs identiques. / poseur: bom: écart 5.0000. |
| schema_unifilaire | bloquant | pdf: schema_unifilaire: valeurs identiques. / poseur: schema_unifilaire: écart 1.0000. |
| schema_principe | avertissement | pdf: schema_principe: valeurs identiques. / poseur: schema_principe: léger écart (1.0000). |
| consuel | conforme | consuel: consuel: valeurs identiques. |
| pdf | conforme | pdf: pdf: valeurs identiques. |
| dossier_poseur | bloquant | poseur: dossier_poseur: écart 1.0000. |
| commande_wattuneed | conforme | wattuneed: commande_wattuneed: valeurs identiques. |

### SCTD-2026-225088D4 - Installation avec backup

| Champ | Statut | Commentaire |
|---|---|---|
| nombre_panneaux | bloquant | devis: nombre_panneaux: écart 1.0000. / wattuneed: nombre_panneaux: écart 1.0000. / crm: nombre_panneaux: valeurs identiques. |
| puissance_totale_kwc | conforme | devis: puissance_totale_kwc: valeurs identiques. |
| nombre_strings | avertissement | consuel: nombre_strings: léger écart (1.0000). |
| affectation_mppt | bloquant | devis_capacity: affectation_mppt: écart 1.0000. / graph_capacity: affectation_mppt: écart 1.0000. |
| modele_onduleur | donnee_manquante | devis: modele_onduleur: valeurs identiques. / wattuneed: modele_onduleur: valeur absente dans une source. |
| capacite_batterie_kwh | avertissement | devis: capacite_batterie_kwh: écart 5.0000. / wattuneed: capacite_batterie_kwh: valeurs identiques. |
| protections_dc | avertissement | consuel: protections_dc: écart 2.0000. |
| protections_ac | avertissement | crm: protections_ac: écart 2.0000. |
| sections_cables | conforme | consuel: sections_cables: valeurs identiques. |
| coffrets | conforme | crm: coffrets: valeurs identiques. |
| mise_a_la_terre | conforme | poseur: mise_a_la_terre: valeurs identiques. |
| bom | bloquant | pdf: bom: valeurs identiques. / poseur: bom: écart 5.0000. |
| schema_unifilaire | bloquant | pdf: schema_unifilaire: valeurs identiques. / poseur: schema_unifilaire: écart 1.0000. |
| schema_principe | avertissement | pdf: schema_principe: valeurs identiques. / poseur: schema_principe: léger écart (1.0000). |
| consuel | conforme | consuel: consuel: valeurs identiques. |
| pdf | conforme | pdf: pdf: valeurs identiques. |
| dossier_poseur | bloquant | poseur: dossier_poseur: écart 1.0000. |
| commande_wattuneed | conforme | wattuneed: commande_wattuneed: valeurs identiques. |

## Resume final

- Ecarts corriges automatiquement (sync): 0
- Ecarts restants a valider: 51
- Erreurs restantes: 0
