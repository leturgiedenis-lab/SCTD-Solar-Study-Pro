# Modèle de données - SCTD Solar Study Pro V10

**Statut :** Référence fonctionnelle du modèle de données  
**Version :** V10  
**Éditeur :** SCTD INDUSTRIES  
**Date :** 23 juillet 2026  
**Périmètre :** Objets fonctionnels, attributs, relations et règles d'intégrité

---

## 1. Objet du document

Ce document définit le modèle de données fonctionnel de SCTD Solar Study Pro V10,
ERP spécialisé dans les études photovoltaïques. Il décrit les objets métier, leurs
responsabilités, leurs attributs, leurs états et leurs relations.

Il ne décrit pas :

- une implémentation SQL ;
- des tables ou colonnes techniques ;
- du code Python, HTML, JavaScript ou FastAPI ;
- les détails d'un moteur de calcul particulier ;
- les choix physiques d'indexation ou d'hébergement.

Les termes « objet », « attribut » et « relation » sont utilisés au sens métier.
L'architecture technique pourra transformer ces objets en entités persistées,
services, vues ou documents, à condition de préserver les règles de ce document.

## 2. Principes de modélisation

### 2.1 Le Projet est la source de vérité

Le Projet est le conteneur fonctionnel principal. Toutes les informations propres
à un site photovoltaïque, à son étude, à sa proposition commerciale, à ses pièces
administratives et à son suivi sont rattachées à un Projet.

Un module ne doit pas créer une copie autonome d'un Client, d'une adresse, d'un GPS,
d'un produit ou d'un document sans référence vers l'objet original. Lorsqu'un
document doit rester stable après modification des données sources, il conserve un
instantané versionné et la référence de la version utilisée.

### 2.2 Identité et traçabilité

Tout objet métier persistant doit disposer, sauf exception explicitement
justifiée, des attributs communs suivants :

- identifiant technique unique et immuable ;
- référence lisible lorsque l'objet est affiché ou communiqué ;
- statut ;
- date de création ;
- date de dernière modification ;
- auteur de création ;
- dernier auteur de modification ;
- date d'archivage éventuelle ;
- version ou numéro de révision lorsque l'objet produit un livrable ;
- motif de modification pour les changements sensibles.

Les dates sont stockées avec un fuseau ou une convention temporelle documentée.
Les identifiants métier ne doivent pas être réutilisés après archivage.

### 2.3 Références plutôt que duplication

Une relation vers un objet maître est préférée à la recopie de ses attributs. Une
copie n'est autorisée que pour :

- figer les informations d'un document émis ;
- conserver une preuve historique ;
- permettre l'affichage d'une version de travail ;
- répondre à une contrainte d'archivage ou d'interopérabilité.

Toute copie doit indiquer son origine, sa date et la version de l'objet source.

### 2.4 Versionnement

Les objets qui influencent un calcul, un document administratif, un devis ou un
rapport sont versionnés. Une version possède un statut tel que `Brouillon`, `En
revue`, `Validée`, `Obsolète` ou `Archivée`.

Une version validée ne doit pas être modifiée silencieusement. Une correction
crée une nouvelle version et permet d'identifier les livrables qui doivent être
réexaminés.

### 2.5 Suppression et archivage

La suppression physique d'un objet référencé par un Projet ou un document est
interdite dans le fonctionnement normal. L'objet est archivé, désactivé ou marqué
comme annulé. L'historique doit rester consultable selon les droits de l'utilisateur.

---

## 3. Vue d'ensemble des relations

```text
Client
  |
  +----< CRM
  |
  +----< Projet
            |
            +---- 1 GPS officiel
            +---- 1 Adresse de site
            +----< Étude
            |          |
            |          +----< Pan de toiture
            |          |          |
            |          |          +----< Groupe de panneaux
            |          |
            |          +----< Résultat de production
            |          +----< Dimensionnement électrique
            |
            +----< Produit utilisé / proposé
            +----< Devis
            +----< DP
            +----< CERFA
            +----< Rapport
            +----< Documents, tâches, événements et validations
```

### Cardinalités principales

- Un Client peut posséder zéro, un ou plusieurs Projets.
- Un Projet appartient à un Client principal.
- Un Projet possède une adresse de site principale.
- Un Projet possède un seul GPS officiel actif, avec un historique de révisions.
- Un Projet possède une ou plusieurs Études au cours de son cycle de vie.
- Une Étude appartient à un seul Projet et à un seul Client par l'intermédiaire
  du Projet.
- Une Étude peut contenir plusieurs versions de calepinage et de résultats, mais
  une seule version active par périmètre de décision.
- Une Étude contient zéro, un ou plusieurs Pans de toiture.
- Un Pan de toiture peut contenir zéro, un ou plusieurs Groupes de panneaux.
- Un Groupe de panneaux référence un Produit panneau et peut être relié à un ou
  plusieurs équipements de conversion selon la conception.
- Un Projet peut posséder plusieurs Produits proposés, commandés ou installés.
- Un Projet peut posséder plusieurs Devis, mais un seul devis peut être marqué
  comme proposition commerciale active à un instant donné.
- Un Projet peut posséder un Dossier DP actif et plusieurs versions historiques.
- Un Projet peut posséder plusieurs CERFA et plusieurs versions, selon les
  démarches nécessaires.
- Un Projet peut posséder plusieurs Rapports de types différents et plusieurs
  versions historiques.
- Un Client peut posséder plusieurs activités CRM ; une activité peut référencer
  un Projet.

---

# 4. Objet Projet

