# Lab 6 — Maddock García · Repositories

[Canvas assignment](https://lms.jala.edu/courses/1239/assignments/28491)

## Activity 1 — Coverage and end-to-end API tests

I used Vitest with the V8 provider to measure executed TypeScript under
`src/`. The baseline was captured on the feature branch before the Lab 6
test changes. Both runs used `bun run test:coverage`.

| Measure | Baseline | With HTTP end-to-end test |
| --- | ---: | ---: |
| Statements | 87.08% (182/209) | 87.67% (185/211) |
| Branches | 75.23% (79/105) | 78.09% (82/105) |
| Functions | 92.18% (59/64) | 92.18% (59/64) |
| Lines | 87.56% (169/193) | 87.69% (171/195) |
| Passing tests | 85 | 86 |

`TC_REPO_HTTP_001` starts a loopback HTTP server. It uses the production
GitLab client, request manager, endpoint builders, and Zod schemas to read the
project's default branch, discover a README in the tree, retrieve its blob and
verify its decoded content, byte length and Git SHA. It also checks the schema
of the 404 response for a missing blob. The new schema declarations account for
the larger statement and line totals.

V8 measures the local framework. For GitLab behavior, the integration suite
tracks exercised endpoint and outcome pairs.

| GitLab operation | Test coverage |
| --- | --- |
| Version, authenticated user, and fixture project | Response shape and HTTP 200 |
| Repository tree | Pinned refs, recursion, nested paths, pagination, missing paths or refs, and public/private visibility |
| Blob metadata and raw content | Base64 and byte integrity, missing SHAs, and tree-to-blob traversal |
| Repository files | Create, read, update and delete, plus missing files, duplicate paths and invalid request data |
| Authentication and teardown | Anonymous and invalid-token scenarios, plus automated deletion of the temporary branch |

## Activity 2 — API response schemas

Zod validates JSON at runtime and derives TypeScript types from the schemas
where callers need them. The Repositories contracts cover version, fixture
project metadata, tree entries, blobs, users, repository file metadata,
create/update responses and tested JSON error envelopes. Raw blob responses
use content and SHA assertions. File deletion checks the status and then
validates the JSON error on a follow-up GET.

GitLab generates an OpenAPI 3 specification in its source repository.
A drift check could fetch the specification for the tested GitLab version,
resolve its references, then validate captured responses by method, path,
status and content type with a JSON Schema validator such as Ajv. The check
would need a matching version, complete schemas for the exercised operations,
and explicit treatment of raw blobs and error responses. This implementation
uses checked-in Zod contracts for deterministic CI.

Sources are the [GitLab OpenAPI documentation](https://docs.gitlab.com/api/openapi/),
[Repositories API](https://docs.gitlab.com/api/repositories/), and
[Repository Files API](https://docs.gitlab.com/api/repository_files/).

## Activity 3 — Fail-fast and soft assertions

`bun run test:repositories:bail` configures Vitest with `--bail=1` and one
worker. In a loopback verification run, the server returned a numeric
`version` field and the first smoke test failed Zod validation. No later
smoke test ran. Setup failures are reported at the suite level, so a missing
token can still produce setup errors in multiple files.

The smoke suite uses `assertSoftly` to run independent singleton identity
checks and `throwSoftAssertionFailures` to report their failures together.
HTTP statuses and schema parsing are hard assertions when subsequent checks
need a valid response. The framework's unit tests cover successful and failing
soft-assertion batches.

## Activity 4 — Parallel execution

Vitest can schedule five Repositories files across four workers. Each file
has a separate context and a UUID-named branch. The CRUD tests use distinct
paths and seed their own prerequisites so they can also be selected by
individual test ID. Tests inside a file run serially to avoid overlapping
commits on the same branch. Teardown reports branch deletion failures.

| Run | Workers | Vitest duration | Observed result |
| --- | ---: | ---: | --- |
| Live serial | 1 | 32.99 s | 20 passed, 19 failed |
| Live parallel | 4 | 15.66 s | 20 passed, 19 failed |
| Offline unit and HTTP parallel | 4 | 0.52 s | 86 passed |

The first runs returned HTTP 401 during setup and skipped all 39 cases.
The replacement PAT has `api` scope and reached all three fixture projects.
All 20 smoke and read-side cases passed in each rerun. The remaining 19
returned HTTP 403 when provisioning a write fixture. GitLab reported no
project or group membership for this token's account on write project
`88312763`. The run durations include failed fixture requests. A successful
write run is still needed to compare write throughput and check teardown.
UUIDs prevent branch and path collisions across workers. Workers still share
the GitLab project and API limits. If valid runs encounter throttling or
write contention, reduce the worker count or give write suites separate
fixture projects.

## Activity 5 — Framework review

| Area | Finding |
| --- | --- |
| Design | Endpoint builders and Zod schemas live under `src/domains`. The shared client and request manager centralize authentication, serialization and logging. JSON and CSV datasets extend the feature suite without duplicating transport code. |
| Debugging | Use `-t <case-id>`, `bun run test:watch` or `bun run test:ui`. The request log correlates test case, method, HTTP status and duration. Setup failures identify the fixture project and expected token variable. |
| Reporting | The CT run discovered all five files and emitted JUnit, HTML and Pino artifacts even when authentication failed. The log reporter also generated JSON and Markdown summaries. |
| CI | The CI workflow installs locked dependencies, runs TypeScript and lint, collects V8 coverage and uploads unit reports. Local typecheck, lint and all 86 unit and loopback tests passed. |
| Continuous testing | CT runs on eligible pulls, manual dispatch and nightly schedules. Its Repositories step receives the dedicated Actions secret. The workflow serializes CT runs and uploads reports even on failure. A failed feature step can prevent later steps from running, so independent jobs would improve failure isolation. |

Reproduce the CT report locally with valid fixture credentials.

```sh
bun scripts/tmp/generate-individual-test-reports.ts scripts/tmp/vitest.ct-repositories.config.ts
```

The Actions secret `GITLAB_REPOSITORIES_TOKEN` contains the replacement PAT.
Its account needs write access to fixture project `88312763`, or the
Repositories workflow needs a dedicated fixture project where the account can
create and remove branches and files. Then rerun both execution modes and
check the teardown logs.
