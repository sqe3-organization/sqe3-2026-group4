# Lab 5 — Maddock García: Project Repositories API

[Group lab](l5.md)

## Activity 1 — Repositories test organization

The [Repositories test suite](../../../tests/integration/repositories.spec.ts) is organized into five groups selected by Vitest tags, enabling granular execution by test type, application area, and execution moment (fast smoke checks versus full regression).

| Test group | Test Cases | Checks | Tags | Purpose |
| --- | --- | ---: | --- | --- |
| Smoke Suite | TC_REPO_SMOKE_001 to 004 | 4 | `repositories`, `smoke`, `functional` | Service health via `/version`, Singleton reference identity, pinned tree read, editor token authentication via `/user`. |
| Read-only LLTCs | TC_REPO_GET_001 to 014, TC_REPO_E2E_001 | 15 | `repositories`, `functional`, `boundary`, `negative`, `e2e`, `regression` | Pinned-revision tree listing, path filters, pagination, blob/raw reads, public vs private visibility, and 401/404 rejection with recovery. |
| CRUD lifecycle | TC_REPO_CRUD_001 to 004, TC_REPO_AUTH_001 to 002 | 6 | `repositories`, `e2e`, `functional`, `negative`, `regression` | Self-contained create -> read -> update -> delete cycle of a repository file on an isolated test branch, plus anonymous and invalid-token write rejection. |
| Dynamic JSON datasets | DYN_REPO_POS_001 to 005, DYN_REPO_NEG_001 to 004 | 9 | `repositories`, `boundary`, `functional`, `negative`, `regression` | Content boundaries (1 char, deep paths, Unicode, Markdown, base64 PNG) and negative rejections (duplicate path, missing branch, invalid encoding, anonymous write). |
| Parametric CSV Datasets | CSV_REPO_001 to 005 | 5 | `repositories`, `boundary`, `regression` | Data-driven file creation with content verification and duplicate-path rejection. |
| **Total** | **39 distinct automated checks** | **39** | — | **100% automated execution and teardown** |

```sh
# Smoke tests only (fast read-only sanity check)
bun run test:repositories:smoke

# Regression tests only (read-only LLTCs, CRUD, datasets)
bun run test:repositories:regression

# Full repositories suite
bun run test:repositories
```

## Activity 2 — Execution and reports

Every request in the suite is dispatched through the Singleton `RequestManager`, so each of the 39 checks produces a Pino NDJSON transaction event in `execution.jsonl`. Report runs use the [Repositories CT configuration](../../../scripts/tmp/vitest.ct-repositories.config.ts) through the shared report runner, producing one JUnit XML and one single-file HTML report per run under `reports/ct/`.

Local validation against the live GitLab test project (86160682) recorded the following execution status:

| Round | Smoke (4) | Read-only (15) | CRUD & Auth (6) | Dynamic JSON (9) | CSV (5) | Total Passed | Duration |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 (smoke only) | 4/4 | skipped | skipped | skipped | skipped | 4/4 | 3.0 s |
| 2 (full suite) | 4/4 | 15/15 | 6/6 | 9/9 | 5/5 | 39/39 | 58.7 s |
| 3 (full suite + reports) | 4/4 | 15/15 | 6/6 | 9/9 | 5/5 | 39/39 | 57.3 s |


### Suggested improvements

Based on execution telemetry and the incidents observed during the runs:

1. **Explicit teardown budget:** the default 10 s `afterAll` timeout was exceeded by about 12 sequential file deletions (round 2 initially leaked two test branches). The teardown hook now carries an explicit 60 s timeout, and the multi-page pagination test a 30 s test timeout
2. **Concurrent teardown batching:** replace the serial tracked-file `DELETE` requests with a pooled concurrent batch (e.g. `Promise.allSettled` with a concurrency limit) to cut global teardown latency, keeping in mind gitlab's limits
3. **Stale-branch cleanup helper:** interrupted runs can leave `sqe3-auto-tests/*` branches behind. A maintenance helper that lists and removes orphaned test branches would make cleanup automatic instead of manual, although this is risky. Should it be done with a teardown that just deletes all branches matching `sqe-auto-tests/*`?

Improvement 1 was implemented immediately (see Activity 3) but 2 and 3 are proposed for the next maintenance cycle, also to be discussed with team.

## Activity 3 — Maintenance and coverage review

### Lab 4 feedback

The suite was rebuilt to resolve every feedback item from the previous labs:

