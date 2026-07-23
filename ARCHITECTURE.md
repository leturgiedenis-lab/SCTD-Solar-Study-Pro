# Architecture de SCTD Solar Study Pro

## 1. Objectif

SCTD Solar Study Pro est une application web destinée à accueillir les futures
études photovoltaïques de SCTD INDUSTRIES. La version actuelle fournit uniquement
le socle technique : démarrage FastAPI, configuration, accès SQLite, interface
statique et contrôle de santé.

Aucun calcul, workflow d'étude, modèle métier ou règle photovoltaïque n'est
implémenté à ce stade.

## 2. Principes d'architecture

- **Séparation des responsabilités** : l'API, la persistance, l'interface et les
  futurs domaines métier sont isolés dans des répertoires dédiés.
- **Interfaces explicites** : les modules communiquent via des contrats Python,
  des dépendances FastAPI et des endpoints HTTP documentés.
- **Démarrage simple** : le projet doit fonctionner localement avec Python 3.12,
  SQLite et la commande `uvicorn backend.app:app --reload`.
- **Évolution progressive** : les modules métier seront ajoutés sans surcharger
  le socle initial ni mélanger les règles de domaine avec le transport HTTP.
- **Testabilité** : les routes et les composants d'infrastructure doivent rester
  utilisables indépendamment de l'interface graphique.

## 3. Vue d'ensemble

```text
Navigateur
    |
    | HTML / CSS / JavaScript
    v
FastAPI (backend.app)
    |
    +--> Routes HTTP (backend.routes)
    |        |
    |        +--> Futurs services de modules métier
    |
    +--> Configuration (backend.config)
    |
    +--> Sessions SQLAlchemy (backend.database)
             |
             v
       SQLite (database/)
```

Le frontend statique est servi par FastAPI. Les appels dynamiques du navigateur
passent par l'API sous le préfixe `/api`.

## 4. Composants et responsabilités

### 4.1 `backend/`

Couche d'exécution de l'application Python et de son API.

| Élément | Responsabilité | Interface exposée |
| --- | --- | --- |
| `backend.app` | Construire l'instance FastAPI, enregistrer le middleware CORS, les routes et les fichiers statiques. Gérer le cycle de vie applicatif. | Objet `app` importable par Uvicorn ; événement de démarrage pour l'initialisation de la base. |
| `backend.config` | Centraliser les paramètres d'exécution et leurs valeurs par défaut. Lire les variables d'environnement et `.env`. | Objet `settings` ; attributs tels que `database_url`, `frontend_dir` et `cors_origins`. |
| `backend.database` | Construire le moteur SQLite/SQLAlchemy, déclarer la base ORM, créer les sessions et initialiser les tables enregistrées. | `Base`, `engine`, `SessionLocal`, `init_db()` et dépendance `get_db()`. |
| `backend.models` | Servir de registre aux modèles SQLAlchemy. Il ne contient actuellement aucun modèle métier. | Réexport de `Base` ; les futurs modèles seront déclarés dans ce module ou dans un sous-module dédié. |
| `backend.routes` | Déclarer les endpoints HTTP de l'API et convertir les résultats en réponses transportables. | `router`, inclus par `backend.app` sous `/api`; `GET /api/health` est le contrat actuel. |

### 4.2 `frontend/`

Interface statique minimale servie par le backend.

| Élément | Responsabilité | Interface exposée |
| --- | --- | --- |
| `frontend/index.html` | Structure de la page d'accueil et point d'entrée navigateur. | `GET /` via le montage StaticFiles. |
| `frontend/css/` | Présentation visuelle et mise en page. | Feuilles CSS référencées par les pages HTML. |
| `frontend/js/` | Comportements navigateur et appels HTTP vers l'API. | Scripts chargés par les pages ; aucune règle métier ne doit y être dupliquée. |
| `frontend/images/` | Réception des images de l'interface. | Ressources statiques référencées par le frontend. |

### 4.3 `database/`

Emplacement des ressources SQLite locales et, à terme, des migrations. Le fichier
SQLite est généré au démarrage et n'est pas versionné. La base est accessible par
SQLAlchemy, pas directement depuis les routes.

### 4.4 `modules/`

