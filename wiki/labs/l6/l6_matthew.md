# Lab 6 — Matthew · Project Wiki

[Lab 6 overview](l6.md) · [Lab 5 Wiki setup](../l5/l5_matthew.md) · [Validation evidence](assets/matthew/wiki-validation.md)

## Activity 1 — Coverage and end-to-end API testing

For API coverage, I matched successful HTTP responses from Pino's
`execution.jsonl` to the method and path pairs in the OpenAPI snapshot. The
second measure uses seven selected request scenarios. It counts a scenario
when the log shows its parameters and a successful response. The JUnit and
HTML reports show whether the test's assertions passed.

| Measure | Baseline | Lab 6 |
| --- | ---: | ---: |
| Documented operations with a successful response | 5/6 (83.3%) | 5/6 (83.3%) |
| Selected request scenarios with a successful response | 3/7 (42.9%) | 6/7 (85.7%) |

| Selected scenario | Baseline | Lab 6 |
| --- | --- | --- |
| List with content | Yes | Yes |
| List without content | Yes | Yes |
| Update content | Yes | Yes |
| Rename a page | — | Yes |
| Change format to AsciiDoc | — | Yes |
| Retrieve rendered HTML | — | Yes |
| Read a historical revision by SHA | — | — |

`TC_WIKI_E2E_003` creates a guide, renames it, reads it by its new slug, checks
the listing and deletes it. `TC_WIKI_E2E_004` converts Markdown to AsciiDoc,
checks the persisted source, asks GitLab to render the page as HTML and cleans
up afterward. The upload operation remains uncovered. The API stores uploads
in the Wiki repository, so this suite would need a disposable repository or a
verified way to remove those files. [Project Wiki API](https://docs.gitlab.com/api/wikis/)

The [smoke spec](../../../tests/integration/wiki/wiki-smoke.spec.ts) now provides two
read-only cases. Both smoke cases and the main Wiki cases carry `regression`, so
the group regression selector includes Wiki. The per-feature runners are
`bun run test:wiki:smoke` and `bun run test:wiki:regression`.

## Activity 2 — Response schemas

The project already uses Zod for local assertions and Ajv for validating
responses against JSON schemas. Zod keeps the local rules for summaries,
full pages and error bodies. Ajv validates successful page and list responses
against types extracted from GitLab's versioned OpenAPI document.

`bun run contract:wiki` downloads the public OpenAPI document and saves the
three project Wiki paths, their methods and the referenced schemas in
[the snapshot](../../../tests/contracts/wiki/gitlab-wiki.openapi.json). The
snapshot includes the upstream URL and a SHA-256 digest. The suite uses the
local file, and `bun run contract:wiki:check` checks for upstream drift without
updating it. CT runs this check in a separate step after the integration
suite. A difference fails the step so the changes can be reviewed before
refreshing the snapshot. The local check matched the saved version.
[GitLab OpenAPI](https://docs.gitlab.com/api/openapi/)

GitLab declares the list response as an array of basic page entities. For
`with_content=true`, the suite applies the full page entity to each item and
requires `content`. The summary case checks that the payload omits that field.
The local error schemas and the empty-body check for HTTP 204 cover those
responses separately. Two unit tests exercise missing content and an incorrect
metadata type.

## Activity 3 — Fail-fast and soft assertions

`bun run test:wiki:bail` uses `--bail=1` with file parallelism disabled. I
selected both smoke cases and set the empty-project ID to a nonnumeric value
for that process. The first case failed the fixture precondition, the second
did not execute, and the run emitted no HTTP log.

I also ran the two smoke cases locally with the shared CT configuration. With
`VITEST_FAIL_FAST=false`, both failed during setup. With `true`, the first
failed and Vitest marked the second as pending. [Commands and results](assets/matthew/wiki-validation.md#controlled-failures)

The rename test uses `expect.soft` to check the presence of the new slug and
the absence of the old one independently. A local probe made both comparisons
fail. Vitest reported both failures and reached the next statement. The real
case uses hard checks for HTTP status, schema and values required before
subsequent requests. The case fixture handles cleanup even if a check fails.
[Vitest soft assertions](https://vitest.dev/api/expect#soft)

## Activity 4 — Parallel execution

Both runs used the same Wiki CT configuration and GitLab fixtures.
`test:wiki:serial` runs files in sequence. `test:wiki:parallel` allows two
workers so the read-only smoke file can overlap with the main spec. Writes
still run in sequence because different pages in a project share a Git
repository. Each case owns its test slugs and performs its own cleanup.

| Run | Workers | Passed | Duration |
| --- | ---: | ---: | ---: |
| Serial | 1 | 31/31 | 67.38 s |
| Parallel | Up to 2 | 31/31 | 69.47 s |

The request log confirmed overlap between the two files. There were no
observed data collisions. The parallel run was 2.09 seconds slower in this
comparison. The smoke file makes two read requests, and the main file
accounts for most of the run.

During the first serial run, the list endpoint returned four pages even with
`per_page=1`. The smoke case now validates the summary response without
assuming GitLab enforces that limit. The timing table uses the runs after that change.
[Vitest parallelism](https://vitest.dev/guide/parallelism)

## Activity 5 — Framework review

| Area | Review |
| --- | --- |
| Execution | Wiki tests use a per-case fixture and send real HTTP through the Request Manager. The smoke tests only read pages. The main suite covers create, read, update, delete, authorization and the E2E flows. |
| Debug | Run `bun run test:wiki -t TC_WIKI_E2E_003` to isolate a case. Pino events include case ID, endpoint, method, status, latency and transport failures. |
| Reports | Vitest produces JUnit and HTML through the Wiki CT config. The JSONL log provides the request data for API coverage. The JSON and Markdown summaries report the run totals. |
| CI | The workflow installs locked dependencies, checks TypeScript and lint, runs V8 on the unit suite and uploads JUnit and coverage. |
| CT | Shared CT checks the live settings for all four features before starting Vitest. It supports serial and parallel runs and is configured to upload available reports even after a test failure. The timings above come from local Wiki runs. A GitHub Actions run with all four features is still pending. |
| Follow-up | Attachment cleanup and revision-SHA fixtures remain open coverage items. A dedicated Wiki project per writer would be needed to measure parallel writes without sharing the wiki repository. |

### Follow-through on Lab 5 feedback

I reran unit coverage on the current baseline, then added direct tests for the
Got factory. The cases assert the fallback URL, absence of a token when none is
configured, environment-driven retry and the request profile overrides.
The baseline passed 120 unit tests. The Lab 6 run passed 124. Aggregate branch
coverage went from 86.79% to 87.45%, and line coverage remained at 94.21%.
Branch coverage for `src/core/client.ts` went from 80% to 100% (10 of 10).

The [validation notes](assets/matthew/wiki-validation.md) include the baseline
commit, the commands for both integration runs and the output from the
controlled assertion failures.
