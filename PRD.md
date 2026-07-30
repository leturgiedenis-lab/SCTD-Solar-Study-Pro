# PRD - SCTD Solar Study Pro V10

**Statut :** Document de référence produit  
**Version :** V10  
**Éditeur :** SCTD INDUSTRIES  
**Nature :** ERP spécialisé dans les études photovoltaïques  
**Public :** Architecture, produit, développement, qualité, déploiement et utilisateurs référents  
**Dernière mise à jour :** 23 juillet 2026

---

## Préambule et principes directeurs

SCTD Solar Study Pro V10 est un ERP complet dédié à la préparation, à la
conception, à la vente, à la réalisation et au suivi de projets photovoltaïques.
Il doit couvrir le cycle de vie complet d'un dossier, depuis la qualification
commerciale jusqu'au service après-vente, en conservant une continuité parfaite
des données et des documents.

Le produit est conçu autour des principes suivants :

1. **Le Projet est la seule source de vérité.** Toutes les informations utiles à
   une étude, une décision commerciale, une formalité administrative, un devis,
   une facture ou un rapport sont rattachées à un Projet.
2. **Une donnée métier n'est saisie qu'une fois.** Les modules consomment les
   données du Projet et les enrichissent selon leurs responsabilités.
3. **Les productions sont traçables.** Chaque calcul, document, capture,
   validation et changement important possède un auteur, une date, une version et
   un statut.
4. **Les sources officielles sont identifiées.** Les panneaux, composants,
   formulaires et données cartographiques doivent conserver leur origine, leur
   date de consultation et leur version lorsque cela est possible.
5. **L'utilisateur garde la décision finale.** Les automatismes préparent,
   contrôlent et signalent ; ils ne remplacent pas la validation humaine sur les
   points réglementaires et techniques.
6. **Les modules sont découplés.** Un module peut évoluer sans réimplémenter les
   données maîtresses ni créer une seconde vérité.
7. **Les documents sont des livrables versionnés.** Un PDF transmis ou validé ne
   doit pas changer silencieusement lorsqu'une donnée source est modifiée.

### Périmètre général

Le périmètre V10 comprend :

- la gestion des clients, contacts et adresses ;
- la création et le suivi des Projets photovoltaïques ;
- la localisation et la vérification manuelle des coordonnées GPS ;
- la cartographie technique et administrative ;
- le calepinage multi-pans avec obstacles et groupes ;
- les calculs de production et le dimensionnement électrique ;
- les devis, conditions commerciales, factures et paiements ;
- les dossiers de déclaration préalable et les pièces DP ;
- le pré-remplissage des CERFA officiels sans altération graphique ;
- la génération de rapports PDF et l'assemblage documentaire ;
- le CRM, le pipeline, l'agenda et le suivi ;
- le planning, le stock et le SAV ;
- l'audit des opérations et la gouvernance des données.

Ne sont pas des objectifs de la première livraison : la réalisation automatique de
formalités engageantes sans validation, la modification des formulaires officiels,
ou la production de recommandations électriques non validées par un professionnel.

---

# 1 Vision

## 1.1 Objectifs du logiciel

SCTD Solar Study Pro V10 doit devenir le référentiel opérationnel unique de SCTD
INDUSTRIES pour les projets photovoltaïques. Ses objectifs sont les suivants :

- réduire la ressaisie entre le commercial, le bureau d'étude, l'administratif,
  la facturation et le SAV ;
- fiabiliser les études grâce à des données techniques, cartographiques et
  documentaires cohérentes ;
- accélérer la production d'un dossier complet et présentable au client ;
- rendre chaque hypothèse de calcul visible, modifiable avec justification et
  réutilisable ;
- standardiser les pièces administratives et les rapports ;
- permettre le pilotage de l'activité par les statuts, échéances, montants,
  marges, charges et alertes ;
- assurer une traçabilité suffisante pour comprendre qui a fait quoi, quand et à
  partir de quelle version des données ;
- préparer l'évolution vers des intégrations externes sans rendre ces services
  indispensables au fonctionnement du dossier ;
- fournir une base exploitable par plusieurs profils avec des droits adaptés.

## 1.2 Utilisateurs

### Installateurs

Les installateurs utilisent le Projet comme dossier d'intervention. Ils doivent
pouvoir consulter les coordonnées, les plans, les équipements prévus, les
contraintes de pose, les documents utiles, les consignes de sécurité et le statut
des approvisionnements. Leur interface doit privilégier la lisibilité sur mobile,
les pièces jointes et les actions rapides sur le terrain.

Ils ne doivent pas pouvoir modifier silencieusement les hypothèses d'étude,
changer un panneau officiel ou valider un document administratif réservé à un
autre rôle. Toute remarque terrain doit être enregistrée dans le Projet et
pouvoir déclencher une révision.

### Bureaux d'étude

Les bureaux d'étude produisent et valident le calepinage, les hypothèses de
production, le dimensionnement électrique, les schémas, les pièces techniques,
les plans et le rapport. Ils gèrent les versions, les alertes de cohérence et les
réserves.

Leur espace doit afficher les données qui contrôlent les résultats : orientation,
inclinaison, surfaces, obstacles, équipements, pertes, sections, protections et
hypothèses de raccordement. Une étude ne peut devenir la version de référence
qu'après validation explicite.

### Commercial

Le commercial qualifie un contact, crée ou retrouve un Client, ouvre un Projet,
prépare un devis et suit l'opportunité dans le pipeline. Il visualise les éléments
nécessaires à la vente : adresse, photos autorisées, synthèse de production,
puissance, prix, marge, échéances et documents partageables.

Le commercial ne doit pas éditer directement une donnée technique validée. Il peut
soumettre une demande de modification ou créer une nouvelle révision avec un
motif.

### Administrateur

L'administrateur gère les utilisateurs, rôles, droits, référentiels, numérotation,
paramètres d'entreprise, modèles documentaires, taux de TVA, catalogues, règles
de conservation et connexions externes.

Il dispose des fonctions de supervision, journalisation, archivage, restauration
prévue par la politique d'exploitation et contrôle des erreurs. Les opérations
sensibles restent auditées, y compris lorsqu'elles sont effectuées par un
administrateur.

### CRM

Le CRM est à la fois un module utilisateur et un domaine de données. Il gère les
contacts, activités, relances, opportunités, étapes du pipeline, rendez-vous,
notes et historique des interactions. Il ne crée pas une fiche de Projet
parallèle : dès qu'une opportunité devient un dossier d'étude, elle référence le
Projet unique.

## 1.3 Evolution future

L'architecture doit permettre, sans casser le modèle Projet :

- l'accès multi-agences et multi-sociétés ;
- le mode mobile ou hors ligne pour les visites ;
- des intégrations avec comptabilité, signature électronique, messagerie,
  stockage documentaire et outils de planification ;
- l'import de données de fabricants et de sources cartographiques supplémentaires ;
- l'analyse de portefeuille, de marge et de performance ;
- des modèles de calcul plus avancés, maintenus par version ;
- des notifications paramétrables et des circuits de validation ;
- l'extension vers d'autres technologies énergétiques, sans mélanger leurs règles
  avec celles du photovoltaïque.

---

# 2 Architecture générale

## 2.1 Organisation en domaines

Le système est organisé autour d'un noyau Projet et de modules spécialisés. Les
modules lisent les objets communs du Projet, apportent leurs propres objets et
créent des livrables rattachés au Projet. Aucun module ne doit dupliquer une
adresse, un GPS, un client ou un document sans référence explicite à l'objet
source.

### Clients

Le module Clients gère les personnes physiques et morales, les contacts,
coordonnées, adresses, consentements, informations de facturation et historique.
Il fournit une identité stable au Projet. Il doit gérer la détection de doublons,
les fusions contrôlées et les changements d'adresse sans réécrire l'historique des
anciens Projets.

