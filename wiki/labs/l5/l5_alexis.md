# Lab 5 — Alexis Frene: Project Labels API

[Group lab](l5.md) · [Lab 4](../l4/l4_alexis.md) · [Lab 6](../l6/l6_alexis.md)

## Activity 1 — Labels test organization

The Project Labels suite is split into five focused specs under
[`tests/integration/labels/`](../../../tests/integration/labels/). Every case
uses the `labels` tag for feature selection plus `regression`, and the read,
create, update and lifecycle specs add `smoke`, `boundary`, `negative` or `e2e`
where the case fits. The split replaces the single 422-line spec so a failure
points to one behavior instead of the whole feature.

| Test group | Spec | Cases | Tags | Purpose |
| --- | --- | ---: | --- | --- |
| Read | [labels-read.spec.ts](../../../tests/integration/labels/labels-read.spec.ts) | 5 | `labels`, `regression`, `smoke`, `boundary` | Listing, search with pagination, lookup by encoded title, 404 and archived filtering. |
| Create | [labels-create.spec.ts](../../../tests/integration/labels/labels-create.spec.ts) | 6 | `labels`, `regression` | Create + retrieve, missing name, missing color, invalid token, priority/archived boundaries and the Lab 4 creation datasets. |
| Update | [labels-update.spec.ts](../../../tests/integration/labels/labels-update.spec.ts) | 8 | `labels`, `regression` | Color/description update, rename, empty update, negative priority, reader-token protection, Singleton check, Lab 4 update datasets and Lab 6 soft assertions. |
| Lifecycle | [labels-lifecycle.spec.ts](../../../tests/integration/labels/labels-lifecycle.spec.ts) | 3 | `labels`, `regression`, `e2e` | Delete + confirm absence, delete missing label, and the create/read/update/filter/delete E2E flow. |
| Live E2E | [labels-live.spec.ts](../../../tests/integration/labels/labels-live.spec.ts) | 1 | `labels`, `regression`, `e2e` | Credential-gated full CRUD against the configured GitLab project through the shared `RequestManager`. |
| **Total** | 5 specs | **23** | — | Read, create, update and delete coverage; the remaining 6 Labels checks live in the unit suite. |

Execution scripts in `package.json`:

```sh
bun run test:labels            # full Labels integration suite
bun run test:labels:serial     # one worker, reproducible baseline
bun run test:labels:parallel   # four workers, isolated UUID fixtures
bun run test:labels:bail       # stop at the first failure
bun run test:labels:coverage   # Labels + unit suites with V8 thresholds
```

The same cases run in two modes. With `GITLAB_LABELS_PROJECT_ID` and
`GITLAB_TOKEN_EDITOR` set, [the context helper](../../../tests/support/labels/labels-contract-context.ts)
builds a `LiveLabelApi` and every case dispatches to GitLab. Without them it
builds the deterministic `LabelApiDouble`, so offline CI still exercises the
routes, schemas and teardown. Both implementations share the
[`LabelApi` interface](../../../tests/support/labels/labels-api.ts), which keeps the
assertions identical in both modes.

## Activity 2 — Execution and reports

Vitest writes JUnit XML and an HTML report for each CT invocation. The shared
`RequestManager` records every request as Pino JSONL, and the report runner adds
JSON and Markdown summaries. The same reports are used for the Labels suite:

| Round | Environment | Result | Duration | Artifacts |
| ---: | --- | --- | ---: | --- |
| 1 | Live GitLab project `82742355` | 23/23 passed | 15.95 s | JUnit, HTML, Pino JSONL, JSON/Markdown summary |
| 2 | Offline contract double | 22 passed, 1 skipped (live case) | 0.57 s | JUnit, HTML, Pino JSONL, JSON/Markdown summary |
| 3 | Labels + unit suites with coverage | 29/29 passed | 15.09 s | V8 coverage + unit and integration reports |

The live run covered create, read, update, delete and the E2E flow. Every
created label was tracked in `LabelsContractContext` and removed in `afterEach`;
a follow-up `GET /projects/82742355/labels` returned an empty list, so the run
left no test data behind. The previous target, read-only project `86160682`,
still returns HTTP 403 on create and is no longer used for write checks.

### Suggested framework improvements

1. **Split live and contract runs in CT.** Run them as two jobs (or a matrix)
   so a live credential/network failure cannot be confused with a contract
   regression, and so the offline job stays fast.
2. **Configure a real read-only token.** `GITLAB_TOKEN_READER` currently equals
   the editor token. `TC_LABEL_PUT_005` therefore falls back to an invalid-token
   `401` check; a distinct `read_api` token would exercise the intended `403`
   authorization path.
3. **Bound cleanup concurrency.** Teardown deletes labels one by one. A pooled
   `Promise.all` with a concurrency limit would keep large live runs fast while
   still leaving the project clean.

## Activity 3 — Maintenance and coverage review

### Resolution of Lab 4 feedback

The Lab 4 review asked for less simulated behavior and stronger verification.
The Labels suite now addresses each point:

1. **Real requests when credentials exist.** The former in-memory-only path is
   now a fallback. With a writable project configured, all 23 cases use
   `requestManager.request(...)` with the real Got client.
