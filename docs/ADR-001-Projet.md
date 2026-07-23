# ADR-001 - Le Projet comme source unique de vérité

**Statut :** Accepté  
**Date :** 23 juillet 2026  
**Version produit :** SCTD Solar Study Pro V10  
**Décideurs :** Architecture produit SCTD INDUSTRIES

---

## 1. Décision

L'objet **Projet** est la source unique de vérité du logiciel SCTD Solar Study Pro
V10 pour tout dossier photovoltaïque.

Toutes les informations communes à un dossier doivent être rattachées au Projet
ou être accessibles depuis lui. Les modules fonctionnels ne doivent pas créer de
copie indépendante du contexte du dossier, ni maintenir une fiche parallèle qui
pourrait diverger de celle du Projet.

Le Projet est le point de rattachement obligatoire des éléments suivants :

- Client et contacts concernés ;
- adresse du site ;
- GPS officiel unique ;
- Études et leurs versions ;
- pans de toiture et calepinages ;
- groupes de panneaux et résultats de production ;
- dimensionnement électrique ;
- Produits utilisés ou proposés ;
- Devis et éléments financiers liés ;
- Dossier DP et pièces administratives ;
- CERFA ;
- Rapports et documents ;
- activités CRM, planning, stock et SAV.

Cette décision est normative : tout nouveau module doit démontrer comment il
utilise le Projet et respecter les règles de propriété, de modification et de
versionnement décrites dans cet ADR.

---

## 2. Contexte

SCTD Solar Study Pro V10 couvre des métiers différents : commercial, bureau
d'étude, administratif, installation, facturation et SAV. Chacun de ces métiers
manipule des informations liées au même site et au même dossier.

Sans règle centrale, les risques sont les suivants :

- plusieurs adresses différentes pour un même site ;
- plusieurs coordonnées GPS concurrentes ;
- un calepinage différent selon le devis et le rapport ;
- des produits techniques divergents entre l'étude, le stock et la facture ;
- des documents générés à partir de versions inconnues ;
- une mise à jour client qui ne serait pas répercutée de façon traçable ;
- une impossibilité de déterminer quelle donnée est correcte ;
- des corrections manuelles invisibles et impossibles à auditer.

Le Projet fournit le contexte stable qui permet de relier les modules sans les
transformer en applications indépendantes.

---

## 3. Responsabilités de l'objet Projet

L'objet Projet a les responsabilités suivantes.

### 3.1 Identifier le dossier

Le Projet possède une identité stable : identifiant technique, référence lisible,
titre, Client principal, responsable, entité porteuse et statut. Cette identité
reste stable pendant toute la durée du dossier.

Un identifiant ou une référence ne doit pas être réutilisé après archivage. Un
changement de titre ou de responsable ne constitue pas la création d'un nouveau
Projet.

### 3.2 Porter le contexte du site

Le Projet porte l'adresse du site d'installation et la référence vers son GPS
officiel. Il distingue l'adresse du site de l'adresse de contact ou de
facturation du Client.

L'adresse du site peut être complétée ou corrigée dans le Projet, avec historique
et analyse d'impact si elle a déjà été utilisée dans un livrable.

### 3.3 Organiser le cycle de vie

Le Projet porte le statut global du dossier, par exemple :

`Prospect -> Qualifié -> En étude -> À valider -> Devis envoyé -> Accepté -> Administratif -> Planifié -> Installé -> Facturé -> SAV -> Clôturé`

Les transitions sont contrôlées, historisées et soumises aux prérequis de chaque
étape. Un statut global ne remplace pas les validations spécialisées d'une étude,
d'un devis, d'un CERFA ou d'un rapport.

### 3.4 Rattacher les modules

Le Projet permet de retrouver tous les objets liés au dossier. Il donne à chaque
module un contexte commun et une référence stable.

Un module peut posséder ses propres objets enfants, mais ceux-ci doivent contenir
une référence vers le Projet, directement ou par une relation résoluble. Un objet
orphelin ne peut pas être considéré comme un élément officiel du dossier.

### 3.5 Contrôler les versions

Le Projet permet d'identifier les versions d'étude et les livrables actifs. Il
conserve les versions historiques au lieu de les écraser.