### Etudes

Le module Etudes orchestre les versions d'analyse du Projet. Il regroupe les
hypothèses, le calepinage, la production, le dimensionnement, les contrôles, les
réserves et les validations. Une étude possède un statut, une version, un auteur,
des dates et un lien vers les livrables produits.

### Projet

Le module Projet est le noyau fonctionnel. Il identifie le dossier, son client,
son adresse, son GPS, son statut, ses intervenants, ses versions et ses documents.
Il expose les références communes consommées par tous les autres modules.

### Cartographie

Le module Cartographie collecte, affiche et documente les fonds et couches utiles
à l'étude : Plan IGN, orthophoto IGN, cadastre, Google Satellite et Street View.
Il ne décide pas du GPS définitif. Il consomme le point GPS validé du Projet et
conserve la source, la date, le cadrage et les captures utilisées.

### Calepinage

Le module Calepinage représente les pans de toiture ou zones d'implantation,
leurs orientations, inclinaisons, limites, obstacles, modules, rotations,
alignements et groupes électriques. Il produit un plan versionné et les
quantités de panneaux utilisées par la Production, le Devis et le Rapport.

### Production

Le module Production calcule les indicateurs énergétiques à partir du calepinage,
des équipements, du site et des hypothèses de pertes. Il conserve les paramètres,
la méthode, la version du moteur de calcul et les résultats par période. Il
produit des courbes et des synthèses compréhensibles par le client et vérifiables
par le bureau d'étude.

### Dimensionnement

Le module Dimensionnement électrique traduit le générateur et les équipements en
chaînes, sections, protections, tableaux, liaisons et schémas. Il contrôle les
contraintes saisies, signale les incohérences et prépare les éléments Consuel.
Les résultats sont soumis à validation par un professionnel habilité.

### Devis

Le module Devis compose une proposition commerciale à partir du catalogue et des
résultats du Projet. Il gère les lignes, quantités, prix, remises, coûts, marges,
TVA, conditions de paiement, validité, CGV, versions et statuts d'envoi ou
acceptation.

### Facturation

Le module Facturation transforme un devis accepté ou une commande autorisée en
factures. Il gère les acomptes, échéances, paiements, TVA, avoirs, soldes et
statuts d'impayé. Les montants sont figés dans chaque document émis ; une
modification du devis crée une nouvelle version et ne réécrit pas une facture.

### DP

Le module DP prépare le dossier de déclaration préalable à partir du Projet, du
GPS validé, des cartes, des photos, des annotations, des plans et des pièces
demandées. Il gère les versions, les contrôles de complétude, la validation
humaine et la génération des pièces DP1, DP2, DP4, DP6, DP7, DP8 et DP11.

### CERFA

Le module CERFA prépare les données destinées au formulaire officiel applicable.
Il utilise une version identifiée du CERFA, pré-remplit uniquement les champs
compatibles et laisse le document graphique officiel inchangé. La version finale
est contrôlée et validée par l'utilisateur responsable.

### Rapport

Le module Rapport assemble les résultats, plans, courbes, hypothèses, schémas,
photographies, pièces administratives et réserves dans un livrable PDF. Il doit
pouvoir produire un rapport interne détaillé et une version client maîtrisée,
avec une table des matières et un index des pièces.

### CRM

Le module CRM gère le cycle commercial, les activités, rendez-vous, relances,
notes, personnes liées et historique. Il référence les Projets et leurs statuts
sans devenir une base parallèle de dossiers techniques.

### Planning

Le module Planning gère les tâches, jalons, intervenants, dépendances, dates
prévisionnelles, dates réelles, indisponibilités et alertes. Il doit afficher au
minimum la charge par Projet, les échéances administratives et les interventions.

### Stock

Le module Stock gère les produits, lots, emplacements, entrées, réservations,
sorties, retours, seuils et liens avec les Projets. Les produits installés ou
réservés doivent être traçables jusqu'au Projet, et les numéros de série doivent
pouvoir être conservés lorsque le matériel le permet.

### SAV

Le module SAV gère les demandes après-vente, incidents, garanties, équipements
installés, interventions, pièces utilisées, comptes rendus et clôture. Il
réutilise les données du Projet et du matériel livré, sans recréer le contexte de
l'installation.

## 2.2 Interfaces intermodules

Les échanges entre modules sont fondés sur :

- la référence stable du Projet ;
- des objets partagés identifiés et versionnés ;
- des événements de changement de statut ou de validation ;
- des services d'accès aux données maîtresses ;
- des livrables documentaires attachés à un Projet ;
- des statuts et erreurs explicites plutôt que des modifications silencieuses.

Le module consommateur doit indiquer la version de la donnée qu'il a utilisée
lorsqu'un résultat calculé ou un document est produit. Une modification d'une
donnée critique doit pouvoir marquer les résultats dépendants comme « à revoir ».

## 2.3 Cycle de vie d'un Projet

Un cycle nominal peut suivre les états suivants :

`Prospect -> Qualifié -> Visite à planifier -> En étude -> Étude à valider -> Devis envoyé -> Accepté -> Administratif -> Planifié -> Installé -> Facturé -> SAV / Clôturé`

Les transitions doivent être contrôlées par rôle et par prérequis. Les états ne
sont pas uniquement décoratifs : ils pilotent les actions disponibles, les alertes
et les indicateurs.

---

# 3 Objet Projet

## 3.1 Définition

Le Projet est l'objet principal et la seule source de vérité opérationnelle. Il
représente un dossier photovoltaïque complet pour un site et un client donnés.
Un Projet possède un identifiant immuable, un numéro lisible, un titre, un statut,
un propriétaire, des dates, un historique et des références vers tous les objets
qui participent à son cycle de vie.

Le Projet ne doit pas être confondu avec une étude ou un devis. Une étude est une
version d'analyse du Projet ; un devis est une proposition financière ; une facture
est un document comptable ; le Projet les relie et conserve leur contexte.

## 3.2 Composition du Projet

### Client

Référence vers la fiche Client principale, ses contacts, ses coordonnées et ses
préférences de communication. Le Projet conserve aussi un instantané des données
nécessaires aux documents émis afin que l'historique reste intelligible après une
mise à jour du Client.

### Adresse

Adresse du site d'installation, structurée autant que possible : numéro, voie,
complément, code postal, commune, département, pays et informations de précision.
L'adresse du site et l'adresse de facturation peuvent être différentes, mais elles
sont explicitement identifiées.

### GPS

Un Projet possède un point GPS officiel, validé manuellement. Le point comprend
la latitude, la longitude, la précision connue, la source, la date de sélection,
l'auteur de la validation, une justification et éventuellement une capture de
contrôle.

### Calepinage

Le Projet référence une ou plusieurs versions de calepinage. Une seule version
est marquée comme active pour les calculs et documents à un instant donné. Chaque
version conserve ses pans, obstacles, panneaux, groupes et paramètres.

### Production

Les résultats de production sont rattachés à une version d'étude et à la version
de calepinage utilisée. Ils ne doivent pas être écrasés lorsqu'une nouvelle
hypothèse est testée.

### Produits

Le Projet référence les produits proposés, dimensionnés, commandés, stockés,
installés ou remplacés. Un même produit peut être présent à plusieurs étapes avec
un statut distinct.

### DP

Le Projet contient le dossier administratif DP, ses pièces, captures, annotations,
versions, contrôles et validations. Chaque pièce référence les données et le GPS
utilisés.

### CERFA

Le Projet référence le formulaire CERFA applicable, sa version officielle, les
données pré-remplies, le fichier généré, le contrôle humain et le statut de dépôt.

### Rapport