## 4.1 Responsabilité

Le Projet représente le dossier complet d'une installation photovoltaïque sur un
site donné. Il est le point de rattachement de tous les modules : Client, Étude,
GPS, cartographie, calepinage, production, dimensionnement, Produits, Devis, DP,
CERFA, Rapport, CRM, planning, stock et SAV.

Le Projet ne représente pas uniquement une simulation technique. Il conserve le
contexte commercial, administratif et opérationnel pendant tout le cycle de vie.

## 4.2 Attributs

| Attribut | Description | Obligatoire | Règle |
| --- | --- | ---: | --- |
| `id` | Identifiant technique immuable | Oui | Unique dans le système |
| `reference` | Numéro lisible du Projet | Oui | Unique et jamais réutilisé |
| `titre` | Nom court du dossier | Oui | Modifiable avec traçabilité |
| `client_id` | Client principal | Oui | Doit référencer un Client actif ou archivé autorisé |
| `adresse_site_id` | Adresse d'installation | Oui | Une adresse principale par Projet |
| `gps_officiel_id` | Point GPS de référence | Oui | Un seul point actif |
| `statut` | État du cycle de vie | Oui | Transitions contrôlées |
| `type_installation` | Catégorie d'installation | Oui à terme | Valeur issue d'un référentiel |
| `responsable_id` | Responsable interne | Non | Utilisateur autorisé |
| `agence_id` | Entité ou agence porteuse | Non | Requis en contexte multi-entités |
| `priorite` | Priorité opérationnelle | Non | Valeur contrôlée |
| `origine` | Source du dossier | Non | CRM, recommandation, entrant, autre |
| `date_creation` | Date d'ouverture | Oui | Automatique |
| `date_cible` | Date cible de réalisation | Non | Doit être cohérente avec le planning |
| `date_cloture` | Date de clôture | Non | Renseignée lors de la clôture |
| `motif_cloture` | Motif de clôture ou abandon | Non | Obligatoire en cas d'abandon |
| `commentaire_interne` | Note interne | Non | Soumise aux droits internes |
| `version_donnees` | Version logique des données critiques | Oui à terme | Sert à détecter les livrables obsolètes |

## 4.3 Statuts

Le référentiel minimal est : `Prospect`, `Qualifié`, `En étude`, `À valider`,
`Devis envoyé`, `Accepté`, `Administratif`, `Planifié`, `Installé`, `Facturé`,
`SAV`, `Clôturé`, `Abandonné`.

Les transitions doivent être journalisées. Un statut ne suffit pas à prouver une
validation technique, administrative ou financière ; ces validations sont portées
par des objets dédiés.

## 4.4 Règles

- Un Projet ne peut pas exister sans Client.
- Un Projet ne peut pas être créé sans adresse de site, même si l'adresse est
  initialement incomplète et porte un statut `À compléter`.
- Un Projet possède toujours un objet GPS, même lorsque ses coordonnées sont vides.
- Toute étude, tout devis et tout rapport doit être retrouvable depuis le Projet.
- Le changement d'une donnée critique doit pouvoir identifier les livrables impactés.
- La clôture bloque les modifications ordinaires et exige une réouverture auditée.

---

# 5. Objet Client

## 5.1 Responsabilité

Le Client représente la personne physique, la personne morale ou l'organisation
qui demande, finance ou reçoit le projet. Il est partagé par le CRM, les Projets,
les devis, la facturation et les documents administratifs.

Le Client doit être distingué du Contact : un Client peut être une organisation
avec plusieurs Contacts, ou une personne avec plusieurs coordonnées.

## 5.2 Attributs

| Attribut | Description | Obligatoire | Règle |
| --- | --- | ---: | --- |
| `id` | Identifiant technique | Oui | Unique |
| `reference` | Référence client lisible | Oui | Stable |
| `type_client` | Particulier, entreprise, collectivité, autre | Oui | Référentiel contrôlé |
| `nom` | Nom de famille ou nom d'affichage | Oui | Non vide |
| `prenom` | Prénom | Selon type | Requis pour une personne physique si applicable |
| `raison_sociale` | Nom légal de l'organisation | Selon type | Requis pour une personne morale |
| `forme_juridique` | Forme de l'organisation | Non | Référentiel ou texte contrôlé |
| `identifiant_legal` | Identifiant administratif | Non | Format contrôlé selon pays |
| `email_principal` | Email principal | Non | Format valide si renseigné |
| `telephone_principal` | Téléphone principal | Non | Format normalisé |
| `adresse_contact_id` | Adresse de correspondance | Non | Distincte de l'adresse du site |
| `statut` | Prospect, actif, inactif, archivé | Oui | Contrôle d'archivage |
| `source` | Origine du client | Non | CRM ou autre référentiel |
| `consentements` | Références aux consentements | Non | Historisés séparément |
| `notes` | Notes internes | Non | Accès contrôlé |

## 5.3 Relations

- Un Client possède zéro ou plusieurs Contacts.
- Un Client possède zéro ou plusieurs Adresses.
- Un Client possède zéro ou plusieurs Projets.
- Un Client possède zéro ou plusieurs Opportunités CRM.
- Un Client peut être associé à plusieurs Devis et factures via ses Projets.
- Un Client peut recevoir plusieurs Rapports selon les droits et statuts.

## 5.4 Règles

La fusion de deux Clients est une opération administrative contrôlée. Elle doit
conserver l'historique, les identifiants sources et les liens vers les Projets. Un
Client archivé ne peut pas être utilisé pour un nouveau Projet sans réactivation
ou autorisation explicite.

