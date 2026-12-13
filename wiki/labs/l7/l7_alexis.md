# Lab 7 — Alexis Frene: Labels load testing and performance

Branch: `feat/l7_alexis`. This page covers my part only, the GitLab **Project
labels** feature. Load runs were made against the team's labels project
`86160682` (read-only for this probe) and against a local mock server. The
functional Labels suite is unchanged.

Files added by this lab:

| File | Purpose |
| --- | --- |
| `wiki/labs/l7/assets/alexis/postman/labels-load.postman_collection.json` | Postman collection with the three Labels read shapes, also used as a Postman performance test |
| `wiki/labs/l7/assets/alexis/postman/labels-load.postman_environment.example.json` | Environment template (no credentials) |
| `scripts/labels-load.ts` | In-framework load probe with percentiles, throughput and HTTP 429 counting |
| `tests/support/labels-load.ts` | Load statistics and a local Labels mock server |
| `tests/unit/labels-load.test.ts` | Unit tests for the statistics and the mock 429 answer |
| `bun run test:labels:perf` | New script that runs the probe |

## Activity 1 — Postman load tests and the HTTP 429 error

### Collection and load profiles

The collection sends three read shapes of the same endpoint:

| Request | Endpoint | Expected payload |
| --- | --- | --- |
| `LOADS_GET_001` | `GET /projects/:id/labels` | All labels |
| `LOADS_GET_002` | `GET /projects/:id/labels?search=…` | Empty list |
| `LOADS_GET_003` | `GET /projects/:id/labels?per_page=1` | One label |

Every request asserts HTTP 200, the JSON shape and a response time below the
`maxResponseTimeMs` variable (1000 ms by default). Postman runs those
assertions under load too, so a slow or failing answer shows up in the run.

Run it in the Postman app: **Collections → Lab 7 - Project Labels load →
Run → Performance**. Or from the Postman CLI:

```sh
postman login
postman performance run wiki/labs/l7/assets/alexis/postman/labels-load.postman_collection.json \
  --environment <environment-id> \
  --peak-vu 50 --duration 5 --load-profile fixed \
  --pass-if "less_than(p95, 1000)" --pass-if "less_than(error_rate, 1)"
```

Use one profile per load level. My planned matrix:

| Level | Virtual users | Duration | Load profile | Target |
| --- | ---: | ---: | --- | --- |
| Functional | 1 | 1 run | fixed | Both |
| Light | 10 | 5 min | fixed | Local mock and GitLab |
| Medium | 25 | 5 min | ramp-up | GitLab |
| Heavy | 50 | 5 min | ramp-up | Local mock |

**Status of the Postman numbers:** the collection and commands above are
ready. The Postman performance runs need a signed-in Postman account, so they
were not executed in this environment. The rows in the Postman results table
must be filled during the demo run. The next section has numbers from the
framework probe, which ran for real and measures the same request shapes.

### Measured load results (framework probe)

Local mock server, 40 requests per level, real HTTP over loopback:

| Shape | Concurrency | Throughput (req/s) | p50 | p95 | p99 | Max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| list | 1 | 484.76 | 1 ms | 4 ms | 31 ms | 31 ms |
| list | 5 | 1197.06 | 3 ms | 10 ms | 11 ms | 11 ms |
| list | 10 | 1278.06 | 8 ms | 16 ms | 17 ms | 17 ms |
| list | 20 | 1571.66 | 10 ms | 18 ms | 18 ms | 18 ms |

Local mock server with a 25 ms simulated application delay (a more realistic
local application):

| Shape | Concurrency | Throughput (req/s) | p50 | p95 | p99 | Max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| list | 1 | 31.67 | 30 ms | 38 ms | 58 ms | 58 ms |
| list | 5 | 147.23 | 31 ms | 41 ms | 44 ms | 44 ms |
| list | 10 | 233.40 | 38 ms | 59 ms | 61 ms | 61 ms |

GitLab.com, project `86160682`, 20 requests per level:

| Shape | Concurrency | Throughput (req/s) | p50 | p95 | p99 | Max | 429 | Errors |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| list | 5 | 9.44 | 282 ms | 1091 ms | 1129 ms | 1129 ms | 0 | 0 |
| list | 10 | 2.00 | 311 ms | 807 ms | 10011 ms | 10011 ms | 0 | 1 (timeout) |
| filtered | 5 | 11.45 | 316 ms | 591 ms | 887 ms | 887 ms | 0 | 0 |
| page1 | 5 | 11.55 | 282 ms | 823 ms | 915 ms | 915 ms | 0 | 0 |

