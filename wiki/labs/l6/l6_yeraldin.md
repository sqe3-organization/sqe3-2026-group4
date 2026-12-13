# Lab 6 - Yeraldin Vasquez: Issues API

[Lab 6 summary](l6.md)

This page covers my part of Lab 6, the GitLab Issues API. The work was done
on `feat/l6-yeraldin-issues-api` and merged into `develop` with
[PR #33](https://github.com/sqe3-organization/sqe3-2026-group4/pull/33).
All runs below were made against a private GitLab project
(`GITLAB_ISSUES_PROJECT_ID`) with an owner token (`GITLAB_ISSUES_TOKEN`),
both read from `.env`. Screenshots and raw logs are in `assets/yeraldin/`.

## Starting point

Before this lab the Issues suite (`tests/integration/issues.spec.ts`) talked
to a local HTTP double (`tests/support/issues-server.ts`). It never reached
GitLab, so the Lab 5 feedback about mock responses was still true. I ran it
once with the new traffic logging to have a baseline for Activity 1
(`assets/yeraldin/baseline-issues-execution.jsonl`), then deleted both files.

The new suite lives in `tests/integration/issues/` and is split in four files
so it can run in parallel:

| File | Tests | What it covers |
| --- | ---: | --- |
| `issues-read.spec.ts` | 18 | list, filters (state, confidential, search, iids, labels details), pagination headers, ordering, get one, 404, invalid query values |
| `issues-create.spec.ts` | 16 | the JSON and CSV datasets from Lab 5, now sent as real POST requests |
| `issues-lifecycle.spec.ts` | 9 | full lifecycle, labels and confidential edits, incidents with severity, stale `lock_version`, invalid iid, delete twice |
| `issues-auth.spec.ts` | 6 | invalid token, anonymous access to a private project, write attempts on a project the token does not own |

Each file builds an `IssueContext` (`tests/support/issues/issues.ts`) with its own
run label, for example `sqe3-l6-read-mipk3x2a`. Every issue a test creates
gets that label, so a file only filters and deletes its own data.

## Activity 1 - Coverage

### Method

Code coverage (V8) only tells which lines of our framework ran. It says
nothing about which parts of the Issues API were exercised, so I used the
API coverage criteria of Martin-López, Segura and Ruiz-Cortés (2019). There
are ten criteria (paths, operations, parameters, parameter values, request
content-type, status code classes, status codes, response body properties,
response content-type, operation flows) grouped in Test Coverage Levels
TCL0 to TCL7.

How it is calculated here:

1. The reference is GitLab's own OpenAPI 3 document. `bun run contract:issues`
   downloads it and keeps only the two Issues paths we test (5 operations)
   and the schemas they reference, in
   `tests/contracts/issues/gitlab-issues.openapi.json`.
2. `RequestManager` now logs, for every request, the endpoint template, the
   query parameters with their values, the body fields, the response
   content-type and the top-level properties of the response
   (`src/core/traffic.ts`, `src/core/logger.ts`).
3. `bun run coverage:issues` (`scripts/api-coverage/issues-api-coverage.ts`) matches each
   logged request to an operation of the contract and computes every
   criterion as covered/total (`src/core/api-coverage.ts`). Flows are checked
   per test case as an ordered sequence of operations. It also prints status
   codes that we saw but that the document does not list.

### Results

| Criterion | Baseline (local double) | Cut 1 (42 live tests) | Cut 2 (49 live tests) |
| --- | ---: | ---: | ---: |
| Paths | 2/2 | 2/2 | 2/2 |
| Operations | 5/5 | 5/5 | 5/5 |
| Parameters | 13/96 (13.5%) | 31/96 (32.3%) | 35/96 (36.5%) |
| Parameter values | 4/83 (4.8%) | 18/83 (21.7%) | 23/83 (27.7%) |
| Request content-type | 2/2 | 2/2 | 2/2 |
| Status code classes | 9/10 | 10/10 | 10/10 |
| Status codes | 7/17 (41.2%) | 13/17 (76.5%) | 17/17 (100%) |
| Response body properties | 33/179 (18.4%) | 158/179 (88.3%) | 158/179 (88.3%) |
| Response content-type | 4/4 | 4/4 | 4/4 |
| Operation flows | 0/5 | 5/5 | 5/5 |
| Requests matched | 35 | 82 | 102 |
| TCL reached | TCL3 | TCL3 | TCL3 |

The baseline numbers are for the old suite against the double, so part of
what it "covered" was never checked against GitLab. Cut 2 added E2E_005 to
E2E_008 (replace description and labels, stale `lock_version` -> 409,
incident severity, iid `abc` -> 400). With those, all 17 documented status
codes were observed. GitLab also answered three codes that its document does
not declare: 401 on list and create, and 403 on delete.

The level stays at TCL3. TCL4 needs every parameter, and many of them cannot
be reached with this setup.

### Gap analysis (61 parameters still missing)

| Group | Count | Parameters | Reason |
| --- | ---: | --- | --- |
| Paid tiers | 14 | `weight`, `epic_id`, `epic_iid`, `health_status`, `iteration_id`, `iteration_title` and their `not[...]` filters | Premium/Ultimate only. They also explain 20 of the 21 missing response properties (5 fields x 4 operations); the other one is `subscribed` in the list |
| Need more project data | 22 | `assignee_*`, `author_*`, `milestone*`, `scope`, `my_reaction_emoji` and their `not[...]` filters | Need a second member, milestones and award emojis in the test project |
| Need a merge request | 2 | `merge_request_to_resolve_discussions_of`, `discussion_to_resolve` | Need an MR with open discussions |
| Possible now, not done | 23 | date filters (`created_after/before`, `updated_after/before`), `due_date`, `cursor`, `not`, `not[labels]`, `not[iids]`, `closed_by_id`, `add_labels`/`remove_labels`, `start_date`, `discussion_locked`, `created_at`/`updated_at`/`iid` on write, `severity` on PUT | Next cut. The timestamp ones change history, so they need their own project |

Missing parameter values follow the same pattern: 9 `order_by` values, the
`due_date` keywords, `scope`, `milestone_id` keywords, paid `issue_type`
values (`test_case`, `requirement`) and `severity`/`discussion_locked` on
PUT.

### Code coverage

`bun run test:coverage` on the unit tests:

| | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| Before | 75.84% | 69.52% | 58.06% | 75.91% |
| After | 88.58% | 83.27% | 79.50% | 89.15% |

New modules: `api-coverage.ts` 96.55%, `openapi-contract.ts` 97.26%,
`concurrency.ts`, `gitlab-error.ts`, `traffic.ts` and `request-manager.ts`
100%. 72 unit tests pass. Lab 4 feedback said `issues-core.test.ts` only
covered route builders and schemas; the new `issues-framework.test.ts` and
`issues-contract.test.ts` test the request logging, the error reader, the
concurrency helper, the CSV parser, the contract extraction and the coverage
calculation itself.

After the merge with the other Lab 6 branches, the full unit run on
`develop` has 115 tests: 93.23% statements, 86.62% branches, 96.03%
functions and 94.18% lines.

## Activity 2 - Response schema verification

Tools considered: Zod (already in the framework), Ajv with ajv-formats
(JSON Schema / OpenAPI), and Postman's `pm.response.to.have.jsonSchema`
(only inside Postman). I kept Zod for the types the tests use and added Ajv
8.20.0 to validate against GitLab's published contract.

- **Automatic retrieval.** `bun run contract:issues` downloads
  `doc/api/openapi/openapi_v3.yaml` from gitlab-org/gitlab, keeps the Issues
  paths and every schema reachable through `$ref`, and saves the URL, date
  and SHA-256 of the source. `bun run contract:issues:check` compares the
  saved file with the current one and lists new or removed operations,
  parameters, status codes and schema properties (exit code 1 on drift). It
  runs as a step in the nightly CT workflow.
- **Verification.** `ContractValidator` (`src/core/openapi-contract.ts`)
  compiles the schemas with Ajv. `expectValidIssue` and `expectValidIssueList`
  run both Ajv and Zod on every successful response; error responses go
  through `IssueErrorSchema` and `readGitLabError`.
- **What did not work as is.** GitLab's document has no `required` lists and
  does not mark nullable fields, so the first live run failed on fields like
  `closed_at` and `_links.closed_as_duplicate_of` being `null`. The relaxation
  step now accepts `null` for every property, also inside inline objects,
  except the 11 core fields (`id`, `iid`, `project_id`, `title`, `state`,
  `created_at`, `updated_at`, `labels`, `author`, `confidential`, `web_url`),
  which must be present and keep their type.
- A unit test checks that every field of our Zod `IssueSchema` exists in the
  vendor schema `APIEntitiesIssue`, so the two cannot drift silently.

## Activity 3 - Fail-fast and soft assertions

**Fail-fast** uses Vitest's `--bail=1` (`bun run test:issues:bail`). Two runs:

- With GitLab unreachable (`GITLAB_BASE_URL=http://127.0.0.1:9/api/v4`) the
  four files fail in `beforeAll` with `ECONNREFUSED` and the 49 tests are
  skipped in 467 ms, instead of 49 separate connection errors.
- With a wrong fixture (`GITLAB_FOREIGN_ISSUE_IID=999999999`) AUTH_004 got
  404 instead of 403 and the run stopped there: 1 failed, 46 passed, the rest
  not run.

Bail is good for the pull request gate and for "is GitLab even there?"
checks. For the nightly run I keep it off, because I want every failure in
one report. Teardown still runs when bail stops the run, since `afterAll`
hooks are executed.

**Soft assertions** use `expect.soft`. In `issues-create.spec.ts` the status
code is a hard assertion (if the POST failed there is nothing to check),
and the field checks after it are soft: title, description, state,
project id, confidential, labels and issue type. To show it, I temporarily
changed two expectations in DYN_POS_005; one run reported both failures
(`'opened'` vs `'closed'`, `true` vs `false`) instead of stopping at the
first. The change was reverted afterwards.

## Activity 4 - Parallel execution

Commands: `bun run test:issues:serial` (1 worker) and
`bun run test:issues:parallel` (4 workers), 49 tests, 3 runs each.

| Mode | Run 1 | Run 2 | Run 3 | Average |
| --- | ---: | ---: | ---: | ---: |
| Serial | 42.36 s | 42.03 s | 42.50 s | 42.3 s |
| Parallel (4 workers) | 16.10 s | 17.05 s | 17.49 s | 16.9 s |

About 2.5 times faster. Unlike the in-memory Labels suite, here each test
waits on the network (average latency around 350 ms), so workers overlap that
waiting time.

### Problems found

To see what isolation actually buys, I ran the parallel suite once with all
four files sharing one label (`sqe3-l6-shared`). 12 of 49 tests failed:

- READ_002 expected only its own opened issue and got `[350, 354, 355]`,
  issues created by other files at the same moment.
- The sweep of a file that finished early deleted the read fixtures of
  another file, so later reads saw empty lists and READ_009 got 404.
- AUTH_002 ("invalid token creates nothing") saw 2 issues that were created
  by the other files.
- The first use of a new label is not safe under concurrency: two files
  creating issues with the same new label at the same time got 409 (E2E_001)
  and 500 (DYN_POS_004) from GitLab.
- Issue 354 was deleted by two sweeps at the same time; both got 204.

The fix already in the suite: one run label per file and run, filters always
include that label, and each file only deletes what it tracked plus what
carries its label. Other things to keep in mind: tests inside a file still
run in order (the lifecycle steps are in one test on purpose, so they do not
depend on each other), and GitLab rate limits would be the next limit if the
worker count grows.

### Teardown in batches

`cleanupTracked` deletes with at most 5 requests at a time
(`src/core/concurrency.ts`). Measured with `bun run test:issues:teardown-perf`
(`ISSUES_TEARDOWN_PERF=1`), 3 rounds of 5 issues:

| Strategy | Round 1 | Round 2 | Round 3 | Average |
| --- | ---: | ---: | ---: | ---: |
| One by one | 1609 ms | 1956 ms | 1545 ms | 1703 ms |
| Batches of 5 | 442 ms | 583 ms | 365 ms | 463 ms |

## Activity 5 - Framework review

| Area | State after this lab |
| --- | --- |
| Test state | Each file creates its own data in `beforeAll`, tracks every created iid, deletes them in `afterEach`/`afterAll` and finally sweeps by run label and deletes the label. Checked in the logs: 18 POST 201 and 18 DELETE 204 in cut 1 |
| Results | JUnit and HTML reports per domain in CT; JSONL logs per run in `logs/run-*` |
| Debugging | Every request is logged with test case id, endpoint, query, body fields, status and latency; `bun run report:logs <file>` summarizes a run (111 requests, 0 failures, 350.32 ms average for the last full run) |
| Error handling | `readGitLabError` turns the three GitLab error shapes into `{status, message, fields}` |
| Reports for coverage | `bun run coverage:issues` writes a Markdown and JSON report with the missing items |
| CI | `ci.yml` runs lint, typecheck and unit tests on every push and PR |
| Continuous execution | `ct.yml` runs every night at 05:00 UTC and on pull requests; it now also runs the contract drift check |
| Credentials | Issues reads its own secret `GITLAB_ISSUES_TOKEN` and variable `GITLAB_ISSUES_PROJECT_ID`, so it does not share a token or project with the other suites. Without them the live suite is skipped and prints which variables to set |

### Results in GitHub Actions

The first CT run of PR #33 failed only on timing: from the GitHub runner,
GitLab took more than 10 s to answer one `beforeAll` and one request in
E2E_005, and 10 s was the limit of the shared client and of Vitest hooks.
The Issues clients now wait up to 30 s, and hooks and tests get 60 s (120 s
for the lifecycle file). The next runs passed:

| Check | Result |
| --- | --- |
| CI (typecheck, lint, unit tests) | Passed |
| CT Issues step | 49/49 passed in 13.97 s |
| CT contract drift check | No drift: 5 operations and 12 schemas match GitLab's document |

What is still missing:

- If `GITLAB_ISSUES_TOKEN` expires or is revoked, the live suite is skipped,
  so the token has to be renewed before its expiry date.
- Coverage is not tracked over time; the next step is to keep the JSON report
  as a CT artifact and compare cuts.
- The 23 "possible now" parameters from the gap analysis.

## Corrections to earlier work

- The local double and its tests were removed; every Issues test calls
  GitLab.
- The JSON and CSV datasets now drive real POST requests and their expected
  status and message are checked against GitLab's answer.
- The CSV reader from Lab 5 kept `""` inside quoted values (a title with
  quotes came out with doubled quotes). `splitCsvLine` fixes it and has unit
  tests.
- Running the Lab 5 dataset against GitLab showed one wrong expectation:
  DYN_NEG_002 expected `title is empty`, but GitLab answers
  `title can't be blank`. I corrected the dataset. Its other negative cases
  matched the real API. I also added DYN_POS_006 and DYN_POS_007 for
  `issue_type`.
- The three improvements proposed in Lab 5: teardown in batches is done and
  measured (numbers above), GitLab errors are typed (`readGitLabError`), and
  the base-URL fallback changed on purpose. Falling back to a local double
  is what the feedback criticized, so instead the base URL and credentials
  come only from `.env`, and when they are missing the live suite is skipped
  with a message saying which variables to set.
- The Lab 5 report quoted "15 ms to under 4 ms" for batched teardown without
  measuring it. That claim is withdrawn; the measured numbers against GitLab
  are in the table above.
- All commands in this page and in the workflows use `bun`.

## How to run

1. Copy `.env.example` to `.env` and set `GITLAB_ISSUES_PROJECT_ID` and
   `GITLAB_ISSUES_TOKEN` (a token with `api` scope, owner of the project).
2. `bun run test:issues` (or `:smoke`, `:regression`, `:serial`, `:parallel`,
   `:bail`).
3. `bun run coverage:issues` for API coverage of the last run.
4. `bun run contract:issues:check` to compare the saved contract with GitLab.
