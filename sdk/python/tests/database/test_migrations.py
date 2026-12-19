import pytest
from pathlib import Path
from longlink.database import migrations as database_migrations


@pytest.mark.usefixtures("production_environment")
def test_production_migrations_rejects_missing_revisions_before_upgrade(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Fail production startup without committed Solution revisions."""
    # Arrange
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(
        database_migrations.command,
        "upgrade",
        lambda *_: pytest.fail("Alembic upgrade must not run without Solution migrations"),
    )

    # Act and assert
    with pytest.raises(RuntimeError, match="require migrations"):
        database_migrations.apply_migrations()
