# Backlog produit - SCTD Solar Study Pro V10

**Produit :** SCTD Solar Study Pro V10  
**Éditeur :** SCTD INDUSTRIES  
**Type de document :** Backlog produit et roadmap de réalisation  
**Périmètre :** 10 sprints fonctionnels  
**Principe directeur :** le Projet est la source unique de vérité

## Principes de priorisation

- Chaque fonctionnalité est rattachée à un Projet identifiable.
- Les modules ne dupliquent pas les données maîtresses du Projet.
- Les données critiques, calculs et livrables sont versionnés et traçables.
- Une validation humaine est requise pour les décisions techniques et
	administratives engageantes.
- Chaque sprint fournit une tranche testable et documentée.
- Les livrables d'un sprint deviennent les dépendances explicites du suivant.

## Vue synthétique

| Sprint | Nom | Résultat principal |
| --- | --- | --- |
| 1 | Fondation Projet et Étude | Noyau Client -> Étude -> Projet -> GPS |
| 2 | Cartographie du site | Fonds et captures géographiques cohérents |
| 3 | Calepinage photovoltaïque | Implantation multi-pans versionnée |
| 4 | Production photovoltaïque | Résultats énergétiques traçables |
| 5 | Dimensionnement électrique | Circuits, protections et schémas contrôlés |
| 6 | Devis commercial | Offre chiffrée et versionnée |
| 7 | DP Mairie | Dossier de déclaration préalable complet |
| 8 | CERFA officiel | Formulaires pré-remplis sans altération graphique |
| 9 | Rapport complet | Livrable PDF consolidé |
| 10 | CRM, Planning, Stock et SAV | Cycle commercial et opérationnel complet |

---

# Sprint 1 - Projet, Client, Étude, GPS

## Nom

**Fondation du logiciel et création du noyau Projet**

## Objectif

Créer la base fonctionnelle et persistante de l'ERP autour de l'objet Projet,
qui devient la source unique de vérité du dossier photovoltaïque.

Le parcours minimal attendu est :

```text
Client -> Étude -> Projet -> Adresse du site + GPS officiel vide
```

## Fonctionnalités

- démarrage de l'application et configuration locale ;
- initialisation et accès à SQLite ;
- journalisation des erreurs ;
- création, consultation et modification contrôlée d'un Client ;
- création automatique d'une Étude lors de la création d'un Client ;
- création automatique d'un Projet pour chaque Étude ;
- adresse du site rattachée au Projet ;
- objet GPS unique créé vide pour chaque Projet ;
- identifiants, références et statuts ;
- relations et transactions de création en cascade ;
- journal des changements importants.

## Dépendances

- architecture applicative FastAPI et SQLite ;
- configuration des environnements ;
- conventions d'identifiants et de journalisation ;
- aucune dépendance métier externe.

## Livrables

- noyau Projet fonctionnel ;
- objets Client, Étude, Projet, Adresse et GPS ;
- parcours de création en cascade ;
- persistance après redémarrage ;
- contrôle de santé de l'application ;
- documentation du modèle et des règles de source unique de vérité ;
- tests fonctionnels du parcours minimal.

## Critères de validation

- l'application démarre avec la commande officielle ;
- SQLite est créée ou ouverte sans doublon de structure ;
- un Client valide peut être créé ;
- la création du Client crée une Étude puis un Projet ;
- le Projet possède une adresse de site ;
- le Projet possède un seul GPS officiel vide ;
- aucune coordonnée n'est géocodée automatiquement ;
- les relations persistent après redémarrage ;
- une erreur de cascade est journalisée et ne laisse pas de dossier incohérent ;
- aucun module des sprints suivants n'est implémenté.

---

# Sprint 2 - Cartographie

## Nom

**Cartographie et documentation géographique du site**

## Objectif

Fournir les fonds cartographiques nécessaires à l'étude et aux pièces
administratives, tous centrés sur le GPS officiel du Projet.