Le Projet conserve les rapports générés, leur type, leur version, leurs sources,
leur statut et leur empreinte documentaire lorsque cela est mis en œuvre.

### Documents

Tout fichier utile est attaché au Projet ou à un objet enfant du Projet. Un
document possède un type, une version, une origine, un auteur, une date, un statut,
un niveau de confidentialité et un lien de rattachement.

## 3.3 Règles de source de vérité

- Toute action métier commence par l'identification du Projet concerné.
- Un module ne crée pas une copie autonome du Client, de l'adresse ou du GPS.
- Toute copie utilisée pour figer un document est un instantané explicitement
  marqué comme tel, avec la référence de la version originale.
- Les résultats calculés indiquent les versions de leurs entrées.
- Une donnée validée ne peut être modifiée sans nouvelle version ou journal de
  correction, selon sa nature.
- La suppression physique d'un objet utilisé dans un document est interdite ;
  l'archivage et le retrait logique sont privilégiés.
- Les changements importants déclenchent une analyse des livrables impactés.
- Le Projet est le point de recherche principal de l'ERP et le contexte minimum
  de toutes les listes opérationnelles.

## 3.4 Validation et clôture

Un Projet peut être clôturé uniquement lorsque les règles de l'organisation sont
satisfaites : documents essentiels produits, facturation traitée, réserves
connues et actions ouvertes transférées au SAV ou à un autre responsable. La
clôture ne supprime pas les données ; elle empêche les modifications ordinaires
et exige une réouverture auditée.

---

# 4 GPS

## 4.1 Règle fondamentale

Un Projet possède **un seul point GPS officiel**. Ce point est la référence de
l'ensemble du système. Les cartes, captures, documents administratifs, analyses
Street View, calepinages et rapports doivent utiliser ce même point ou signaler
explicitement qu'une image ancienne ou externe n'est pas centrée sur lui.

## 4.2 Validation manuelle sur Géoportail

Le GPS n'est pas considéré comme valide uniquement parce qu'il provient d'une
adresse ou d'un service de géocodage. Le parcours de validation est :

1. l'adresse est saisie ou importée dans le Projet ;
2. un emplacement candidat peut être proposé comme aide ;
3. l'utilisateur ouvre Géoportail ou la source de contrôle prévue ;
4. il déplace ou confirme manuellement le point sur le bâtiment ou la parcelle ;
5. il enregistre latitude, longitude, capture ou preuve de contrôle, date et
   identité du validateur ;
6. le système marque le GPS comme `Validé` ou `À revoir`.

Le choix final appartient à l'utilisateur. Une précision insuffisante, un point
placé sur la mauvaise parcelle ou une adresse ambiguë doit produire une alerte,
pas une validation automatique.

## 4.3 Interdiction de géocodage concurrent

Aucun autre module n'a le droit de refaire un géocodage. En particulier :

- Cartographie consomme le GPS officiel ;
- DP consomme le GPS officiel ;
- Street View consomme le GPS officiel ;
- Calepinage consomme le GPS officiel ;
- Rapport consomme le GPS officiel ;
- CRM affiche le GPS officiel lorsqu'il présente le site.

Un module peut demander une nouvelle validation si le point semble incorrect,
mais il ne peut pas enregistrer un second point indépendant. Une correction passe
par le workflow de révision du GPS, avec motif, auteur et impact potentiel.

## 4.4 Données du point GPS

Le point officiel doit pouvoir porter : latitude, longitude, système de
coordonnées, niveau de précision, source de sélection, référence de capture,
date de sélection, date de validation, validateur, commentaire, statut et
historique des modifications.

## 4.5 Utilisation par les autres modules

### DP

Le GPS positionne les cartes, guide les captures et garantit la cohérence entre
les pièces administratives.

### Street View

Le point sert de centre initial de consultation. La date de l'image, la direction
de vue et les éventuelles limites d'accès sont conservées.

### Satellite

Le point sert de référence de centrage et de rapprochement avec les limites de la
parcelle et le bâti.

### Calepinage

Le GPS identifie le site étudié et rattache le plan au bon Projet ; il ne remplace
pas la géométrie réelle du pan de toiture.

### Rapport

Le rapport affiche ou référence le GPS validé, sa source et, si nécessaire, la
preuve de validation.

### CRM

Le CRM utilise le point pour la préparation de visite et la vue site, sans
modifier la donnée officielle.

---

# 5 Cartographie

## 5.1 Objectif

La Cartographie fournit des fonds de référence, des outils de lecture et des
captures documentaires. Elle ne prétend pas remplacer un relevé géomètre, une
visite de site ou une validation administrative. Chaque fond affiché doit être
identifiable et chaque capture utilisée dans un document doit conserver sa source,
sa date et son contexte.

## 5.2 Plan IGN

Le Plan IGN sert à situer le Projet dans son environnement géographique : voies,
lieux-dits, bâtiments, relief ou repères généraux selon la couche disponible. Il
est adapté aux cartes de situation et au contexte territorial.

Le système doit conserver le fond utilisé, son niveau de zoom, l'emprise, le GPS
et la date de génération de la capture. Le Plan IGN n'est pas une preuve de
propriété ni une mesure exacte de toiture.

## 5.3 Orthophoto IGN

L'Orthophoto IGN sert à observer la couverture aérienne, le bâti, les accès et
les environs du site. Elle peut aider à préparer l'étude et à comparer la forme
générale de la toiture.

L'interface doit afficher la date ou la campagne de prise de vue lorsqu'elle est
disponible. Les différences entre l'orthophoto et l'état actuel observé lors de
la visite doivent être annotables.

## 5.4 Cadastre

Le Cadastre sert à repérer les parcelles et les références cadastrales utiles au
dossier. Il aide à préparer les pièces administratives et à vérifier le contexte
foncier apparent.

Le cadastre affiché est une source de repérage et ne constitue pas, à lui seul,
une preuve juridique de propriété. La parcelle sélectionnée, sa référence, la
source, la date et les annotations doivent être rattachées au Projet.

## 5.5 Google Satellite

Google Satellite peut être utilisé pour une lecture complémentaire de l'emprise,
de l'environnement et de l'accès, sous réserve des droits, conditions et limites
de la source utilisée. La source et les mentions nécessaires doivent rester
associées à toute capture.

Il ne doit pas devenir un GPS indépendant. Son centrage reprend le point officiel
ou une emprise explicitement définie à partir de celui-ci.

## 5.6 Street View

Street View sert à examiner l'environnement depuis la voie publique : façade,
accès, obstacles visibles, voisinage ou éléments utiles à la préparation du
dossier. La date de l'image et la direction d'observation doivent être conservées
lorsqu'elles sont accessibles.

Une image Street View ne remplace pas une photographie de visite ni une preuve de
l'état actuel. Les restrictions d'accès, d'affichage ou de conservation doivent
être respectées.

## 5.7 Outils communs

Le module doit permettre :

- le choix du fond actif ;
- l'affichage du GPS officiel ;
- l'affichage ou la comparaison de couches ;
- le zoom, déplacement et recentrage ;
- la mesure indicative, avec avertissement sur sa précision ;
- les marqueurs et annotations ;
- la capture avec échelle, nord, source, date et Projet ;
- l'association de la capture à DP, Rapport, Calepinage ou une note CRM ;
- la conservation de la version de l'affichage utilisé.

---

# 6 Calepinage

## 6.1 Objectif

Le Calepinage décrit la disposition des panneaux sur un ou plusieurs pans ou
zones. Il doit permettre de construire une représentation compréhensible,
techniquement exploitable et révisable, sans présenter une implantation
indicative comme une validation de pose.

## 6.2 Plusieurs pans

Un Projet peut contenir plusieurs pans. Chaque pan possède au minimum un nom ou
identifiant, une géométrie, une orientation, une inclinaison, une surface ou
emprise, un statut, une source de relevé et des remarques.

