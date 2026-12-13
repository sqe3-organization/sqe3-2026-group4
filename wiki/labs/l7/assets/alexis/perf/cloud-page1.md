# Labels load probe — 2026-12-09T23:29:43.100Z
- Target: **gitlab** (gitlab.com)
- Project id: `86160682`
- Request shape: `page1` — `GET /projects/{id}/labels?per_page=1`
- Requests per level: 20
- Concurrency levels: 5
- Node.js: v26.3.0 on linux
| Shape | Concurrency | Requests | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | HTTP 429 | Other errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| page1 | 5 | 20 | 11.55 | 282 | 823 | 915 | 915 | 0 | 0 |