Lorsqu'une donnée critique change, le Projet doit permettre d'identifier les
Études, Devis, DP, CERFA, Rapports et autres Documents susceptibles d'être
obsolètes ou à revoir.

### 3.6 Préserver la traçabilité

Les changements importants du Projet sont audités : auteur, date, ancienne valeur
ou ancienne version, nouvelle valeur ou nouvelle version, motif et résultat.

Les validations sont explicites. Un simple champ booléen ou un changement de
statut non justifié ne constitue pas une preuve suffisante de validation.

### 3.7 Gérer l'archivage

Le Projet est archivé ou clôturé, mais il n'est pas supprimé physiquement lorsque
des objets, documents, factures ou historiques y sont rattachés.

Une réouverture est une action contrôlée et auditée. Elle ne doit pas rendre
silencieusement valides des versions précédemment obsolètes.

---

## 4. Données contenues ou rattachées au Projet

### 4.1 Identité et gouvernance

Le Projet contient ou référence :

- identifiant technique ;
- référence métier ;
- titre ;
- type d'installation ;
- statut ;
- priorité ;
- origine du dossier ;
- responsable interne ;
- agence ou entité ;
- dates de création, cible et clôture ;
- motif d'abandon ou de clôture ;
- historique et journal d'audit.

### 4.2 Client et personnes liées

Le Projet référence un Client principal et peut référencer plusieurs Contacts,
intervenants ou responsables. La fiche Client reste la référence de l'identité
client ; le Projet conserve éventuellement un instantané dans les documents émis
pour préserver l'historique.

Une modification de la fiche Client ne doit pas réécrire un devis, une facture,
un CERFA ou un rapport déjà émis.

### 4.3 Adresse du site

Le Projet possède une adresse principale d'installation : voie, complément,
code postal, commune, département, pays et niveau de complétude. L'adresse peut
être accompagnée d'informations cadastrales ou de remarques de site.

L'adresse de site n'est pas déduite à nouveau par la Cartographie, le CRM ou le
module DP. Ces modules la consultent depuis le Projet.

### 4.4 GPS officiel

Le Projet possède un seul GPS officiel actif. Le point comprend notamment :

- latitude et longitude lorsqu'elles sont validées ;
- système de coordonnées ;
- précision connue ;
- source ;
- statut ;
- date et auteur de sélection ;
- date et auteur de validation ;
- preuve ou capture de contrôle ;
- version et historique ;
- commentaire ou réserve.

Un GPS peut être vide ou à valider au début du dossier. L'absence de coordonnées
ne justifie pas la création d'un second point par un autre module.

### 4.5 Études et versions

Le Projet référence une ou plusieurs Études, chacune avec ses hypothèses, son
statut, ses versions et ses validations. Une Étude active est identifiée pour les
livrables courants.

Le Projet est le point de rattachement des résultats techniques ; il ne remplace
pas les détails propres à l'Étude.

### 4.6 Calepinage et technique

Le Projet donne accès aux versions de calepinage, Pans de toiture, Obstacles,
Groupes de panneaux, Produits, résultats de Production et dimensionnements
électriques.

Ces objets sont spécialisés et possèdent leurs propres responsables, validations
et versions. Ils ne doivent pas réécrire directement les données maîtresses du
Projet sans passer par leur interface de propriété.

### 4.7 Commercial et financier

Le Projet référence les Devis, lignes commerciales, conditions, CGV, Factures,
Acomptes, Paiements et Avoirs liés au dossier.

Les montants et documents émis sont figés dans leur propre version. Le Projet
permet de les retrouver, mais ne permet pas de réécrire silencieusement un
montant financier émis.

### 4.8 Administratif

Le Projet référence le Dossier DP, ses pièces, le CERFA, les captures, les
annotations et les validations. Les pièces utilisent le GPS et les données du
Projet ; elles conservent les versions exactes utilisées au moment de leur
génération.

### 4.9 Documents et rapports

Le Projet est le parent fonctionnel des Rapports, documents techniques,
photographies, captures, schémas, devis, factures, formulaires et preuves.

Chaque document possède son type, sa version, son auteur, sa date, son statut et
ses sources. Un document validé ou transmis est immuable.

### 4.10 Suivi opérationnel

