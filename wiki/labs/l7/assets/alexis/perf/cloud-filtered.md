# Labels load probe — 2026-12-09T23:29:41.266Z
- Target: **gitlab** (gitlab.com)
- Project id: `86160682`
- Request shape: `filtered` — `GET /projects/{id}/labels?search=sqe3-load-probe-with-no-match`
- Requests per level: 20
- Concurrency levels: 5
- Node.js: v26.3.0 on linux
| Shape | Concurrency | Requests | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | HTTP 429 | Other errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| filtered | 5 | 20 | 11.45 | 316 | 591 | 887 | 887 | 0 | 0 |
