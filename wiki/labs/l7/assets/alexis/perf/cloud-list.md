# Labels load probe — 2026-12-09T23:29:31.879Z
- Target: **gitlab** (gitlab.com)
- Project id: `86160682`
- Request shape: `list` — `GET /projects/{id}/labels`
- Requests per level: 20
- Concurrency levels: 5, 10
- Node.js: v26.3.0 on linux
| Shape | Concurrency | Requests | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | HTTP 429 | Other errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| list | 5 | 20 | 9.44 | 282 | 1091 | 1129 | 1129 | 0 | 0 |
| list | 10 | 20 | 2.00 | 311 | 807 | 10011 | 10011 | 0 | 1 |
