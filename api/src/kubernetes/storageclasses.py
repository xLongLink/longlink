from typing import TYPE_CHECKING
from src.kubernetes import resources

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
    result = await cluster.get(resources.STORAGE_CLASSES, serializer=resources.raw)
    classes = result["items"]
    defaults = []
    for storage_class in classes:
        metadata = storage_class["metadata"]
        name = metadata.get("name")
        annotations = metadata.get("annotations", {})
        if not isinstance(name, str) or not name:
            msg = "StorageClass must have a name"
            raise ValueError(msg)

        if isinstance(annotations, dict) and annotations.get(DEFAULT_CLASS_ANNOTATION) == "true":
            defaults.append(name)

    if not classes:
        msg = "Compute cluster has no storage classes"
        raise ValueError(msg)
    if len(classes) == 1:
        return classes[0]["metadata"]["name"]
    if len(defaults) == 1:
        return defaults[0]

    # Ambiguous storage listings require one explicitly declared default.
    if defaults:
        msg = "Compute cluster has multiple default storage classes"
        raise ValueError(msg)
    msg = "Compute cluster has multiple storage classes without a default"
    raise ValueError(msg)