---

# 6. Objet Étude

## 6.1 Responsabilité

L'Étude représente une version de travail et de décision technique portant sur
un Projet. Elle regroupe les hypothèses, le calepinage, les résultats de
production, le dimensionnement, les contrôles, les réserves et les validations.

Un même Projet peut connaître plusieurs Études ou plusieurs versions d'une Étude,
par exemple pour comparer des variantes ou réviser une hypothèse. Une seule
version est active pour les livrables courants.

## 6.2 Attributs

| Attribut | Description | Obligatoire | Règle |
| --- | --- | ---: | --- |
| `id` | Identifiant technique | Oui | Unique |
| `reference` | Référence de l'Étude | Oui | Unique dans le Projet |
| `projet_id` | Projet étudié | Oui | Relation obligatoire |
| `numero_version` | Numéro de version | Oui | Croissant ou conventionné |
| `type_etude` | Initiale, variante, révision, exécution | Oui | Référentiel contrôlé |
| `statut` | Brouillon, revue, validée, obsolète, archivée | Oui | Transitions contrôlées |
| `objectif` | Objet de la version | Non | Explique la variante ou révision |
| `hypotheses` | Résumé des hypothèses | Oui à validation | Traçable |
| `source_version_id` | Étude ou version d'origine | Non | Requis pour une dérivation |
| `auteur_id` | Créateur | Oui | Utilisateur identifié |
| `validateur_id` | Validateur technique | Non | Obligatoire pour `Validée` |
| `date_creation` | Date de création | Oui | Automatique |
| `date_validation` | Date de validation | Non | Requise si validée |
| `motif_revision` | Motif d'une nouvelle version | Non | Requis en révision |
| `version_moteur` | Version du moteur de calcul | Non | Requise si résultat produit |
| `commentaire` | Commentaire de revue | Non | Historisé |

## 6.3 Relations

- Une Étude appartient à un Projet.
- Une Étude peut avoir plusieurs Pans de toiture.
- Une Étude peut avoir plusieurs Groupes de panneaux par l'intermédiaire des pans.
- Une Étude peut avoir plusieurs résultats de Production.
- Une Étude peut avoir un ou plusieurs dimensionnements électriques.
- Une Étude peut être utilisée par plusieurs versions de Devis ou de Rapports.
- Une Étude peut alimenter un Dossier DP ou un CERFA.

## 6.4 Règles

Une Étude validée indique les versions de ses entrées critiques. Si un Pan, un
Produit, un GPS ou une hypothèse critique change, la version active peut être
marquée `À revoir` et une nouvelle Étude doit être créée si le résultat change.

---

# 7. Objet GPS

## 7.1 Responsabilité

Le GPS représente le point géographique officiel du site du Projet. Il est unique
pour le Projet à l'état actif et est utilisé par tous les modules cartographiques,
administratifs, techniques et CRM.

Le GPS n'est pas un simple résultat de géocodage. Il doit pouvoir prouver une
validation humaine sur Géoportail ou la source de contrôle retenue.

## 7.2 Attributs

| Attribut | Description | Obligatoire | Règle |
| --- | --- | ---: | --- |
| `id` | Identifiant du point | Oui | Unique |
| `projet_id` | Projet associé | Oui | Un point officiel actif maximum |
| `latitude` | Latitude décimale | Non à la création | Requise après validation |
| `longitude` | Longitude décimale | Non à la création | Requise après validation |
| `systeme_coordonnees` | Système de référence | Oui | Valeur documentée |
| `precision` | Précision connue | Non | Unité explicite |
| `statut` | Non renseigné, à valider, validé, à revoir | Oui | Transitions contrôlées |
| `source` | Géoportail, relevé, autre | Non | Source identifiée |
| `date_selection` | Date de positionnement | Non | Historisée |
| `date_validation` | Date de validation manuelle | Non | Requise pour `Validé` |
| `validateur_id` | Utilisateur ayant validé | Non | Requis pour `Validé` |
| `preuve_document_id` | Capture ou document de preuve | Non | Recommandé ou requis selon processus |
| `commentaire` | Motif ou précision | Non | Obligatoire en cas de réserve |
| `version` | Version du point | Oui | Incrémentée à chaque correction |

## 7.3 Relations et règles

- Un Projet possède un seul GPS officiel actif.
- Un GPS peut avoir plusieurs versions historiques, mais un seul état courant.
- Cartographie, DP, Street View, Calepinage, Rapport et CRM consomment le GPS du
  Projet et ne créent pas leur propre géocodage.
- Une nouvelle validation modifie la version du GPS et déclenche une analyse des
  livrables dépendants.
- Un GPS vide est autorisé avant la validation du site ; des coordonnées fictives
  ou implicites sont interdites.
- Les positions d'observation Street View ou de prise de vue peuvent être
  conservées comme attributs de capture, mais ne deviennent pas un second GPS du
  Projet.

---

# 8. Objet Pan de toiture

## 8.1 Responsabilité

Le Pan de toiture représente une surface ou zone de pose candidate dans une Étude.
Il porte la géométrie et les paramètres nécessaires au calepinage et à la
production. Il peut correspondre à une toiture, une partie de toiture ou une zone
au sol lorsque le type d'installation l'autorise.

## 8.2 Attributs