Les panneaux, obstacles et groupes appartiennent à un pan ou à une zone explicite.
Les quantités sont calculées par pan et agrégées au niveau de l'étude.

## 6.3 Orientation

L'orientation doit être exprimée dans une convention documentée, par exemple un
azimut en degrés par rapport au nord. L'inclinaison doit être exprimée en degrés
et sa source doit être connue : saisie, mesure, hypothèse ou donnée importée.

Le système doit afficher clairement les conventions afin d'éviter une confusion
entre orientation géographique, orientation de dessin et rotation du panneau.

## 6.4 Obstacles

Les obstacles représentent notamment cheminées, fenêtres de toit, sorties,
trappes, ventilations, acrotères, ombrages identifiés, zones de sécurité et
éléments à conserver. Chaque obstacle possède une géométrie, une catégorie, une
source, des dimensions ou une précision, un commentaire et une règle de
traitement.

Un obstacle ne doit pas être supprimé pour faire entrer artificiellement un
panneau. Sa modification est versionnée et peut invalider les résultats dépendants.

## 6.5 Rotation

La rotation du panneau est indépendante de l'orientation du pan. Elle doit être
exprimée dans une unité stable et visible. Le système doit contrôler que les
rotations, marges, espacements et zones de sécurité respectent les limites de
l'étude.

## 6.6 Alignement

Le calepinage doit proposer des alignements horizontaux, verticaux ou selon une
direction de référence. L'alignement est un outil de placement, pas une preuve de
faisabilité de pose. Les panneaux peuvent être regroupés par rangées, colonnes,
strings ou zones selon le besoin du dimensionnement.

## 6.7 Groupes

Un groupe de panneaux est un ensemble logique utilisé par la Production et le
Dimensionnement. Il peut correspondre à un pan, une orientation, une chaîne, un
MPPT, une zone ou une combinaison documentée.

Chaque groupe doit conserver : nombre de modules, modèle de panneau, orientation,
inclinaison, onduleur ou entrée associée, chaîne prévue, règles de regroupement,
statut de validation et version de référence.

## 6.8 Source officielle des panneaux

Le catalogue des panneaux est la source officielle des caractéristiques utilisées
par le système. Un panneau sélectionné doit référencer une fiche catalogue
identifiée : fabricant, modèle, version, dimensions, puissance nominale,
caractéristiques électriques, garanties et origine documentaire.

Les valeurs saisies manuellement doivent être signalées comme telles et validées
par un rôle habilité. La modification d'une fiche catalogue ne doit pas altérer
rétroactivement une étude validée ; une nouvelle version doit être créée.

## 6.9 Sorties

Le module produit :

- le plan de calepinage ;
- le détail par pan ;
- le nombre de panneaux et la puissance installée ;
- les obstacles et zones exclues ;
- les groupes électriques proposés ;
- les alertes de géométrie ou de cohérence ;
- une version exportable pour le Rapport, le Devis et le Dimensionnement.

---

# 7 Production

## 7.1 Objectif

Le module Production estime l'énergie produite à partir des entrées validées du
Projet. Il doit privilégier la transparence : hypothèses visibles, résultats
reproductibles, méthode identifiée et distinction nette entre estimation et
engagement contractuel.

## 7.2 Entrées

Les calculs peuvent utiliser :

- GPS et contexte géographique du Projet ;
- orientation et inclinaison de chaque pan ;
- nombre, puissance et caractéristiques des panneaux ;
- groupes, chaînes et onduleurs ;
- batteries et stratégie d'utilisation lorsqu'elles existent ;
- irradiance ou données de référence sélectionnées ;
- température, horizon et ombrages si disponibles ;
- pertes paramétrées ;
- période d'analyse et pas temporel ;
- version de la méthode de calcul.

Chaque entrée doit indiquer sa source, sa date ou sa version, son niveau de
confiance et son statut de validation.

## 7.3 Calculs

Le module doit produire au minimum :

- puissance crête totale ;
- production estimée par mois et par an ;
- productible spécifique ;
- performance ratio ou indicateur équivalent documenté ;
- résultats par pan, groupe et Projet ;
- autoconsommation, injection et stockage lorsque les hypothèses le permettent ;
- comparaison entre variantes d'étude.

La méthode exacte, les unités, les arrondis et les limites de validité doivent être
indiqués dans les résultats et le Rapport.

## 7.4 Pertes

Les pertes doivent être séparées autant que possible : température, mismatch,
câbles, conversion, disponibilité, salissure, ombrage, vieillissement,
transformations et pertes liées au stockage. Chaque perte possède une valeur,
une unité, une justification, une source et un statut.

Le système doit empêcher les doubles comptes évidents, signaler les valeurs
aberrantes et permettre de comparer le résultat brut au résultat net.

## 7.5 Orientation et variantes

Le moteur utilise l'orientation et l'inclinaison de chaque pan, et non une valeur
moyenne cachée. Une étude peut comparer plusieurs variantes, mais une seule
variante est active pour les livrables à un instant donné.

## 7.6 Onduleurs

Les onduleurs proviennent du catalogue officiel et sont associés aux groupes ou
chaînes. Le module vérifie les plages de tension, courants, puissance, nombre de
MPPT et limites documentées. Une incompatibilité produit une alerte bloquante ou
non bloquante selon sa gravité.

## 7.7 Batteries

Lorsqu'une batterie est utilisée, le Projet conserve sa capacité, puissance,
fenêtre d'utilisation, rendement, stratégie, limites de charge et hypothèses de
dégradation. Les résultats distinguent énergie produite, stockée, restituée,
consommée et injectée.

## 7.8 Courbes

Le module produit des courbes lisibles : production mensuelle, journalière ou
horaire selon les données ; comparaison de variantes ; flux batterie ;
consommation et injection si disponibles. Chaque graphique exporté doit afficher
son unité, sa période, ses hypothèses essentielles et la version de l'étude.

---

# 8 Dimensionnement électrique

## 8.1 Objectif

Le Dimensionnement électrique transforme les résultats de l'étude en proposition
technique contrôlable. Il ne remplace pas la responsabilité du professionnel qui
valide l'installation et les documents réglementaires.

## 8.2 Sections

Le module doit gérer les liaisons concernées, leurs longueurs estimées ou mesurées,
le type de câble, le mode de pose, la température, le courant, la tension, la
chute de tension admissible, la section proposée et la section retenue.

Il doit produire les hypothèses et résultats par tronçon, ainsi que les alertes
sur les longueurs inconnues, sections insuffisantes ou données contradictoires.

## 8.3 Protections

Les protections sont associées aux circuits et équipements : type, calibre,
pouvoir de coupure, courbe, différentiel, parafoudre, fusible ou autre composant
applicable. Les produits utilisés doivent provenir du catalogue référencé ou être
explicitement saisis et validés.

Les contrôles doivent signaler les associations incohérentes, les protections
manquantes et les valeurs qui sortent des limites de l'étude.

## 8.4 Consuel

Le module prépare les informations nécessaires aux éléments Consuel applicables,
les schémas et les pièces techniques. Il ne déclare pas automatiquement la
conformité et ne signe pas à la place de l'installateur ou du responsable habilité.

Les points à vérifier, réserves et validations doivent être visibles dans le
Projet.

## 8.5 Schémas

Les schémas doivent représenter au minimum les équipements, liaisons, groupes,
protections, tableaux, mise à la terre et points de raccordement pertinents.
Chaque schéma est versionné, rattaché à l'étude et exportable dans le Rapport.

Les modifications de calepinage, d'onduleur, de batterie ou de protection doivent
pouvoir marquer le schéma comme obsolète ou à régénérer.

## 8.6 Validation

