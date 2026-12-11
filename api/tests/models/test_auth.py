import pytest
import secrets
from pydantic import ValidationError
from src.models.auth import TokenPayload, PasswordLogin, RegistrationComplete, PasswordResetComplete

pytestmark = pytest.mark.no_db


@pytest.mark.parametrize("model", [PasswordLogin, RegistrationComplete, PasswordResetComplete])
@pytest.mark.parametrize("password", ["", "x" * 1025])
def test_authentication_rejects_password_outside_bounds(
    model: type[PasswordLogin | RegistrationComplete | PasswordResetComplete],
    password: str,
) -> None:
    """Reject empty or oversized credentials before authentication work."""
    # Arrange
    payload = {"email": "member@example.com", "name": "Member", "password": password}

    # Act / Assert
    with pytest.raises(ValidationError, match="password"):
        model.model_validate(payload)


@pytest.mark.parametrize("model", [PasswordLogin, RegistrationComplete, PasswordResetComplete])
@pytest.mark.parametrize("password", [" ", " " + "x" * 1022 + " "])
def test_authentication_preserves_password_at_bounds(
    model: type[PasswordLogin | RegistrationComplete | PasswordResetComplete],
    password: str,
) -> None:
    """Keep raw credentials unchanged across every password request boundary."""
    # Arrange
    payload = {"email": "member@example.com", "name": "Member", "password": password}

    # Act
    request = model.model_validate(payload)

    # Assert
    assert request.password == password


def test_token_validation_preserves_opaque_proof() -> None:
    """Do not normalize signed proof at the request boundary."""
    # Preserve padding on an otherwise valid opaque credential.
    credential = f" {secrets.token_urlsafe(32)} "
    payload = TokenPayload(token=credential)

    # Assert
    assert payload.token == credential
