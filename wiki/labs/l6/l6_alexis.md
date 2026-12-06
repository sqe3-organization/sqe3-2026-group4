# Lab 6 — Alexis Frene: Advanced labels verification

This report covers my Labels contribution only. The baseline for the project
was captured on the `feat/l6_alexis` branch before the implementation changes.

## Activity 1 — Coverage and end-to-end API testing

Coverage is measured with Vitest/V8. The baseline unit run covered 161
statements and reported 69.56% statement coverage, 50.51% branch coverage,
61.29% function coverage and 68.91% line coverage. The baseline did not cover
the Labels schema or route builder.

Labels now has unit schema/route tests plus a loopback HTTP end-to-end test.
The test uses the shared `RequestManager`, the Got GitLab client and Zod
`LabelListSchema`; it starts a local HTTP server, sends a real in-process
request and validates the returned JSON. It improves coverage of both the
Labels domain and the real request path without requiring GitLab credentials.
After adding the Labels and loopback tests, aggregate coverage changed from
69.56% to 85.22% statements, from 50.51% to 71.28% branches, from 61.29% to
88.88% functions and from 68.91% to 85.09% lines.
The Labels coverage command enforces minimums of 80% statements, 65% branches,
85% functions and 80% lines. A run that falls below any threshold fails.
On the Lab 6 branch, the coverage run passed all four thresholds: 70 tests
passed and the live case was skipped because the configured project was
read-only; coverage was 85.22% statements, 71.28% branches, 88.88% functions
and 85.09% lines. After the review, setting `GITLAB_LABELS_PROJECT_ID` to a
writable project runs the same Labels cases live; that run passed 23/23
integration cases.

The code-coverage percentage measures executed source statements and branches;
it does not indicate how much of the API contract is covered. The feature-level
matrix below tracks request and response behavior separately:

| Request             | Cases                       | Expected responses | Schema or outcome                                                           |
| ------------------- | --------------------------- | ------------------ | --------------------------------------------------------------------------- |
| GET collection      | `TC_LABEL_GET_000`–`004`    | 200, 404           | List, search, pagination, archived filter; error envelope for missing label |
| POST collection     | `TC_LABEL_POST_001`–`005`   | 201, 400, 401      | Label response; missing required fields and invalid-token error             |
| PUT resource        | `TC_LABEL_PUT_001`–`005`    | 200, 400, 403      | Updated label; validation and authorization error envelopes                 |
| DELETE resource     | `TC_LABEL_DELETE_001`–`002` | 204, 404           | Empty successful response or error envelope                                 |
| Multi-endpoint flow | `TC_LABEL_E2E_001`          | 200, 204           | Create, retrieve, update, filter, delete and verify absence                 |
| Live GitLab flow    | `TC_LABEL_L6_LIVE_001`      | 200, 201, 204      | Full live create/read/update/delete flow with owned-label cleanup           |

Error responses are checked against `LabelErrorSchema`; successful resource
responses use `LabelSchema` or `LabelListSchema`. When
`GITLAB_LABELS_PROJECT_ID` and `GITLAB_LABELS_TOKEN_EDITOR` are configured, the read,
create, update, lifecycle and live cases all dispatch to GitLab through the
shared `RequestManager`. When they are absent, the same cases use the
deterministic in-memory double and the live E2E case is skipped.

Run the metrics with:

```sh
bun run test:labels:coverage
bun run test:coverage
```

The Labels integration suite is dual-mode. With a writable
`GITLAB_LABELS_PROJECT_ID` and `GITLAB_LABELS_TOKEN_EDITOR`, every case uses the live
GitLab API through the shared `RequestManager`; without them, the same cases
use the deterministic in-memory double so offline CI remains stable. The
loopback unit test additionally covers the shared transport and
response-schema path.

## Activity 2 — API response schema verification

Zod is the response-schema tool used by this framework. The stable labels
contract is in `src/domains/labels/label.schema.ts`, and route construction is
in `src/domains/labels/label.endpoints.ts`. `LabelSchema` validates individual
objects, `LabelListSchema` validates arrays and `LabelErrorSchema` validates
error envelopes.

Schema validation is now enforced in:

