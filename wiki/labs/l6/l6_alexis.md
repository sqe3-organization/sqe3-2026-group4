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
The latest run passed all four thresholds: 70 tests passed and the live write
case was skipped after GitLab returned 403; coverage was 85.22% statements,
71.28% branches, 88.88% functions and 85.09% lines.

The code-coverage percentage measures executed source statements and branches;
it does not indicate how much of the API contract is covered. The feature-level
matrix below tracks request and response behavior separately:

| Request | Cases | Expected responses | Schema or outcome |
| --- | --- | --- | --- |
| GET collection | `TC_LABEL_GET_000`–`004` | 200, 404 | List, search, pagination, archived filter; error envelope for missing label |
| POST collection | `TC_LABEL_POST_001`–`005` | 201, 400, 401 | Label response; missing required fields and invalid-token error |
| PUT resource | `TC_LABEL_PUT_001`–`005` | 200, 400, 403 | Updated label; validation and authorization error envelopes |
| DELETE resource | `TC_LABEL_DELETE_001`–`002` | 204, 404 | Empty successful response or error envelope |
| Multi-endpoint flow | `TC_LABEL_E2E_001` | 200, 204 | Create, retrieve, update, filter, delete and verify absence |
| Live GitLab flow | `TC_LABEL_L6_LIVE_001` | 200, 201 or 403 | Validates live list; continues create/read/update/delete if write access is granted; reports skipped on 403 |

Error responses are checked against `LabelErrorSchema`; successful resource
responses use `LabelSchema` or `LabelListSchema`. If GitLab returns 403 for
creation, the test is reported as skipped after validating live read access;
this is not counted as a completed live mutation flow.

Run the metrics with:

```sh
bun run test:labels:coverage
bun run test:coverage
```

The Labels integration suite remains an in-memory contract double. It executes
real framework code and HTTP-style lifecycle behavior, but it does not replace
a live GitLab environment. The loopback test closes that gap for the shared
transport and response-schema path.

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

| Execution | Workers | Duration | Result |
| --- | ---: | ---: | --- |
| Serial | 1 | 2.00 s | 23/23 passed |
| Parallel | 4 | 3.08 s | 23/23 passed |

Both runs passed, but parallel execution was slower for this small suite.
Vitest's worker startup and per-file isolation outweigh the test work here.
Each test creates a fresh `LabelApiDouble` and unique UUID resources, so there
is no shared label state or resource collision; cleanup is limited to IDs
created by that test.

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

- add live Labels credentials and project variables to CT;
- upload and inspect a Labels coverage threshold in CI;
- run live and contract suites separately;
- preserve the serial baseline and parallel timing for each run;
- isolate live resources through UUID prefixes and worker-specific prefixes;
- add OpenAPI-to-Zod drift checks only as a review step until the
  organizational schema source is stable.

The Labels CT configuration is wired to the continuous-testing workflow.
GitHub Actions does not provide the live Labels credentials or project variables,
so the credential-gated live case is skipped there; the contract and unit tests
still run in their respective CT and CI workflows.

## Credentials validation

A live read check against GitLab project `86160682` passed and returned a valid
Labels collection. The authenticated identity could read the public project,
but the supplied credential received HTTP 403 on label creation. The live test
therefore verifies read access and schema validation, then marks the live
mutation flow as skipped instead of passing it as a complete E2E run. No label
was created or left behind during this validation. If the test credential can
write, the case creates a uniquely named label, reads and updates it, and
deletes it in `finally`. Full live create/read/update/delete execution requires
a dedicated project where the editor credential has label write permission.
