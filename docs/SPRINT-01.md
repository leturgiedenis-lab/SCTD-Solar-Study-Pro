# Sprint 01 — Fondation du logiciel

## Objectif

Créer une base logicielle stable pour SCTD Solar Study Pro. Le sprint établit le
socle de démarrage, de configuration, de persistance et de journalisation, ainsi
que les premiers objets fonctionnels nécessaires au cycle de vie d'un dossier :
Client, Étude, Projet et GPS.

La fondation doit être cohérente, testable et extensible. Elle doit permettre aux
sprints suivants d'ajouter les modules photovoltaïques sans remettre en cause la
source de vérité constituée par l'objet Projet.

## Fonctionnalités

### Démarrage de l'application

L'application doit démarrer depuis la racine du projet avec la commande prévue
par l'architecture :

```text
uvicorn backend.app:app --reload
```

Le démarrage doit :

- charger la configuration de l'environnement ;
- initialiser les composants nécessaires ;
- vérifier que la base de données est accessible ;
- rendre l'application disponible sans erreur bloquante ;
- exposer un point de contrôle de santé ;
- enregistrer une erreur exploitable si l'initialisation échoue.

Le démarrage ne doit pas exécuter de logique métier photovoltaïque. Les modules de
cartographie, calepinage, production, devis, DP, CERFA et rapport restent absents
de ce sprint.

### Base SQLite

SQLite constitue la base de données du Sprint 01. Le système doit :

- créer ou ouvrir la base au démarrage ;
- utiliser un emplacement configurable ;
- créer les structures nécessaires aux objets du sprint ;
- permettre la création, la lecture et la mise à jour des données fondatrices ;
- gérer proprement l'ouverture et la fermeture des sessions ;
- conserver les données après un redémarrage de l'application ;
- signaler clairement les erreurs de connexion ou d'initialisation ;
- éviter les créations de doublons lors de plusieurs démarrages.

La base ne contient pas encore les données propres aux calculs photovoltaïques.
Les structures introduites doivent toutefois permettre l'ajout futur de ces
modules sans dupliquer le Client, l'Étude, le Projet ou le GPS.

### Configuration

La configuration doit centraliser les paramètres nécessaires à l'exécution :

- nom et version de l'application ;
- environnement d'exécution ;
- emplacement ou URL de la base SQLite ;
- répertoire des ressources utilisées par l'application ;
- paramètres de journalisation ;
- paramètres utiles au démarrage et au contrôle de santé.

Les valeurs par défaut doivent permettre un démarrage local. Les valeurs
configurables doivent pouvoir être fournies par l'environnement ou un fichier de
configuration prévu par le projet. Les secrets éventuels ne doivent jamais être
écrits en dur dans le code ou dans les journaux.

Une configuration invalide doit être détectée au démarrage et produire un message
compréhensible indiquant le paramètre concerné, sans divulguer de donnée sensible.

### Journal des erreurs

Le logiciel doit disposer d'un journal des erreurs exploitable par l'équipe
technique. Il doit :

- enregistrer la date et l'heure de l'événement ;
- indiquer le niveau de gravité ;
- identifier le composant concerné ;
- conserver un message compréhensible ;
- inclure le contexte utile à l'analyse ;
- associer une trace technique lorsqu'une exception survient ;
- éviter les mots de passe, tokens et données sensibles ;
- distinguer une erreur utilisateur, une erreur de configuration et une erreur
  interne ;
- permettre de retrouver une erreur liée au démarrage ou à une opération métier.

Les erreurs doivent être journalisées sans interrompre inutilement les opérations
qui peuvent être traitées de manière contrôlée. Une erreur bloquante doit être
visible par l'utilisateur et identifiable dans le journal.

### Module Client

Le module Client permet de créer et consulter le client à l'origine d'un dossier.
Il doit prendre en charge au minimum :

- un identifiant unique ;
- le type de client ;
- le nom ou la raison sociale ;
- les coordonnées principales ;
- l'adresse de contact si elle est connue ;
- le statut du client ;
- les dates de création et de mise à jour ;
- les contrôles de champs obligatoires ;
- la recherche et la consultation d'un client existant.

La création d'un client doit éviter les doublons évidents selon les règles de
correspondance définies par le produit. Toute donnée rejetée doit produire une
réponse explicite et ne doit pas créer un enregistrement partiel.

### Module Étude

Le module Étude représente le dossier d'analyse associé à un Client. Au Sprint 01,
il fournit la structure et le cycle de vie minimal, sans calcul photovoltaïque.

Une Étude doit posséder :

- un identifiant unique ;
- une référence lisible ;
- un Client propriétaire ;
- un statut initial ;
- une date de création ;
- une date de mise à jour ;
- un Projet associé ;
- un historique minimal des changements importants.

