from fastapi import APIRouter
from src.routes.v1.organization import tags, image, payments, solutions, registries, organizations

router = APIRouter(prefix="/organizations/{organization_id}")

router.include_router(image.router)
router.include_router(tags.router)
router.include_router(payments.router)
router.include_router(solutions.router)
router.include_router(registries.router)
router.include_router(organizations.router)
