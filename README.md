# sqe3-2026-group4

GitLab API testing framework built with Bun and TypeScript.

- `src/core/` holds the GitLab client, request manager, environment settings,
  and logging and reporting code.
- `src/domains/` holds endpoint builders and response schemas by feature.
- `tests/` holds Vitest specs, fixtures, and datasets.

[Framework architecture](wiki/labs/l4/architecture.md)

Use Bun 1.4.4 or newer:

```sh
bun install
bun run test
```

Run `bun run lint` before opening a pull request. It checks the code with Oxlint.

Tests use Vitest on Node.js (version in `.nvmrc`). `src/index.ts` is a
Hello World placeholder; it does not start the test framework.
Use `bun run test:ui` to open the Vitest UI.

Lab 6 Labels commands: `bun run test:labels:serial`,
`bun run test:labels:parallel`, `bun run test:labels:bail`, and
`bun run test:labels:coverage`. Parallel execution uses UUID-prefixed fixtures;
`--bail=1` stops at the first failed test. Set `GITLAB_LABELS_PROJECT_ID` to a
dedicated project where `GITLAB_LABELS_TOKEN_EDITOR` can create and delete
labels. It takes precedence over `GITLAB_TOKEN_EDITOR`; likewise,
`GITLAB_LABELS_TOKEN_READER` takes precedence over `GITLAB_TOKEN_READER`.
With the project and editor token present, every Labels integration case runs live
through the shared `RequestManager` against GitLab, including read, create,
update, lifecycle and the E2E flow. Without them, the same cases run against
the deterministic in-memory double, so offline CI still works. Set
the Labels reader token to a read-only token to exercise the write-rejection
case against a real role; when it is absent or equal to the editor token, that
case falls back to an invalid-token check. Use a dedicated test project; every
successfully created label is removed during cleanup. Contract cases are split
by read, create, update, lifecycle and live behavior under
`tests/integration/labels/`.
Live authentication and anonymous-access checks report HTTP 429 responses as
skipped, with a reason; the assertion is not verified and should be retried
after GitLab's rate-limit window.

## Organizing feature tests

Agents working on another feature should keep its integration tests focused
and follow the Labels suite as a reference:

- Split a large feature spec into files by responsibility, such as read,
  create, update, lifecycle, and live API behavior. Keep each file small enough
  to review independently.
- Move shared feature-specific fixtures, API doubles, types, and assertions
  into small modules under `tests/support/`; avoid recreating helpers in specs.
- For local HTTP tests, reuse `LOOPBACK_HOST` and `LOOPBACK_BASE_URL` from
  `tests/support/loopback.ts`; do not hardcode `127.0.0.1` or its URL prefix.
- Preserve existing test case IDs, tags, and behavior. Give each test isolated
  data and clean up resources it creates so serial and parallel runs are safe.
- Update the feature's package scripts, test/CT configuration, and documentation
  to discover and describe the new files.
- Validate the feature suite, including serial and parallel runs where supported,
  then run typecheck and lint. Check coverage or CT discovery if those workflows
  are configured for the feature, and document any data collisions, external
  dependencies, or remaining limitations.

`GITLAB_RETRY_LIMIT` sets the HTTP retry limit and defaults to `0`.

## Environment configuration

`src/core/env.ts` is the single place that loads `.env` (once per process) and
provides environment values. When adding a variable:

- Add its accessor to the `environment` object in `src/core/env.ts`.
- Add a blank, non-secret example to `.env.example` and document any default.
- Read it through `environment.<name>`; do not read `process.env` or call
  `process.loadEnvFile` in feature code, tests, or CT configuration.
- Use `setTestRunLogPath()` in the test setup for the injected per-run log path.

## TypeScript import aliases

Use `@/` for source files, `@tests/` for test modules, and `@scripts/` for
scripts instead of relative paths. These aliases are configured in
`tsconfig.json` and `vitest.config.ts`. Use the `node:` prefix for Node.js
built-in module imports. Keep relative imports in Vitest configuration
bootstrap files, which are loaded before Vitest's aliases apply.
AI coding agents should follow [AGENTS.md](AGENTS.md).

Copy `.env.example` to `.env` and supply the Wiki project IDs, an editor token
with `api` scope, and a separate reader token with `read_api` scope. To run the
full Wiki suite or just the page creation case:

```sh
bun run test tests/integration/wiki.spec.ts
bun run test tests/integration/wiki.spec.ts -t TC_WIKI_POST_001
```

The empty-wiki project must be separate and already have no pages. Cases that create pages
use unique names and clean up their own fixtures. Avoid other Wiki writers
during the full-list integrity check. Cleanup failures report slugs for recovery.
`TC_WIKI_PUT_002` checks the L2 empty-update no-op; `TC_WIKI_E2E_002` checks
read-only token scope rather than different project roles.

## Test logs and reports

Vitest records logs automatically when a test uses the shared request manager
or logs a test step. When a run emits events, Vitest prints the path and saves
three files together under `logs/run-<id>/`:

- `execution.jsonl` contains the individual Pino events.
- `execution-report.json` and `execution-report.md` summarize the run.

Use `bun run report:logs` to regenerate the latest report. To read events in
the terminal or regenerate a specific report, use the path printed by Vitest:

```sh
bun run logs:pretty < 'logs/run-<id>/execution.jsonl'
bun run report:logs 'logs/run-<id>/execution.jsonl'
```

`LOG_OUTPUT_DIR` changes the output directory and `LOG_LEVEL` changes the
minimum log level. The defaults are `logs/` and `info`.

## CI and Wiki CT

Run `bun run test:unit` for the framework unit tests or
`bun run test:coverage` for V8 coverage. These commands use no GitLab
credentials.

For a quick read-only check, run the Wiki smoke case against the configured empty project.

```sh
bun run test tests/integration/wiki.spec.ts --tagsFilter='wiki && smoke'
```

To run the full Wiki suite locally with the same reports as CT:

```sh
bun scripts/tmp/generate-individual-test-reports.ts
```

CT writes JUnit, HTML and Pino reports under `reports/ct/`. Each run has its own directory for comparison.
See [Lab 5](wiki/labs/l5/l5.md#activity-5--integration-and-continuous-testing)
for the workflow triggers and configuration.

## Postman collections

The Lab 2 collections live under `wiki/labs/l2/` and cover the four tested
features of the GitLab REST API v4:

| Feature        | Collection                                                                           |
| -------------- | ------------------------------------------------------------------------------------ |
| Project labels | `wiki/labs/l2/postman/alexis-lab2/alexis-project-labels.postman_collection.json`     |
| Project issues | `wiki/labs/l2/postman/yeraldin-lab2/yeraldin-project-issues.postman_collection.json` |
| Repositories   | `wiki/labs/l2/assets/maddock/GitLab_Repositories_LLTC.postman_collection.json`       |
| Project wiki   | `wiki/labs/l2/assets/matthew/GitLab_Wiki_LLTC.postman_collection.json`               |

Each collection reads its values from an environment. Generate the environments
from `.env` so no credential is committed; the files are written to the
git-ignored `reports/postman/` directory:

```sh
bun run postman:env
```

Run a collection with the Postman CLI (Newman):

```sh
bunx newman run wiki/labs/l2/postman/alexis-lab2/alexis-project-labels.postman_collection.json -e reports/postman/project-labels.postman_environment.json
```

Use the environment that matches the collection: `project-labels`,
`project-issues`, `repositories` or `project-wiki`.

## Demo video

No demo video link is currently available.
