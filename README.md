# sqe3-2026-group4

GitLab API testing framework built with Bun and TypeScript.

- `src/core/` holds the GitLab client, request manager, environment settings,
  and logging and reporting code.
- `src/domains/` holds endpoint builders and response schemas by feature.
- `tests/` holds Vitest specs, fixtures, and datasets.

[Framework architecture](wiki/labs/l4/architecture.md)

## Getting started

Use Bun 1.4.4 or newer and the Node.js version in `.nvmrc`.

```sh
bun install
bun run test:unit
bun run lint
```

Use `bun run test:coverage` for V8 coverage or `bun run test:ui` to open
the Vitest UI.

## Integration tests

Copy `.env.example` to `.env` and fill in the project IDs and tokens for
the feature you want to test. Use dedicated GitLab test projects for suites
that create or update resources.

| Feature | Run tests | Lab 6 notes |
| ------- | --------- | ----------- |
| Issues | `bun run test:issues` | [Issues](wiki/labs/l6/l6_yeraldin.md) |
| Labels | `bun run test:labels` | [Labels](wiki/labs/l6/l6_alexis.md) |
| Repositories | `bun run test:repositories` | [Repositories](wiki/labs/l6/l6_maddock.md) |
| Wiki | `bun run test:wiki` | [Wiki](wiki/labs/l6/l6_matthew.md) |

Labels uses an in-memory double locally when its live settings are absent.
For Wiki, configure a separate empty project and two tokens, an editor with
`api` scope and a reader with `read_api` scope. The Wiki attachment and
revision tests also use Git over HTTPS, so the editor token needs read and write
access to the Wiki repository. Dedicated feature tokens take precedence over
the shared fallbacks listed in `.env.example`.

Use `-t` with an LLTC ID to rerun a case, for example
`bun run test:wiki -t TC_WIKI_POST_001`. Run `bun run` to list available scripts.

Run `bun run test:wiki:isolation:poc` to try Wiki regression across two projects.
The editor needs write access to both projects and the reader needs API read
access to the empty project. The runner checks that it starts empty, runs E2E
there while CRUD runs on the main Wiki project, and checks that the second
project is empty again after both suites finish. Pass `serial` to run the same
groups in sequence. Use dedicated test projects for this run.

## Test organization

- Keep feature specs, unit tests, fixtures, and datasets under their feature
  folder within `tests/integration/`, `tests/unit/`, `tests/support/`, and
  `tests/data/`.
- Reuse `LOOPBACK_HOST` and `LOOPBACK_BASE_URL` from `tests/support/loopback.ts`
  in local HTTP tests.
- Preserve case IDs and tags. Isolate test data and clean up resources created
  during a run. Update the runner paths when files move.

## Environment configuration

Add new variables to `src/core/env.ts` and a blank example or documented
default to `.env.example`. Access them through `environment`.
`GITLAB_RETRY_LIMIT` defaults to `0`.

## TypeScript import aliases

Use `@/` for source files, `@tests/` for test modules, and `@scripts/` for
scripts instead of relative paths. These aliases are configured in
`tsconfig.json` and `vitest.config.ts`. Use the `node:` prefix for Node.js
built-in module imports. Keep relative imports in Vitest configuration
bootstrap files, which are loaded before Vitest's aliases apply.
AI coding agents should follow [AGENTS.md](AGENTS.md).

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

## Performance testing

### Wiki performance

Install [Grafana k6](https://grafana.com/docs/k6/latest/set-up/install-k6/)
and set `GITLAB_WIKI_PROJECT_ID` and `GITLAB_WIKI_TOKEN_READER` in `.env`.
Run `bun run test:performance:wiki` for the baseline or
`bun run test:performance:wiki comparison` for the second load profile.
Use a test Wiki with published pages and run these profiles outside CT.
Each run saves `summary.json` and the terminal output in `k6.log` under
`reports/performance/wiki/`.

### Repositories performance

Set `GITLAB_REPOSITORIES_TOKEN` in `.env` and run
`bun run test:performance:repositories [profile]` outside CT. Profiles:
`baseline` (5 req/s), `comparison` (20 req/s), `local` (20 req/s on loopback),
and `rate-limit-429` (429 abort check). Output goes to
`reports/performance/repositories/`.

## CI and Continuous Testing

CI runs typecheck, lint, and the unit suite with coverage. To generate CT
reports locally for one feature, run `bun run test:reports:<feature>`,
using `issues`, `labels`, `repositories`, or `wiki`.

The GitHub Actions CT workflow runs Wiki, Issues, Repositories and Labels
together with `bun run test:reports`. Each run writes a shared JUnit report,
HTML report and Pino log under `reports/ct/`. Configure the integration projects
and credentials for all four features before running the same command locally.
Shared CT checks that live settings are present before Vitest starts.
A missing setting fails the job and reports the variable name. The Labels
in-memory double is available for local/individual contract runs, but it does
not allow the shared `bun run test:reports` command to pass without the complete
live configuration.

Set the repository variable `VITEST_PARALLEL` to `true` to let CT run up to two
spec files at once. An unset variable or `false` uses a single worker.
A manual CT run can select `serial` or `parallel` to override the repository
setting for that run.

The CT test step sets `GITLAB_RETRY_LIMIT=2` to retry transient GitLab
responses, including HTTP 429 and 5xx, for methods supported by the client
(such as GET and PUT). Non-idempotent POST requests are not retried
automatically. Persistent errors still fail their tests after the retry limit.
The workflow also retries a rate-limited GitLab OpenAPI download, honoring
`Retry-After`, for up to five minutes. If GitLab still returns HTTP 429 after
the retries, the Issues and Wiki contract comparisons are warned and skipped;
the job continues.

Parallel CT runs Wiki CRUD on the main Wiki project and Wiki E2E on the project
configured in `GITLAB_WIKI_EMPTY_PROJECT_ID`. Both Wiki tokens need access to
that project, and the editor needs write access to its Wiki Git repository.
The empty-Wiki check runs before the integration suite and again after it.
Find those reports in `wiki-before/` and `wiki-after/` under the CT run directory.
Run the local Wiki isolation PoC separately from CT when both use the same projects.

Set the repository variable `VITEST_FAIL_FAST` to `true` to stop scheduling
tests after the first failure. The default is `false`, which keeps running
the selected tests. When running in parallel, work already in progress can
finish. The same setting can be passed as an environment variable locally.

To measure Wiki or Repositories API coverage from a completed run, run
`bun run coverage:wiki <execution.jsonl>` or `bun run coverage:repositories [execution.jsonl]`.
Use `bun run contract:wiki:check` or `bun run contract:repositories:check` to
compare the checked-in OpenAPI snapshot with GitLab, or `bun run contract:wiki`
/ `bun run contract:repositories` to refresh it for review. See
[Lab 6](wiki/labs/l6/l6.md) and [Lab 7](wiki/labs/l7/l7.md) for the execution
procedures and results.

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
bun run postman:env project-wiki
```

Run `bun run postman:env` with no argument to export all four environments.

Run a collection with Newman:

```sh
bunx newman run wiki/labs/l2/postman/alexis-lab2/alexis-project-labels.postman_collection.json -e reports/postman/project-labels.postman_environment.json
```

Use the environment that matches the collection: `project-labels`,
`project-issues`, `repositories` or `project-wiki`.