| Attribut | Description | Obligatoire | Règle |
| --- | --- | ---: | --- |
| `id` | Identifiant du pan | Oui | Unique |
| `etude_id` | Étude de rattachement | Oui | Relation obligatoire |
| `reference` | Nom ou numéro du pan | Oui | Unique dans l'Étude |
| `type_surface` | Toiture, au sol, autre | Oui | Référentiel contrôlé |
| `geometrie` | Contour ou représentation | Oui à l'étude | Source et précision identifiées |
| `surface` | Surface estimée ou mesurée | Non | Unité explicite |
| `orientation` | Azimut ou convention d'orientation | Oui à validation | Convention documentée |
| `inclinaison` | Inclinaison en degrés | Non | Source indiquée |
| `source_mesure` | Photo, plan, relevé, hypothèse | Oui | Permet l'évaluation de confiance |
| `statut` | Brouillon, exploitable, validé, exclu | Oui | Contrôlé |
| `ordre_affichage` | Ordre dans le plan | Non | Stable pour les documents |
| `commentaire` | Observations | Non | Historisé si critique |
| `version` | Révision de la géométrie | Oui | Incrémente les changements |

## 8.3 Relations

- Un Pan appartient à une Étude.
- Un Pan possède zéro ou plusieurs Obstacles.
- Un Pan possède zéro ou plusieurs Groupes de panneaux.
- Un Pan peut contenir plusieurs ModulesPanneaux placés individuellement.
- Un Pan contribue aux résultats de Production et aux documents de Rapport.

## 8.4 Règles

L'orientation du Pan et la rotation d'un panneau sont deux données différentes.
Une modification de géométrie, d'orientation ou d'inclinaison doit identifier les
Groupes, résultats et rapports devenus potentiellement obsolètes.

---

# 9. Objet Groupe de panneaux

## 9.1 Responsabilité

Le Groupe de panneaux est l'unité logique de regroupement des modules pour le
calepinage, la production et le dimensionnement. Il peut représenter une chaîne,
un MPPT, une zone homogène, un pan ou une combinaison explicitement documentée.

## 9.2 Attributs

| Attribut | Description | Obligatoire | Règle |
| --- | --- | ---: | --- |
| `id` | Identifiant du groupe | Oui | Unique |
| `pan_id` | Pan principal | Oui | Relation obligatoire |
| `etude_id` | Étude de rattachement | Oui | Dérivable mais conservé pour contrôle |
| `reference` | Nom ou numéro du groupe | Oui | Unique dans l'Étude |
| `type_groupe` | Chaîne, MPPT, zone, autre | Oui | Référentiel contrôlé |
| `produit_panneau_id` | Modèle de panneau officiel | Oui | Référence catalogue |
| `nombre_panneaux` | Quantité de modules | Oui | Entier positif |
| `orientation` | Orientation du groupe | Oui à validation | Peut hériter du Pan, jamais implicitement cachée |
| `inclinaison` | Inclinaison du groupe | Oui à validation | Source identifiée |
| `rotation` | Rotation des modules | Non | Unité documentée |
| `onduleur_id` | Onduleur associé | Non | Requis selon la conception |
| `mppt` | Entrée MPPT associée | Non | Cohérent avec l'onduleur |
| `chaine` | Identifiant de chaîne | Non | Unique dans l'équipement concerné |
| `statut` | Brouillon, contrôlé, validé, obsolète | Oui | Contrôlé |
| `version` | Version du groupe | Oui | Liée à l'Étude |

## 9.3 Relations

- Un Groupe appartient à un Pan et à une Étude.
- Un Groupe référence un Produit de type panneau.
- Un Groupe peut référencer un Onduleur et une entrée MPPT.
- Un Groupe alimente la Production et le Dimensionnement.
- Un Groupe est visible dans le Devis et le Rapport lorsque le périmètre le prévoit.

## 9.4 Règles

Le nombre de panneaux, le produit et la configuration doivent rester cohérents
avec les modules individuels et le calepinage. Une modification du catalogue
produit ne modifie pas une étude validée sans création d'une nouvelle version.

---

# 10. Objet Produit

## 10.1 Responsabilité

Le Produit représente un article ou une prestation référencé par le catalogue de
l'entreprise. Il peut être utilisé dans le calepinage, le dimensionnement, le
Devis, le Stock, l'installation ou le SAV.

Un Produit catalogue est distinct d'un Produit utilisé dans un Projet. Le premier
est une fiche de référence versionnée ; le second est une occurrence ou une ligne
qui conserve la version du catalogue utilisée.

## 10.2 Attributs du Produit catalogue

| Attribut | Description | Obligatoire | Règle |
| --- | --- | ---: | --- |
| `id` | Identifiant catalogue | Oui | Unique |
| `reference` | Référence fournisseur ou interne | Oui | Unique selon le catalogue |
| `famille` | Panneau, onduleur, batterie, câble, protection, prestation, autre | Oui | Référentiel |
| `fabricant` | Fabricant | Oui pour un matériel | Source identifiée |
| `modele` | Modèle commercial | Oui | Non vide |
| `designation` | Désignation affichée | Oui | Versionnée |
| `description` | Description technique | Non | Versionnée |
| `caracteristiques` | Données techniques structurées | Selon famille | Unités obligatoires |
| `dimensions` | Dimensions physiques | Selon famille | Unités explicites |
| `puissance_nominale` | Puissance nominale | Selon famille | Applicable au matériel |
| `prix_achat` | Coût interne | Non | Accès restreint |
| `prix_vente` | Prix de vente de référence | Non | Devise explicite |
| `taux_tva_defaut` | Taux par défaut | Non | Peut être surchargé selon les règles |
| `source` | Fiche fabricant, import, saisie | Oui | Traçable |
| `version_catalogue` | Version de la fiche | Oui | Ne pas écraser une version utilisée |
| `statut` | Brouillon, actif, retiré, archivé | Oui | Contrôlé |