Une validation électrique enregistre le validateur, la date, la version des
entrées, les réserves et la décision. Le système distingue une proposition
calculée, une revue technique et une validation finale.

---

# 9 Devis

## 9.1 Structure

Un devis est un document commercial versionné lié à un Projet et à un Client. Il
contient :

- numéro, version, dates et durée de validité ;
- vendeur et entité émettrice ;
- client et adresse de facturation ;
- adresse du site ;
- résumé de la solution ;
- lignes de produits et prestations ;
- sous-totaux, remises, taxes, total HT et total TTC ;
- conditions de paiement ;
- délais et réserves ;
- CGV ou référence de version des CGV ;
- statut de brouillon, validation, envoi, acceptation, refus ou expiration.

## 9.2 Produits

Les lignes utilisent le catalogue officiel lorsque le produit existe. Elles
conservent au minimum désignation, référence, quantité, unité, prix unitaire,
coût interne éventuel, remise, taux de TVA, total et origine du prix.

Une ligne peut représenter un produit, une prestation, une étude, un déplacement,
une option ou une remise. Les lignes d'un devis émis sont figées dans le document.

## 9.3 TVA

La TVA est calculée par ligne ou groupe homogène selon les règles configurées.
Le devis présente les bases, taux, montants de TVA et total TTC de façon explicite.
Tout changement de taux ou de règle est historisé et soumis aux paramètres de
l'entité émettrice.

## 9.4 Conditions

Les conditions doivent couvrir notamment acompte, échéances, délai de réalisation,
conditions suspensives, accès au site, validité des hypothèses, exclusions,
modifications demandées et conditions de réception.

Elles sont sélectionnées depuis des modèles versionnés mais peuvent contenir des
compléments autorisés. Un changement des conditions après envoi produit une
nouvelle version.

## 9.5 CGV

Les CGV sont gérées comme des documents versionnés. Le devis mémorise la version
jointe ou référencée au moment de l'émission. La mise à jour ultérieure des CGV
ne modifie pas les devis déjà émis.

## 9.6 Validation et acceptation

Le workflow doit distinguer : brouillon, revue interne, prêt à envoyer, envoyé,
accepté, refusé, expiré et annulé. La preuve d'acceptation, sa date et son origine
sont attachées au Projet lorsque le processus le permet.

---

# 10 Facturation

## 10.1 Factures

Une facture est créée à partir d'un devis accepté, d'une commande autorisée ou
d'une règle de facturation validée. Elle possède un numéro, une date, une
échéance, un client, les références du Projet, les lignes facturées, les bases de
TVA, les taxes, le total et son statut.

Une facture émise est immuable sur ses éléments comptables essentiels. Toute
correction suit un mécanisme d'avoir, d'annulation contrôlée ou de document
correctif conforme au processus de l'entreprise.

## 10.2 Acomptes

Les acomptes sont planifiés dans le devis ou la commande, puis facturés et suivis
séparément. Le système rattache chaque acompte au Projet, à la facture concernée,
à l'échéance et au paiement reçu.

Les acomptes déjà facturés sont déduits selon les règles configurées et ne doivent
pas être comptés deux fois dans le solde.

## 10.3 TVA

Comme pour les devis, chaque facture présente les bases par taux, les montants de
TVA, les éventuelles exonérations ou mentions spécifiques et le total TTC. Les
règles appliquées et la configuration fiscale utilisée sont historisées.

## 10.4 Soldes

Le solde d'un Projet et d'un client distingue : facturé, payé, restant dû,
échoué, contesté, annulé et en retard. Les paiements possèdent une date, un
montant, un moyen, une référence et une affectation.

Des alertes peuvent être adressées au CRM ou à l'administrateur, mais le système
ne doit pas modifier automatiquement un statut comptable sans événement confirmé.

## 10.5 Documents et accès

Les factures et avoirs sont conservés comme documents officiels avec leur version,
leur date d'émission et leur lien Projet. L'accès est contrôlé selon les droits
financiers et les règles de confidentialité.

---

# 11 DP

## 11.1 Objectif du module

Le module DP prépare les pièces d'une déclaration préalable en réutilisant les
données du Projet, le GPS validé, les sources cartographiques, les photographies,
les plans et les annotations. Il doit guider l'utilisateur sur la complétude
sans présenter une pièce générée comme déposée ou acceptée.

Chaque pièce est une version indépendante, avec objectif, entrées, sorties,
outils, captures, annotations, GPS utilisé, auteur, date, statut et remarques.

## 11.2 Règles communes aux pièces

- Le Projet et son GPS officiel sont toujours visibles dans le contexte.
- Les captures indiquent la source, la date, l'emprise et l'orientation lorsque
  pertinent.
- Toute annotation possède un auteur et peut être modifiée dans une nouvelle
  version.
- Une pièce validée est figée ; une modification crée une révision.
- Le système conserve les fichiers sources lorsque la génération le permet.
- La validation finale reste humaine et dépend des exigences de la commune ou de
  l'autorité compétente.

## 11.3 DP1

### Objectif

Présenter la situation du terrain dans son environnement géographique.

### Entrées

Projet, adresse, GPS validé, parcelle ou repère cadastral, source cartographique,
emprise, orientation, échelle et mentions nécessaires.

### Sorties

Plan de situation lisible, export PDF ou image selon le dossier, métadonnées de
source et fiche de contrôle.

### Outils

Plan IGN prioritaire, couches cartographiques disponibles, centrage GPS, zoom,
emprise, nord, échelle et outil de capture.

### Capture

La capture doit montrer suffisamment de contexte pour situer le site. Le point
GPS ou un repère cohérent est visible selon le modèle retenu.

### Annotations

Repérage du site, accès ou éléments de contexte nécessaires, sans surcharge
illisible.

### GPS

Utilise exclusivement le GPS officiel validé du Projet.

## 11.4 DP2

### Objectif

Présenter les éléments utiles à la compréhension du terrain et du projet sur le
plan de masse, selon le périmètre applicable au dossier.

### Entrées

Parcelle, bâti, emprise projetée, pans, accès, limites, orientation, dimensions
ou hypothèses validées, obstacles et objets cartographiques.

### Sorties

Plan de masse annoté, légende, échelle, nord, cartouche et version PDF.

### Outils

Cadastre, orthophoto, outils de dessin et d'annotation, export de calepinage,
contrôle d'emprise et bibliothèque de symboles.

### Capture

La capture de fond et les éléments dessinés doivent distinguer clairement la
source existante de la proposition projetée.

### Annotations

Bâtiment, parcelle, accès, orientation, éléments projetés, distances ou repères
nécessaires. Chaque annotation est positionnée et nommée.

### GPS

Le centrage et le repérage utilisent le point officiel ; aucune correction locale
ne doit créer un nouveau GPS.

## 11.5 DP4

### Objectif

Décrire graphiquement l'aspect extérieur avant et après travaux lorsque la pièce
est requise.

### Entrées

Photographies ou élévations disponibles, caractéristiques du projet, panneaux,
implantation, toiture, teinte ou éléments visuels validés.

### Sorties

Document graphique comparatif ou représentation annotée avant/après, avec
légende, date et statut de validation.

### Outils

Éditeur d'annotations, composition de documents, bibliothèque de légendes et
export PDF.

### Capture

Les images sources doivent être conservées avec leur origine, leur date et leur
autorisation d'utilisation lorsque nécessaire.

### Annotations

Zones modifiées, panneaux, lignes de toiture, éléments conservés et légende
explicative. Les annotations ne doivent pas masquer les éléments utiles.

### GPS

Le GPS identifie le site des vues utilisées et reste celui du Projet.

## 11.6 DP6

### Objectif

Présenter une insertion graphique du projet dans son environnement.

### Entrées

