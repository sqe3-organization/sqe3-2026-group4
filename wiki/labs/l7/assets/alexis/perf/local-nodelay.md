# Labels load probe — 2026-12-09T23:29:11.431Z
- Target: **mock** (127.0.0.1:37807)
- Project id: `load`
- Request shape: `list` — `GET /projects/{id}/labels`
- Requests per level: 40
- Concurrency levels: 1, 5, 10, 20
- Simulated application delay: 0 ms
- Node.js: v26.3.0 on linux
| Shape | Concurrency | Requests | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | HTTP 429 | Other errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| list | 1 | 40 | 484.76 | 1 | 4 | 31 | 31 | 0 | 0 |
| list | 5 | 40 | 1197.06 | 3 | 10 | 11 | 11 | 0 | 0 |
| list | 10 | 40 | 1278.06 | 8 | 16 | 17 | 17 | 0 | 0 |
| list | 20 | 40 | 1571.66 | 10 | 18 | 18 | 18 | 0 | 0 |