## 10.3 Attributs de l'utilisation dans un Projet

| Attribut | Description |
| --- | --- |
| `projet_id` | Projet concerné |
| `produit_catalogue_id` | Produit et version sélectionnés |
| `usage` | Proposé, dimensionné, commandé, installé, remplacé |
| `quantite` | Quantité dans le Projet |
| `prix_fige` | Prix retenu pour le document ou la commande |
| `version_source` | Version catalogue utilisée |
| `numero_serie` | Numéro de série lorsque connu |
| `statut` | Prévu, réservé, livré, installé, retourné |
| `date_affectation` | Date d'utilisation dans le Projet |

## 10.4 Relations

- Un Produit catalogue peut être utilisé dans plusieurs Projets.
- Un Projet peut référencer plusieurs Produits.
- Un Produit panneau peut être utilisé par plusieurs Groupes.
- Un Produit peut apparaître dans plusieurs Devis et factures.
- Un Produit peut être réservé ou sorti du Stock.
- Un Produit installé peut être suivi dans le SAV avec son numéro de série.

---

# 11. Objet Devis

## 11.1 Responsabilité

Le Devis représente une proposition commerciale versionnée faite à un Client pour
un Projet. Il transforme une solution technique et des prestations en offre
financière, sans devenir la source des caractéristiques techniques.

## 11.2 Attributs

| Attribut | Description | Obligatoire | Règle |
| --- | --- | ---: | --- |
| `id` | Identifiant technique | Oui | Unique |
| `projet_id` | Projet concerné | Oui | Obligatoire |
| `client_id` | Client destinataire | Oui | Cohérent avec le Projet |
| `numero` | Numéro du devis | Oui | Unique et non réutilisé |
| `version` | Version du devis | Oui | Une nouvelle version après modification émise |
| `statut` | Brouillon, validé, envoyé, accepté, refusé, expiré, annulé | Oui | Transitions contrôlées |
| `date_creation` | Date de création | Oui | Automatique |
| `date_emission` | Date d'envoi | Non | Requise pour `Envoyé` |
| `date_validite` | Date d'expiration | Non | Cohérente avec les conditions |
| `devise` | Devise | Oui | Référentiel autorisé |
| `total_ht` | Total hors taxes | Oui après calcul | Somme des bases |
| `total_tva` | Total de TVA | Oui après calcul | Somme par taux |
| `total_ttc` | Total toutes taxes comprises | Oui après calcul | HT + TVA |
| `conditions_paiement` | Acompte, échéances, solde | Oui à émission | Versionnées |
| `cgv_version` | Version des CGV utilisées | Oui à émission | Fige le document joint |
| `validateur_id` | Relecteur interne | Non | Requis selon seuil |
| `date_acceptation` | Date d'acceptation | Non | Preuve associée |
| `document_id` | PDF émis | Non | Requis après génération |

## 11.3 Ligne de devis

Une LigneDevis possède : référence produit ou prestation, description figée,
quantité, unité, prix unitaire HT, remise, taux de TVA, coût interne éventuel,
marge calculée, total HT, total TVA, total TTC et ordre d'affichage.

## 11.4 Relations

- Un Devis appartient à un Projet et est adressé à un Client.
- Un Devis possède une ou plusieurs lignes.
- Un Devis peut référencer une Étude et une version de Produits.
- Un Devis accepté peut donner lieu à plusieurs Factures.
- Un Devis est joint à un Rapport commercial lorsque le type de Rapport le permet.

## 11.5 Règles

Les montants et conditions d'un devis émis sont figés. Une modification crée une
nouvelle version. Les taux de TVA sont conservés par ligne ou groupe homogène.
Les CGV sont versionnées et l'acceptation doit être rattachée à la version
présentée au Client.

---

# 12. Objet DP

## 12.1 Responsabilité

L'objet DP représente le dossier de déclaration préalable et ses pièces. Il est
rattaché au Projet et réutilise les données validées de localisation, de
cartographie, de calepinage, de photographies et de composition documentaire.

DP signifie ici le dossier administratif, tandis que les pièces DP1, DP2, DP4,
DP6, DP7, DP8 et DP11 sont des objets enfants versionnés.

## 12.2 Attributs du Dossier DP

| Attribut | Description | Obligatoire | Règle |
| --- | --- | ---: | --- |
| `id` | Identifiant du dossier | Oui | Unique |
| `projet_id` | Projet concerné | Oui | Relation obligatoire |
| `reference` | Référence du dossier | Oui | Unique dans le Projet |
| `commune` | Autorité ou commune concernée | Oui | Issue de l'adresse, vérifiée |
| `type_demarche` | Type de déclaration | Oui | Référentiel |
| `version` | Version du dossier | Oui | Incrémentée à chaque révision complète |
| `statut` | Préparation, incomplet, en revue, validé, transmis, accepté, refusé | Oui | Transitions contrôlées |
| `date_preparation` | Date de création | Oui | Automatique |
| `date_validation` | Date de validation interne | Non | Requise pour `Validé` |
| `date_transmission` | Date de transmission | Non | Requise pour `Transmis` |
| `date_decision` | Date de décision | Non | Renseignée si connue |
| `responsable_id` | Responsable administratif | Oui à terme | Utilisateur autorisé |
| `checklist` | État des pièces requises | Oui | Calculé et contrôlable |
| `commentaires` | Réserves et observations | Non | Historisés |