Le Projet référence les activités CRM, tâches, jalons, réservations de stock,
produits installés, garanties, dossiers SAV et interventions. Ces objets
permettent de suivre le cycle de vie sans créer un nouveau dossier indépendant.

---

## 5. Propriété des données et droits de modification

La source unique de vérité ne signifie pas que seul un écran ou un module peut
écrire dans la base. Elle signifie que chaque donnée possède un propriétaire
fonctionnel clairement défini et que les autres modules passent par un contrat
contrôlé.

### 5.1 Règles générales d'écriture

Tout module qui modifie une donnée rattachée au Projet doit :

1. identifier le Projet concerné ;
2. vérifier le rôle et le droit de l'utilisateur ;
3. utiliser l'interface de propriété de la donnée ;
4. valider les contraintes de cohérence ;
5. créer une version lorsque la donnée est versionnée ;
6. enregistrer l'auteur, la date et le motif si nécessaire ;
7. signaler les livrables potentiellement impactés ;
8. ne jamais écraser un document émis ou une validation existante.

Une écriture directe d'un module consommateur sur une donnée qu'il ne possède pas
est interdite.

---

## 6. Modules autorisés à modifier le Projet

### 6.1 Module Projet : propriétaire principal

Le module Projet est le propriétaire de l'agrégat Projet. Il est le seul module
autorisé à modifier directement les attributs généraux du Projet :

- référence ;
- titre ;
- type d'installation ;
- statut global ;
- priorité ;
- origine ;
- responsable ;
- agence ou entité ;
- dates de pilotage ;
- motif de clôture ou d'abandon ;
- rattachement du Client principal, selon les règles de gouvernance ;
- rattachement de l'adresse du site ;
- rattachement du GPS officiel ;
- archivage et réouverture ;
- historique du Projet.

Le module Projet ne doit pas modifier à la place d'un autre domaine les détails
d'un Devis, d'une Facture, d'un calepinage, d'une Étude technique, d'un CERFA ou
d'un Rapport. Il enregistre les références et orchestre les transitions, mais la
responsabilité détaillée reste au module propriétaire.

### 6.2 Module Client : modification des données Client

Le module Client est autorisé à modifier la fiche Client et ses Contacts, dans le
respect des droits et de l'audit. Il peut demander la création d'un Projet ou
mettre à jour une référence client utilisée par un Projet, mais il ne modifie pas
librement les attributs techniques du Projet.

Si une modification Client concerne un document déjà émis, le module Client
signale l'impact ; il ne réécrit pas le document.

### 6.3 Module CRM : modification de l'activité commerciale

Le CRM est autorisé à modifier ses propres objets : Opportunité, activité,
rendez-vous, relance, étape du pipeline et notes CRM.

Il peut proposer une évolution du statut commercial du Projet ou demander une
transition, mais le statut global officiel est appliqué par le module Projet après
contrôle des prérequis.

Le CRM peut modifier les informations commerciales qui lui appartiennent. Il ne
modifie pas l'adresse officielle, le GPS, le calepinage, les résultats techniques,
les documents administratifs ou les montants d'un document financier émis.

### 6.4 Module GPS / Localisation : modification contrôlée du GPS

Le domaine GPS ou Localisation est autorisé à créer une nouvelle version du GPS
officiel et à modifier ses coordonnées, son statut, sa source et ses preuves,
uniquement dans le cadre du workflow de validation prévu.

Il ne crée jamais un second GPS actif pour le même Projet. Il ne modifie pas le
statut général du Projet ni les autres données du dossier.

La validation manuelle reste une décision de l'utilisateur habilité. Le module
peut préparer un point ou demander une revue, mais ne doit pas inventer une
coordonnée par défaut.

### 6.5 Module Adresse / Site : modification de l'adresse du Projet

Le domaine responsable des adresses est autorisé à créer ou corriger l'adresse
du site, avec contrôle de complétude et historique.

Une correction d'adresse déjà utilisée dans un document doit déclencher une
analyse d'impact. Elle ne doit pas modifier les anciennes pièces émises.

### 6.6 Module Étude : modification des données d'Étude

Le module Étude est autorisé à créer, versionner et valider les Études, leurs
hypothèses, leurs variantes, leurs réserves et leurs résultats de revue.

