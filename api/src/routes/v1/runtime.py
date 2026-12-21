import src.routes.v1.admin.runtime
import src.routes.v1.organization.runtime
from fastapi import APIRouter
from src.routes.v1 import mcp, auth, proxy, users, health, public, payments, companies, solutions, permissions, organizations

router = APIRouter(prefix="/api/v1")

# Compose the internal Platform routes under one prefix.
router.include_router(auth.router)
router.include_router(mcp.router)
router.include_router(solutions.router)
router.include_router(permissions.router)
router.include_router(proxy.router)
router.include_router(public.router)
router.include_router(src.routes.v1.admin.runtime.router)
router.include_router(health.router)
router.include_router(organizations.router)
router.include_router(users.router)
router.include_router(src.routes.v1.organization.runtime.router)
router.include_router(payments.router)
router.include_router(companies.router)
