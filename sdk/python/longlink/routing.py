from enum import Enum
from typing import TYPE_CHECKING, Any, Unpack, TypedDict
from fastapi import routing
from longlink import permissions
from fastapi.types import IncEx, DecoratedCallable
from fastapi.params import Depends
from collections.abc import Callable, Sequence
from starlette.routing import BaseRoute
from typing_extensions import TypeForm
from starlette.responses import Response
from fastapi.datastructures import DefaultPlaceholder

type Roles = Sequence[str] | None


class FormLimits(TypedDict, total=False):
    """Describe FastAPI's automatic multipart parsing limits."""

    max_files: int
    max_fields: int
    max_part_size: int


class RouteOptions(TypedDict, total=False):
    """Declare options forwarded unchanged to FastAPI route registration."""

    response_model: object
    status_code: int | None
    tags: list[str | Enum] | None
    dependencies: Sequence[Depends | TypeForm[Any]] | None
    summary: str | None
    description: str | None
    response_description: str
    responses: dict[int | str, dict[str, object]] | None
    deprecated: bool | None
    operation_id: str | None
    response_model_include: IncEx | None
    response_model_exclude: IncEx | None
    response_model_by_alias: bool
    response_model_exclude_unset: bool
    response_model_exclude_defaults: bool
    response_model_exclude_none: bool
    include_in_schema: bool
    response_class: type[Response] | DefaultPlaceholder
    name: str | None
    route_class_override: type[routing.APIRoute] | None
    callbacks: list[BaseRoute] | None
    openapi_extra: dict[str, object] | None
    generate_unique_id_function: Callable[[routing.APIRoute], str] | DefaultPlaceholder
    strict_content_type: bool | DefaultPlaceholder
    max_body_size: int | None
    form_limits: FormLimits | None


class ApiRouteOptions(RouteOptions, total=False):
    """Include HTTP methods for a method-independent route declaration."""

    methods: set[str] | list[str] | None


class IncludeRouterOptions(TypedDict, total=False):
    """Declare options forwarded unchanged when including a FastAPI router."""

    prefix: str
    tags: list[str | Enum] | None
    dependencies: Sequence[Depends | TypeForm[Any]] | None
    responses: dict[int | str, dict[str, object]] | None
    deprecated: bool | None
    include_in_schema: bool
    default_response_class: type[Response]
    callbacks: list[BaseRoute] | None
    generate_unique_id_function: Callable[[routing.APIRoute], str]
    max_body_size: int | None
    form_limits: FormLimits | None


class RouteDecorators:
    """Share role-aware FastAPI decorators between applications and routers."""

    if TYPE_CHECKING:

        def add_api_route(self, path: str, endpoint: Callable[..., object], **kwargs: Unpack[ApiRouteOptions]) -> None:
            """Register the endpoint through its owning FastAPI application or router."""

    def api_route(
        self,
        path: str,
        *,
        roles: Roles = None,
        **kwargs: Unpack[ApiRouteOptions],
    ) -> Callable[[DecoratedCallable], DecoratedCallable]:
        """Register route-specific roles without wrapping or modifying the endpoint.

        Returns
        -------
        Callable
            Decorator registering the endpoint with its declared role metadata.

        """
        # Preserve standard OpenAPI extensions while replacing method-based role defaults.
        if roles is not None:
            roles = permissions.validate_roles(roles)
            kwargs["openapi_extra"] = {**(kwargs.get("openapi_extra") or {}), "x-longlink-roles": roles}

        def decorator(endpoint: DecoratedCallable) -> DecoratedCallable:
            """Leave callable identity and dependency signatures owned by FastAPI.

            Returns
            -------
            Callable
                Original endpoint after route registration.

            """
            self.add_api_route(path, endpoint, **kwargs)
            return endpoint

        return decorator

    def get(self, path: str, *, roles: Roles = None, **kwargs: Unpack[RouteOptions]) -> Callable[[DecoratedCallable], DecoratedCallable]:
        """Declare a GET endpoint with optional role defaults.

        Returns
        -------
        Callable
            Decorator registering a GET route with the requested roles.

        """
        return self.api_route(path, roles=roles, methods=["GET"], **kwargs)

    def post(self, path: str, *, roles: Roles = None, **kwargs: Unpack[RouteOptions]) -> Callable[[DecoratedCallable], DecoratedCallable]:
        """Declare a POST endpoint with optional role defaults.

        Returns
        -------
        Callable
            Decorator registering a POST route with the requested roles.

        """
        return self.api_route(path, roles=roles, methods=["POST"], **kwargs)

    def put(self, path: str, *, roles: Roles = None, **kwargs: Unpack[RouteOptions]) -> Callable[[DecoratedCallable], DecoratedCallable]:
        """Declare a PUT endpoint with optional role defaults.

        Returns
        -------
        Callable
            Decorator registering a PUT route with the requested roles.

        """
        return self.api_route(path, roles=roles, methods=["PUT"], **kwargs)

    def patch(self, path: str, *, roles: Roles = None, **kwargs: Unpack[RouteOptions]) -> Callable[[DecoratedCallable], DecoratedCallable]:
        """Declare a PATCH endpoint with optional role defaults.

        Returns
        -------
        Callable
            Decorator registering a PATCH route with the requested roles.

        """
        return self.api_route(path, roles=roles, methods=["PATCH"], **kwargs)

    def delete(self, path: str, *, roles: Roles = None, **kwargs: Unpack[RouteOptions]) -> Callable[[DecoratedCallable], DecoratedCallable]:
        """Declare a DELETE endpoint with optional role defaults.

        Returns
        -------
        Callable
            Decorator registering a DELETE route with the requested roles.

        """
        return self.api_route(path, roles=roles, methods=["DELETE"], **kwargs)

    def head(self, path: str, *, roles: Roles = None, **kwargs: Unpack[RouteOptions]) -> Callable[[DecoratedCallable], DecoratedCallable]:
        """Declare a HEAD endpoint with optional role defaults.

        Returns
        -------
        Callable
            Decorator registering a HEAD route with the requested roles.

        """
        return self.api_route(path, roles=roles, methods=["HEAD"], **kwargs)

    def options(
        self,
        path: str,
        *,
        roles: Roles = None,
        **kwargs: Unpack[RouteOptions],
    ) -> Callable[[DecoratedCallable], DecoratedCallable]:
        """Declare an OPTIONS endpoint with optional role defaults.

        Returns
        -------
        Callable
            Decorator registering an OPTIONS route with the requested roles.

        """
        return self.api_route(path, roles=roles, methods=["OPTIONS"], **kwargs)


class APIRouter(RouteDecorators, routing.APIRouter):
    """Extend FastAPI routers with route-local role declarations."""