Il peut rattacher ses propres objets au Projet. Il ne modifie pas directement le
statut global du Projet sans passer par une transition contrôlée et il ne remplace
pas le GPS officiel par une valeur locale.

### 6.7 Module Calepinage : modification des objets de calepinage

Le module Calepinage est autorisé à modifier :

- Pans de toiture ;
- géométries et orientations des pans ;
- Obstacles ;
- ModulesPanneaux ;
- Groupes de panneaux ;
- versions de calepinage ;
- validations propres au calepinage.

Il peut signaler au Projet qu'une donnée technique est à revoir. Il ne modifie
pas l'adresse, le Client ou le GPS officiel et ne réécrit pas un Rapport validé.

### 6.8 Module Production : modification des résultats de production

Le module Production est autorisé à créer des versions de résultats, hypothèses
de pertes, courbes et variantes de calcul. Il conserve les entrées utilisées et
la version du moteur de calcul.

Il ne modifie pas le calepinage source, les Produits catalogue ou le GPS. Si une
entrée lui semble incorrecte, il crée une alerte ou demande une correction au
module propriétaire.

### 6.9 Module Dimensionnement : modification du dimensionnement

Le module Dimensionnement est autorisé à créer et modifier ses circuits,
sections, protections, schémas, contrôles et validations techniques.

Il ne modifie pas directement un Groupe de panneaux, un Produit catalogue ou un
résultat de Production. Il demande une nouvelle version au module concerné si
une correction de source est nécessaire.

### 6.10 Module Produit / Catalogue : modification du référentiel Produit

Le module Produit est autorisé à créer et versionner les fiches du catalogue :

- panneaux ;
- onduleurs ;
- batteries ;
- câbles ;
- protections ;
- accessoires ;
- prestations.

Il peut désactiver une fiche catalogue, mais ne doit pas réécrire rétroactivement
la version d'un Produit utilisée dans une Étude, un Devis, un Stock ou un Rapport.

L'utilisation d'un Produit dans un Projet est une relation versionnée. Le module
Produit ne modifie pas directement les quantités ou choix retenus dans le Projet.

### 6.11 Module Devis : modification des objets commerciaux

Le module Devis est autorisé à créer et versionner les Devis, lignes, conditions,
remises, CGV utilisées et calculs de TVA applicables au document.

Il peut demander une transition du Projet, par exemple vers `Devis envoyé` ou
`Accepté`, mais la transition est confirmée par le module Projet selon les droits.

Il ne modifie pas l'Étude technique, le Produit catalogue, le Client maître, le
GPS ou le Rapport. Les lignes et montants d'un Devis émis sont figés.

### 6.12 Module Facturation : modification des objets financiers

Le module Facturation est autorisé à créer et gérer Factures, Acomptes, Paiements,
Avoirs et leurs statuts financiers, selon les règles comptables de l'entreprise.

Il peut signaler qu'un Projet est facturé ou qu'un solde reste dû, mais ne
réécrit pas les attributs généraux du Projet et ne modifie pas un Devis accepté.

### 6.13 Module DP : modification du dossier administratif DP

Le module DP est autorisé à créer et versionner le Dossier DP, les pièces DP, les
captures, les annotations, les checklists, les réserves et les validations
administratives propres au dossier.

Il consulte le Projet, son adresse, son GPS et son Étude. Il ne modifie pas ces
objets maîtres. Si une donnée manque ou semble fausse, il crée une réserve ou une
demande de correction auprès du propriétaire compétent.

### 6.14 Module CERFA : modification du dossier CERFA

Le module CERFA est autorisé à créer les versions pré-remplies et contrôlées du
formulaire officiel, ainsi que leurs métadonnées, champs manquants et validations.

Il ne modifie pas graphiquement le formulaire officiel, ne modifie pas le Projet
et ne transforme pas une donnée absente en donnée inventée. Une donnée source
incorrecte est corrigée par le module propriétaire, puis le CERFA est régénéré en
nouvelle version.

### 6.15 Module Rapport : modification des livrables Rapport

Le module Rapport est autorisé à composer, générer et versionner les Rapports et
PDF. Il peut sélectionner les sources autorisées et enregistrer la liste des
versions utilisées.