La création d'un Client doit créer automatiquement une première Étude. Cette
opération doit être atomique : si l'Étude ou le Projet ne peut pas être créé, le
Client ne doit pas rester dans un état incomplet sans signalement explicite.

### Objet Projet

Le Projet est l'objet central du dossier et la source de vérité des informations
communes aux futures fonctionnalités. Au Sprint 01, il doit au minimum contenir :

- un identifiant unique ;
- une référence liée à l'Étude ;
- un statut initial ;
- l'adresse du site ;
- un objet GPS vide ;
- les dates de création et de mise à jour.

L'objet Projet doit être créé automatiquement lors de la création de l'Étude.
Une Étude doit posséder un Projet et le Projet doit pouvoir être retrouvé depuis
l'Étude. Le modèle doit préparer l'extension future vers la cartographie, le
calepinage, la production, le devis, la DP, le CERFA et le rapport, sans
implémenter ces modules dans ce sprint.

L'adresse du Projet est l'adresse du site étudié. Elle peut être différente de
l'adresse de contact ou de facturation du Client. Elle doit pouvoir être
complétée ou corrigée sans créer un second Projet.

### Objet GPS

Chaque Projet doit posséder un objet GPS créé automatiquement avec lui. Au Sprint
01, cet objet est vide et sert de point d'extension pour les sprints suivants.

L'objet GPS doit toutefois disposer d'une identité et d'un statut permettant de
le distinguer, par exemple :

- identifiant unique ;
- latitude non renseignée à la création ;
- longitude non renseignée à la création ;
- statut `Non renseigné` ou équivalent ;
- lien obligatoire vers le Projet ;
- date de création et date de mise à jour.

Aucun géocodage, aucune sélection cartographique et aucune validation Géoportail
ne sont réalisés dans ce sprint. Le Sprint 02 définira la validation manuelle du
point GPS.

## Hors périmètre

Les fonctionnalités suivantes ne doivent pas être développées dans le Sprint 01 :

- Pas de cartographie.
- Pas de calepinage.
- Pas de production.
- Pas de devis.
- Pas de DP.
- Pas de CERFA.
- Pas de rapport.

En conséquence, le sprint ne doit pas contenir :

- de calcul de production énergétique ;
- de catalogue de panneaux ou d'onduleurs ;
- de dessin de toiture ou d'implantation de modules ;
- de génération de documents administratifs ;
- de génération de devis, facture ou rapport PDF ;
- de géocodage automatique ;
- d'intégration Géoportail, IGN, Google Satellite ou Street View ;
- de règles de dimensionnement électrique ;
- de logique métier photovoltaïque ;
- de workflow commercial complet ou de CRM avancé.

Les interfaces techniques nécessaires pour accueillir ces fonctions peuvent être
préparées, mais elles ne doivent pas contenir leur logique métier.

## Critères d'acceptation

### Démarrage et infrastructure

- Le logiciel démarre avec `uvicorn backend.app:app --reload` depuis la racine du
  projet.
- Une requête de contrôle de santé confirme que l'application est opérationnelle.
- Le démarrage crée ou ouvre correctement la base SQLite.
- Un redémarrage ne détruit aucune donnée existante.
- Une erreur de configuration ou d'accès à SQLite est journalisée et identifiable.
- La configuration par défaut permet un démarrage local sans modification du code.

### Client, Étude et Projet

- On peut créer un Client avec les champs obligatoires valides.
- Un Client créé possède un identifiant unique.
- La création du Client crée automatiquement une Étude.
- L'Étude créée est rattachée au bon Client.
- L'Étude créée possède un identifiant et une référence lisible.
- La création de l'Étude crée automatiquement un Projet.
- Chaque Étude possède un seul Projet actif dans le périmètre du sprint.
- Le Projet est retrouvable depuis l'Étude.
- Le Projet est rattaché au Client par l'intermédiaire de l'Étude et conserve un
  accès cohérent au contexte client.
- Le Projet possède une adresse de site, même si ses champs sont initialement
  vides ou à compléter selon les règles de validation retenues.
- L'adresse du Projet peut être consultée et mise à jour sans créer de doublon.

### GPS

- Chaque Projet possède automatiquement un objet GPS.
- L'objet GPS est vide à sa création : aucune latitude ou longitude n'est
  fabriquée automatiquement.
- L'objet GPS possède un statut indiquant qu'il n'est pas encore renseigné.
- L'objet GPS est rattaché à un seul Projet.
- La consultation d'un Projet permet de retrouver son objet GPS.
- Aucun autre objet GPS n'est créé lors de la simple consultation ou du
  redémarrage de l'application.

