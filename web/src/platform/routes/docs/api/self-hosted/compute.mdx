---
description: Install the LongLink Compute Helm chart and connect a Kubernetes cluster to the Platform.
updated: '2026-10-29'
---

Compute runs your Solutions on Kubernetes and is installed using the [Helm chart](https://github.com/xLongLink/longlink/tree/main/k8s/chart). Use a dedicated cluster with persistent storage, load balancer support, cluster-level installation permissions, and Helm 4.3 or later. The Platform must reach the Kubernetes API and the gateway and storage HTTPS endpoints.

```bash
helm upgrade --install longlink-compute oci://ghcr.io/xlonglink/longlink \
  --namespace longlink-system --create-namespace \
  --values compute-values.yaml --wait=legacy --timeout 15m
```

## Configuration

`compute-values.yaml`

```yaml
gateway:
    address: <gateway-ip>
storage:
    address: <storage-ip>
gatewayAllowedSourceCidr: <platform-outbound-ip>/32
rustfs:
    mode: standalone
    storage:
        name: <storage-class-name>
        dataStorageSize: 5Gi
```

## Connect to the Platform

Sign in as the Platform administrator, open Compute, and select Register Compute. Enter a name, the gateway and storage HTTPS endpoints, and a kubeconfig with cluster access. The kubeconfig must contain credentials and certificate data and use a Kubernetes API address reachable from the Platform; local file references and exec authentication plugins are not supported.