Il ne modifie aucune donnée métier source. Une correction est faite dans le
module propriétaire, puis un nouveau Rapport est généré. Un Rapport validé,
transmis ou archivé est immuable.

### 6.16 Modules Planning, Stock et SAV

Ces modules sont autorisés à modifier leurs propres objets :

- Planning : tâches, jalons, ressources, échéances et affectations ;
- Stock : mouvements, réservations, emplacements, numéros de série et équipements ;
- SAV : dossiers, garanties, interventions, diagnostics et pièces utilisées.

Ils peuvent mettre à jour un état opérationnel prévu par le cycle de vie du Projet
via une transition contrôlée. Ils ne modifient pas le Client, le GPS, l'adresse, le
calepinage, la production, le Devis, le CERFA ou le Rapport.

---

## 7. Modules en consultation seule du Projet

Un module en consultation seule peut lire les données du Projet et de ses objets
liés, afficher une synthèse ou produire une demande de correction. Il ne peut pas
modifier directement les attributs de l'agrégat Projet ni créer une copie
concurrente.

### 7.1 Cartographie

La Cartographie consulte :

- l'adresse du site ;
- le GPS officiel ;
- la référence du Projet ;
- les parcelles et données liées déjà validées.

Elle peut créer ses propres VuesCartographiques, Captures et Annotations dans son
périmètre, mais elle ne modifie pas le GPS, l'adresse ou le Projet. Elle doit
utiliser le GPS officiel pour toutes ses cartes.

### 7.2 Street View et Satellite

Street View et Satellite consultent le GPS du Projet et produisent éventuellement
une capture ou une vue documentée. Ils ne modifient jamais les coordonnées du
Projet et ne créent pas une localisation de remplacement.

### 7.3 Rapport en tant que consommateur

Le Rapport consulte les versions validées de l'Étude, du GPS, du calepinage, de la
Production, du Dimensionnement, du Devis et des documents. Il écrit uniquement
son propre livrable et ses métadonnées.

### 7.4 CRM en tant que vue du dossier

Le CRM consulte le statut global, l'adresse, le GPS, les échéances, les montants
autorisés et les documents partageables. Il écrit ses activités et objets
commerciaux, mais ne modifie pas directement les données techniques ou
administratives du Projet.

### 7.5 Installateur et vue terrain

La vue installateur consulte le Projet, les plans validés, les Produits prévus,
les consignes et les documents utiles. Elle peut créer des remarques terrain,
photos, tâches ou demandes de révision dans les modules dont elle dépend.

Elle ne modifie pas directement une Étude validée, un GPS officiel, un Devis, un
CERFA ou un Rapport. Une observation terrain déclenche une demande ou une nouvelle
version contrôlée.

### 7.6 Vues de pilotage et tableaux de bord

Les tableaux de bord consultent les Projets et leurs indicateurs. Ils ne doivent
pas recalculer une donnée métier à partir d'une copie locale ni écrire un statut
pour corriger une incohérence. Une anomalie est remontée au module propriétaire.

---

## 8. Matrice des droits par donnée

| Donnée ou objet | Propriétaire d'écriture | Modules autorisés à consulter | Modules interdits d'écriture directe |
| --- | --- | --- | --- |
| Identité et statut général du Projet | Projet | Tous les modules autorisés | Tous sauf Projet |
| Client et Contacts | Client | Projet, CRM, Devis, Facturation, DP, CERFA, Rapport, SAV | Modules techniques et documentaires |
| Adresse du site | Projet / domaine Adresse | Cartographie, DP, CRM, Calepinage, Rapport, tous les modules liés | Cartographie, CRM, DP, Rapport |
| GPS officiel | GPS / Localisation | Cartographie, Street View, Satellite, DP, Calepinage, Rapport, CRM | Tous les consommateurs |
| Étude et hypothèses | Étude | Calepinage, Production, Dimensionnement, Devis, DP, Rapport | Modules consommateurs |
| Pan de toiture | Calepinage | Production, Dimensionnement, Devis, DP, Rapport | Modules consommateurs |
| Groupe de panneaux | Calepinage | Production, Dimensionnement, Devis, Rapport | Modules consommateurs |
| Produit catalogue | Produit / Catalogue | Étude, Calepinage, Production, Dimensionnement, Devis, Stock, SAV | Modules consommateurs |
| Résultat de Production | Production | Dimensionnement, Devis, Rapport, CRM selon droits | Tous sauf Production |
| Dimensionnement électrique | Dimensionnement | Rapport, DP, CERFA selon périmètre | Tous sauf Dimensionnement |
| Devis | Devis | CRM, Projet, Facturation, Rapport | Tous sauf Devis |
| Facture et paiement | Facturation | Projet, CRM, administration autorisée | Tous sauf Facturation |
| Dossier DP | DP | Projet, Rapport, administration autorisée | Tous sauf DP |
| CERFA | CERFA | DP, Rapport, administration autorisée | Tous sauf CERFA |
| Rapport | Rapport | Projet, CRM ou Client selon visibilité | Tous sauf Rapport |
| Activité CRM | CRM | Projet, Client, utilisateurs autorisés | Tous sauf CRM |
| Planning | Planning | Projet, CRM, installateur, administration | Tous sauf Planning |
| Stock | Stock | Projet, installateur, SAV, administration | Tous sauf Stock |
| SAV | SAV | Projet, Client, installateur, administration | Tous sauf SAV |

