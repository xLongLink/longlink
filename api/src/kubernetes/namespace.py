from uuid import UUID


def compute(organization_id: UUID) -> str:
    """Return the Kubernetes namespace for one Organization's Solution workloads.

    Returns:
        The Organization's deterministic compute namespace name.

    """
    return f"longlink-compute-{organization_id.hex}"


def database(organization_id: UUID) -> str:
    """Return the Kubernetes namespace for one Organization's database cluster.

    Returns:
        The Organization's deterministic database namespace name.

    """
    return f"longlink-database-{organization_id.hex}"


def database_hostname(organization_id: UUID) -> str:
    """Return the private DNS hostname for one Organization's writable database Service.

    Returns:
        The fully qualified in-cluster hostname of the writable database Service.

    """
    return f"database-rw.{database(organization_id)}.svc.cluster.local"


def solution_hostname(organization_id: UUID, solution_id: UUID) -> str:
    """Return the private DNS hostname for one Solution Knative Service.

    Returns:
        The Solution Service's fully qualified in-cluster hostname.

    """
    return f"solution-{solution_id}.{compute(organization_id)}.svc.cluster.local"