## Fonctionnalités

- validation manuelle du GPS sur la source de référence définie ;
- Plan IGN pour la situation générale ;
- orthophoto IGN pour l'observation aérienne ;
- cadastre pour les parcelles et références ;
- Google Satellite comme source complémentaire autorisée ;
- Street View pour l'environnement visible depuis la voie publique ;
- affichage du GPS officiel sur toutes les vues ;
- zoom, déplacement, recentrage, couches et légendes ;
- annotations et repères ;
- captures versionnées avec source, date, échelle et orientation ;
- gestion des restrictions et erreurs de sources externes.

## Dépendances

- Sprint 1 validé ;
- Projet et adresse du site disponibles ;
- objet GPS officiel ;
- accès et droits d'utilisation des sources cartographiques ;
- stockage des captures et métadonnées.

## Livrables

- module Cartographie ;
- écran ou vue de consultation des fonds ;
- GPS validé et workflow de révision ;
- captures IGN, cadastre, Satellite et Street View ;
- objet SourceCartographique ;
- objet CaptureCartographique ;
- annotations rattachées au Projet ;
- tests de cohérence du point GPS.

## Critères de validation

- toutes les cartes utilisent le GPS officiel du Projet ;
- aucun module ne crée un second GPS ou ne refait un géocodage concurrent ;
- chaque capture indique sa source et sa date ;
- le cadastre permet d'identifier la parcelle sélectionnée ;
- les couches IGN sont distinguables de la source Satellite ;
- Street View conserve la direction et la date disponibles ;
- les annotations restent rattachées au Projet ;
- une indisponibilité externe est affichée sans compromettre les données déjà
	enregistrées ;
- une modification du GPS marque les captures dépendantes comme à revoir.

---

# Sprint 3 - Calepinage

## Nom

**Calepinage multi-pans et groupes de panneaux**

## Objectif

Créer une implantation photovoltaïque lisible, versionnée et exploitable par les
calculs de production, le dimensionnement, le devis et le rapport.

## Fonctionnalités

- création de plusieurs pans de toiture ou zones d'implantation ;
- géométrie, surface, orientation et inclinaison par pan ;
- obstacles et zones d'exclusion ;
- rotation des panneaux ;
- alignements horizontaux, verticaux ou selon une direction ;
- placement et déplacement des modules ;
- groupes de panneaux par pan, chaîne, MPPT ou zone ;
- catalogue officiel des panneaux ;
- versionnement et comparaison de variantes ;
- contrôles de chevauchement, marges et zones de sécurité ;
- export du plan et des quantités.

## Dépendances

- Sprint 1 pour le Projet et l'Étude ;
- Sprint 2 pour le GPS et les fonds cartographiques ;
- catalogue validé des panneaux ;
- règles de représentation et unités ;
- stockage des versions de géométrie.

## Livrables

- objets Pan de toiture ;
- objets Obstacle et Groupe de panneaux ;
- bibliothèque de produits panneaux ;
- éditeur de calepinage ;
- version active et historique des calepinages ;
- plan exportable ;
- synthèse des quantités et de la puissance crête ;
- contrôles géométriques et liste de réserves.

## Critères de validation

- un Projet peut contenir plusieurs pans ;
- chaque pan possède une orientation et une inclinaison identifiables ;
- les obstacles empêchent ou signalent le placement interdit ;
- la rotation est distincte de l'orientation du pan ;
- les groupes possèdent un produit panneau identifié ;
- les quantités par pan et par groupe sont cohérentes ;
- le calepinage est versionné et une version validée ne peut pas être écrasée ;
- une modification du GPS ou d'un pan signale les résultats dépendants ;
- le plan exporté est lisible et rattaché au Projet.

---

# Sprint 4 - Production photovoltaïque

## Nom

**Calcul de production énergétique et comparaison de variantes**

## Objectif

Calculer une estimation de production photovoltaïque transparente, reproductible
et rattachée aux versions exactes du calepinage et des produits utilisés.

