from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


@pytest.fixture()
def anon_client(tmp_path: Path):
    db_file = tmp_path / "test_coreipam.db"
    os.environ["COREIPAM_DB_PATH"] = str(db_file)

    from app.config import settings
    from app.database import get_db, make_engine
    from sqlalchemy.orm import sessionmaker

    settings.db_path = str(db_file)
    settings.auth_enabled = True
    test_engine = make_engine(str(db_file))
    TestingSession = sessionmaker(bind=test_engine, autoflush=False, autocommit=False, expire_on_commit=False, future=True)

    from app.main import app

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as tc:
        yield tc
    app.dependency_overrides.clear()
    test_engine.dispose()


@pytest.fixture()
def client(anon_client: TestClient):
    res = anon_client.post(
        "/api/v1/auth/setup",
        json={
            "username": "admin",
            "password": "AdminPassword123!",
            "email": "admin@home.lan",
            "full_name": "Admin User",
        },
    )
    assert res.status_code == 201
    token = res.json()["access_token"]
    anon_client.headers.update({"Authorization": f"Bearer {token}"})
    return anon_client
