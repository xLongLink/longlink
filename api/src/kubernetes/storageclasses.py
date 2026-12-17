from typing import TYPE_CHECKING
from src.kubernetes.resources import StorageClassResource

if TYPE_CHECKING:
    from kubernetes.aio.dynamic import DynamicClient


DEFAULT_CLASS_ANNOTATION = "storageclass.kubernetes.io/is-default-class"


async def resolve(cluster: "DynamicClient") -> str:
    """Return the sole or default StorageClass configured in a Compute cluster.

    Returns:
        The sole StorageClass name or the unique default among multiple classes.

    Raises:
        ValueError: If a class has no name, no classes exist, or multiple classes have no unique default.

    """
    # A single class needs no administrator choice; multiple classes require the Kubernetes default marker.
    count = 0
    defaults = 0
    candidate = ""
    async for storage_class in StorageClassResource.list(api=cluster):
        name = storage_class.metadata.get("name")
        annotations = storage_class.metadata.get("annotations", {})
        if not isinstance(name, str) or not name:
            msg = "StorageClass must have a name"
            raise ValueError(msg)

        count += 1
        if isinstance(annotations, dict) and annotations.get(DEFAULT_CLASS_ANNOTATION) == "true":
            defaults += 1
            candidate = name
        elif count == 1:
            candidate = name

    if not count:
        msg = "Compute cluster has no storage classes"
        raise ValueError(msg)
    if count == 1 or defaults == 1:
        return candidate

    # Ambiguous storage listings require one explicitly declared default.
    if defaults > 1:
        msg = "Compute cluster has multiple default storage classes"
        raise ValueError(msg)
    msg = "Compute cluster has multiple storage classes without a default"
    raise ValueError(msg)