## Fonctionnalités

- calcul de puissance crête ;
- production mensuelle et annuelle ;
- productible spécifique ;
- résultats par pan et par groupe ;
- orientation et inclinaison par pan ;
- gestion des pertes détaillées ;
- intégration des onduleurs ;
- intégration optionnelle des batteries ;
- courbes de production ;
- comparaison de variantes d'étude ;
- affichage des hypothèses, unités et limites ;
- version du moteur de calcul et des données sources ;
- alertes sur les valeurs incohérentes.

## Dépendances

- Sprint 1 pour le Projet et l'Étude ;
- Sprint 3 pour le calepinage et les groupes ;
- catalogue officiel des panneaux, onduleurs et batteries ;
- données géographiques ou énergétiques autorisées ;
- référentiel des pertes et unités ;
- validation des hypothèses par le bureau d'étude.

## Livrables

- moteur de production versionné ;
- objet RésultatProduction ;
- paramètres de pertes et hypothèses ;
- résultats par période, pan, groupe et Projet ;
- courbes exportables ;
- comparaison de variantes ;
- rapport de calcul intermédiaire ;
- tests de reproductibilité et de cohérence.

## Critères de validation

- les résultats indiquent toutes leurs entrées critiques ;
- le calcul tient compte de l'orientation et de l'inclinaison de chaque pan ;
- les pertes sont séparées et documentées ;
- les onduleurs sont compatibles avec les groupes associés ou produisent une
	alerte explicite ;
- les batteries distinguent production, stockage, restitution et injection ;
- les courbes affichent unités, périodes et version de l'étude ;
- deux calculs identiques donnent le même résultat ;
- une modification d'entrée produit une nouvelle version ou marque le résultat
	comme à revoir ;
- aucune estimation n'est présentée comme une garantie contractuelle.

---

# Sprint 5 - Dimensionnement électrique

## Nom

**Dimensionnement électrique, protections et schémas**

## Objectif

Transformer la configuration photovoltaïque retenue en proposition électrique
contrôlable, documentée et préparée pour la revue professionnelle.

## Fonctionnalités

- définition des circuits et liaisons ;
- sections de câbles ;
- longueurs, courants et tensions ;
- calcul ou contrôle de chute de tension ;
- protections et calibres ;
- différentiels, parafoudres et éléments associés ;
- raccordement panneaux, onduleurs, batteries et tableaux ;
- schémas électriques versionnés ;
- contrôles de cohérence ;
- liste des réserves ;
- informations préparatoires au Consuel ;
- validation technique par un utilisateur habilité.

## Dépendances

- Sprint 3 pour les groupes et produits ;
- Sprint 4 pour les résultats et équipements ;
- catalogue des composants électriques ;
- règles techniques et conventions d'unités ;
- droits de validation du bureau d'étude.

## Livrables

- objet Dimensionnement ;
- circuits, sections et protections ;
- schéma électrique ;
- contrôles et alertes ;
- fiche de réserves ;
- données préparatoires Consuel ;
- validation ou refus technique versionné ;
- export des schémas et synthèses.

## Critères de validation

- chaque circuit possède une origine et une destination ;
- les sections proposées indiquent leurs hypothèses ;
- les protections sont associées aux bons circuits ;
- les incohérences produisent des alertes compréhensibles ;
- le schéma correspond à la version technique sélectionnée ;
- une modification de groupe ou d'onduleur signale le schéma comme obsolète ;
- la validation finale est humaine et auditée ;
- le système ne déclare pas automatiquement la conformité réglementaire ;
- les sorties sont rattachées au Projet et à l'Étude concernée.

---

# Sprint 6 - Devis

## Nom

**Devis commercial et catalogue de produits**

## Objectif

Permettre au commercial de transformer une solution technique validée en offre
commerciale chiffrée, versionnée et présentable au Client.

## Fonctionnalités