Cette matrice exprime la propriété fonctionnelle. Les permissions techniques
peuvent être plus fines, mais ne doivent pas permettre à un module de contourner
la propriété métier.

---

## 9. Interfaces entre modules

Les modules communiquent avec le Projet par des contrats explicites :

### 9.1 Lecture du Projet

Une lecture retourne au minimum :

- identifiant et référence du Projet ;
- Client principal ;
- adresse de site ;
- GPS officiel et sa version ;
- statut global ;
- versions actives des Études et livrables ;
- indicateurs de complétude ;
- alertes et objets à revoir.

Le module consommateur reçoit une représentation adaptée à son besoin, mais la
source reste le Projet. Une vue simplifiée ne devient jamais une nouvelle fiche
maître.

### 9.2 Demande de modification

Lorsqu'un module consommateur détecte une donnée incorrecte, il crée une demande
contenant :

- Projet concerné ;
- objet et attribut signalés ;
- valeur observée ;
- motif ;
- niveau d'urgence ;
- auteur ;
- pièce justificative éventuelle ;
- module propriétaire destinataire.

Le module propriétaire décide de la correction, crée une nouvelle version si
nécessaire et traite l'impact sur les livrables.

### 9.3 Événement de modification

Après une modification validée, le système doit pouvoir publier un événement
fonctionnel indiquant :

- Projet concerné ;
- objet modifié ;
- ancienne et nouvelle version ;
- auteur et date ;
- motif ;
- livrables potentiellement impactés ;
- statut de traitement de l'impact.

Les modules consommateurs peuvent alors marquer leur propre résultat comme `À
revoir`, sans modifier la donnée source.

### 9.4 Consultation de documents

Un module qui lit un Document doit connaître son statut, sa version, son origine,
son Projet et ses droits de visibilité. Il ne peut pas remplacer le fichier d'un
document validé.

---

## 10. Gestion des conflits et corrections

### 10.1 Conflit de donnée maître

Si deux utilisateurs proposent des valeurs différentes pour le Client, l'adresse,
le GPS ou le statut du Projet, le module propriétaire ouvre une résolution de
conflit. La dernière écriture technique ne devient pas automatiquement la valeur
officielle.

La décision conserve les valeurs proposées, le choix retenu, l'auteur, la date et
le motif.

### 10.2 Donnée incorrecte détectée par un consommateur

Le consommateur ne corrige pas directement la source. Il crée une demande de
correction et peut suspendre ou marquer son propre livrable comme `À revoir`.

### 10.3 Modification après émission

Une modification du Client, de l'adresse, du GPS, d'un Produit ou d'une donnée
technique après émission d'un Devis, d'une DP, d'un CERFA ou d'un Rapport ne
réécrit pas le document existant.

Le système :

1. conserve le livrable émis ;
2. crée une nouvelle version de la donnée source ;
3. identifie les livrables impactés ;
4. demande une revue ;
5. génère un nouveau livrable uniquement après décision.

### 10.4 Suppression demandée

Une demande de suppression est traitée comme une demande d'archivage si l'objet
est référencé par le Projet ou un document. La suppression physique exige une
règle de conservation explicite et ne doit pas casser l'historique.

