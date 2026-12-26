import jwt
from fastmcp import FastMCP
from src.identity import Profile
from src.models.permissions import Access, Catalog
from starlette.applications import Starlette
from fastmcp.server.dependencies import get_http_request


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


def create_runtime(secret: str, catalog: Catalog) -> Starlette:
    """Expose an isolated MCP tool behind the gateway transport.

    Returns:
        A server that checks the Solution's signature and endpoint grant.

    """
    server = FastMCP("Solution")

    @server.tool(title="Current Identity", meta={"longlink": {"method": "GET", "path": "/api/identity"}})
    def current_identity() -> dict[str, str | None]:
        """Report the identity and browser credentials received by the Solution.

        Returns:
            The subject and any forwarded browser credentials.

        Raises:
            PermissionError: If the user lacks the identity tool grant.

        """
        headers = get_http_request().headers
        user, access = identity_token_data(headers["x-longlink-identity"], secret)
        if user is None or access.catalog != catalog.digest or 0 not in access.endpoints:
            msg = "Missing identity grant"
            raise PermissionError(msg)
        return {"user": str(user.id), "cookie": headers.get("cookie"), "authorization": headers.get("authorization")}

    return server.http_app(path="/mcp", json_response=True)
