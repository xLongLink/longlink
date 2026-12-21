from typing import Any
from src.kubernetes import resources
from collections.abc import Sequence
from kubernetes.aio.dynamic import DynamicClient

TERMINAL_PHASES = ("Succeeded", "Failed")
ACTIVE_SELECTOR = ",".join(f"status.phase!={phase}" for phase in TERMINAL_PHASES)


def ready(pod: dict[str, Any]) -> bool:
    """Check endpoint eligibility.

    Returns:
        Whether the Pod is ready and not terminating.

    """
    return pod["metadata"].get("deletionTimestamp") is None and "Ready" in resources.true_conditions(pod.get("status", {}))


async def active(api: DynamicClient, namespace: str, label_selector: str | None = None) -> Sequence[dict[str, Any]]:
    """List Pods that may still use application resources.

    Returns:
        Nonterminal Pods, including those still terminating.

    """
    result = await api.get(
        resources.PODS,
        namespace=namespace,
        label_selector=label_selector,
        field_selector=ACTIVE_SELECTOR,
        serializer=resources.raw,
    )
    return result["items"]
