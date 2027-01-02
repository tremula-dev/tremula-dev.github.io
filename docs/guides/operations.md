---
title: Operations Runbook
description: Production Kubernetes and Helm deployment, memory/CPU/slot sizing, client limits, backups and resharding restores, zero-downtime upgrades, live secret rotation, Prometheus metrics, and alert runbooks.
---

`tremula shell` connects to any node and runs every operational command below. Pass tokens via `TREMULA_TOKEN` and run non-interactive one-shot commands with `-e COMMAND`.

## Installing in Kubernetes (Helm)

The Helm chart lives at `deploy/helm/tremula` in the Tremula repository. Before installing, prepare:
1. A container image built from the repository `Dockerfile` and pushed to your registry (for example `REGISTRY/tremula:0.1.0`).
2. An object store bucket/prefix supporting atomic create-if-absent.
3. A `tokens.txt` ACL file with your application and admin tokens (see [ACL Token File Format](/guides/configuration/#acl-token-file-format)).

```bash
# 1. Create an ACL token file (use pre-hashed sha256: lines in production)
cat <<'EOF' > tokens.txt
sha256:<APP_TOKEN_SHA256>:app:sessions=rws,config=r
sha256:<ADMIN_TOKEN_SHA256>:ops:*=rwsa
EOF

# 2. Store object-store credentials and ACL tokens in Kubernetes Secrets
kubectl create secret generic tremula-store \
  --from-literal=AWS_ACCESS_KEY_ID=... \
  --from-literal=AWS_SECRET_ACCESS_KEY=...

kubectl create secret generic tremula-tokens \
  --from-file=tokens=tokens.txt

# 3. Install the chart and run the built-in Helm test
helm install cache deploy/helm/tremula \
  --set image.repository=REGISTRY/tremula \
  --set image.tag=0.1.0 \
  --set store.uri=s3://BUCKET/cache \
  --set store.existingSecret=tremula-store \
  --set acl.existingSecret=tremula-tokens

helm test cache
```

If your pod service account already has bucket permissions (for example via IRSA or Workload Identity on `serviceAccount.annotations`), `store.existingSecret` is not required.

<Caution title="Required object-store primitive">
The object store **must** support atomic create-if-absent (`If-None-Match: *`). Amazon S3, Google Cloud Storage, and Azure Blob Storage all support it; some S3-compatible servers do not. A cluster cannot operate safely without it.
</Caution>

### Helm Chart Defaults

- Three nodes with `replication_factor = 2`, spread across distinct hosts where possible (for lower-scale deployments, you can also start with 1 or 2 nodes and scale up later—see [Node Counts & Scaling Up](/guides/clustering/#failover-node-counts--split-brain-protection)).
- **No CPU limit:** Linux CFS quota throttling pauses processes for tens of milliseconds, which peers can mistake for failures. Set CPU *requests* instead of CPU *limits*.
- Graceful slot draining (`drain_on_shutdown: true`) on pod termination paired with a `PodDisruptionBudget` allowing at most one pod unavailable at a time.
- Pod IP advertisement (avoiding stale DNS caches across pod restarts).
- Per-pod persistent volumes for local journals (no backup required—the authoritative state lives in the object store).
- HTTP admin server on port `9090` for `/healthz`, `/readyz`, and `/metrics`.

## Sizing

### Memory

Each node needs capacity for `dataset_bytes × replication_factor / nodes`, plus headroom when a peer is down or draining.

- `--max-memory` caps Tremula's estimated stored data bytes (roughly ~300 bytes per small numeric key and ~1.4 KB for a 3-field map).
- Under sustained writes, evictions, and failover takeovers, total process RSS typically reaches **3–4× `--max-memory`** due to allocator/GC headroom, replication buffers, and transient slot transfer bursts. For this reason, the Helm chart defaults `--max-memory` to **20% of the container memory limit** (`memoryPercent: 20`).
- When running outside the official container image, set `GC_UNMAP_THRESHOLD=1` in the environment so freed pages return promptly to the OS.
- Each active `ClusterClient` session using `write_id` retains ~512 bytes per slot written within the past hour.

### CPU

Allocate roughly **1 CPU core per worker (`--workers`)** plus headroom for background sweeps, garbage collection, and object-store uploads. Avoid strict CFS CPU limits.

### Slots

The default **256 slots** balances clusters up to ~25 nodes while keeping failover times low:

| Slots | Longest Failover Wait | Empty Node Memory Overhead |
|---:|---:|---:|
| 256 | 43 ms | 30 MB |
| 1,024 | 134 ms | 91 MB |
| 4,096 | 667 ms | 367 MB |

You can change slot count later via backup + `tremula restore --slots=N`.

### Object Store Request Rate

An actively written node makes roughly **20–50 requests/second** to the object store (tunable via `flush_interval_ms`). Store requests unanswered after 250 ms are hedged automatically (`tremula_store_repeated_requests_total`).

## Client Limits

All limits apply per node:

| Option | Behavior Beyond Limit |
|---|---|
| `max_requests_per_second` | Client waits without error (keyed by token, or IP if unauthenticated; 1 unit per 16 KiB; 1s burst). |
| `max_request_bytes` | Rejects request with `TOOBIG`; connection stays open. |
| `max_connections` | New client receives `BUSY` and disconnects; cluster peers are always admitted. |
| `max_memory` | `noeviction` → `OOM`; `allkeys-lru` → evicts LRU ownership roots; `volatile-ttl` → evicts soonest-expiring roots. |
| `idle_timeout_s` | Disconnects silent clients after N seconds. |

## Backups & Restores

The live object store holds current state only—accidental deletes propagate immediately. Schedule periodic backups to a separate bucket or account:

```bash
# Create a backup and retain the 14 most recent complete backups
tremula backup --store=s3://bucket/cache --to=s3://backups/cache --keep=14

# List available backups and verify checksums
tremula backup --to=s3://backups/cache --list
tremula backup --to=s3://backups/cache --verify=latest
```

Backups read directly from object storage without interrupting live nodes. Backups contain all stored data (not client tokens or peer secrets)—enable bucket-level encryption on the backup destination and **test restores periodically**.

### Full Restore

A restore always writes into a **new** cluster store URI and never mutates the previous store:

```bash
# 1. Verify the backup before touching the live cluster
tremula backup --to=s3://backups/cache --verify=latest

# 2. Restore into a fresh store URI (optionally to a point in time with --at)
tremula restore --from=s3://backups/cache --store=s3://bucket/cache-2
# Or point-in-time:
# tremula restore --from=s3://backups/cache --store=s3://bucket/cache-2 --at=2026-01-31T12:00:00Z
```

<Caution title="Verify the restore before deleting old journal PVCs">
Never let nodes on the old store and nodes on the new store serve clients simultaneously, and **always verify the restored store succeeded before deleting old journal PVCs**:
</Caution>

```bash
# 3. Scale down old pods cleanly
helm upgrade cache deploy/helm/tremula --reuse-values --set replicaCount=0
kubectl wait --for=delete pod --selector=app.kubernetes.io/instance=cache,app.kubernetes.io/component=node --timeout=6m

# 4. Delete old journal PVCs (so unclean journals from the old cluster do not block startup)
kubectl delete pvc --selector=app.kubernetes.io/instance=cache,app.kubernetes.io/component=node

# 5. Scale back up pointed at the new store URI
helm upgrade cache deploy/helm/tremula --reuse-values \
  --set replicaCount=3 \
  --set store.uri=s3://BUCKET/cache-2
```

### Partial Recovery

Restore a backup to a temporary local store, start one isolated node, and extract just the needed subtree:

```bash
tremula restore --from=s3://backups/cache --store=file:///tmp/old-cache
tremula --store=file:///tmp/old-cache --port=7500 &
tremula shell --port=7500 -e 'get sessions.s1'
```

## Changing Slot Count or Shard Depths

Pause writes (or schedule a brief maintenance window), take and verify a backup, then restore into a fresh store with the new `--slots` or `--shard-depth` settings:

```bash
tremula backup --store=s3://bucket/cache --to=s3://backups/cache
tremula backup --to=s3://backups/cache --verify=latest
tremula restore --from=s3://backups/cache --store=s3://bucket/cache-2 \
  --slots=512 \
  --shard-depth=sessions=2
```

## Zero-Downtime Rolling Upgrades

1. Take and verify a backup first.
2. Rolling-replace nodes one at a time (`helm upgrade` drains each pod before stopping it; `ClusterClient` reroutes and retries automatically).
3. Once all nodes run the new release (`tremula_cluster_upgradable == 1`) and you are ready to finalize, advance the cluster manifest format:

```bash
tremula shell -e upgrade
```

Some features, such as [plugins](/guides/gates/#before-you-start), need the new format. After running `upgrade`, older binaries that do not understand the new format can no longer join the cluster.

## Live Rotation of Tokens, Certificates & Secrets

Tremula reloads `--acl-file`, `--tls-cert`, `--tls-key`, `--peer-tls-ca`, and `--peer-secret-file` automatically every 10 seconds and immediately on `SIGHUP`. If a file is malformed, previous valid secrets remain active and `tremula_secrets_failing` is set to `1`.

- **Client tokens (`--acl-file`):** Add the new `sha256:...` line, roll out the new token to clients, then remove the old line (which disconnects stale clients).
- **TLS CA (`--peer-tls-ca`):** Append the new CA alongside the old one, roll out new certificates, then remove the old CA.
- **Peer secret (`--peer-secret-file`):** Nodes authenticate outbound using line 1 and accept all listed lines (`@store` selects the default store secret):

| Step | Store Secret → File | Secret A → Secret B |
|---|---|---|
| 1. Accept new | `@store`, `new` | `A`, `B` |
| 2. Send new | `new`, `@store` | `B`, `A` |
| 3. Retire old | `new` | `B` |

## Key Prometheus Metrics

| Metric | Meaning |
|---|---|
| `tremula_command_duration_seconds` | Server execution latency (excluding confirmation wait) |
| `tremula_write_confirmation_seconds` | Time writes wait for replication or object-store confirmation |
| `tremula_command_errors_total{code}` | Failed commands grouped by error code |
| `tremula_store_request_duration_seconds{operation}` | Object-store request latency |
| `tremula_store_outage_seconds` | Continuous object-store outage duration (`0` when healthy) |
| `tremula_unsaved_writes` | Applied writes not yet uploaded to the object store |
| `tremula_underreplicated_slots` | Slots below target `replication_factor` |
| `tremula_failovers_total` | Primary replacements triggered by failure detection |
| `tremula_used_memory_bytes` / `tremula_max_memory_bytes` | Tracked data size and configured budget |
| `tremula_process_memory_bytes` / `tremula_process_memory_limit_bytes` | Process RSS and container cgroup limit (Linux) |
| `tremula_evicted_total` | Ownership roots evicted due to memory pressure |
| `tremula_throttled_requests_total` | Requests delayed by `max_requests_per_second` |

### Plugins

For clusters with [gates](/guides/gates/) or [objects with methods](/guides/objects/):

| Metric | Meaning |
|---|---|
| `tremula_gate_asked_total` | Decisions of a gate |
| `tremula_gate_refused_total` | What it refused, or would have refused with `mode=report` |
| `tremula_gate_failed_total` | Crashes and exceeded limits. This should stay at 0 |
| `tremula_gate_unasked_total` | Requests without an [identity](/guides/gates/#identities), about which `authorize` wasn't asked |

- Each node loads all plugins from the object store before it gets slots, so restarts take a little longer. `plugin list` shows in `missing_on` which nodes lack one.
- Don't change plugins during a rolling upgrade: the change waits for the nodes that are just starting, and may be cancelled.
- Backups contain the plugins. `tremula restore` lists what the gates object to, and with `--strict` exits with status 3 if there is anything.

## Alert Runbooks

Prometheus alert rules ship in `deploy/helm/tremula/files/alerts.yaml` (`metrics.prometheusRule.enabled`).

- **`TremulaObjectStoreUnreachable`:** `durable` writes fail with `NOSTORE`; reads and `replicated` writes continue while leases stay valid. Inspect node logs (`403` indicates credential issues) and cloud provider status. **Do not restart nodes during an outage**—restarting nodes cannot reload state without the store.
- **`TremulaWritesFail`:** Inspect `code`: `NOSTORE` (store outage), `OOM` (raise memory / add nodes / switch eviction policy), `TIMEOUT` (check `tremula_underreplicated_slots` and store latency), `NOREPLICAS` (standalone server without `--store`).
- **`TremulaObjectDamaged`:** CRC-32 mismatch detected in object storage. **Do not restart nodes holding the slot in memory.** Run `tremula shell -e "save all"` to repair from live memory, then run a verifying backup. If no copy remains in memory, restore from bucket versioning or a backup.
- **`TremulaSlotsNotLoaded`:** Check node logs for store unreachability or damaged objects.
- **`TremulaTooFewCopies`:** Brief spikes are normal after losing a node; if persistent, run `tremula shell -e cluster` to identify missing nodes or slow replicas.
- **`TremulaFailovers`:** Look for `OOMKilled` pods, CPU throttling (remove CPU limits!), noisy neighbors, or network jitter. On persistently high-latency networks, increase `failover_timeout_ms` via restore.
- **`TremulaSlowObjectStore`:** High `tremula_store_repeated_requests_total` points to packet loss or DNS latency; uniformly slow uploads point to cross-region buckets or provider throttling. Consider `consistency: "replicated"` for non-critical writes.
- **`TremulaProcessNearMemoryLimit`:** Raise container memory limits or lower `memoryPercent` / `max_memory`; inspect `tremula_log_bytes`, `tremula_connections`, and large requests.
- **`TremulaMemoryAlmostFull`:** Normal for evicting caches; otherwise add nodes or inspect the largest subtrees with `tremula shell -e top`.
- **`TremulaJournalBroken`:** Local journal disk is full or failing (durable writes remain safe). Free disk space, replace the PVC, or reschedule the pod.
- **`TremulaSecretsFailing`:** Fix the ACL/TLS syntax error logged by the node before restarting pods (previous valid secrets stay active until restart).
- **`TremulaClientsRefused`:** `max_connections` reached—check for leaked client connections, set `idle_timeout_s`, or raise the limit.