### Intégrité et erreurs

- Une tentative de création avec les champs obligatoires absents est refusée avec
  une erreur compréhensible.
- Une erreur pendant la création en cascade ne laisse pas de Client, Étude ou
  Projet orphelin sans statut explicite.
- Les identifiants générés sont uniques.
- Les relations Client -> Étude -> Projet -> GPS sont vérifiables après
  redémarrage.
- Les erreurs techniques sont journalisées sans exposer de secrets.
- Les opérations réussies et les erreurs principales sont testables sans dépendre
  d'un service cartographique ou d'un autre système externe.

## Tests

Les tests fonctionnels suivants doivent être réalisés avant la clôture du sprint.
Chaque test doit préciser le résultat obtenu, la date d'exécution, la version
évaluée et, en cas d'échec, une référence vers l'anomalie.

### Tests de démarrage

1. Démarrer l'application depuis la racine avec la commande officielle.
2. Vérifier que le processus démarre sans exception bloquante.
3. Vérifier que l'application répond sur son adresse locale.
4. Vérifier que le point de contrôle de santé renvoie un statut opérationnel.
5. Arrêter l'application puis la redémarrer.
6. Vérifier que le second démarrage fonctionne avec une base déjà existante.
7. Démarrer avec une configuration par défaut et vérifier la disponibilité du
   service.
8. Démarrer avec une configuration valide fournie par l'environnement et vérifier
   qu'elle est prise en compte.
9. Démarrer avec un paramètre de configuration invalide et vérifier que l'erreur
   est explicite et journalisée.
10. Vérifier qu'aucun secret présent dans la configuration n'apparaît dans le
    journal des erreurs.

### Tests SQLite

11. Démarrer l'application avec une base inexistante et vérifier que la base est
    créée.
12. Vérifier que les structures nécessaires au Client, à l'Étude, au Projet et au
    GPS sont disponibles.
13. Créer un enregistrement valide et vérifier sa persistance après fermeture de
    la session.
14. Redémarrer l'application et relire l'enregistrement créé.
15. Vérifier qu'un second démarrage ne crée pas de structures en double.
16. Vérifier qu'une session est correctement fermée après une lecture réussie.
17. Simuler une erreur d'accès à la base et vérifier qu'elle est journalisée.
18. Vérifier qu'une erreur de persistance n'est pas transformée en succès métier.
19. Vérifier qu'une transaction incomplète ne laisse pas de relation orpheline.
20. Vérifier l'unicité des identifiants persistés.

### Tests du module Client

21. Créer un Client personne physique avec les champs obligatoires.
22. Créer un Client personne morale avec une raison sociale valide.
23. Vérifier qu'un identifiant unique est retourné après la création.
24. Consulter un Client existant par son identifiant.
25. Rechercher un Client existant avec un critère valide.
26. Modifier une information autorisée du Client et vérifier sa persistance.
27. Vérifier que la date de mise à jour évolue après une modification.
28. Refuser la création d'un Client sans nom ou raison sociale lorsque ce champ
    est obligatoire.
29. Refuser une donnée dont le format est invalide avec un message compréhensible.
30. Vérifier qu'une soumission identique ne crée pas de doublon contraire aux
    règles définies.
31. Vérifier qu'une erreur de création du Client ne crée pas d'Étude partielle.
32. Vérifier qu'un Client existant peut être distingué d'un nouveau Client.

### Tests de création automatique de l'Étude

33. Créer un Client valide et vérifier qu'une Étude est créée automatiquement.
34. Vérifier que l'Étude automatique référence le Client qui vient d'être créé.
35. Vérifier que l'Étude possède une référence lisible unique.
36. Vérifier que l'Étude possède son statut initial attendu.
37. Vérifier que l'Étude possède une date de création.
38. Consulter l'Étude depuis le Client et vérifier la relation.
39. Redémarrer l'application et vérifier que l'Étude est toujours liée au Client.
40. Vérifier qu'une seule Étude automatique est créée pour une seule opération de
    création du Client.
41. Simuler l'échec de création de l'Étude et vérifier le comportement atomique
    attendu de la création du Client.
42. Vérifier qu'une Étude ne peut pas être rattachée silencieusement à un autre
    Client.

### Tests de création automatique du Projet

43. Créer un Client valide et récupérer son Étude automatique.
44. Vérifier que l'Étude possède automatiquement un Projet.
45. Vérifier que le Projet possède une référence ou un identifiant unique.
46. Vérifier que le Projet possède son statut initial.
47. Vérifier que le Projet est accessible depuis l'Étude.
48. Vérifier que l'Étude et le Projet restent liés après redémarrage.
49. Vérifier qu'une seconde lecture ne crée pas un second Projet.
50. Vérifier qu'une erreur de création du Projet est journalisée.
51. Vérifier qu'un échec de création en cascade ne laisse pas d'Étude utilisable
    sans Projet lorsque la règle impose la création atomique.