---

## 11. Conséquences positives

Cette décision apporte :

- une navigation et une recherche centrées sur le dossier ;
- une réduction de la ressaisie ;
- une cohérence entre étude, vente, administratif et SAV ;
- une localisation GPS unique et vérifiable ;
- des documents reproductibles à partir de versions connues ;
- une responsabilité claire pour chaque donnée ;
- une analyse d'impact possible en cas de modification ;
- une extension des modules sans création de sources concurrentes.

---

## 12. Contraintes et compromis

Cette décision impose davantage de discipline qu'une écriture libre dans les
objets partagés :

- chaque module doit connaître son propriétaire de donnée ;
- les transitions et demandes de correction doivent être explicites ;
- les versions doivent être gérées pour les résultats et documents ;
- les parcours utilisateurs peuvent comporter une étape de validation ;
- la conception des interfaces doit éviter les modifications ambiguës ;
- les indicateurs doivent préciser s'ils lisent une version active ou historique.

Ces contraintes sont acceptées car elles réduisent le risque de dossiers
contradictoires et sont indispensables à un ERP multi-métiers.

---

## 13. Règles de conformité pour les futurs modules

Avant d'intégrer un nouveau module, l'équipe doit répondre aux questions suivantes :

1. Quel objet le module possède-t-il fonctionnellement ?
2. Quels attributs lit-il depuis le Projet ?
3. Quels attributs peut-il modifier et pourquoi ?
4. Le module crée-t-il une nouvelle donnée maître par erreur ?
5. Quelles versions de sources sont conservées dans ses résultats ?
6. Quels livrables deviennent `À revoir` après une modification ?
7. Quels rôles peuvent écrire, valider, transmettre ou archiver ?
8. Comment les erreurs et demandes de correction sont-elles journalisées ?
9. Comment le module se comporte-t-il si le Projet est archivé ?
10. Comment ses objets restent-ils accessibles depuis le Projet ?

Un module qui ne répond pas à ces questions ne doit pas être considéré comme
conforme à l'architecture V10.

---

## 14. Alternatives rejetées

### 14.1 Une fiche Projet par module

**Rejetée.** Cette approche provoquerait des divergences entre l'étude, le CRM,
le devis et les documents administratifs.

### 14.2 Un GPS par écran ou par source cartographique

**Rejetée.** Elle rendrait impossible la garantie qu'une carte, une pièce DP et un
rapport portent sur le même site.

### 14.3 Une copie modifiable des données du Projet dans chaque module

**Rejetée.** Une copie peut être figée dans un document historique, mais elle ne
doit pas devenir une nouvelle donnée opérationnelle.

### 14.4 Une mise à jour directe par tous les modules

**Rejetée.** Elle effacerait la responsabilité fonctionnelle, rendrait les
conflits difficiles à résoudre et fragiliserait l'audit.

---

## 15. Critères de conformité

L'implémentation est conforme à cet ADR si :

- chaque dossier possède un Projet identifiable ;
- le Projet est le point d'accès aux modules et livrables ;
- un Projet ne possède qu'un GPS officiel actif ;
- les modules consommateurs n'écrivent pas directement les données maîtresses ;
- chaque donnée critique possède un propriétaire fonctionnel ;
- les changements sensibles sont versionnés et audités ;
- les documents émis restent immuables ;
- les modifications peuvent produire une analyse d'impact ;
- aucune donnée métier critique n'est maintenue uniquement dans un module
  consommateur ;
- la matrice des droits est testée dans les parcours utilisateurs.

---

## 16. Décision finale

Le Projet est l'agrégat fonctionnel central de SCTD Solar Study Pro V10 et la
source unique de vérité de chaque dossier photovoltaïque.

Les modules enrichissent leurs propres objets et consultent le Projet selon des
interfaces contrôlées. Le module Projet gouverne les attributs généraux, le
rattachement du dossier et son cycle de vie. Les modules spécialisés possèdent
leurs données métier, mais aucun ne peut créer une vérité parallèle ou modifier
silencieusement la source d'un autre domaine.

Cette décision s'applique à toute nouvelle fonctionnalité, tout nouveau module,
toute intégration et tout document produit par le logiciel.
