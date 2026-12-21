import sys
import anyio


async def test_package_execution_exposes_cli_help() -> None:
    """Support python -m longlink without requiring an installed console script."""
    # Act
    with anyio.fail_after(10):
        result = await anyio.run_process([sys.executable, "-m", "longlink", "--help"])

    # Assert
    assert b"build" in result.stdout
    assert b"migrate" in result.stdout
    assert b"init" in result.stdout
