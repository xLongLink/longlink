# Self-hosted compute

Compute runs Solutions on Kubernetes. Use a dedicated cluster with persistent storage and load balancer support.
You need Helm 4.3 or later and cluster-level installation permissions.

## Configuration

Save this as `compute-values.yaml`. Replace the placeholders with your load balancer IPs, Platform outbound IPv4 address, and storage class.

```yaml
gateway:
    address: <gateway-ip>
storage:
    address: <storage-ip>
gatewayAllowedSourceCidr: <platform-outbound-ip>/32
rustfs:
    storage:
        name: <storage-class-name>
        dataStorageSize: 5Gi
```

Install the [Helm chart](https://github.com/xLongLink/longlink/tree/main/k8s/chart):

```bash
helm upgrade --install longlink-compute oci://ghcr.io/xlonglink/longlink \
  --namespace longlink-system --create-namespace \
  --values compute-values.yaml --wait=legacy --timeout 15m
```

## Connect to the Platform

1. Check that the Platform can reach the Kubernetes API and both HTTPS endpoints.
2. Sign in as the Platform administrator and select **Compute → Register Compute**.
3. Enter a name and the gateway and storage HTTPS endpoints.
4. Provide a kubeconfig with embedded credentials and certificate data. Local file references and `exec` authentication plugins are unsupported.
