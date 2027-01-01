import jwt
from src.identity import Profile
from src.models.permissions import Access


def identity_token_data(token: str, secret: str) -> tuple[Profile | None, Access]:
    """Verify the gateway's signed claims from the receiving side.

    Returns:
        The user profile and catalog-bound grants sent by the API.

    """
    data = jwt.decode(
        token,
        secret,
        algorithms=["HS256"],
        audience="longlink:identity",
        options={"require": ["iat", "exp", "sub", "access"]},
    )
    profile = data["profile"]
    user = None if profile is None else Profile.model_validate({**profile, "id": data["sub"]})
    return user, Access.model_validate(data["access"])