## 12.3 Attributs d'une Pièce DP

| Attribut | Description |
| --- | --- |
| `id` | Identifiant de la pièce |
| `dp_id` | Dossier DP parent |
| `type_piece` | DP1, DP2, DP4, DP6, DP7, DP8, DP11 |
| `version` | Numéro de révision |
| `objectif` | Finalité de la pièce |
| `entrees` | Données utilisées, avec versions |
| `sortie_document_id` | Fichier produit |
| `outils_sources` | Cartographie, photo, calepinage ou composition utilisés |
| `captures` | Références aux captures originales ou dérivées |
| `annotations` | Repères, textes, flèches et géométries |
| `gps_version` | Version du GPS officiel utilisée |
| `auteur_id` | Auteur |
| `validateur_id` | Validateur |
| `statut` | Brouillon, en revue, validée, obsolète |
| `motif_revision` | Motif de révision |

## 12.4 Relations et règles

- Un Projet possède au plus un Dossier DP actif par démarche, avec versions historiques.
- Un Dossier DP possède zéro ou plusieurs Pièces DP selon le type de dossier.
- Toute Pièce DP possède une référence au GPS officiel utilisé.
- Toute Pièce DP indique les captures et versions de sources utilisées.
- Une nouvelle version de calepinage ou de GPS peut rendre une pièce obsolète.
- La génération d'une pièce ne vaut pas transmission ni acceptation administrative.

---

# 13. Objet CERFA

## 13.1 Responsabilité

Le CERFA représente un formulaire officiel utilisé dans le dossier administratif.
Il est géré séparément du Dossier DP, car un Projet peut nécessiter plusieurs
formulaires ou plusieurs versions d'un même formulaire.

Le système pré-remplit les champs compatibles à partir du Projet et conserve la
version officielle utilisée. Il ne modifie pas la structure graphique du CERFA.

## 13.2 Attributs

| Attribut | Description | Obligatoire | Règle |
| --- | --- | ---: | --- |
| `id` | Identifiant du formulaire | Oui | Unique |
| `projet_id` | Projet concerné | Oui | Relation obligatoire |
| `dp_id` | Dossier DP associé | Non | Selon le formulaire |
| `type_cerfa` | Type officiel | Oui | Référentiel officiel |
| `numero_officiel` | Numéro du formulaire | Oui | Identifie le modèle |
| `version_officielle` | Version du modèle | Oui | Non substituable |
| `statut` | Brouillon, prérempli, à contrôler, validé, transmis, archivé | Oui | Contrôlé |
| `donnees_sources` | Références aux données du Projet | Oui | Chaque champ doit être traçable |
| `champs_manquants` | Champs à compléter manuellement | Non | Mis à jour par contrôle |
| `fichier_source_id` | Modèle officiel | Oui | Conservé ou référencé |
| `fichier_genere_id` | Formulaire rempli | Non | Créé après pré-remplissage |
| `auteur_id` | Auteur du pré-remplissage | Oui | Utilisateur identifié |
| `controleur_id` | Contrôleur | Non | Requis pour `Validé` |
| `date_controle` | Date de contrôle | Non | Historisée |
| `commentaire` | Réserves | Non | Requis en cas d'anomalie |

## 13.3 Relations et règles

- Un CERFA appartient à un Projet.
- Un CERFA peut être associé à un Dossier DP.
- Un CERFA consomme les données du Projet et du Client, sans créer de Client parallèle.
- Un CERFA peut être régénéré uniquement dans une nouvelle version si ses données
  sources changent après validation.
- Le graphisme et la structure du formulaire officiel ne doivent pas être modifiés.
- Le statut `Validé` nécessite un contrôle humain.

---

# 14. Objet Rapport

## 14.1 Responsabilité

Le Rapport est un livrable assemblant les données et documents du Projet. Il peut
être technique, commercial, administratif, interne, client ou de fin d'installation.
Il doit permettre de comprendre les données sources, les hypothèses et les
validations qui ont produit le PDF.

## 14.2 Attributs

| Attribut | Description | Obligatoire | Règle |
| --- | --- | ---: | --- |
| `id` | Identifiant du rapport | Oui | Unique |
| `projet_id` | Projet concerné | Oui | Relation obligatoire |
| `etude_id` | Étude de référence | Non | Requis pour un rapport technique |
| `type_rapport` | Technique, commercial, client, DP, interne, SAV | Oui | Référentiel |
| `reference` | Référence lisible | Oui | Unique dans le Projet et le type |
| `version` | Version du rapport | Oui | Incrémentée à chaque régénération significative |
| `statut` | Brouillon, revue, validé, transmis, archivé | Oui | Contrôlé |
| `sections` | Composition du rapport | Oui | Ordonnée et versionnée |
| `sources` | Objets et versions utilisés | Oui | Traçabilité obligatoire |
| `gps_version` | GPS affiché ou utilisé | Non | Requis si localisation présente |
| `modele_version` | Modèle documentaire | Oui | Versionné |
| `fichier_pdf_id` | PDF produit | Non | Requis après génération |
| `auteur_id` | Générateur ou auteur | Oui | Identifié |
| `validateur_id` | Validateur | Non | Requis pour `Validé` |
| `date_generation` | Date de production | Oui | Automatique |
| `date_validation` | Date de validation | Non | Historisée |
| `commentaire` | Réserves | Non | Accessible selon les droits |

## 14.3 Relations