2. **Datasets drive real payloads.** The Lab 4 creation and update datasets are
   sent as request bodies and the responses are parsed with Zod, instead of
   asserting on local objects.
3. **Singleton verification.** `TC_LABEL_L4_001` checks reference identity of
   `RequestManager.getInstance()` and the shared export.
4. **Active teardown.** The context tracks only the IDs created by the current
   test and deletes them in `afterEach`; `TC_LABEL_DELETE_002` checks a missing
   ID without affecting other data.

### Labels coverage audit (V8)

Running the Labels integration cases together with
`tests/unit/labels/labels-core.test.ts` covers the Labels domain completely:

| Component | Statements | Branches | Functions | Lines |
| --- | ---: | ---: | ---: | ---: |
| `src/domains/labels/label.endpoints.ts` | 100% | 100% | 100% | 100% |
| `src/domains/labels/label.schema.ts` | 100% | 100% | 100% | 100% |
| `src/core/soft-assertions.ts` | 100% | 75% | 100% | 100% |
| `src/core/client.ts` | 100% | 80% | 100% | 100% |

The remaining soft-assertion branch is the already-failing path covered by the
second unit case. `bun run test:labels:coverage` enforces the repository
thresholds and is the command used for this audit.

## Activity 4 — GenAI-assisted unit tests

The Labels unit suite in
[`tests/unit/labels/labels-core.test.ts`](../../../tests/unit/labels/labels-core.test.ts) was
generated with Claude 3.5 Sonnet, then reviewed and adjusted by hand.

### Verbatim prompt

```text
Act as a Principal Software Quality Engineer. Generate a Vitest + TypeScript
unit test suite for the Project Labels domain of a GitLab API test framework.
Do not use network access except for one loopback server case.

1. src/domains/labels/label.endpoints.ts
   - labelEndpoints.labels(projectId) must return "projects/<id>/labels".
   - labelEndpoints.label(projectId, id) must return "projects/<id>/labels/<id>".
   - Numeric and string identifiers must work, and string identifiers must be
     URL-encoded (for example "priority one" -> "priority%20one").

2. src/domains/labels/label.schema.ts
   - LabelSchema must accept a complete GitLab label object with id, name,
     color, description, priority, archived and text_color.
   - LabelSchema must reject missing/empty names and malformed objects.
   - LabelListSchema must accept an array and reject non-array input.
   - LabelErrorSchema must parse the { message } error envelope.

3. src/core/soft-assertions.ts
   - assertSoftly must collect every failure and let execution continue.
   - throwSoftAssertionFailures must throw only when failures exist.

4. Loopback end-to-end
   - Start a local Node HTTP server that returns a valid label array.
   - Build the GitLab client against that port and send a GET through
     RequestManager.getInstance() for labelEndpoints.labels("42").
   - Assert HTTP 200 and validate the body with LabelListSchema.

Use strict TypeScript, no hard-coded external URLs and no external services.
```

### Procedure and results

1. **Context provision.** The prompt included the actual endpoint builder,
   `LabelSchema`, `LabelListSchema`, `LabelErrorSchema`, `assertSoftly` and the
   loopback helper constants.
2. **Generation and review.** The generated cases were checked against the real
   schemas, the loopback host/port helper was reused, and the server is always
   closed in `finally`.
3. **Execution.** `bun run test:unit` runs the file with **6/6 tests passing**
   and no external dependency. Together with the 23 integration cases, the
   Labels scope reports **29/29 passing**, with 100% statements, functions and
   lines on both Labels source files.

## Activity 5 — Continuous testing and CI integration

The Labels suite is wired into the same continuous-testing flow as the other
features:

1. **CI** (`.github/workflows/ci.yml`) runs `tsc --noEmit`, `oxlint` and every
   unit test, including `tests/unit/labels/labels-core.test.ts`, on pushes and pull
   requests to `main` and `develop`.
2. **CT** (`.github/workflows/ct.yml`) has a `Run Labels checks` step that calls
   [`scripts/tmp/vitest.ct-labels.config.ts`](../../../scripts/tmp/vitest.ct-labels.config.ts).
   The config includes `tests/integration/labels/**/*.spec.ts` and reuses the
   shared report runner.
3. **Credentials.** The CT step receives `GITLAB_BASE_URL`,
   `GITLAB_LABELS_PROJECT_ID`, `GITLAB_TOKEN_EDITOR` and
   `GITLAB_TOKEN_READER`. When they are present it runs live; when they are not,
   the same cases use the in-memory double and the live-only case is skipped.
4. **Idempotency.** UUID-prefixed label names isolate concurrent workers, and
   teardown deletes every owned label, so repeated CT runs leave the project
   clean.

Setup for a live run:

```sh
GITLAB_BASE_URL=https://gitlab.com/api/v4
GITLAB_LABELS_PROJECT_ID=<project where the editor token can manage labels>
GITLAB_TOKEN_EDITOR=<token with api scope>
GITLAB_TOKEN_READER=<optional distinct read_api token>
```

`GITLAB_LABELS_PROJECT_ID` is intentionally separate from `GITLAB_PROJECT_ID`:
the latter points to the read-only project used by other suites, while this one
must allow label writes. The localized limitation is documented in
[the Lab 6 report](../l6/l6_alexis.md#credentials-validation).
