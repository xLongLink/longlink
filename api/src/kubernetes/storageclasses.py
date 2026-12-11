from typing import TYPE_CHECKING, cast
from kr8s.asyncio.objects import APIObject, new_class

if TYPE_CHECKING:
    from kr8s.asyncio import Api


DEFAULT_CLASS_ANNOTATION = "storageclass.kubernetes.io/is-default-class"
StorageClassResource = new_class("StorageClass", "storage.k8s.io/v1", asyncio=True, namespaced=False, plural="storageclasses")


async def resolve(cluster: "Api") -> str:
    """Return the sole or default StorageClass configured in a Compute cluster.

    Returns:
        The sole StorageClass name or the unique default among multiple classes.

    Raises:
        ValueError: If a class has no name, no classes exist, or multiple classes have no unique default.

    """
    # A single class needs no administrator choice; multiple classes require the Kubernetes default marker.
    classes: list[tuple[str, bool]] = []
    async for candidate in StorageClassResource.list(api=cluster):
        storage_class = cast("APIObject", candidate)
        name = storage_class.metadata.get("name")
        annotations = storage_class.metadata.get("annotations", {})
        if not isinstance(name, str) or not name:
            msg = "StorageClass must have a name"
            raise ValueError(msg)

        # Kubernetes marks the default class with a string-valued annotation.
        is_default = isinstance(annotations, dict) and annotations.get(DEFAULT_CLASS_ANNOTATION) == "true"
        classes.append((name, is_default))

    if not classes:
        msg = "Compute cluster has no storage classes"
        raise ValueError(msg)
    if len(classes) == 1:
        return classes[0][0]

    # Ambiguous storage listings require one explicitly declared default.
    defaults = [name for name, is_default in classes if is_default]
    if len(defaults) == 1:
        return defaults[0]
    if len(defaults) > 1:
        msg = "Compute cluster has multiple default storage classes"
        raise ValueError(msg)
    msg = "Compute cluster has multiple storage classes without a default"
    raise ValueError(msg)