- catalogue des produits et prestations ;
- lignes de devis et quantités ;
- prix unitaires, coûts et marges ;
- remises ;
- calcul de TVA par ligne ou groupe ;
- total HT, TVA et TTC ;
- conditions de paiement ;
- validité et délais ;
- CGV versionnées ;
- options et variantes commerciales ;
- validation interne ;
- génération PDF ;
- envoi, acceptation, refus, expiration et annulation ;
- historique des versions.

## Dépendances

- Sprint 1 pour le Client et le Projet ;
- Sprint 3 pour les quantités et produits techniques ;
- Sprint 4 pour la synthèse de production ;
- Sprint 5 pour les éléments électriques ;
- catalogue tarifaire et règles de TVA ;
- modèles de CGV et de documents commerciaux.

## Livrables

- catalogue de produits et prestations ;
- objet Devis et lignes ;
- calculs de prix, TVA et marge ;
- modèles de conditions et CGV ;
- PDF de devis ;
- workflow de validation et d'acceptation ;
- historique des versions et preuves d'envoi.

## Critères de validation

- un Devis est toujours lié à un Client et à un Projet ;
- les lignes et quantités sont cohérentes avec la solution sélectionnée ;
- les taux et montants de TVA sont visibles et exacts ;
- le total HT, la TVA et le TTC sont recalculés correctement ;
- les conditions et la version des CGV sont conservées ;
- un devis émis est figé ;
- toute modification après émission crée une nouvelle version ;
- le PDF est lisible et comporte les références du Projet ;
- l'acceptation est datée et rattachée à la bonne version ;
- les coûts internes ne sont pas exposés au Client.

---

# Sprint 7 - DP Mairie

## Nom

**Dossier de déclaration préalable et pièces mairie**

## Objectif

Préparer un dossier de déclaration préalable complet à partir des données du
Projet, du GPS validé, des cartes, des photographies et du calepinage.

## Fonctionnalités

- création du Dossier DP ;
- checklist des pièces requises ;
- génération et gestion des pièces DP1, DP2, DP4, DP6, DP7, DP8 et DP11 ;
- utilisation du GPS officiel ;
- Plan IGN, orthophoto et cadastre dans les pièces adaptées ;
- intégration de captures Satellite ou Street View autorisées ;
- import et classement des photographies ;
- annotations, légendes, échelle et nord ;
- versions des pièces ;
- contrôles de complétude ;
- réserves et validation humaine ;
- export du dossier pour transmission ;
- séparation entre préparation, transmission et décision administrative.

## Dépendances

- Sprint 1 pour le Projet, l'adresse et le Client ;
- Sprint 2 pour le GPS et les captures cartographiques ;
- Sprint 3 pour le calepinage ;
- Sprint 5 pour les éléments techniques nécessaires ;
- photos et documents fournis par le Client ou la visite ;
- modèles documentaires validés.

## Livrables

- Dossier DP versionné ;
- pièces DP1, DP2, DP4, DP6, DP7, DP8 et DP11 ;
- captures et annotations ;
- checklist de complétude ;
- journal des réserves ;
- dossier exportable ;
- validation interne et historique de transmission.

## Critères de validation

- chaque pièce est rattachée au bon Projet ;
- toutes les cartes utilisent le GPS officiel ;
- chaque capture conserve source, date et contexte ;
- les pièces indiquent leur version et leurs données sources ;
- DP1, DP2, DP4, DP6, DP7, DP8 et DP11 sont identifiables séparément ;
- les annotations restent lisibles après export ;
- les pièces manquantes sont signalées ;
- une pièce validée ne peut pas être modifiée silencieusement ;
- la génération d'un dossier ne vaut pas dépôt ni acceptation par la mairie ;
- les anciennes versions restent consultables.

---

# Sprint 8 - CERFA

## Nom

**Pré-remplissage contrôlé des formulaires CERFA officiels**

## Objectif