52. Vérifier qu'un Projet créé pour une Étude ne peut pas être associé à une autre
    Étude par une mise à jour non autorisée.

### Tests de l'adresse du Projet

53. Créer un Projet avec une adresse de site complète.
54. Consulter et vérifier chaque composant de l'adresse.
55. Créer le dossier avec une adresse initialement incomplète si ce cas est prévu,
    puis vérifier son statut de complétude.
56. Mettre à jour l'adresse du site et vérifier que le même Projet est conservé.
57. Vérifier qu'une modification d'adresse ne crée pas de second Projet.
58. Vérifier que l'adresse du site est distinguée de l'adresse de contact du
    Client lorsqu'elles diffèrent.
59. Refuser une adresse dont les champs obligatoires sont invalides lorsque la
    règle de validation l'exige.
60. Vérifier que l'erreur de validation d'adresse est compréhensible et journalisée
    au niveau approprié.

### Tests de l'objet GPS vide

61. Créer un nouveau Client et vérifier que le Projet de son Étude possède un
    objet GPS.
62. Vérifier que l'objet GPS référence le bon Projet.
63. Vérifier que la latitude est vide à la création.
64. Vérifier que la longitude est vide à la création.
65. Vérifier que le statut GPS indique `Non renseigné` ou l'état équivalent.
66. Vérifier qu'aucun service de géocodage n'est appelé lors de la création.
67. Vérifier qu'aucune coordonnée fictive ou par défaut n'est enregistrée.
68. Consulter le Projet plusieurs fois et vérifier qu'un seul objet GPS demeure.
69. Redémarrer l'application et vérifier que l'objet GPS vide est conservé.
70. Vérifier qu'une mise à jour future du GPS pourra être rattachée au même objet
    ou à une révision contrôlée, sans créer de GPS concurrent.

### Tests de journal des erreurs

71. Provoquer une erreur de validation Client et vérifier le niveau de journalisation.
72. Provoquer une erreur de base de données et vérifier le composant identifié.
73. Vérifier la présence de la date et de l'heure dans l'entrée de journal.
74. Vérifier qu'une exception interne conserve une trace technique exploitable.
75. Vérifier qu'aucun mot de passe, token ou secret n'est écrit dans le journal.
76. Vérifier que l'utilisateur reçoit un message fonctionnel sans détails
    techniques inutiles.
77. Vérifier qu'une erreur possède suffisamment de contexte pour être reliée au
    Client, à l'Étude ou au Projet concernés lorsque ces identifiants existent.
78. Vérifier que le journal ne contient pas de données sensibles non nécessaires.

### Tests de périmètre

79. Vérifier qu'aucune interface de cartographie n'est livrée dans le Sprint 01.
80. Vérifier qu'aucune fonction de calepinage n'est disponible.
81. Vérifier qu'aucun calcul de production n'est exécuté.
82. Vérifier qu'aucun devis ne peut être créé dans ce sprint.
83. Vérifier qu'aucune pièce DP n'est générée.
84. Vérifier qu'aucun CERFA n'est généré ou modifié.
85. Vérifier qu'aucun rapport métier n'est généré.
86. Vérifier qu'aucune donnée métier photovoltaïque n'est créée par défaut.

### Tests de régression et de clôture

87. Exécuter l'ensemble des tests fonctionnels sur une base vide.
88. Exécuter l'ensemble des tests sur une base contenant déjà plusieurs Clients.
89. Vérifier que les relations de tous les dossiers de test restent cohérentes.
90. Vérifier que les erreurs détectées sont documentées et classées.
91. Vérifier que les critères d'acceptation sont tous couverts par au moins un test
    réussi.
92. Vérifier que le démarrage officiel fonctionne après l'exécution complète des
    tests.
93. Vérifier qu'un dossier Client -> Étude -> Projet -> Adresse -> GPS vide peut
    être créé de bout en bout sans intervention manuelle non prévue.
94. Faire valider la démonstration de fin de sprint par un référent produit.

## Livrable du sprint

Le livrable fonctionnel du Sprint 01 est une fondation capable de démarrer,
persister et journaliser, avec le parcours minimal suivant :

```text
Création d'un Client
        |
        v
Création automatique d'une Étude
        |
        v
Création automatique d'un Projet
        |
        +--> Adresse du site
        |
        +--> Objet GPS vide
```

Cette fondation est la condition d'entrée des sprints ultérieurs. Aucun module
hors périmètre ne doit être nécessaire pour démontrer ou valider ce parcours.
