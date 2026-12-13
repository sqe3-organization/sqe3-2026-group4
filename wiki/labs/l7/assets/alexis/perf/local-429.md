# Labels load probe — 2026-12-09T23:29:13.417Z
- Target: **mock** (127.0.0.1:36703)
- Project id: `load`
- Request shape: `list` — `GET /projects/{id}/labels`
- Requests per level: 21
- Concurrency levels: 5
- Simulated application delay: 0 ms
- Node.js: v26.3.0 on linux
- A 429 stopped the run before all levels completed.
- Observed 429 headers: Retry-After=`1`, RateLimit-Remaining=`0`
| Shape | Concurrency | Requests | Throughput (req/s) | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | HTTP 429 | Other errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| list | 5 | 21 | 306.27 | 13 | 24 | 26 | 26 | 3 | 0 |
