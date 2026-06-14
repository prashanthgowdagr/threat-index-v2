# Posture

A web security posture scanner. Submit a public URL and receive a graded report
(A–F plus a 0–100 score) covering transport security, HTTP security headers,
cookies, CORS, and information disclosure. Reports are persisted and can be
exported as Markdown or JSON.

Scanning is **passive**: the scanner reads the responses a site already returns
and sends no payloads intended to exploit the target. Risk categories that cannot
be assessed externally (injection, access control, authentication logic, supply
chain, infrastructure) are listed in each report as out of scope for passive
analysis.

## Architecture

Five services behind a single public origin:

```
            ┌──────────┐
  internet ─┤ frontend │  static UI (nginx); proxies /api to the gateway
            └────┬─────┘
                 │
            ┌────┴─────┐
            │ gateway  │  public API; validates, orchestrates, aggregates
            └──┬───┬───┬┘
       ┌───────┘   │   └────────┐
 ┌─────┴────┐ ┌────┴────┐ ┌─────┴────┐
 │ scanner  │ │ catalog │ │ history  │
 └──────────┘ └─────────┘ └────┬─────┘
  scan engine   reference        │
  (HPA target)  data        ┌────┴─────┐
                            │ postgres │
                            └──────────┘
```

| Service  | Responsibility                                   | Stack            |
|----------|--------------------------------------------------|------------------|
| frontend | Static UI; reverse-proxies `/api` to the gateway | nginx            |
| gateway  | Public API; validation, orchestration, aggregation | Node, Fastify  |
| scanner  | Passive scan engine with SSRF guards             | Node, Fastify    |
| catalog  | Risk taxonomy and scan-coverage reference        | Node, Fastify    |
| history  | Report persistence                               | Node, Fastify, pg |
| postgres | Datastore                                        | PostgreSQL 16    |

Each service is independently deployable, has liveness and readiness endpoints,
runs as a non-root user from a minimal image, and reads its configuration from the
environment. The gateway degrades gracefully: if `history` is unavailable a report
is still returned, just not persisted.

## API

| Method | Path              | Description                          |
|--------|-------------------|--------------------------------------|
| POST   | `/api/scans`      | Scan a URL and return a graded report |
| GET    | `/api/scans`      | List recent reports                  |
| GET    | `/api/scans/{id}` | Retrieve a stored report             |
| GET    | `/api/catalog`    | Risk taxonomy reference              |

```bash
curl -X POST http://localhost:8080/api/scans \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com"}'
```

## Run locally

Requires Docker.

```bash
make build
make up        # frontend on http://localhost:8080
make test      # smoke test through the gateway
make down
```

## Deploy to Kubernetes

Manifests are in `deploy/k8s`, one file per service.

Build and push images to your registry, then update the `image:` fields
(`posture/<service>:1.0.0`) in the manifests, for example:

```bash
REGISTRY=<account>.dkr.ecr.<region>.amazonaws.com
for s in gateway scanner catalog history; do
  docker build -t $REGISTRY/posture-$s:1.0.0 services/$s
  docker push  $REGISTRY/posture-$s:1.0.0
done
docker build -t $REGISTRY/posture-frontend:1.0.0 frontend
docker push  $REGISTRY/posture-frontend:1.0.0
```

Apply in order:

```bash
kubectl apply -f deploy/k8s/namespace.yaml
kubectl apply -f deploy/k8s/postgres.yaml
kubectl apply -f deploy/k8s/history.yaml
kubectl apply -f deploy/k8s/catalog.yaml
kubectl apply -f deploy/k8s/scanner.yaml
kubectl apply -f deploy/k8s/gateway.yaml
kubectl apply -f deploy/k8s/frontend.yaml
kubectl apply -f deploy/k8s/networkpolicy.yaml
kubectl apply -f deploy/k8s/ingress.yaml
```

Cluster requirements:

- An ingress controller (manifests assume the AWS Load Balancer Controller; see
  `ingress.yaml` for the NGINX alternative).
- `metrics-server` for the scanner HorizontalPodAutoscaler.
- A CNI that enforces `NetworkPolicy` (the EKS VPC CNI does, when enabled).
- A default `StorageClass` for the PostgreSQL `PersistentVolumeClaim`.

### Database

The manifests run PostgreSQL in-cluster as a `StatefulSet` with a
`PersistentVolumeClaim`. For production, point `DATABASE_URL` in the `posture-db`
Secret at a managed instance (e.g. Amazon RDS) and remove the StatefulSet and
headless Service from `postgres.yaml`. No application change is required.

## Configuration

| Service  | Variable                                 | Required |
|----------|------------------------------------------|----------|
| gateway  | `SCANNER_URL`, `CATALOG_URL`, `HISTORY_URL` | yes   |
| history  | `DATABASE_URL`                           | yes      |
| all      | `PORT` (default 8080), `LOG_LEVEL`       | no       |

## Security notes

- The scanner resolves and validates every target address before connecting and
  on each redirect, refusing private, loopback, link-local, and metadata ranges.
- All services run as non-root with dropped capabilities and a read-only root
  filesystem; the namespace enforces the restricted Pod Security Standard.
- The frontend sets a content security policy and related response headers.