Espace réservé aux domaines métier futurs. Il est volontairement vide dans la
version actuelle. Un module métier devra regrouper son domaine, ses schémas,
services et règles propres, sans dépendre du frontend.

### 4.5 `assets/`

Ressources partagées qui ne sont pas directement du code applicatif, par exemple
des fichiers de référence, modèles ou éléments utilisés par plusieurs couches.

### 4.6 `installer/`

Scripts futurs de préparation, distribution ou installation. Ils ne participent
pas au démarrage normal de l'API.

### 4.7 `tests/`

Tests automatisés. Les tests d'API utilisent l'application FastAPI via son
interface de test et vérifient les contrats observables, plutôt que les détails
internes d'implémentation.

### 4.8 `docs/`

Documentation technique complémentaire. Les décisions détaillées, procédures et
notes d'exploitation peuvent y être ajoutées sans alourdir le document racine.

## 5. Interfaces actuelles

### 5.1 Ligne de commande

```text
uvicorn backend.app:app --reload
```

Cette commande importe `backend.app:app`, démarre le cycle de vie FastAPI et
initialise la base SQLite avant de servir les requêtes.

### 5.2 API HTTP

#### `GET /api/health`

Endpoint sans effet de bord métier destiné au contrôle local et à la supervision.

Réponse `200 OK` :

```json
{
  "status": "ok",
  "service": "sctd-solar-study-pro",
  "timestamp": "2026-01-01T00:00:00+00:00"
}
```

Le champ `timestamp` est généré à chaque appel et sa valeur exacte varie.

### 5.3 Interface web

- `GET /` renvoie `frontend/index.html`.
- `/css/*`, `/js/*` et `/images/*` sont servis comme ressources statiques.
- Le JavaScript de démarrage appelle `/api/health` pour afficher l'état de l'API.

### 5.4 Persistance

Les composants qui auront besoin d'un accès aux données recevront une session
via la dépendance `backend.database.get_db`. Ils ne doivent pas créer de moteur
SQLAlchemy ou de connexion SQLite directement.

La valeur par défaut est une URL SQLite située dans `database/`. Elle peut être
remplacée par `DATABASE_URL` pour un environnement différent, sans modifier le
code applicatif.

## 6. Flux de démarrage

1. Uvicorn importe l'objet `app` depuis `backend.app`.
2. FastAPI construit sa configuration et enregistre le middleware CORS.
3. Le routeur `/api` est inclus.
4. Le frontend est monté à la racine `/`.
5. L'événement de cycle de vie appelle `init_db()`.
6. SQLAlchemy crée le fichier SQLite et les tables connues, s'il y en a.
7. L'application accepte les requêtes HTTP.

## 7. Règles d'ajout des futurs modules métier

Lorsqu'un domaine sera défini, il devra suivre une séparation similaire à :

```text
modules/<domaine>/
    __init__.py
    models.py       Entités et persistance du domaine
    schemas.py      Contrats d'entrée et de sortie
    services.py     Cas d'utilisation et règles du domaine
    routes.py       Adaptateur HTTP du domaine, si nécessaire
    tests/          Tests propres au domaine
```

Les règles suivantes s'appliquent :

- Les routes traduisent HTTP vers des appels de service ; elles ne portent pas les
  règles métier.
- Les services ne dépendent pas de `frontend/`.
- Les schémas valident les données qui franchissent l'interface HTTP.
- Les modèles de persistance ne doivent pas devenir le contrat public de l'API.
- Les tests couvrent d'abord les services, puis les routes et les intégrations
  avec SQLite lorsque le module sera réellement introduit.
- Un nouveau domaine doit documenter ses entrées, sorties, erreurs et dépendances
  avant d'ajouter une logique de production.

## 8. Hors périmètre actuel

Les éléments suivants sont réservés à de futures versions :

- gestion des projets, sites et utilisateurs ;
- calculs de production, dimensionnement ou rentabilité ;
- import de données techniques et géographiques ;
- authentification et autorisation ;
- migrations de schéma versionnées ;
- déploiement de production et observabilité avancée.

Cette liste décrit les frontières prévues, mais ne constitue pas une
implémentation ni un engagement de calendrier.