Utiliser les formulaires CERFA officiels applicables et pré-remplir les champs
compatibles avec les données validées du Projet, sans modifier leur structure
graphique.

## Fonctionnalités

- référentiel des formulaires et versions officielles ;
- association d'un CERFA à un Projet et, si nécessaire, à un Dossier DP ;
- pré-remplissage des données Client, adresse et projet ;
- référence de la source de chaque champ ;
- liste des champs manquants ou à confirmer ;
- contrôles de cohérence ;
- validation humaine ;
- génération du fichier rempli ;
- conservation du formulaire source ;
- versions, corrections et historique ;
- statut préparé, à contrôler, validé, transmis ou archivé.

## Dépendances

- Sprint 1 pour le Projet, Client et adresse ;
- Sprint 2 pour les informations de localisation ;
- Sprint 3 à 5 pour les caractéristiques techniques requises ;
- Sprint 7 pour le Dossier DP ;
- accès aux modèles CERFA officiels ;
- règles de contrôle administratif.

## Livrables

- référentiel des CERFA ;
- objet CERFA et versions ;
- mécanisme de pré-remplissage ;
- rapport des champs manquants ;
- fichier CERFA rempli ;
- preuve de contrôle et de validation ;
- historique des corrections.

## Critères de validation

- le bon formulaire officiel est sélectionné ;
- la version officielle utilisée est conservée ;
- les données pré-remplies proviennent du Projet ou d'une source autorisée ;
- aucune donnée absente n'est inventée ;
- les champs manquants sont explicitement signalés ;
- le graphisme et la structure du CERFA ne sont pas modifiés ;
- un CERFA validé est immuable ;
- une correction crée une nouvelle version ;
- la validation finale est humaine et auditée ;
- le fichier est rattaché au bon Projet et au bon Dossier DP.

---

# Sprint 9 - Rapport complet

## Nom

**Rapport technique, commercial et administratif consolidé**

## Objectif

Assembler dans un livrable PDF cohérent les données, résultats et documents du
Projet, en conservant la traçabilité de toutes les versions utilisées.

## Fonctionnalités

- rapports technique, client, commercial et administratif ;
- page de couverture et identification du Projet ;
- synthèse Client, site, GPS et hypothèses ;
- cartes et captures ;
- photographies et observations ;
- calepinage par pan et groupes ;
- production et courbes ;
- dimensionnement et schémas ;
- synthèse des Produits ;
- Devis selon les droits de visibilité ;
- pièces DP et CERFA ;
- annexes et Documents ;
- modèles de rapport versionnés ;
- table des matières, pagination, légendes et sources ;
- génération PDF ;
- validation, transmission et archivage ;
- détection des sources obsolètes.

## Dépendances

- Sprints 1 à 8 ;
- modèle documentaire ;
- moteur de génération PDF ;
- règles de visibilité Client, interne et administrative ;
- versions validées des sources ;
- stockage documentaire.

## Livrables

- objet Rapport ;
- modèles de rapports par type ;
- PDF complet et annexes ;
- liste des sources et versions ;
- contrôle de qualité visuelle ;
- workflow de revue et validation ;
- historique des rapports transmis et archivés.

## Critères de validation

- un Rapport est toujours rattaché à un Projet ;
- les sections affichent des données issues des bonnes versions ;
- les cartes et résultats utilisent le GPS et l'Étude sélectionnés ;
- les documents confidentiels sont exclus des versions Client ;
- les PDF ne présentent ni page blanche, ni débordement, ni texte tronqué ;
- les unités, sources, hypothèses et réserves sont visibles ;
- un Rapport validé ou transmis est immuable ;
- une modification source identifie les rapports à revoir ;
- une nouvelle génération crée une nouvelle version ;
- le rapport complet est exploitable par le Client et le bureau d'étude.

---

# Sprint 10 - CRM, Planning, Stock et SAV

## Nom

**Pilotage commercial, opérationnel et après-vente**

## Objectif