- the 23 Labels integration cases;
- dynamic create and update datasets;
- the loopback HTTP end-to-end test;
- the Label unit tests.

Automatic OpenAPI retrieval is possible with GitLab only if the target
environment exposes a machine-readable API description and the CI credentials
can reach it. GitLab's own deployment exposes API operations but does not
provide a uniform project-label schema guaranteed for every version. Therefore,
the maintainable approach here is to keep version-stable Zod contracts under
source control and optionally fetch an OpenAPI document in CI as an additional
cross-check. It should not replace runtime Zod validation.

## Activity 3 — Fail-fast and soft assertions

Vitest implements fail-fast with `--bail=1`. The command
`bun run test:labels:bail` stops the Labels run after the first failed test.
Fail-fast is suitable for CI smoke runs, but the full regression suite should
usually run to completion so that unrelated failures and cleanup issues are
also reported.

Soft assertions are implemented in `src/core/soft-assertions.ts`.
`assertSoftly()` executes every callback and collects failures, while
`throwSoftAssertionFailures()` reports all failures at the end of the test.
This is possible and useful for dashboards or form-like payloads where several
fields should be diagnosed together. It is not the default because Vitest
assertions normally stop at the first assertion in a test and because
post-condition cleanup must remain reliable. `TC_LABEL_L6_001` demonstrates
the Labels soft-assertion pattern.

## Activity 4 — Parallel execution

Labels supports serial and parallel execution:

```sh
bun run test:labels:serial
bun run test:labels:parallel
```

The divided five-file suite was measured on 2026-12-01:

| Execution | Workers | Duration | Result       |
| --------- | ------: | -------: | ------------ |
| Serial    |       1 |   2.00 s | 23/23 passed |
| Parallel  |       4 |   3.08 s | 23/23 passed |

Both runs passed, but parallel execution was slower for this small suite.
Vitest's worker startup and per-file isolation outweigh the test work here.
Each test creates a fresh context with unique UUID resources, so there is no
shared label state or resource collision; cleanup is limited to IDs created by
that test. In live mode the same UUID prefixes keep concurrent runs isolated,
and every created label is still deleted during cleanup.

Two limitations remain for larger or live runs:

1. A live GitLab project can collide if test names are not unique or if
   concurrent suites share the same project.
2. Vitest process and network startup overhead can outweigh parallel gain for
   small suites.

The implementation can scale by giving each parallel worker a distinct project,
namespace or resource-prefix and adding explicit precondition and teardown
checks.

## Activity 5 — Framework review

The framework has unit and integration separation, Zod contracts, tags,
Singleton request management, Pino JSONL logs, JUnit/HTML reports and GitHub
Actions for CI/CT. Debugging is available through test names, test-case IDs,
Pino events, Vitest UI/watch mode and generated JSON/Markdown log summaries.

Remaining improvements are:

- configure the live Labels project variable and tokens in GitHub Actions;
- upload and inspect a Labels coverage threshold in CI;
- run live and contract suites separately;
- preserve the serial baseline and parallel timing for each run;
- isolate live resources through UUID prefixes and worker-specific prefixes;
- add OpenAPI-to-Zod drift checks only as a review step until the
  organizational schema source is stable.

The Labels CT configuration is wired to the continuous-testing workflow and the
Labels step now receives `GITLAB_LABELS_PROJECT_ID`,
`GITLAB_LABELS_TOKEN_EDITOR` and `GITLAB_LABELS_TOKEN_READER`, with the shared
token variables retained as fallbacks. When those Actions values are configured, CT executes the
live suite; otherwise it falls back to the contract double, so the job remains
green without external credentials.

## Credentials validation

The original read-only target, project `86160682`, returned HTTP 403 on label
creation because the token had no write role there. After the review, a
dedicated writable project (`82742355`) was configured through
`GITLAB_LABELS_PROJECT_ID`. The full integration suite then ran live and passed
23/23, including create, read, update, delete and the E2E flow. Every created
label was tracked and deleted during cleanup, so no test data remained. To
repeat the live run, set `GITLAB_LABELS_PROJECT_ID` and
`GITLAB_LABELS_TOKEN_EDITOR` to a project and token with label write permission.
If the variables are absent, the suite automatically uses the in-memory double.
