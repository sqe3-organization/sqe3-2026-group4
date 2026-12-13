# Lab 7 — Maddock García · Repositories

[Group lab](l7.md) · [Canvas assignment](https://lms.jala.edu/courses/1239/assignments/28492)

## Activity 1 — Load tests and HTTP 429

### Workload

The Repositories load script reuses `createGitLabClient` and `repositoryEndpoints`
to send read-only requests at a fixed rate. Each run cycles through four endpoints
with different response sizes:

- `tree-shallow`: `GET /projects/:id/repository/tree?ref=:ref&recursive=false`
- `tree-recursive`: `GET /projects/:id/repository/tree?ref=:ref&recursive=true`
- `blob-json`: `GET /projects/:id/repository/blobs/:sha`
- `blob-raw`: `GET /projects/:id/repository/blobs/:sha/raw`

| Profile | Target | Rate | Duration | Requests |
| --- | --- | ---: | ---: | ---: |
| `baseline` | GitLab.com | 5 req/s | 16 s | 80 |
| `comparison` | GitLab.com | 20 req/s | 16 s | 320 |
| `local` | Local loopback (`127.0.0.1`) | 20 req/s | 16 s | 320 |
| `rate-limit-429` | Local 429 stub (`127.0.0.1`) | 2 req/s | 4 s (stops on 1st) | 1 |

Every run checks for zero failed requests, zero 429s, and p95 under 3,000 ms per
variant. Run them outside CT:

```sh
bun run test:performance:repositories baseline
bun run test:performance:repositories comparison
bun run test:performance:repositories local
bun run test:performance:repositories rate-limit-429
```

Each run writes `summary.json` and `performance.log` under
`reports/performance/repositories/`.
[Load runner](../../../scripts/performance/run-repositories-performance.ts) ·
[Load engine](../../../scripts/performance/repositories-load.ts)

### HTTP 429 Too Many Requests

GitLab.com (along with GitHub and most cloud APIs) returns HTTP `429` when a
client goes over a rate limit for a user, IP, group, or endpoint group such as
Repository Files. When that happens, the response headers `Retry-After`,
`RateLimit-Remaining`, `RateLimit-ResetTime`, and `X-Request-Id` tell you how
long to wait before retrying.

Neither live GitLab.com run hit `429` (320 requests at 20 req/s stayed under
GitLab.com's 2,000 req/min authenticated quota). To test how the runner behaves
when throttled, `rate-limit-429` hits a local stub that returns `429` with
`Retry-After: 30`, `RateLimit-Remaining: 0`, and `X-Request-Id: local-429-probe`.
It sent 1 request, logged the headers, stopped immediately, and exited with code
`1`. The same abort behavior is covered offline in
[repositories-performance.test.ts](../../../tests/unit/repositories/repositories-performance.test.ts).
[Run evidence](assets/maddock/repositories-load-results.json)

## Activity 2 — Compare load-test results

All runs were executed on December 13, 2026. Response sizes are UTF-8 body bytes.

### GitLab.com `baseline` (5 req/s, 80 requests, 0 failed)

| Variant | Requests | Failed | Bytes | Min (ms) | Median (ms) | Avg (ms) | p95 (ms) | Max (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `tree-shallow` | 20 | 0 | 467 | 317.87 | 459.95 | 524.72 | 805.71 | 1,389.14 |
| `tree-recursive` | 20 | 0 | 2,415 | 299.74 | 452.08 | 479.33 | 604.88 | 998.58 |
| `blob-json` | 20 | 0 | 354 | 309.62 | 412.66 | 431.14 | 570.83 | 799.32 |
| `blob-raw` | 20 | 0 | 194 | 348.78 | 435.87 | 454.18 | 612.76 | 658.82 |

### GitLab.com `comparison` (20 req/s, 320 requests, 0 failed)

| Variant | Requests | Failed | Bytes | Min (ms) | Median (ms) | Avg (ms) | p95 (ms) | Max (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `tree-shallow` | 80 | 0 | 467 | 279.48 | 435.02 | 449.33 | 659.74 | 1,185.40 |
| `tree-recursive` | 80 | 0 | 2,415 | 273.61 | 417.50 | 444.60 | 710.10 | 1,135.91 |
| `blob-json` | 80 | 0 | 354 | 255.79 | 379.37 | 416.29 | 597.82 | 1,086.42 |
| `blob-raw` | 80 | 0 | 194 | 276.97 | 387.06 | 427.16 | 636.48 | 1,029.67 |

### Local loopback `local` (20 req/s, 320 requests, 0 failed)

| Variant | Requests | Failed | Bytes | Min (ms) | Median (ms) | Avg (ms) | p95 (ms) | Max (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `tree-shallow` | 80 | 0 | 227 | 0.48 | 0.93 | 1.22 | 2.22 | 12.66 |
| `tree-recursive` | 80 | 0 | 609 | 0.50 | 0.94 | 1.06 | 1.96 | 2.90 |
| `blob-json` | 80 | 0 | 213 | 0.41 | 0.86 | 0.93 | 1.38 | 4.06 |
| `blob-raw` | 80 | 0 | 89 | 0.48 | 0.97 | 1.03 | 1.72 | 3.49 |

[Run evidence](assets/maddock/repositories-load-results.json)

### Observations

At 20 req/s (80 samples per variant), all 320 requests passed with zero failures
and zero 429s. `tree-recursive` (2,415 bytes) had the highest p95 (710.10 ms),
while `blob-json` (354 bytes) had the lowest median (379.37 ms) and p95
(597.82 ms), closely followed by `blob-raw` (194 bytes, 387.06 ms median /
636.48 ms p95). Keep-alive connection reuse kept medians slightly lower at
20 req/s than at 5 req/s. On an earlier 20 req/s attempt I saw 1 transient
`ECONNRESET`, which disappeared on rerun—since I ran these over Wi-Fi, that
reset is inconsistent and looks like a local connection hiccup rather than a
server failure.

The local loopback run at the same 20 req/s rate stayed at 0.86–0.97 ms median
(p95 1.38–2.22 ms) with zero failures, roughly 400x faster than GitLab.com. That
gap comes from WAN round-trip time, TLS, proxy routing, auth checks, and Gitaly
reads versus an in-memory local server.

Compared with Wiki's k6 runs on GitLab.com (407–461 ms median, 542–720 ms p95
for 752–2,465 bytes at 1–2 req/s), Repositories held similar latency even at
20 req/s. Comparing against other teams requires matching deployment location,
request rate, sample count, response size, and error rate.

## Activity 3 — Framework performance proposal

Vitest is built for unit/integration assertions and code microbenchmarks, not
fixed-rate HTTP load generation. Since the project already runs on Bun and Got,
I built a small TypeScript load runner directly in the repo instead of requiring
another binary for routine checks.

[repositories-load.ts](../../../scripts/performance/repositories-load.ts)
schedules requests at a fixed interval using `Bun.sleep` and `performance.now()`,
calls `createGitLabClient` and `repositoryEndpoints`, records network errors
like `ECONNRESET` as failed samples instead of crashing the run, computes
min/median/avg/p95/max and payload sizes per variant, aborts on `429`, and
writes `summary.json` and `performance.log`. For heavier concurrency tests with
many virtual users, k6 is still the better fit.

## Activity 4 — Final improvements and defects

Changes I added to the Repositories suite in Lab 7:

- Fixed `CSV_REPO_005` in
  [csv-datasets.spec.ts](../../../tests/integration/repositories/csv-datasets.spec.ts)
  so it seeds its file if needed and passes when run alone with `-t CSV_REPO_005`.
- Added `skipIfGitLabRateLimited` on `TC_REPO_GET_013` and explicit HTTP 200
  checks on `TC_REPO_GET_001`–`005` in
  [read.spec.ts](../../../tests/integration/repositories/read.spec.ts).
- Extracted the 5 Repositories paths from GitLab's official OpenAPI v3 spec into
  [gitlab-repositories.openapi.json](../../../tests/contracts/repositories/gitlab-repositories.openapi.json)
  with [repositories-openapi.ts](../../../scripts/contracts/repositories-openapi.ts),
  added `contract:repositories:check` to [ct.yml](../../../.github/workflows/ct.yml),
  added Ajv tree validation (`expectRepositoryTreeContract`) alongside Zod, and
  added `bun run coverage:repositories` via
  [repositories-api-coverage.ts](../../../scripts/api-coverage/repositories-api-coverage.ts)
  (5/5 paths, 8/9 operations, 2/2 request content-types across 90 matched requests).
- Added the Repositories load runner (`bun run test:performance:repositories`) and
  its unit tests.

### Defects and issues found during the course

| Issue | Resolution |
| --- | --- |
| GitLab's OpenAPI v3 does not document `401` on `GET /repository/tree` or `POST /repository/files/{file_path}`, and omits response schemas for blobs and files | Kept Zod schemas alongside Ajv/OpenAPI checks. |
| Transient `ECONNRESET` at 20 req/s against GitLab.com (inconsistent over Wi-Fi) | Caught transport errors in the load runner so they are counted as failed samples instead of aborting the summary. |
| `CSV_REPO_005` depended on `CSV_REPO_001` running first | Seeded the file inside `CSV_REPO_005` when missing. |
| Default 10 s `afterAll` timeout failed during sequential file teardown (Lab 5) | Increased teardown timeout to 60 s and isolated each write run on a UUID branch. |
| Write tests hit HTTP `403` when the PAT lacked access to project `88312763` (Lab 6) | Configured `GITLAB_REPOSITORIES_WRITE_PROJECT_ID` and `GITLAB_REPOSITORIES_TOKEN`; all 39 live tests pass. |