- Un Projet possède plusieurs Rapports.
- Un Rapport peut intégrer une Étude, un calepinage, une production, un
  dimensionnement, un Devis, un DP, un CERFA et des Documents.
- Un Rapport référence les versions exactes de ses sources.
- Un Rapport validé est un Document livrable du Projet.

## 14.4 Règles

Un PDF validé est immuable. Une modification des sources ne réécrit pas le fichier
existant : elle déclenche une nouvelle version ou un nouveau Rapport. Le type de
Rapport détermine les informations visibles et les pièces incluses.

---

# 15. Objet CRM

## 15.1 Responsabilité

CRM est un domaine transverse de suivi commercial et relationnel. Il regroupe
les interactions avec les Clients, Contacts et Projets, le pipeline, les
rendez-vous, les relances et les tâches commerciales.

Le CRM ne remplace pas le Projet. Une opportunité peut exister avant la création
d'un Projet, mais dès qu'un dossier d'étude est ouvert, elle doit le référencer.

## 15.2 Sous-objets

### Opportunité

| Attribut | Description |
| --- | --- |
| `id` | Identifiant |
| `client_id` | Client prospect ou client |
| `projet_id` | Projet lié, facultatif avant conversion |
| `reference` | Référence lisible |
| `nom` | Nom de l'opportunité |
| `etape` | Étape du pipeline |
| `valeur_estimee` | Montant estimé |
| `probabilite` | Probabilité de conversion |
| `date_cible` | Date prévisionnelle |
| `responsable_id` | Commercial responsable |
| `source` | Origine du contact |
| `statut` | Ouverte, gagnée, perdue, reportée, archivée |
| `motif_perte` | Motif si perdue |

### Contact CRM

| Attribut | Description |
| --- | --- |
| `id` | Identifiant |
| `client_id` | Client principal |
| `nom` | Nom |
| `fonction` | Fonction |
| `email` | Email |
| `telephone` | Téléphone |
| `prefer_communication` | Canal préféré |
| `principal` | Contact principal ou non |
| `statut` | Actif ou archivé |

### Activité CRM

| Attribut | Description |
| --- | --- |
| `id` | Identifiant |
| `client_id` | Client concerné |
| `projet_id` | Projet concerné, si connu |
| `opportunite_id` | Opportunité concernée, si connue |
| `type` | Appel, email, visite, note, tâche, relance |
| `objet` | Titre |
| `description` | Compte rendu |
| `responsable_id` | Responsable |
| `date_prevue` | Date planifiée |
| `date_realisation` | Date réelle |
| `statut` | À faire, réalisée, annulée, reportée |
| `resultat` | Résultat ou prochaine action |

### Rendez-vous

| Attribut | Description |
| --- | --- |
| `id` | Identifiant |
| `client_id` | Client |
| `projet_id` | Projet |
| `titre` | Objet |
| `lieu` | Adresse ou lieu |
| `date_debut` | Début |
| `date_fin` | Fin |
| `participants` | Contacts et utilisateurs |
| `statut` | Planifié, confirmé, réalisé, annulé |
| `compte_rendu` | Résumé |

## 15.3 Relations et règles

- Un Client possède plusieurs activités et opportunités CRM.
- Une Opportunité peut être liée à zéro ou un Projet actif.
- Un Projet peut être référencé par plusieurs activités, rendez-vous et relances.
- Les coordonnées de site affichées par le CRM proviennent du Projet et de son GPS
  officiel.
- Une synchronisation CRM ne doit pas créer de doublon de Projet.
- Toute conversion d'opportunité vers Projet conserve l'historique commercial.

---

# 16. Objets transverses nécessaires

Les objets demandés ci-dessus s'appuient sur des objets transverses. Ils ne sont
pas des modules métier autonomes, mais sont nécessaires à la cohérence du modèle.

## 16.1 Adresse

Une Adresse possède : identifiant, ligne principale, complément, code postal,
commune, département, pays, type, source, statut de complétude et dates.

Une adresse peut être une adresse de contact, de facturation ou de site. Un Projet
possède une adresse de site principale. L'adresse du site peut être liée au Client
mais ne doit pas être confondue avec son adresse de correspondance.

## 16.2 Document

Un Document possède : identifiant, nom, type, fichier ou référence de stockage,
version, origine, auteur, date, statut, niveau de confidentialité, Projet parent
et objet enfant éventuel.

Les documents DP, CERFA, Rapports, devis, captures et preuves GPS sont des
spécialisations ou usages du Document. Un document émis ou validé est immuable.

## 16.3 Validation

Une Validation possède : objet cible, version cible, validateur, rôle, décision,
date, réserves, commentaire et preuve éventuelle. Elle ne doit pas être remplacée
par un simple booléen `valide`.

## 16.4 Version et historique

Une Version conserve l'objet d'origine, le numéro, le motif, l'auteur, la date, le
statut et les dépendances. Un Historique conserve les événements importants :
création, changement de statut, validation, transmission, archivage, correction
et réouverture.

## 16.5 Référentiel

Les valeurs contrôlées comme les statuts, types, unités, familles de produits,
étapes CRM, taux de TVA et types de documents sont maintenues dans des
référentiels versionnés. Les libellés affichés peuvent évoluer, mais les codes
utilisés dans l'historique restent stables.

---

# 17. Relations détaillées par parcours

## 17.1 Parcours de création

1. Un Client est créé ou sélectionné.
2. Une Opportunité CRM peut être convertie en Projet ou un Projet peut être créé
   directement.
