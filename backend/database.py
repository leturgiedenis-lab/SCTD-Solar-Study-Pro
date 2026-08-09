"""SQLite engine and database lifecycle helpers."""

from pathlib import Path

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, sessionmaker

from backend.config import settings


class Base(DeclarativeBase):
    """Base class for future persistence models."""


def build_engine(database_url: str):
    """Build a SQLAlchemy engine with backend-specific options."""
    if database_url.startswith("sqlite"):
        return create_engine(
            database_url,
            connect_args={"check_same_thread": False},
        )
    return create_engine(
        database_url,
        pool_pre_ping=True,
    )


engine = build_engine(settings.database_url)
SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False)


def init_db() -> None:
    """Create the SQLite database file and registered tables if needed."""
    from backend import models  # noqa: F401

    if engine.url.database:
        Path(engine.url.database).parent.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(bind=engine)


def get_db():
    """Yield a database session for API dependencies."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()