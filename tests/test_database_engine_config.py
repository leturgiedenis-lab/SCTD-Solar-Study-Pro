from unittest.mock import Mock

import backend.database as database


def test_build_engine_sqlite_uses_check_same_thread(monkeypatch):
    mock_create_engine = Mock(return_value=object())
    monkeypatch.setattr(database, "create_engine", mock_create_engine)

    database.build_engine("sqlite:///./local.db")

    assert mock_create_engine.call_count == 1
    args, kwargs = mock_create_engine.call_args
    assert args[0] == "sqlite:///./local.db"
    assert kwargs.get("connect_args") == {"check_same_thread": False}


def test_build_engine_postgresql_does_not_use_sqlite_connect_args(monkeypatch):
    mock_create_engine = Mock(return_value=object())
    monkeypatch.setattr(database, "create_engine", mock_create_engine)

    database.build_engine("postgresql://user:password@localhost/test")

    assert mock_create_engine.call_count == 1
    args, kwargs = mock_create_engine.call_args
    assert args[0] == "postgresql://user:password@localhost/test"
    assert "check_same_thread" not in kwargs
    assert "connect_args" not in kwargs
    assert kwargs.get("pool_pre_ping") is True
