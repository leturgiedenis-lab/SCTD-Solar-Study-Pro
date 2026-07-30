# SCTD Solar Study Pro

Base professionnelle du logiciel d'etude photovoltaïque de SCTD INDUSTRIES.
Cette première version fournit le socle du Sprint 1 : API FastAPI, base SQLite et
le parcours Client -> Étude -> Projet -> Adresse du site + GPS vide. La
cartographie, le calepinage, la production et les livrables métier restent hors
périmètre.

## Prérequis

- Python 3.12 ou supérieur
- Git (optionnel)

## Installation

Depuis la racine du projet :

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

Sous macOS/Linux, l'activation est :

```bash
source .venv/bin/activate
```

## Démarrage

```bash
uvicorn backend.app:app --reload
```

L'application est disponible sur <http://127.0.0.1:8000>.
La documentation interactive de l'API est accessible sur <http://127.0.0.1:8000/docs>.
Le contrôle de santé est disponible sur <http://127.0.0.1:8000/api/health>.

## Parcours Sprint 1

`POST /api/clients` crée atomiquement un Client, une Étude, un Projet, son adresse
de site incomplète et son unique Point GPS à l'état `NON_RENSEIGNE`.

- `GET /api/clients/{client_id}` consulte la chaîne créée.
- `GET /api/projets/{project_id}` consulte le Projet et ses objets maîtres.
- `PATCH /api/projets/{project_id}/adresse` met à jour l'adresse du site sans
	créer de nouveau Projet.

## Tests

```bash
pytest
```

## Migrations Alembic

Le projet utilise Alembic pour faire evoluer le schema SQLite sans supprimer les donnees existantes.

Commandes manuelles utiles :

```bash
python -m alembic upgrade head
python -m alembic downgrade -1
python -m alembic current
python -m alembic history
```

## Configuration

Les valeurs par défaut sont adaptées au développement local. Elles peuvent être remplacées
par des variables d'environnement ou un fichier `.env` :

| Variable | Valeur par défaut | Description |
| --- | --- | --- |
| `APP_NAME` | `SCTD Solar Study Pro` | Nom de l'application |
| `APP_VERSION` | `0.1.0` | Version exposée par l'API |
| `DATABASE_URL` | SQLite dans `database/` | URL SQLAlchemy |
| `FRONTEND_DIR` | `frontend/` | Répertoire des fichiers statiques |

## Structure

```text
backend/       Application FastAPI et accès SQLite
frontend/      Interface HTML/CSS/JavaScript
database/      Fichier SQLite local (généré au démarrage)
modules/       Futurs modules métier (vide pour l'instant)
assets/        Ressources partagées
installer/     Scripts d'installation futurs
docs/          Documentation technique
tests/         Tests automatisés
```

## Principes de la base

- SQLite est utilisé pour le développement local, via SQLAlchemy.
- L'initialisation de la base est déclenchée au démarrage de FastAPI.
- Le frontend est servi par FastAPI afin de garder un démarrage local simple.
- Les modules métier seront ajoutés séparément dans `modules/` lorsque leur périmètre sera défini.