Photographie ou vue de référence, calepinage validé pour la variante, éléments
visuels du projet, orientation de vue, emplacement du point d'observation et
hypothèses d'insertion.

### Sorties

Insertion graphique ou photomontage documenté, avec avant/après si requis,
légende et version.

### Outils

Street View ou photographie autorisée, composition graphique, calques,
annotations, export et contrôle de lisibilité.

### Capture

La capture doit conserver la vue source et les paramètres disponibles : date,
orientation, emplacement et source.

### Annotations

Contours, panneaux, éléments masqués ou ajoutés, flèches et légende. Toute
insertion doit être clairement identifiée comme représentation de projet.

### GPS

Le point officiel fournit la référence du site et le contexte de la vue ; la
position de prise de vue est une information complémentaire, pas un second GPS du
Projet.

## 11.7 DP7

### Objectif

Fournir une photographie permettant de voir l'environnement proche du projet.

### Entrées

Photographie terrain ou source autorisée, direction de vue, date, emplacement de
prise de vue lorsque connu, et contexte du Projet.

### Sorties

Photographie cadrée, légende et fiche de traçabilité.

### Outils

Import de photo, rotation, recadrage non destructif, annotations et export.

### Capture

L'image originale doit être conservée ; le recadrage utilisé dans la pièce est
une version dérivée.

### Annotations

Repères sobres si nécessaires : bâtiment, toiture, voisinage, accès ou projet.

### GPS

La pièce référence le GPS officiel pour l'identification du site, tout en
conservant séparément le point de prise de vue si celui-ci est connu.

## 11.8 DP8

### Objectif

Fournir une photographie permettant de voir l'environnement lointain du projet.

### Entrées

Photographie ou vue autorisée, direction, date, contexte paysager et GPS officiel.

### Sorties

Photographie documentée, légende, source et version exportable.

### Outils

Import, contrôle qualité, recadrage, annotation et génération PDF.

### Capture

La capture doit rester suffisamment large pour montrer l'environnement et ne pas
se limiter à un détail de toiture.

### Annotations

Légende, orientation ou repères paysagers utiles ; les annotations sont
optionnelles et ne doivent pas dénaturer l'image.

### GPS

Le Projet fournit le point de référence. Le point d'observation peut être
conservé comme attribut de la photo, sans devenir une nouvelle localisation
métier.

## 11.9 DP11

### Objectif

Fournir les éléments graphiques et descriptifs nécessaires à la compréhension de
l'aspect extérieur après travaux, selon la composition attendue du dossier.

### Entrées

Calepinage actif, pans, panneaux, orientation, toiture, matériaux ou couleurs
applicables, insertion, photos et annotations validées.

### Sorties

Planche ou document final annoté, légende, cartouche, version PDF et contrôle de
complétude.

### Outils

Données de calepinage, composition, annotations, modèles documentaires et export.

### Capture

Les vues utilisées doivent conserver leur source et leurs versions. Les éléments
projetés doivent être distingués des éléments existants.

### Annotations

Dimensions utiles, zones de panneaux, éléments de toiture, modifications et
légende. L'annotation doit rester lisible après export.

### GPS

La pièce utilise le GPS officiel du Projet et les vues rattachées à ce site.

## 11.10 Validation du dossier DP

Le dossier DP possède un contrôle de complétude, un statut de revue, un validateur,
une date de validation, des réserves et une version préparée pour transmission.
La transmission à une autorité ou à un tiers est un événement distinct de la
génération du PDF.

---

# 12 CERFA

## 12.1 Utilisation du CERFA officiel

Le système doit utiliser le formulaire CERFA officiel applicable à la démarche,
dans une version identifiée et conservée comme référence. Le formulaire n'est
pas remplacé par une imitation interne.

## 12.2 Pré-remplissage

Le pré-remplissage utilise les données du Projet : identité du demandeur, adresse,
références utiles, caractéristiques du projet et informations administratives
compatibles. Chaque champ pré-rempli doit pouvoir être relié à sa source et
signalé lorsqu'une confirmation humaine est nécessaire.

Les champs non déterminables restent à compléter ou marqués comme manquants. Le
système ne doit pas inventer une donnée pour satisfaire le format du formulaire.

## 12.3 Aucune modification graphique

Le graphisme, la structure, les mentions et l'identité visuelle du CERFA officiel
ne doivent pas être modifiés. Le produit peut remplir les zones prévues par le
formulaire ou joindre une annexe lorsque le processus l'autorise, mais il ne doit
pas redessiner, supprimer ou reformater le document officiel.

## 12.4 Contrôle et version

Le CERFA généré conserve : version du formulaire, date, Projet, données sources,
auteur du pré-remplissage, contrôleur, corrections, statut et fichier final. La
validation finale est manuelle. Une correction après validation crée une nouvelle
version et peut invalider le dossier DP associé.

---

# 13 Rapport

## 13.1 Objectif

Le Rapport est le livrable de synthèse du Projet. Il doit être lisible par le
client, exploitable par le bureau d'étude et suffisamment documenté pour permettre
une revue ultérieure.

## 13.2 Toutes les pièces

Selon son type, le Rapport peut intégrer ou référencer :

- synthèse du Client et du Projet ;
- adresse et GPS validé ;
- cartes et captures ;
- photos et observations ;
- calepinage par pan ;
- liste des panneaux et produits ;
- hypothèses de production et pertes ;
- résultats et courbes ;
- dimensionnement électrique ;
- protections et schémas ;
- devis ou synthèse commerciale autorisée ;
- pièces DP ;
- CERFA ;
- planning, réserves et validations ;
- annexes et documents fournis par le client.

Le type de Rapport définit la visibilité de chaque pièce : interne, client,
administrative, technique ou archive.

## 13.3 Documents techniques

Les documents techniques doivent afficher leur version, les entrées principales,
les hypothèses, les unités, les réserves, les validations et les limites. Un
résultat sans version d'étude ou sans origine de données ne peut pas être présenté
comme une référence.

## 13.4 PDF

Le système génère un PDF avec :

- page de couverture ;
- identification du Projet ;
- table des matières ;
- pagination ;
- en-tête et pied de page configurables ;
- légendes et sources ;
- images à une résolution lisible ;
- signaux de version et statut ;
- annexes ordonnées ;
- contrôle des pages blanches, débordements et caractères manquants.

Le fichier produit est immuable en tant que livrable. Une nouvelle génération à
partir de données modifiées est un nouveau rapport, avec lien vers le précédent.

## 13.5 Validation

Le Rapport passe par les statuts brouillon, revue, validé, transmis et archivé.
Le validateur voit les données ayant servi à sa génération et les changements
survenus depuis une version précédente.

---

# 14 CRM

## 14.1 Synchronisation

Le CRM synchronise les contacts, activités et opportunités avec le Projet par
référence stable. Il ne duplique pas le dossier technique. Lorsqu'une opportunité
est convertie, elle conserve son historique et pointe vers le Projet créé ou
existant.

La synchronisation doit gérer :

- création et mise à jour contrôlée des contacts ;
- rattachement des activités au Client et au Projet ;
- remontée des changements de statut utiles ;
- prévention des doublons ;
- résolution des conflits ;
- journal des synchronisations réussies ou échouées ;
- identification de la source et de la date de dernière synchronisation.

## 14.2 Pipeline commercial

Le pipeline contient des étapes configurables, par exemple : nouveau contact,
qualification, visite, étude en cours, devis préparé, devis envoyé, négociation,
accepté, perdu et reporté.

Chaque opportunité possède une valeur estimée, une probabilité, une date cible,
un responsable, une prochaine action, une source et un Projet lorsqu'il existe.
Les changements d'étape sont historisés avec leur motif éventuel.

## 14.3 Agenda

