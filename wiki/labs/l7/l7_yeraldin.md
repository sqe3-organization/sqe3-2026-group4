# Lab 7 — Yeraldin Vasquez: Issues API performance

[Group lab](l7.md) · [Lab 6](../l6/l6_yeraldin.md)

Branch: `feat/l7-yeraldin-issues-api`. This page covers my feature, GitLab
**Project issues**, in the project `Y3r/sqe3-issues-testing` on GitLab.com.
All numbers below come from runs made on 13 December 2026 from my machine
(Bogotá, home connection) and are saved as JSON in
[`assets/yeraldin/`](assets/yeraldin/).

Files added or changed in this lab:

| File | Purpose |
| --- | --- |
| `src/core/load.ts` | Fixed-rate scheduler, percentiles and the summary per request type |
| `tests/performance/issues/issues-load.spec.ts` | Load profiles for Issues (baseline, step, peak) using the Request Manager |
| `scripts/performance/run-issues-performance.ts` | `bun run test:performance:issues [profile]`, prints the summary tables |
| `scripts/performance/issues-local-gitea.ts` | `bun run test:performance:issues:local [profile]`, the same profiles against a local Gitea |
| `tests/support/issues/load-profiles.ts` | Profiles and request types shared by the GitLab and the Gitea runs |
| `scripts/performance/issues-fixture.ts` | `bun run perf:issues:fixture seed\|clean`, data for the Postman runs |
| `tests/unit/load.test.ts` | Unit tests for the load helpers |
| `wiki/labs/l7/postman/yeraldin/` | Postman collection and an environment template without credentials |
| `.vscode/launch.json`, `bun run test:debug` | Debug configurations for Vitest |
| `tests/performance/issues/issues-teardown.spec.ts` | Moved from `tests/perf/`, so all performance tests are in one folder |

## Activity 1 — Load tests and HTTP 429

### Postman

The collection [`issues-load.postman_collection.json`](postman/yeraldin/issues-load.postman_collection.json)
has four read-only requests on `GET /projects/:id/issues`: lists with
`per_page` 1, 20 and 100, and one issue by `iid`. Each request checks status
200, that the answer is not 429, the number of issues returned and a response
time under 3 s. Postman cannot leave data behind because it only reads; the
100 issues it lists are created before the run with
`bun run perf:issues:fixture seed` and removed after it with
`bun run perf:issues:fixture clean`.

I ran the collection three times with Postman's performance runner (app,
Postman 12.37.2) on 13 December, against the 100-issue fixture:

| Profile | Virtual users | Requests | Req/s | Avg | p90 | p95 | p99 | HTTP errors | Failed checks |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Fixed, 2 min | 3 | 860 | 7.14 | 397 ms | 602 ms | 716 ms | 1,654 ms | 0% | 0.69% |
| Ramp up, 2 min | 1 to 6 | 1,297 | 10.73 | 363 ms | 592 ms | 663 ms | 883 ms | 0% | 0% |
| Spike, 2 min | 1, 10, 1 | 584 | 4.85 | 351 ms | 573 ms | 626 ms | 747 ms | 0% | 0.68% |

Average time per request:

| Request | Fixed | Ramp up | Spike |
| --- | ---: | ---: | ---: |
| List 1 issue | 311 ms | 291 ms | 280 ms |
| List 20 issues | 413 ms | 356 ms | 342 ms |
| List 100 issues | 593 ms | 564 ms | 550 ms |
| Get one issue | 272 ms | 242 ms | 235 ms |

![Postman fixed load, 3 virtual users](assets/yeraldin/postman-fixed-3vu.png)

![Postman ramp up to 6 virtual users](assets/yeraldin/postman-ramp-6vu.png)

![Postman spike to 10 virtual users](assets/yeraldin/postman-spike-10vu.png)

What happened in each run:

- **No 429 in any run.** The highest rate was about 26 requests per second
  for a few seconds at the top of the spike. Even if that had lasted a whole
  minute it would be about 1,560 requests, under the 2,000 limit.
- **The times agree with the framework runs.** Postman measured List 100 at
  550 to 593 ms and List 1 at 280 to 311 ms on average; the Vitest profiles
  gave medians of 530 to 584 ms and 267 to 316 ms.
- **Fixed run: six answers over 3 s.** For a few seconds in the middle of
  the run every request type slowed down at the same time (the average went
  up to about 950 ms) and six answers took 3.6 to 4.4 s, which failed the "responds in
  less than 3 s" check. All of them were HTTP 200 with the right data. My
  machine's memory reached 95.9% during this run and Postman warned that the
  machine was limiting the test; at the end it marked the run as
  "terminating". I cannot tell whether the slowdown came from GitLab or from
  my machine, so I do not count it as a GitLab result.
- **Spike run: four 404s in Get one issue.** Four requests were sent with the
  collection's default `issue_iid` (`1`) instead of an iid taken from the
  list, and GitLab answered 404 because that issue does not exist. All four
  were at the top of the spike, while new virtual users were joining
  ([failed checks](assets/yeraldin/postman-spike-failed-tests.png)). The
  defect was in my collection, not in GitLab. I removed the default value and
  the request is now skipped when no iid has been read yet. The fix was made
  after the runs and has not been run under load yet.
- **Postman measures a closed model.** Each virtual user waits for an answer
  before sending the next request, so 3 users gave 7 requests per second only
  because GitLab answered in about 0.4 s. The framework profiles fix the rate
  instead.

![Postman performance runs](assets/yeraldin/postman-runs.png)

### Why an API answers 429

429 Too Many Requests means the request was valid but the client went over a
quota in a time window. The server refuses it to protect itself and the other
users, and it usually says when to try again (`Retry-After`).

What I checked for GitLab.com:

- Every API answer carries the limit that applies. A real `GET` on my project
  returned `RateLimit-Name: throttle_authenticated_api`,
  `RateLimit-Limit: 2000`, `RateLimit-Observed`, `RateLimit-Remaining: 1999`
  and `RateLimit-Reset`. Only a throttled answer adds `Retry-After` and
  `RateLimit-ResetTime`
  ([user and IP rate limits](https://docs.gitlab.com/administration/settings/user_and_ip_rate_limits/)).
- The [GitLab.com limits](https://docs.gitlab.com/user/gitlab_com/rate_limits/)
  are 2,000 authenticated API requests per minute per user, 500 per minute
  for anonymous requests from one IP and 2,000 per minute for all traffic
  from one IP. Some endpoints have their own, lower limit: creating issues
  is 200 per minute and creating notes 60 per minute.
- Those endpoint limits are applied by the application and do not appear in
  the headers. A run can see `RateLimit-Remaining: 1900` and still get 429
  from the issue-creation limit.

In my runs the peak profile sent 4 requests per second (240 per minute),
about 12% of the 2,000 limit, and no answer was 429. The fixture is where I
came closest to a limit: 100 issues at concurrency 3 took 17.2 to 18.8 s,
which is a pace of 320 to 350 creations per minute. It stays under the 200 per minute
issue limit only because it stops at 100. A fixture of 300 issues at the same
pace would get 429. That is why the seed is capped at 100 and why the spec
stops a profile at the first 429 and records `Retry-After`,
`RateLimit-Name`, `RateLimit-Limit` and `RateLimit-ResetTime` instead of
retrying.

Other places where a 429 shows up:

| Application | When it answers 429 |
| --- | --- |
| GitLab.com | User, IP or endpoint quota exceeded (above). Cloudflare in front of it can also throttle before the request reaches GitLab |
| GitLab self-managed | Same limits, but they are off by default and the admin sets them. The default body is the plain text `Retry later` |
| GitHub REST API | 5,000 requests per hour for a token, 60 per hour without one, plus secondary limits for bursts and concurrency (403 or 429) |
| Any API behind NGINX `limit_req` or a WAF | The proxy rejects the request before the application sees it |

The usual mistake on the client side is to retry at once. That keeps the
window full and makes the block longer; a client should wait at least the
`Retry-After` time.

## Activity 2 — Comparing results

### Issues: response time against data returned

Three profiles in one run
([JSON](assets/yeraldin/issues-load-2026-12-13T15-24-04-703Z.json)). Every
request type got the same share of the requests.

![Issues load run, three profiles](assets/yeraldin/issues-load-all-profiles.png)

| Profile | Request | Issues | KB | Median | p95 | Server time (X-Runtime) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 req/s | List 1 | 1 | 2.1 | 316 ms | 561 ms | 202 ms |
| 1 req/s | List 20 | 20 | 42.6 | 337 ms | 399 ms | 201 ms |
| 1 req/s | List 100 | 99 | 210.8 | 584 ms | 743 ms | 461 ms |
| 1 req/s | One issue | 1 | 2.2 | 269 ms | 327 ms | 130 ms |
| 2 req/s | List 1 | 1 | 2.1 | 272 ms | 378 ms | 154 ms |
| 2 req/s | List 20 | 20 | 42.6 | 331 ms | 470 ms | 213 ms |
| 2 req/s | List 100 | 99 | 210.8 | 530 ms | 652 ms | 385 ms |
| 2 req/s | One issue | 1 | 2.2 | 225 ms | 376 ms | 123 ms |
| 4 req/s | List 1 | 1 | 2.1 | 267 ms | 304 ms | 158 ms |
| 4 req/s | List 20 | 20 | 42.6 | 326 ms | 593 ms | 263 ms |
| 4 req/s | List 100 | 99 | 210.8 | 574 ms | 745 ms | 477 ms |
| 4 req/s | One issue | 1 | 2.2 | 224 ms | 445 ms | 124 ms |

300 requests, all HTTP 200, no iteration dropped and no 429. Two more
baseline runs gave the same picture
([first](assets/yeraldin/issues-load-2026-12-13T15-20-11-669Z.json),
[rerun](assets/yeraldin/issues-load-2026-12-13T15-26-40-542Z.json)).

What the numbers say:

- **The slowest request for the data it returns is the small list.** List 1
  returns 2.1 KB and takes about 270 to 316 ms: 130 to 150 ms per KB. List
  100 returns 100 times more data and takes only about twice as long (530 to
  584 ms, 2.5 to 2.8 ms per KB). Most of the time is a fixed cost that every
  request pays.
- **That fixed cost is the network and the server's work on the query, not
  the bytes.** The average time to first byte minus the average `X-Runtime`
  was between 106 and 133 ms for every request type and profile, so the trip
  to GitLab and back costs about the same for 2 KB and for 210 KB.
- **Where the size does matter is on the server.** List 100 spends 385 to
  477 ms inside GitLab against 154 to 202 ms for List 1, because GitLab has
  to load and serialize 100 issues with their labels, author and links.
- **A list costs more than a single read of the same size.** List 1 and One
  issue return the same 2.2 KB, but the list spends 30 to 70 ms more on the
  server: it filters by label and computes the `X-Total` and page headers.
- **Load did not change the medians.** From 1 to 4 requests per second the
  medians stayed within the run-to-run variation. Only the p95 moved, and
  one List 20 answer took 1,843 ms at 4 req/s. With 15 to 30 samples per
  cell, one slow answer is enough to move a p95.

One thing I did not expect: in this run every List 100 answer had 99 issues,
although 100 were created (100 POST 201 in the log). In the two baseline runs
before and after it, the same list returned 100. The issue was in the project,
because teardown deleted 100 issues by `iid`, but the list filtered by label
did not include it for the three minutes of the run. I could not reproduce
it, so I keep it as an observation and not as a defect. The spec now checks
the number of items per response and logs which `iid` is missing, so the next
time it happens there will be something to look up.

### Comparison with my team

| Feature (member) | Tool | Smallest response | Median | Largest response | Median |
| --- | --- | --- | ---: | --- | ---: |
| Issues (me) | Vitest + Request Manager | List 1, 2.1 KB | 267–316 ms | List 100, 210.8 KB | 530–584 ms |
| Wiki (Matthew) | k6 | Summaries, 752 B | 407–461 ms | With content, 2,465 B | 414–424 ms |
| Labels (Alexis) | Framework probe | `per_page=1` | 282 ms | All labels | 282 ms |

The three features agree on the main point: on GitLab.com a small answer is
not a fast answer. Matthew's Wiki summaries were smaller than the pages with
content and still had the higher p95, and my List 1 has the worst time per KB
of all my requests. Nobody's small requests went below about 220 ms: 224 to 316 ms for my List 1
and single issue, 282 ms for the Labels list and 407 to 461 ms for the Wiki
summaries. That floor is the network plus the time GitLab needs to start
answering.

The differences come from the method. Matthew's k6 runs and mine use a fixed
arrival rate, so a slow answer does not lower the load. Alexis's probe uses
fixed concurrency, so when GitLab slows down the probe sends less. That is
why the Labels runs at concurrency 10 hit client timeouts while ours never had an
error: we did not keep 10 requests open at once. The Wiki pages and the
Labels list are also small (a few KB), so only the Issues runs show what
happens when the size of the answer really grows.

### Local application against the cloud

A local GitLab needs more memory than my machine has free, so for the local
side I used [Gitea](https://docs.gitea.com/) 1.27.3 in a container
(`docker.io/gitea/gitea:1`, SQLite, limited to 512 MB; it used 141 MB). Gitea
is an open-source Git service with its own Issues API, and its requests map
one to one to mine: a list with a page size and one issue by number.
`bun run test:performance:issues:local` runs the same profiles, the same four
request types and the same 100-issue fixture through the same Request Manager
([JSON](assets/yeraldin/issues-load-local-gitea-2026-12-13T16-23-06-846Z.json)).

![Local Gitea load run, three profiles](assets/yeraldin/issues-load-local-gitea.png)

Medians for the three profiles (1, 2 and 4 req/s):

| Request | Local Gitea | GitLab.com | Cloud / local |
| --- | ---: | ---: | ---: |
| List 1 | 17–25 ms | 267–316 ms | about 13x |
| One issue | 17–26 ms | 224–269 ms | about 11x |
| List 20 | 39–45 ms | 326–337 ms | about 8x |
| List 100 | 126–136 ms | 530–584 ms | about 4x |
| Fixture, 100 creations | 2.1 s | 17.2–18.8 s | about 8x |

All 300 local requests answered 200 with nothing dropped, and the p95 never
went over 164 ms.

What the comparison shows:

- **The cloud adds a fixed cost to every request.** The gap is largest for
  the smallest requests (13x) and smallest for List 100 (4x). That fits the
  106 to 133 ms between the first byte and `X-Runtime` measured on
  GitLab.com: a local request has no internet, TLS or Cloudflare on the way.
- **Locally, the size of the answer is what you see.** List 100 is 5 to 7
  times slower than List 1 on Gitea, but only about 2 times on GitLab.com.
  In the cloud the fixed cost hides the effect of the size; locally nothing
  hides it.
- **No 429 locally.** Gitea has no rate limit unless it is configured, and the
  instance had one user and no other traffic. GitLab.com shares its servers
  and its limits with every other user.

This is not a comparison of GitLab's code against Gitea's: they are different
applications (Go and SQLite against Rails, PostgreSQL and many servers) and
Gitea's answers are about 15% smaller (177 KB against 211 KB for 100 issues).
What it shows is how much of the time a client sees comes from the network
and the shared service and not from the work on the issues. Alexis's local
Labels mock answered in 1 to 10 ms at the median, the same order as Gitea.

### Other teams

Groups 2 and 3 published load results for other cloud APIs. Group 1 has a
Locust design against the GitHub API, but its document says the run against
the real API is still a next step, so it has no numbers to compare yet.

| Team | API (cloud) | Tool and load | Avg or median | p95 | Errors |
| --- | --- | --- | ---: | ---: | --- |
| Group 4, Issues (me) | GitLab.com REST, reads | Vitest fixed rate, 1 to 4 req/s | 224–584 ms (median) | 304–745 ms | 0%, no 429 |
| Group 2, Pages | Notion REST, reads and writes | Postman, 3 to 5 VU, 0.33–0.37 req/s | 384–498 ms (avg) | 479–1,016 ms | 0–6.4%, all 429 |
| Group 2, Data Sources | Notion REST, reads and writes | Postman, 3 to 5 VU, 3.6–7.5 req/s | 353–405 ms (avg) | ~600–731 ms | 20–61%, mostly 429 |
| Group 3, Items | monday.com GraphQL, read and write flow | Postman CLI, 1 to 20 VU, 1.8–53 req/s | 150–488 ms (avg) | 565–776 ms | 0–85.7%, all 429 |

Sources: [group 2, Lab 07](https://github.com/sqe3-organization/sqe3-2026-group2/pull/37)
and [group 3, items results](https://github.com/sqe3-organization/sqe3-2026-group3/pull/10)
(that pull request was still open on 13 December).

**Similarities.**

- Without throttling, the three cloud APIs answer in the same band, about
  300 to 500 ms per request.
- None of them got slower as users were added. Group 2 saw a stable average
  from 3 to 5 VU, group 3 kept 450 to 500 ms per request at every load, and
  my medians did not move from 1 to 4 req/s. In every case the rate limit
  stops the load before the server slows down.
- The highest response time against the data returned is the same kind of
  request everywhere: a small answer that needs work on the server. My List 1
  (2.1 KB) costs 130 to 150 ms per KB. Group 3's delete returns 122 bytes and
  takes 677 ms. Group 2's slowest single answers were a `PATCH` of a page
  (1,070 ms) and `POST /v1/databases` (up to 3.7 s). The size of the body
  explains very little of the time.

**Differences.**

- **What the limit counts.** GitLab counts requests per minute (2,000 per
  user), and my heaviest profile used 12% of it. Notion allows about 3
  requests per second on average, so group 2 got 429 as soon as their real
  traffic went over it. monday.com counts complexity points per minute, so a
  heavier query spends the budget faster than a light one.
- **Hidden traffic.** Group 2's collection creates its own data with
  `pm.sendRequest` in pre-request scripts. Those calls are not in the Postman
  report but they spend the same Notion budget, which is why 429 appeared
  while the report showed only 0.36 req/s. My fixture is created before the
  measured run and is not part of the load.
- **Averages with 429 are not comparable.** Group 3 noticed that a throttled
  answer from monday.com comes back in about 95 ms because nothing is done,
  so their average went down from 488 to 150 ms when most requests were
  rejected. That is why my profiles stop at the first 429 and report errors
  separately: a fast rejection must not look like a fast API.
- **Load model.** Postman's virtual users send the next request only after
  the previous one answers, so the rate depends on the API's speed. My runs
  and Matthew's k6 runs fix the arrival rate instead.
- **Reads and writes.** My runs only read. Groups 2 and 3 mixed writes, which
  are slower (group 3's create is 625 ms and delete 677 ms against 173 ms for
  a read).

## Activity 3 — Performance tests in the framework

Vitest has no load-testing feature. Its `bench` mode measures functions in
a loop, which is not the same as sending a steady flow of HTTP requests. Our
framework already had what a load test needs: the Request Manager measures
every request, Got gives the timing of each phase (`response.timings`), and
Pino writes each request to the run log. So I built the load test on top of
them instead of adding another tool.

How it works:

- `runAtFixedRate` starts request *i* at `start + i / rate`, whether the
  previous ones have finished or not. This is the same model as k6's
  `constant-arrival-rate`. A loop that waits for each answer before sending
  the next one would send less when GitLab slows down and would hide the
  slowdown.
- `maxInFlight` caps the requests waiting at the same time. When it is
  reached, the iteration is counted as dropped instead of piling up. A
  dropped iteration means the client could not keep the rate, and the spec
  fails on it.
- Before the profiles, `beforeAll` creates 100 issues with a run label. Each
  profile alternates four request types and records status, latency, bytes,
  number of issues, `X-Runtime` and time to first byte.
- On the first 429 the profile stops and saves the rate-limit headers.
- `afterAll` deletes every issue and the label, and writes the summary JSON
  to `reports/performance/issues/`.
- Soft assertions per request type: no 429, no dropped iteration, 0% errors,
  p95 under 3 s (the same limit Matthew used for the Wiki) and the expected
  number of issues per answer.

The profiles are skipped in `bun run test` and in CT; they run only with
`bun run test:performance:issues`:

| Profile | Rate | Duration | Requests | Max in flight |
| --- | ---: | ---: | ---: | ---: |
| baseline | 1/s | 60 s | 60 | 4 |
| step | 2/s | 60 s | 120 | 6 |
| peak | 4/s | 30 s | 120 | 10 |

`bun run test:performance:issues all` runs the three (about 3 minutes).

The helpers in `src/core/load.ts` have their own unit tests
(`tests/unit/load.test.ts`, 5 tests): percentile by nearest rank, the summary
with failures and 429s, reading `X-Runtime` and `Retry-After` (seconds and
date), dropping iterations when every slot is busy, and stopping early.

## Activity 4 — Final presentation and framework improvements

### Improvements made in this lab

| Improvement | Detail |
| --- | --- |
| Performance tests | Activity 3. Measured, with the JSON of every run saved |
| Debugging | `.vscode/launch.json` with three configurations (current test file, Issues suite, Issues load) that load `.env` and attach to Vitest's workers, and `bun run test:debug` for any editor that attaches to port 9229. Checked by starting Vitest with `--inspect-brk`: it waited on the inspector port as expected |
| Complete lists | The load spec checks that a list returns every issue it should and logs the missing `iid` |
| Lab 5 page | Commands changed to `bun`, the broken link to the old `issues.spec.ts` fixed |
| Continuous testing | The nightly CT on `main` passed on 9, 10, 11 and 12 December ([runs](https://github.com/sqe3-organization/sqe3-2026-group4/actions/workflows/ct.yml?query=event%3Aschedule)). The failures on 7 and 8 December were in the Labels tests; no Issues test failed |

![Nightly CT runs on main](assets/yeraldin/ct-scheduled-runs.png)

![Typecheck, lint and the load helper tests](assets/yeraldin/checks-typecheck-lint-load-unit.png)

### Defect report for Issues (whole course)

| ID | Lab | Found | Type | Status |
| --- | --- | --- | --- | --- |
| ISS-D01 | 3 | A Guest who edits an issue in a private project gets 404, not 403 | GitLab behaviour (hides the resource) | Tests expect 404 |
| ISS-D02 | 3 | `DELETE` needs Owner; Reporter gets 403 | GitLab rule | Separate owner token |
| ISS-D03 | 5 | The Issues tests used hard-coded responses and never called GitLab | Our test defect | Fixed in Lab 6 |
| ISS-D04 | 5 | The CSV reader kept `""` inside quoted values | Our framework defect | Fixed in Lab 6 with unit tests |
| ISS-D05 | 5 | "15 ms to under 4 ms" for batched teardown was not measured | Our report | Withdrawn in Lab 6 and measured |
| ISS-D06 | 5 | The page used `npm`/`npx` while CI uses `bun` | Our report | Fixed in this lab |
| ISS-D07 | 6 | DYN_NEG_002 expected `title is empty`; GitLab answers `title can't be blank` | Our test data | Dataset fixed |
| ISS-D08 | 6 | GitLab answers 401 on list and create and 403 on delete, which the OpenAPI document does not declare | GitLab documentation | Reported in coverage |
| ISS-D09 | 7 | A list filtered by label returned 99 of 100 issues during one run | GitLab, not reproduced | Spec now detects it |
| ISS-D10 | 7 | The Postman collection kept `issue_iid = 1` as default; under the spike four requests used it and got 404 | Our test data | Default removed, request skipped without an iid |

## Activity 5 — Retrospective and feedback

### Team retrospective

**What went well**

- One framework for four features. Issues, Labels, Repositories and Wiki
  share the Request Manager, the logger, the schemas and the CT workflow,
  and the nightly CT on `main` passed on 9, 10, 11 and 12 December.
- Reviews became the norm. From Lab 4 on, most pull requests into
  `develop` had a reviewer from the team (for example #33 reviewed by
  Matthew, #43 by Alexis and me).
- In Lab 7 we used three different tools (k6 for the Wiki, a framework probe
  and Postman for Labels, Vitest and Postman for Issues) and they agree: on
  GitLab.com even a small answer takes 220 to 460 ms, and none of us reached
  a rate limit with read traffic.

**What did not go well**

- Releases. `develop` and `main` only allow squash merges, so every
  `develop` to `main` pull request came back with conflicts. Several were
  closed (#29, #30, #32) and the team needed sync pull requests (#34, #35,
  #41) and a `merge -s ours` workaround that has to be repeated on every
  release.
- Long chains of dependent pull requests. #19, #24 and #26 depended on each
  other and stayed open from 1 to 5 December; my Lab 6 work (#27) had to be
  closed and opened again as #33 after they were merged.
- Log names. Some log entries used names that do not match the LLTC IDs,
  which makes the logs harder to trace back to a test case.
- Credentials. Each feature's token lives only in the repository secrets, so
  nobody can run the whole suite locally; the Repositories write cases still
  get 403 because the token has no write access.
- My own work: Lab 5 used mocked responses and an unmeasured claim, which I
  corrected in Lab 6, and in Lab 7 my Postman collection had a default value
  that produced four 404s under the spike.

**Actions**

| Action | Owner |
| --- | --- |
| Allow merge commits on `main` for `develop` to `main` pull requests, or keep the `-s ours` step written in the release checklist | Team (repository admin) |
| Keep pull requests independent; when one depends on another, open it against that branch and say so in the description | Everyone |
| Use the LLTC IDs as test case names in the logs | Everyone |
| Give the Repositories CT token write access to the fixture project | Maddock |
| Keep the coverage and load JSON reports as CT artifacts so runs can be compared over time | Yeraldin |

### Retrospective between teams

I compared our results with the material that groups 1, 2 and 3 published
in their repositories (see Activity 2). What I take from it and the feedback
I would give:

| Group | What I would keep | What I would change |
| --- | --- | --- |
| Group 1 (GitHub API, Locust) | A pytest gate that checks the remaining quota before sending load and skips when it is low | Run it once against the real API and save that run as the baseline; so far it has only run against a local server |
| Group 2 (Notion API, Postman) | Every error explained by its cause (429, missing file, shared ids between virtual users) | Move the setup calls out of the measured requests; they spend the Notion budget without showing in the report |
| Group 3 (monday.com, Postman CLI) | Raw run data saved and the same runs repeated with the app and the CLI | Report the time of the throttled answers apart from the real ones, as they found themselves; otherwise the average looks better when the API rejects more |

For all of us: a comparison only works if every team reports the same
things. I suggest a short table per run: API and endpoint, load model
(virtual users or fixed rate), rate reached, p50 and p95 of the successful
answers, errors split by status, and 429 with its `Retry-After`.

### Feedback for my teammates

**Matthew — Wiki.** Matthew took care of the `develop` and `main` sync
pull requests (#41, #42), wrote the group pages for Labs 6 and 7, and ran the
Wiki k6 profiles again after one iteration was dropped instead of hiding it.
Next: the sync workaround costs time on every release, so it is worth
proposing the branch rule change to the team, and the group pages would be
easier to keep up to date if each member fills in their row by an agreed
date.

**Alexis — Labels.** Alexis did the most pull requests of the team. The
import aliases refactor (#26) is used by everyone, and the Labels load probe
with a local mock and a forced 429 is a good way to test the stop logic.
Next: smaller, independent pull requests, so others are not blocked for
days, and log names that use the LLTC IDs.

**Maddock — Repositories.** The isolation design is solid: one branch per
test, unique paths and a teardown that reports what it could not delete. The
Lab 6 report was honest about the 19 write cases that get 403. Next: get
write access for the token so those cases run, and add a Repositories load
run so the team can compare all four features in Lab 7.

### Feedback I received

| From | Observation | What I will do |
| --- | --- | --- |
| Alexis ([Lab 7 retrospective](https://github.com/sqe3-organization/sqe3-2026-group4/pull/45)) | The coverage levels, the gap table and the measured teardown are concrete; the coverage stays at TCL3 | Turn the 23 parameters marked "possible now" into cases and keep the coverage JSON as a CT artifact |
| Instructor (Lab 6) | No debug configuration, CT not proven on a schedule, unmeasured claims, `npx` in the report | Done in this lab (see "Corrections from the Lab 6 feedback") |

### What I learned

- Report percentiles and errors apart. A fast 429 or a single slow answer
  changes the average more than the real behaviour of the API.
- Decide the load model first. A fixed rate shows when the API slows down; a
  closed model (Postman virtual users) sends less when it slows down and
  hides it.
- Most of what a client sees on GitLab.com is a fixed cost of the network and
  the shared service. Comparing with a local application is what made that
  visible.

## Corrections from the Lab 6 feedback

| Feedback | What I did |
| --- | --- |
| No VS Code or inspector debug configuration | `.vscode/launch.json` and `bun run test:debug` |
| Unified CT not yet proven on a schedule | Four scheduled nights in a row green on `main` (links above) |
| Performance claims not measured | Every number on this page comes from a saved run |
| Report says `npx`/`npm run`, workflows use `bun` | Lab 5 page corrected; this page only uses `bun` |

## How to run

1. `.env` with `GITLAB_ISSUES_PROJECT_ID` and `GITLAB_ISSUES_TOKEN` (owner
   of the project, `api` scope).
2. `bun run test:performance:issues baseline` (or `step`, `peak`, `all`).
3. The summary JSON is in `reports/performance/issues/` and every request is
   in `logs/run-*/execution.jsonl`.
4. Local comparison: start Gitea
   (`podman run -d --name sqe3-gitea-l7 -p 127.0.0.1:3000:3000 -e GITEA__security__INSTALL_LOCK=true -e GITEA__api__MAX_RESPONSE_ITEMS=100 docker.io/gitea/gitea:1`),
   create a user, a token and an empty repository, set `GITEA_BASE_URL`,
   `GITEA_TOKEN` and `GITEA_REPOSITORY` in `.env` and run
   `bun run test:performance:issues:local all`.
5. For Postman: `bun run perf:issues:fixture seed`, import the collection
   and the environment template, set `project_id` (URL-encoded, for example
   `group%2Fproject`) and `token`, select the environment, open the collection
   runner, choose **Performance** and the profile, then run
   `bun run perf:issues:fixture clean`.