Raw reports: [`assets/alexis/perf/`](assets/alexis/perf/). Each file records
the target, project, shape, levels and the exact samples summary.

At concurrency 10 one GitLab request got no answer and ended at the 10 s
client timeout. The other 19 answered with HTTP 200. The probe records that as
one error and keeps the run.

A later repeat of the same run saw more stalls: 1 of 20 requests at 5 users
and 5 of 20 at 10 users reached the 10 s timeout, all GET answers being HTTP
200. To find the cause I sent the same 20 requests with curl from the same
machine; they finished in 0.3 s to 1.2 s. A plain Node probe with the same
client and 20 concurrent requests also showed 2 timeouts. The cause is the
network path to gitlab.com under concurrency, not the framework: `got` waits
for a socket that never answers. Treat the timeout count as an environment
observation, not as a server error.

### Rate-limit control run

The mock server answers 429 on every seventh request. The probe received 3
answers of 429 and then stopped the remaining levels, as designed:

| Run | Requests | 429 | p50 | Behaviour |
| --- | ---: | ---: | ---: | --- |
| `--rate-limit 7` | 21 | 3 | 13 ms | `Retry-After: 1`, run stopped early |

### Why an API answers 429 Too Many Requests

HTTP 429 means the client sent more requests than the server allows in a time
window. The request is valid; the server rejects it to protect itself and the
other users. It is a *quota* answer, not a logic error.

Common causes:

