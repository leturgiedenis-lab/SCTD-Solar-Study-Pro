from pathlib import Path

from backend.database import Base


def test_alembic_structure_exists() -> None:
    assert Path("alembic.ini").is_file()
    assert Path("migrations").is_dir()
    assert Path("migrations/env.py").is_file()
    assert Path("migrations/versions").is_dir()


def test_alembic_uses_project_database_settings() -> None:
    env_content = Path("migrations/env.py").read_text(encoding="utf-8")

    assert "from backend.config import settings" in env_content
    assert "config.set_main_option(\"sqlalchemy.url\", settings.database_url)" in env_content


def test_initial_migration_handles_points_gps_date_validation() -> None:
    migration_content = Path("migrations/versions/20260723_0001_initial_schema.py").read_text(encoding="utf-8")

    assert "date_validation" in migration_content
    assert "op.add_column" in migration_content
    assert "points_gps" in Base.metadata.tables
    assert "date_validation" in Base.metadata.tables["points_gps"].columns