Compléter le cycle de vie du Projet avec le suivi commercial, la planification,
la gestion des produits et le service après-vente, sans créer de dossier parallèle.

## Fonctionnalités

### CRM

- contacts et activités ;
- opportunités ;
- pipeline commercial ;
- relances et prochaines actions ;
- agenda et rendez-vous ;
- synchronisation contrôlée avec le Projet ;
- historique des interactions ;
- indicateurs de conversion et de portefeuille.

### Planning

- tâches et jalons ;
- responsables et ressources ;
- dates prévisionnelles et réelles ;
- dépendances ;
- charge et disponibilité ;
- échéances administratives, installation et SAV ;
- alertes de retard et de conflit.

### Stock

- catalogue utilisable en stock ;
- emplacements ;
- entrées et sorties ;
- réservations par Projet ;
- lots et numéros de série ;
- produits livrés et installés ;
- retours et ajustements ;
- seuils et alertes.

### SAV

- demandes après-vente ;
- équipements installés ;
- garanties ;
- diagnostic et interventions ;
- pièces consommées ;
- compte rendu ;
- suivi jusqu'à clôture ;
- lien avec le Projet et les documents d'installation.

## Dépendances

- Sprints 1 à 9 ;
- Projet comme source de vérité ;
- Clients, Produits, Devis, Documents et statuts existants ;
- référentiel des utilisateurs, rôles et ressources ;
- règles de stock et de garantie de l'entreprise ;
- calendrier et notifications.

## Livrables

- module CRM et pipeline ;
- agenda et suivi des activités ;
- module Planning ;
- module Stock et réservations ;
- équipements installés et numéros de série ;
- module SAV et interventions ;
- alertes et tableaux de pilotage ;
- journal des synchronisations ;
- documentation d'exploitation du cycle complet.

## Critères de validation

- une Opportunité peut être convertie en Projet sans perte d'historique ;
- le CRM ne crée pas de doublon de Client ou de Projet ;
- les activités et rendez-vous sont rattachables au Projet ;
- les tâches et jalons affichent les échéances et responsables ;
- les produits peuvent être réservés pour un Projet ;
- les mouvements de stock sont tracés avec leur Projet ;
- les numéros de série des équipements installés sont conservés ;
- un dossier SAV retrouve le Projet, les produits installés et les garanties ;
- les interventions et pièces utilisées sont historisées ;
- les modules ne modifient pas directement les données maîtresses appartenant à
	un autre domaine ;
- le cycle Prospect -> Étude -> Devis -> Installation -> SAV est consultable
	depuis le Projet ;
- les droits d'accès protègent les données commerciales, financières et
	personnelles.

---

## Conditions générales de validation de la roadmap

Un sprint ne peut être déclaré terminé que si :

- ses livrables sont disponibles dans un environnement de test ;
- les critères de validation du sprint sont vérifiés ;
- les parcours nominaux et les erreurs principales sont testés ;
- les droits d'accès sont définis pour les nouveaux objets ;
- les données sont rattachées au Projet ;
- les versions et validations nécessaires sont historisées ;
- les documents générés ont fait l'objet d'un contrôle visuel ;
- la documentation du sprint est à jour ;
- les dépendances et impacts sur les sprints suivants sont documentés ;
- aucun module hors périmètre n'a été introduit sans décision formelle.

## État cible après le Sprint 10

À l'issue des 10 sprints, SCTD Solar Study Pro V10 doit permettre de suivre un
dossier photovoltaïque de bout en bout :

```text
Client / CRM
		-> Projet
				-> Étude et GPS
						-> Cartographie
								-> Calepinage
										-> Production
												-> Dimensionnement électrique
														-> Devis
																-> DP / CERFA
																		-> Rapport complet
																				-> Planning / Stock / Installation / SAV
```

Chaque étape reste rattachée au même Projet, conserve ses propres responsabilités
et respecte la règle fondamentale : **le Projet est la source unique de vérité du
dossier**.