1. **Singleton and logger integration:** all requests now go through `requestManager.request(...)` with an explicit `testCase` label, so `TC_REPO_*` transactions are visible in the Pino logs. The raw `createGitLabClient` calls remain only inside the context builder, matching the framework conventions used by the Issues suite
2. **CRUD coverage:** the suite is no longer read-only. Repository files are created, read back, updated and deleted through the Repository Files API (`POST`/`GET`/`PUT`/`DELETE` `projects/:id/repository/files/:file_path`)
3. **Self-contained writes with setup/teardown:** every write happens on an isolated per-run branch `sqe3-auto-tests/<runId>` created from the project's default branch. The context tracks every created file and `afterAll` deletes the leftovers and removes the test branch, so consecutive runs leave the project clean. TBD how to deal with stale branches if the run's interrupted, see activity 2
4. **Dynamic datasets:** `tests/data/repositories/repositories-dynamic-datasets.json` (positive boundaries + negative edges) and `tests/data/repositories/repositories-edge-cases.csv` (parametric rows) feeding request payloads, with content integrity verified by recomputing the SHA-1 blob ID of the stored bytes


## Activity 4 — GenAI-assisted unit tests

I used an AI assistant to build an isolated unit test suite (`tests/unit/repositories/repositories-core.test.ts`)

### Prompt used

```text
Act as a Principal Software Quality Engineer. Generate a comprehensive Vitest unit test
suite in TypeScript for our framework's Repository domain components:
1. src/domains/repositories/repository.endpoints.ts: verify that 'repositoryEndpoints.tree(projectId)'
   generates 'projects/${projectId}/repository/tree', 'repositoryEndpoints.blob(projectId, sha)'
   generates 'projects/${projectId}/repository/blobs/${sha}', 'repositoryEndpoints.rawBlob'
   appends '/raw', 'repositoryEndpoints.project(projectId)' generates 'projects/${projectId}',
   'repositoryEndpoints.file(projectId, filePath)' URL-encodes slashes in the file path as %2F,
   and 'repositoryEndpoints.branch(projectId, name)' URL-encodes branch names including
   feature slashes. Test with string IDs and boundary SHA-40 values.
2. src/domains/repositories/repository.schema.ts: verify that 'TreeEntrySchema' validates
   GitLab tree entries (blob, tree, commit) and rejects invalid entry types, that
   'RepositoryTreeSchema' parses arrays and rejects non-array inputs, that 'BlobSchema'
   enforces base64 encoding literals, and that 'RepositoryFileSchema' validates file
   create/update/get responses (file_path, blob_id, commit_id, content_sha256, encoding)
   while allowing optional branch/ref/content/size fields and rejecting payloads missing
   blob_id, commit_id or content_sha256.
3. Verify 'GitLabUserSchema' and 'GitLabErrorSchema' parse compliant payloads and reject
   malformed ones.
Use pure Vitest assertions (describe, it, expect) in strict TypeScript without network calls.
```

### Procedure and implementation results

1. **Context provision:** the assistant received the endpoint builders and Zod schemas from `src/domains/repositories/`.
2. **Isolated generation:** the model produced the unit suite. I filtered and reviewed its output, corrected the endpoint expectations against the live GitLab responses observed during the integration runs, and added two checks for the create/update commit schema after discovering that the create and update endpoints return only `file_path` and `branch`.
3. **Execution and verification:** `bun run test:unit` completes with **42/42 tests passing** (25 of them in the Repositories suite) in ~0.5 s with zero network dependencies, and `bun run test:coverage` reports 100% statement and function coverage for the Repository domain files.

## Activity 5 — Continuous testing and CI integration

1. **CI (`.github/workflows/ci.yml`):** unchanged; typecheck, lint and all 42 unit tests run on every pull request and push to `main`/`develop`.
2. **CT (`.github/workflows/ct.yml`):** a new `Run Repositories checks` step executes the full Repositories suite through `scripts/tmp/generate-individual-test-reports.ts scripts/tmp/vitest.ct-repositories.config.ts`, producing JUnit/HTML artifacts alongside the Wiki and Issues suites (artifact `gitlab-ct-reports`).
3. **Github Actions config:** the read target keeps its default (`GITLAB_PROJECT_ID` unset, project 86160682 with the pinned revision); the write target is the Actions variable `GITLAB_REPOSITORIES_WRITE_PROJECT_ID=88312763`, because the shared `GITLAB_TOKEN_EDITOR` secret has write access to the group project but not to the read project. For TC_REPO_GET_013 the private project 86430922 required the CI identity to be a member, so the token owner (Matthew) was added as Developer to the repo.
4. **Execution idempotency:** the per-run isolated branch plus the tracked-file teardown guarantee that successive automated runs leave no residue in the GitLab project.