3. Le Projet reçoit une Adresse de site.
4. Le Projet reçoit un GPS officiel à l'état `Non renseigné` ou `À valider`.
5. Une Étude initiale est créée.
6. L'Étude reçoit une première version de travail.
7. Les modules spécialisés enrichissent le même Projet.

## 17.2 Parcours d'étude technique

1. L'Étude référence les Pans de toiture.
2. Les Pans portent les Groupes de panneaux.
3. Les Groupes utilisent les Produits catalogue versionnés.
4. La Production utilise les Pans, Groupes, Produits et hypothèses de pertes.
5. Le Dimensionnement utilise la configuration retenue et les Produits électriques.
6. Une validation technique fige les versions utilisées.

## 17.3 Parcours commercial

1. Le CRM qualifie le Client et l'Opportunité.
2. Le Devis référence le Projet, le Client, l'Étude et les Produits sélectionnés.
3. Les lignes du Devis figent prix, quantités, TVA et conditions à l'émission.
4. L'acceptation du Devis peut déclencher le parcours de Facturation.
5. Le CRM conserve l'historique de l'étape commerciale.

## 17.4 Parcours administratif

1. Le Dossier DP consomme l'adresse, le GPS, les cartes, photos et étude.
2. Les pièces DP utilisent des captures et annotations versionnées.
3. Le CERFA consomme les données du Projet et conserve le formulaire officiel.
4. Les validations humaines sont enregistrées séparément de la génération.
5. Les documents transmis sont archivés avec leur version exacte.

## 17.5 Parcours de restitution

1. Le Rapport sélectionne les versions de l'Étude et des documents.
2. Il liste ses sources et les hypothèses principales.
3. Le PDF généré devient un Document versionné.
4. Une modification source marque le Rapport comme potentiellement obsolète.
5. Une nouvelle génération produit une nouvelle version, sans écraser l'ancienne.

---

# 18. Règles d'intégrité fonctionnelle

## 18.1 Règles obligatoires

- Aucun Projet sans Client.
- Aucun Projet sans Adresse de site.
- Aucun Projet sans GPS officiel, même vide.
- Aucun livrable validé sans version de ses sources critiques.
- Aucun groupe de panneaux sans Pan et Produit panneau identifié.
- Aucun Devis émis sans Client, Projet, lignes, TVA et conditions.
- Aucun CERFA validé sans version officielle du formulaire et contrôle humain.
- Aucun Rapport validé sans liste de sources et version des données utilisées.
- Aucun module ne peut enregistrer un second GPS concurrent pour un Projet.
- Aucun document émis ne peut être modifié silencieusement.

## 18.2 Cohérence des statuts

Les statuts des objets enfants doivent être compatibles avec ceux du Projet. Par
exemple, une Facture ne peut pas être considérée comme liée à une installation
clôturée si son Projet est encore annulé, sauf règle de correction explicitement
tracée.

Une incohérence de statut doit produire une alerte exploitable. Elle ne doit pas
être résolue en modifiant automatiquement un autre objet sans journal.

## 18.3 Dépendances obsolètes

Les changements suivants doivent pouvoir déclencher une analyse d'impact :

- modification du GPS validé ;
- modification de l'adresse du site ;
- modification de la géométrie, orientation ou inclinaison d'un Pan ;
- modification d'un Groupe de panneaux ;
- modification de la version d'un Produit technique ;
- modification d'une hypothèse de perte ;
- modification d'un dimensionnement ;
- modification du Client utilisée dans un document administratif ;
- changement d'un taux de TVA ou d'une condition commerciale avant émission.

L'analyse identifie les Études, Devis, DP, CERFA, Rapports et autres Documents
qui doivent être revus. Elle ne supprime pas les versions historiques.

## 18.4 Confidentialité

Les données commerciales, financières, personnelles et techniques sont soumises
à des droits par rôle. Les documents client ne doivent pas exposer les coûts
internes, notes confidentielles ou réserves internes sans autorisation.

Les journaux et historiques doivent conserver la traçabilité utile sans exposer
les secrets d'authentification ou des données personnelles non nécessaires.

---

# 19. Objets futurs explicitement prévus

Le modèle V10 est conçu pour accueillir, avec le Projet comme point de rattachement,
les objets suivants :

- Cartographie, SourceCartographique, Capture et Annotation ;
- résultat de Production, Paramètre de perte, Courbe et Variante ;
- Dimensionnement, Circuit, Protection, Schéma et contrôle Consuel ;
- Facture, Acompte, Paiement et Avoir ;
- Planning, Tâche, Jalon et Ressource ;
- Stock, Mouvement, Réservation, Emplacement et Numéro de série ;
- SAV, Équipement installé, Garantie et Intervention.

Ces objets ne doivent pas changer la définition du Projet ni créer une source de
vérité concurrente. Ils doivent appliquer les mêmes conventions d'identité,
version, validation, audit et archivage.

---

# 20. Résumé normatif

Le modèle de données de SCTD Solar Study Pro V10 repose sur la chaîne suivante :

```text
Client
  -> Projet
      -> Adresse de site
      -> GPS officiel unique
      -> Étude versionnée
          -> Pan de toiture
              -> Groupe de panneaux
                  -> Produit catalogue versionné
          -> Production et dimensionnement
      -> Devis
      -> DP
      -> CERFA
      -> Rapport
      -> CRM, planning, stock et SAV
```

La règle fondamentale est la suivante : **tous les modules utilisent le Projet et
aucun module ne crée une vérité parallèle**. Les données critiques sont
versionnées, les livrables sont figés après validation et toute modification
importante doit rester explicable dans l'historique.