L'agenda gère rendez-vous, visites, appels, relances, échéances de devis et
rappels administratifs. Une activité peut être liée au Client, au Projet, à un
contact, à une tâche ou à un document.

Les conflits de planning, les activités sans responsable et les échéances passées
doivent être signalés. Les fuseaux horaires et les dates de journée entière sont
explicitement gérés.

## 14.4 Suivi

Le CRM fournit la vue des actions ouvertes, dernières interactions, prochaine
relance, historique, montant potentiel, statut du Projet et alertes. Il peut
exposer des indicateurs commerciaux, mais leurs définitions doivent être
stables : taux de conversion, durée par étape, valeur du pipeline et chiffre
d'affaires signé.

---

# 15 Base de données

Cette section décrit les objets persistants attendus, sans SQL ni détail
technologique d'implémentation. Les noms sont fonctionnels et peuvent être
adaptés par l'architecture technique à condition de conserver les responsabilités
et les relations.

## 15.1 Identité et sécurité

### Utilisateur

Compte d'accès, identité, coordonnées professionnelles, statut, préférences,
dernière connexion et paramètres de sécurité.

### Rôle

Ensemble de permissions fonctionnelles et périmètre d'accès.

### Permission

Droit élémentaire sur un module, une action ou un type de donnée.

### AffectationUtilisateur

Association entre un Utilisateur, un Rôle, une agence ou un périmètre.

### SessionAccès

Trace technique d'une session active ou terminée, sans stocker de secret en clair.

### JournalAudit

Auteur, action, objet ciblé, ancienne valeur ou résumé, nouvelle valeur ou
résumé, date, origine, résultat et identifiant de corrélation.

## 15.2 Clients et CRM

### Client

Personne physique ou morale, identité, statut, coordonnées générales, origine,
consentements et informations de facturation.

### Contact

Personne liée à un Client ou à une organisation, fonction, coordonnées et
préférences de contact.

### Adresse

Adresse structurée, type, qualité, source, statut et historique.

### Consentement

Finalité, état, date, source et preuve du consentement.

### Opportunité

Piste commerciale, valeur, probabilité, étape, responsable, source et Projet lié.

### EtapePipeline

Nom, ordre, règles d'entrée et de sortie, couleur éventuelle et statut actif.

### ActivitéCRM

Appel, email, visite, tâche ou note, participants, dates, résultat et liens.

### RendezVous

Objet, lieu, participants, dates, statut, rappels et Projet concerné.

### Relance

Action attendue, échéance, responsable, priorité, résultat et historique.

## 15.3 Noyau Projet et étude

### Projet

Identifiant, numéro, titre, Client, site, statut, responsable, dates, origine,
priorité et références vers les modules.

### StatutProjet

Code, libellé, ordre, règles de transition et statut actif.

### VersionEtude

Numéro de version, hypothèses, auteur, dates, statut, motif, version active et
liens vers les résultats.

### Validation

Objet validé, version, validateur, date, décision, réserves et commentaire.

### Réserve

Point à corriger ou à surveiller, gravité, responsable, échéance, statut et
preuve de résolution.

### HistoriqueProjet

Événement significatif, auteur, date, ancien statut, nouveau statut et commentaire.

## 15.4 Localisation et cartographie

### PointGPS

Latitude, longitude, système de coordonnées, précision, source, statut,
validateur, dates, capture de preuve et historique.

### SourceCartographique

Fournisseur, type de fond, conditions d'utilisation, version ou date et statut.

### VueCartographique

Source, GPS, zoom, emprise, orientation, couches, date et utilisateur.

### CaptureCartographique

Fichier, source, vue, date, échelle, nord, annotations, auteur et pièces liées.

### Parcelle

Référence cadastrale, source, géométrie ou représentation, date et remarques.

### Annotation

Type, position ou géométrie, texte, style, auteur, version et objet associé.

### VueStreetView

Source, GPS de référence, position d'observation, direction, date d'image et
capture.

## 15.5 Calepinage et technique

### VersionCalepinage

Numéro, étude, statut, auteur, date, méthode et résumé.

### Pan

Nom, géométrie, orientation, inclinaison, surface, source, statut et version.

### Obstacle

Pan, catégorie, géométrie, dimensions, source, règle d'exclusion et remarque.

### ModulePanneau

Référence catalogue, position, rotation, pan, groupe, statut et version.

### GroupePanneaux

Nom, pan ou zone, nombre, orientation, inclinaison, chaîne, MPPT et statut.

### ProduitCatalogue

Famille, fabricant, modèle, référence, caractéristiques, prix, version, source et
statut de validation.

### Onduleur

Produit catalogue, puissance, limites, MPPT, rendement, groupe associé et version.

### Batterie

Produit catalogue, capacité, puissance, rendement, limites, stratégie et version.

### ResultatProduction

Étude, entrées, méthode, pertes, résultats, courbes, unités, version et statut.

### ParametrePerte

Catégorie, valeur, unité, source, justification et version.

### CircuitElectrique

Type, origine, destination, longueur, courant, tension, câble, section et statut.

### Protection

Circuit, type, calibre, courbe, différentiel, parafoudre, référence et validation.

### SchemaElectrique

Version, composants, circuits, fichier, auteur, statut, réserves et validation.

### ControleTechnique

Règle contrôlée, résultat, gravité, message, version des entrées et résolution.

## 15.6 Commercial et finance

### Devis

Numéro, version, Projet, Client, dates, statut, montants, conditions, CGV et
validations.

### LigneDevis

Produit ou prestation, description, quantité, prix, remise, TVA, coût et total.

### ConditionCommerciale

Type, texte, valeur, ordre, version et origine du modèle.

### DocumentCGV

Version, contenu, date d'effet, statut et référence utilisée par les devis.

### Facture

Numéro, type, Projet, Client, dates, échéance, statut, bases, TVA et total.

### LigneFacture

Description, quantité, prix, taux de TVA, montant et origine de la ligne.

### Acompte

Montant, taux éventuel, échéance, facture, statut et affectation au solde.

### Paiement

Montant, date, moyen, référence, statut et affectation à une ou plusieurs
factures selon les règles comptables.

### Avoir

Facture source, motif, lignes, montants, statut et document émis.

## 15.7 Administratif et documents

### DossierDP

Projet, version, statut, commune, dates, pièces requises, contrôle et validation.

### PieceDP

Type DP, version, objectif, entrées, source, fichier, captures, annotations,
GPS, auteur, statut et validation.

### FormulaireCERFA

Type, version officielle, Projet, données pré-remplies, fichier, contrôleur et
statut.

### Rapport

Type, version, étude, sections, sources, fichier PDF, statut et validation.

### Document

Nom, type, fichier, version, origine, auteur, date, confidentialité, statut et
liens vers Projet ou objet enfant.

### TypeDocument

Catégorie, visibilité, règles de conservation et prérequis.

### VersionDocument

Fichier dérivé, numéro, origine, date, empreinte éventuelle, auteur et statut.

### SignatureValidation

Document, signataire ou validateur, date, décision, preuve et commentaire.

## 15.8 Planning, stock et SAV

### Tache

Projet, type, responsable, dates, priorité, dépendances, statut et charge.

### Jalon

Nom, Projet, date cible, prérequis, statut et résultat.

### RessourcePlanning

Utilisateur, équipe, capacité, calendrier, indisponibilités et compétences.

### MouvementStock

Produit, quantité, type de mouvement, emplacement, date, responsable et Projet.

### EmplacementStock

Site, zone, capacité, statut et responsable.

### ReservationStock

Projet, produit, quantité, date, priorité, statut et origine.

### NumeroSerie

Produit, numéro, lot, statut, mouvement, Projet et équipement installé.

### EquipementInstalle

Projet, produit, numéro de série, emplacement, date, garantie et état.

### DossierSAV

