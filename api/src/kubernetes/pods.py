from typing import Any
from src.kubernetes import resources
from collections.abc import Iterator
from kubernetes.aio.dynamic import DynamicClient

TERMINAL_PHASES = {"Succeeded", "Failed"}


def ready(pod: dict[str, Any]) -> bool:
    """Check endpoint eligibility.

    Returns:
        Whether the Pod is ready and not terminating.

    """
    return pod["metadata"].get("deletionTimestamp") is None and "Ready" in resources.true_conditions(pod.get("status", {}))


async def active(api: DynamicClient, namespace: str, label_selector: str | None = None) -> Iterator[dict[str, Any]]:
    """List Pods that may still use application resources.

    Returns:
        Nonterminal Pods, including those still terminating.

    """
    result = await api.get(resources.PODS, namespace=namespace, label_selector=label_selector, serializer=resources.raw)
    return (pod for pod in result["items"] if pod.get("status", {}).get("phase") not in TERMINAL_PHASES)