1. **Per-user or per-token quota.** The provider counts requests in a window.
   GitLab.com Free allows 100 authenticated requests per minute (burst) and
   5,000 per hour; anonymous traffic from one IP is limited to 60 requests per
   hour ([GitLab.com rate limits](https://docs.gitlab.com/user/gitlab_com/rate_limits/)).
2. **Per-IP quota and shared egress.** CI runners and office NAT send many
   users through one IP. The IP budget is used up by somebody else.
3. **Application-level limits.** Some limits are not in the headers, for
   example issue creation or project export. GitLab documents this: a request
   can pass the header check and still get 429 from an application limit.
4. **Abuse and secondary limits.** A burst, repeated failed logins or a
   scraping pattern triggers a separate limiter. GitHub answers 403 or 429 for
   its secondary limit.
5. **Infrastructure in front of the app.** A CDN or WAF (Cloudflare) or a
   reverse proxy (`limit_req` in NGINX) can throttle before the application
   sees the request.
6. **Clients that ignore `Retry-After`.** Retrying immediately keeps the
   window full and extends the block.

GitLab sends `RateLimit-Limit`, `RateLimit-Observed`, `RateLimit-Remaining`
and `RateLimit-Reset` on every response. A throttled response adds
`RateLimit-ResetTime` and `Retry-After` (seconds). GitLab's body is plain text
(`Retry later`) by default, not JSON ([GitLab rate limit docs](https://docs.gitlab.com/administration/settings/user_and_ip_rate_limits/)).

**Correct client behaviour:** read `Retry-After`, wait that long plus jitter,
lower the concurrency, and retry a limited number of times. Do not retry in a
tight loop. In the framework, `tests/support/gitlab-rate-limit.ts` marks a case
as skipped with a reason when GitLab answers 429, and the probe stops the run
instead of sending more load.

## Activity 2 — Comparison with other runs and other teams

### Local application vs cloud application

Same endpoint, same shape (`list`), same client, same machine:

| Measure (5 concurrent users) | Local mock, 25 ms work | GitLab.com | Difference |
| --- | ---: | ---: | ---: |
| p50 | 31 ms | 282 ms | 9.1× |
| p95 | 41 ms | 1091 ms | 26.6× |
| p99 | 44 ms | 1129 ms | 25.7× |
| Throughput | 147.23 req/s | 9.44 req/s | 15.6× |

The local server only does the work; the cloud also adds TLS, routing,
authentication lookup, database access and the response transfer over the
public network. The p95 gap is much larger than the p50 gap, so the variance
of the public path (queueing, rate-limit checks, other tenants) costs more
than the average trip.

### Slowest request and payload size

The slowest samples are the full `list` shape. Compared with the smaller
shapes at 5 users: `list` p50 282 ms, `filtered` (empty list) 316 ms, `page1`
one item 282 ms. The p50 is the same within noise, so **payload size is not
the main driver**. The server-side work and the network round trip dominate.
The p95 moves a lot more (591–1091 ms), which points to queueing and shared
infrastructure, not to response size.

The concurrency 10 run shows the other effect: one 10 s timeout, throughput
falls to 2 req/s, and p99 jumps to 10 s. A few slow requests limit the whole
batch. A load test with percentiles shows this; an average hides it.

### Cross-team comparison

This is the part that needs the other groups. The table below is ready to
fill in the retrospective meeting. Keep the method equal, or the numbers
cannot be compared: same endpoint, similar project size, same tool, same load
profile and duration, same network region.

| Team | API | Endpoint | Load (VUs) | Duration | p50 | p95 | Errors | Notes |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Group 4 (us) | GitLab labels | `GET /projects/:id/labels` | 5 | 20 requests | 282 ms | 1091 ms | 0 | cloud, from this laptop |
| Group 4 (us) | Local mock | `GET /labels` | 5 | 40 requests | 31 ms | 41 ms | 0 | 25 ms simulated work |
| Group ? | | | | | | | | to fill |
| Group ? | | | | | | | | to fill |

Questions to ask each team: which API and endpoint, how many records, which
tool and runner (laptop or cloud), what latency and error rate they saw, and
whether the API throttles. Similarities come from the same public cloud path
and the same per-user quota model. Differences come from payload size,
authentication cost, database work per request and the distance to the
server.

### Rate-limit risk at higher load

GitLab.com Free allows 100 authenticated requests per minute. At 50 virtual
users with no think time, the probe would pass that limit in seconds and
start to see 429. For a real load test, use a paid or self-managed target, a
short duration, or a `fixed` profile with fewer users. A 429 in the report is
a finding about the quota, not a defect of the endpoint.

## Activity 3 — Performance testing with the current tool

### What the tools offer

| Tool | Performance features | Fit for this framework |
| --- | --- | --- |
| Postman | Performance tab in Collection Runner: virtual users, duration, `fixed`/`ramp-up`/`spike`/`peak` profiles, data files (paid plans), CLI `postman performance run` with `--peak-vu`, `--duration`, `--pass-if "less_than(p95, 500)"`, local or Postman Cloud runners, results in Postman | Best for the demo: reuses the existing collection and assertions. Needs a Postman account; results live in Postman, not in the repo |
| Vitest | Assertions and tags, parallel workers, reporters, coverage | Excellent for correctness, **not** a load generator. Workers are files, not users; no ramp, no percentile report, no duration control |
| k6 / Artillery / JMeter | Real load profiles, percentiles, thresholds, CI gates | Would add a new tool and a second script language. Not needed for this course |

Sources: [Postman performance testing](https://learning.postman.com/docs/tests-and-scripts/performance-testing/testing-api-performance/),
[Postman CLI performance commands](https://learning.postman.com/docs/postman-cli/postman-cli-performance/).

### Proposal implemented in the framework

Keep Vitest for functional checks and add a small, read-only load probe that
uses the same modules as the tests: `RequestManager`, `createGitLabClient`,
`labelEndpoints` and `runWithConcurrency`. This reuses the real transport,
the token handling and the Pino log instead of a second client.

What the probe does:

- sends the Labels read at several concurrency levels (`--concurrency 1,5,10`);
- measures each request and reports p50, p90, p95, p99, min, max and
  throughput, because an average hides the slow tail;
- counts HTTP 429 and transport failures separately, and stops on 429 by
  default so it does not dig a deeper quota hole;
- reads `Retry-After` and `RateLimit-Remaining` and puts them in the report;
- writes a Markdown and JSON report under `reports/perf/` for review.

Commands:

```sh
bun run test:labels:perf -- --target mock --concurrency 1,5,10 --latency 25
bun run test:labels:perf -- --target gitlab --concurrency 5 --requests 20
bun run test:labels:perf -- --target mock --rate-limit 7   # proves the 429 path
```

Proposed CI gate, once a stable target exists:

| Check | Threshold | Action |
| --- | --- | --- |
| p95 at the chosen load | < 1000 ms | fail the job |
| Error rate (no response or 5xx) | < 1% | fail the job |
| HTTP 429 count | 0 | fail and lower the load |

Limitations, stated for the demo: the probe is read-only, has no ramp
profile, uses a small sample, and its request logging adds a little overhead.
It measures the framework plus the API on one machine, not a distributed
load. Postman remains the tool for the presentation run because it produces
the virtual-user charts.