Projet, Client, équipement, motif, priorité, statut, garantie, responsable et
historique.

### InterventionSAV

Dossier, intervenant, date, diagnostic, action, durée, pièces et résultat.

### Garantie

Équipement, fournisseur, début, fin, conditions, statut et justificatifs.

## 15.9 Relations structurantes

- Un Client peut avoir plusieurs Projets.
- Un Projet possède un Client, une adresse de site et au plus un GPS officiel
  actif, avec un historique de révisions.
- Un Projet possède plusieurs VersionsEtude, mais une seule version active par
  périmètre de production à un instant donné.
- Une VersionEtude référence un calepinage, des produits, des résultats de
  production et un dimensionnement cohérents.
- Les devis, factures, dossiers DP, CERFA, rapports, tâches, mouvements de stock
  et dossiers SAV référencent le Projet.
- Les documents peuvent être attachés à un Projet ou à un objet enfant, mais leur
  rattachement au Projet reste résoluble.
- Les versions et validations sont conservées séparément des objets actifs afin
  de préserver l'historique.

---

# 16 Roadmap

La roadmap est structurée en 10 sprints. Chaque sprint doit produire une tranche
utilisable, documentée et testée. Les dates peuvent être ajustées, mais les
dépendances et critères de sortie doivent rester explicites.

## Sprint 1 - Socle, sécurité et Projet

### Objectif

Mettre en place le noyau technique et l'objet Projet comme source de vérité.

### Périmètre

- configuration des environnements ;
- utilisateurs, rôles et permissions de base ;
- Clients, Contacts, Adresses ;
- création, recherche et statut du Projet ;
- journal d'audit ;
- documents génériques ;
- conventions d'identifiants et de versions.

### Sortie attendue

Un utilisateur autorisé peut créer un Client et un Projet, les retrouver, changer
le statut selon les règles et consulter l'historique. Les tests couvrent les droits,
les relations et l'absence de suppression destructive.

## Sprint 2 - GPS et Cartographie

### Objectif

Rendre fiable la localisation unique du Projet et les premiers fonds cartographiques.

### Périmètre

- sélection et validation manuelle du GPS ;
- preuve et historique des révisions ;
- Plan IGN, orthophoto IGN, cadastre ;
- affichage du point officiel ;
- captures, échelle, nord et annotations ;
- interdiction applicative du géocodage dans les modules consommateurs.

### Sortie attendue

Un Projet dispose d'un GPS validé et une capture cartographique traçable. DP,
Street View, Calepinage, Rapport et CRM consomment la même référence.

## Sprint 3 - Calepinage

### Objectif

Produire un calepinage multi-pans révisable et fondé sur le catalogue panneau.

### Périmètre

- pans, orientations et inclinaisons ;
- obstacles, rotations et alignements ;
- groupes ;
- catalogue officiel des panneaux ;
- contrôles de géométrie ;
- versions et validation du calepinage ;
- export de plan et quantités.

### Sortie attendue

Le bureau d'étude peut créer une version de calepinage, la contrôler, la valider
et fournir les quantités à la Production et au Devis.

## Sprint 4 - Production

### Objectif

Calculer et expliquer la production prévisionnelle.

### Périmètre

- moteur de calcul versionné ;
- orientation et inclinaison par pan ;
- pertes détaillées ;
- onduleurs et batteries du catalogue ;
- résultats mensuels et annuels ;
- courbes ;
- comparaison de variantes ;
- contrôles et réserves.

### Sortie attendue

Une étude validée affiche les hypothèses, les résultats, les unités et les
courbes, avec la version exacte du calepinage et des produits utilisés.

## Sprint 5 - Dimensionnement électrique

### Objectif

Préparer une proposition électrique contrôlable et les premiers schémas.

### Périmètre

- circuits et sections ;
- protections ;
- contrôles de cohérence ;
- schémas ;
- données préparatoires Consuel ;
- validation technique et réserves.

### Sortie attendue

Le système produit une vue dimensionnée par circuit, des alertes compréhensibles,
un schéma versionné et une décision de revue technique.

## Sprint 6 - Devis et catalogue commercial

### Objectif

Transformer une étude exploitable en proposition commerciale maîtrisée.

### Périmètre

- catalogue produits et prestations ;
- lignes, quantités, prix, coûts et marges ;
- TVA ;
- remises ;
- conditions et CGV versionnées ;
- génération PDF ;
- workflow d'envoi, acceptation, refus et expiration.

### Sortie attendue

Un commercial peut préparer, faire valider et émettre un devis relié au Projet,
sans modifier les résultats techniques validés.

## Sprint 7 - Facturation et paiements

### Objectif

Couvrir le cycle financier du devis accepté au solde.

### Périmètre

- factures ;
- acomptes ;
- TVA ;
- échéances ;
- paiements et affectations ;
- soldes ;
- avoirs et corrections contrôlées ;
- documents financiers immuables après émission.

### Sortie attendue

Les montants facturés, encaissés et restant dus sont visibles par Projet et
Client, avec un historique complet.

## Sprint 8 - DP et CERFA

### Objectif

Préparer un dossier administratif complet à partir des données du Projet.

### Périmètre

- Dossier DP et checklist ;
- DP1, DP2, DP4, DP6, DP7, DP8, DP11 ;
- captures et annotations ;
- utilisation des fonds cartographiques ;
- GPS unique ;
- CERFA officiel versionné ;
- pré-remplissage sans modification graphique ;
- revue et validation humaine.

### Sortie attendue

Un utilisateur habilité peut produire un dossier versionné, identifier les
pièces manquantes et exporter les documents sans confondre préparation et dépôt.

## Sprint 9 - Rapport et CRM

### Objectif

Unifier les livrables client et le suivi commercial.

### Périmètre

- rapports internes et client ;
- assemblage PDF et annexes ;
- sources et versions ;
- synchronisation CRM ;
- pipeline ;
- agenda, activités et relances ;
- tableaux de suivi commercial.

### Sortie attendue

Le commercial suit l'opportunité et transmet un rapport cohérent, tandis que le
bureau d'étude retrouve toutes les sources ayant servi au document.

## Sprint 10 - Planning, Stock, SAV et industrialisation

### Objectif

Compléter le cycle opérationnel et préparer l'exploitation à l'échelle.

### Périmètre

- tâches, jalons, ressources et charge ;
- stock, réservations, mouvements et numéros de série ;
- équipements installés ;
- garanties ;
- dossiers et interventions SAV ;
- notifications et alertes ;
- sauvegarde, restauration et supervision ;
- durcissement des droits et audit ;
- tests de régression et documentation d'exploitation.

### Sortie attendue

Le Projet suit l'installation et le SAV avec les produits réellement livrés, les
échéances sont pilotables et le système dispose des contrôles nécessaires à une
mise en production progressive.

## Critères transverses de sortie des sprints

Chaque sprint est considéré comme terminé lorsque :

- les objets et règles du périmètre sont documentés ;
- les droits par rôle sont définis ;
- les erreurs et états incomplets sont traités ;
- les actions critiques sont auditées ;
- les données produites sont rattachées au Projet ;
- les versions et validations sont testées ;
- les documents générés sont vérifiés visuellement ;
- une démonstration métier est réalisée sur un dossier de test ;
- la documentation utilisateur et technique est mise à jour ;
- aucun résultat présenté comme validé ne repose sur une donnée non identifiée.

---

## Conclusion

SCTD Solar Study Pro V10 doit être développé comme un ERP de dossier, et non
comme une collection d'outils indépendants. Le Projet, son GPS unique, ses
versions d'étude et ses documents constituent le fil directeur de toutes les
fonctions. Chaque extension doit préserver cette cohérence, rendre ses hypothèses
visibles et maintenir une séparation stricte entre préparation automatisée,
validation professionnelle et décision engageante.
