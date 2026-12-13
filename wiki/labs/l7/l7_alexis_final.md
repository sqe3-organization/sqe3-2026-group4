# Lab 7 — Alexis Frene: final presentation pack (my part)

[Labels load testing](l7_alexis.md) · [Retrospective](l7_alexis_retro.md)

This page is my input for the final presentation: the slide order for my
section, the images and metrics to show, and the defect register collected in
the course. The English wording is ready to speak; the numbers come from runs
recorded in the repo.

## Presentation slides (my section, English)

| # | Slide | Content | Evidence |
| ---: | --- | --- | --- |
| 1 | Labels framework scope | Endpoints, cases, dual mode (live or in-memory double), schemas | `wiki/labs/l6/l6_alexis.md` |
| 2 | Architecture position | Labels routes and Zod schemas in `src/domains/labels`, shared `RequestManager`, Pino log | `src/domains/labels/` |
| 3 | Test data and cleanup | UUID-prefixed labels, tracked ids, cleanup in `afterEach` | `tests/support/labels-contract-context.ts` |
| 4 | Load test demo | Postman collection, three read shapes, run with 10 and 25 virtual users | `assets/alexis/postman/` |
| 5 | Load results | Local vs cloud p50/p95 table and chart | `assets/alexis/perf/`, chart below |
| 6 | HTTP 429 | Why it happens, GitLab headers, what the framework does | `l7_alexis.md` Activity 1 |
| 7 | Performance in the framework | Probe command, thresholds, limitations | `scripts/labels-load.ts` |
| 8 | Defects and improvements | Register below, fixes applied | this page |
| 9 | Retrospective | Cross-team feedback and next steps | `l7_alexis_retro.md` |

## Images and metrics to show

- [Console evidence PDF](Lab7-alexis-console-evidence.pdf) — seven pages:
  summary, typecheck, lint, unit tests, Labels integration suite and the local
  load probe, each with a console capture.
- [Latency comparison chart](assets/alexis/perf/latency-comparison.svg) (local
  mock vs GitLab.com, p50 and p95 at 5 users).
- `assets/alexis/perf/` — six raw reports: local without delay, local with
  25 ms work, local 429 run, cloud `list`, cloud `filtered`, cloud `page1`.
- Terminals to open live: `bun run test:labels:perf -- --target mock --latency 25`
  and the Postman Performance tab.
- Code coverage of the unit suite from the last run: 93.5% statements, 87.78%
  branches, 96.21% functions, 94.48% lines (133 tests). Labels domain files
  are at 100% statements and lines.

## Metrics summary

| Metric | Value | Source |
| --- | ---: | --- |
| Labels integration cases | 23 | `bun run test:labels` |
| Labels live run (writable project) | 23/23 passed | `wiki/labs/l6/l6_alexis.md` |
| Unit tests, whole framework | 137 passed | `bun run test:unit` |
| Local mock p50 / p95, 5 users, 25 ms work | 31 / 41 ms | `assets/alexis/perf/local-25ms.md` |
| GitLab.com p50 / p95, 5 users, `list` | 282 / 1091 ms | `assets/alexis/perf/cloud-list.md` |
| GitLab.com throughput, 5 users | 9.44 req/s | same |
| Requests that reached HTTP 429 in probe runs | 0 against GitLab; 3 in the forced local run | `assets/alexis/perf/` |
| Parallel Labels run (in-memory) | 23/23, 3.08 s vs 2.00 s serial | `wiki/labs/l6/l6_alexis.md` |

## Defect register

Defects and limitations found during the course. Each one has an owner and a
state. The Labels rows are mine; the others are recorded here for the team
presentation and were not changed by me.

| ID | Area | Finding | Severity | State | Evidence |
| --- | --- | --- | --- | --- | --- |
| DEF-01 | Labels | Label creation on the first project (`86160682`) returned HTTP 403: the token had no write role there. A dedicated writable project (`82742355`) fixed it. | High | Fixed | `wiki/labs/l6/l6_alexis.md` |
| DEF-02 | Labels / perf | At 10 concurrent users, one GitLab request returned no answer and hit the 10 s client timeout; p99 went from 1129 ms to 10011 ms. | Medium | Open, observation | `assets/alexis/perf/cloud-list.md` |
| DEF-03 | Labels / perf | With 429 answers the probe stopped early; the framework tests skip the affected case. There is no retry-with-backoff in the shared client (retry limit defaults to 0). | Medium | Open | `l7_alexis.md` |
| DEF-04 | Labels | Parallel run of the small in-memory suite is slower than serial (3.08 s vs 2.00 s): worker startup costs more than the work. | Low | Documented | `wiki/labs/l6/l6_alexis.md` |
| DEF-05 | Issues | GitLab returns 401 on list/create and 403 on delete, but its OpenAPI document does not declare those codes. The API coverage report lists them as undocumented. | Medium | Open | `wiki/labs/l6/l6_yeraldin.md` |
| DEF-06 | Repositories | Write CRUD returned HTTP 403 in 19 cases: the token account is not a member of the write project. A successful write run is still missing. | High | Open | `wiki/labs/l6/l6_maddock.md` |
| DEF-07 | Wiki | `per_page=1` did not limit the list response in one run; the smoke case now checks the shape only. | Low | Worked around | `wiki/labs/l6/l6_matthew.md` |

## Improvements implemented in this lab

| Improvement | Where | Check |
| --- | --- | --- |
| Load probe for Labels with percentiles, throughput and 429 counting | `scripts/labels-load.ts` | Ran in mock and GitLab mode |
| Local Labels mock server with optional delay and forced 429 | `tests/support/labels-load.ts` | Used by the probe and a unit test |
| Unit tests for statistics and the 429 path | `tests/unit/labels-load.test.ts` | Part of the unit suite |
| Postman load collection with time assertions | `wiki/labs/l7/assets/alexis/postman/` | JSON validated; run pending in Postman |
| New command | `package.json` → `test:labels:perf` | Typecheck and lint pass |

## Known gaps to state openly

- The Postman performance runs were not executed here: they need a signed-in
  Postman account. The collection, environment and CLI commands are ready.
- The cross-team comparison table is empty until the retrospective meeting.
- The probe is read-only and uses small samples; it is not a distributed load
  test.
