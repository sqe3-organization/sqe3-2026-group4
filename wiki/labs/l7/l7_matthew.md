# Lab 7 — Project Wiki performance testing

## Activity 1 — Load tests and HTTP 429

### Workload

The k6 scenario uses the Wiki reader token and sends one read-only request per
iteration. It alternates `with_content=false` and `with_content=true` on
`GET /projects/:id/wikis`, using the first page and a page size of ten in both
variants. Both variants ask for the same page of results from the same project.
The script checks HTTP `200` and whether each item includes the expected
content field. [GitLab Project Wikis API](https://docs.gitlab.com/api/wikis/#list-wiki-pages)

| Profile | Target | Duration | Preallocated VUs |
| --- | --- | --- | --- |
| Baseline | 1 request/s | 16 s | 1 |
| Comparison | 2 requests/s | 16 s | 4 |

K6 schedules iterations at a fixed rate. Preallocated VUs give requests time
to finish while the configured request rate stays the same. Both profiles
require every check to pass, zero failed requests, zero 429s, zero dropped
iterations and p95 below 3,000 ms for each variant. The p95 target is the lab's
threshold. [Grafana k6 constant arrival rate](https://grafana.com/docs/k6/latest/using-k6/scenarios/executors/constant-arrival-rate/)

With k6 installed, set `GITLAB_WIKI_PROJECT_ID` and `GITLAB_WIKI_TOKEN_READER`
in `.env`. Use a test Wiki with published pages and run the profiles outside CT.

```bash
bun run test:performance:wiki baseline
bun run test:performance:wiki comparison
```

Each run saves `summary.json` and the terminal output in `k6.log` under
`reports/performance/wiki/`.
[k6 scenario](../../../tests/performance/wiki/wiki-list.k6.js)

### HTTP 429 on GitLab

GitLab.com returns `429 Too Many Requests` when a request hits an applicable
quota. The limit can depend on the authenticated user, IP address, group or
operation. Record the route and status and look for `Retry-After`,
`RateLimit-Remaining`, `RateLimit-ResetTime` and `X-Request-Id` when available.
Wait for the indicated window before rerunning a throttled profile.
[GitLab.com rate limits](https://docs.gitlab.com/user/gitlab_com/rate_limits/) ·
[GitLab rate-limit headers](https://docs.gitlab.com/administration/settings/user_and_ip_rate_limits/)

The previous CT incident affected the raw download of GitLab's OpenAPI document,
which blocked the Issues and Wiki contract comparisons. A repeated `429` after
the download retries now marks those comparisons as skipped. That incident
occurred on the document download route. The Wiki list has a separate k6 metric
for any `429` it returns. [CT OpenAPI download](../../../.github/workflows/ct.yml)

For k6, the first observed `429` stops the run, logs the available headers and
counts the response in the summary. A local stub returned `429` with
`Retry-After: 30` and received exactly one request. The run stopped with a
nonzero exit code. This verifies how the script reacts to throttling.
[Run evidence](assets/matthew/k6-wiki-results.json)

## Activity 2 — Compare load-test results

### Wiki results on GitLab.com

The final runs used k6 2.0.0 on December 9, 2026. Both passed all thresholds.
Body sizes are UTF-8 JSON bytes, measured from the returned body.

| Target | Variant | Requests | Pages per response | Body bytes | Median | p95 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 req/s | Summaries | 9 | 5 | 752 | 461.26 ms | 719.61 ms |
| 1 req/s | With content | 8 | 5 | 2,465 | 414.14 ms | 614.30 ms |
| 2 req/s | Summaries | 17 | 5 | 752 | 407.27 ms | 576.89 ms |
| 2 req/s | With content | 16 | 5 | 2,465 | 424.46 ms | 542.33 ms |

The final runs sent 17 and 33 requests respectively, with zero failed requests,
429s or dropped iterations. The summaries had the highest p95 in both runs,
even though including content returned 3.28 times as many bytes for the same
five pages. The samples are small and include network latency and differences
in server response time. The results do not establish that smaller responses
are generally slower. [Run evidence](assets/matthew/k6-wiki-results.json)

The first comparison used two VUs and dropped one iteration. Its 31 completed
requests returned successfully, and the slowest took 1,803.26 ms. Increasing
the VU allocation to four let k6 keep the same arrival rate
without dropping iterations on the rerun. [Run evidence](assets/matthew/k6-wiki-results.json)

Use **1 request/s** for the routine Wiki performance smoke and **2 requests/s**
for a short comparison outside CT. These are workload settings validated for
this project. A run without a `429` establishes the observed outcome for that
run, while GitLab's rate limits still govern the next one.

### Inter-team comparison

Pending receipt of a report from another team. Compare runs using the same
metrics and include the endpoint, deployment location, request rate, sample
count, response size and error rate. A localhost comparison would need a real
GitLab deployment with comparable Wiki data and a similar workload. The local
429 stub was used only to check that k6 stops when throttled.
