# Labels load probe — 2026-12-09T23:29:13.233Z
- Target: **mock** (127.0.0.1:36133)
- Project id: `load`
- Request shape: `list` — `GET /projects/{id}/labels`
- Requests per level: 40
- Concurrency levels: 1, 5, 10
- Simulated application delay: 25 ms
- Node.js: v26.3.0 on linux
| Shape | Concurrency | Requests | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | HTTP 429 | Other errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| list | 1 | 40 | 31.67 | 30 | 38 | 58 | 58 | 0 | 0 |
| list | 5 | 40 | 147.23 | 31 | 41 | 44 | 44 | 0 | 0 |
| list | 10 | 40 | 233.40 | 38 | 59 | 61 | 61 | 0 | 0 |
