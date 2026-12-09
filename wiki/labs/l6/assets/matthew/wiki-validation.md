# Project Wiki validation evidence

Local execution on December 6, 2026. The integration runs used the configured
GitLab test projects. The baseline was captured at commit `7c06b4d`, before
the Lab 6 changes.

| Run | Result | Wall time | HTTP responses |
| --- | --- | ---: | ---: |
| Baseline Wiki | 28 passed | 62.91 s | 146 |
| Lab 6 serial | 31 passed | 67.38 s | 164 |
| Lab 6 parallel | 31 passed | 69.47 s | 164 |

Both final runs recorded zero transport failures, HTTP 429 responses or HTTP
5xx responses. Pino's response timestamps and latencies show that smoke and
main-suite requests overlapped in the parallel run.

## Reproduce the comparison

```sh
for mode in serial parallel; do
  out="$PWD/reports/l6/wiki/${mode}-final"
  mkdir -p "$out"
  CT_REPORT_OUTPUT="$out" LOG_OUTPUT_DIR="$out/logs" \
    bun run "test:wiki:$mode" --config scripts/individual/vitest.ct-wiki.config.ts
  # Pass the execution.jsonl path printed by this run.
  # bun run coverage:wiki <path-to-execution.jsonl>
done
```

Each run writes `index.html`, `junit.xml` and the per-run Pino files. The
coverage command records 5 of 6 documented operations in both versions and
6 of 7 selected scenarios in the final run, up from 3 of 7 in the baseline.

`bun x vitest list tests/integration/wiki --no-staticParse` collects 31
executions for `--tagsFilter='wiki && regression'` and two for
`--tagsFilter='wiki && smoke'`. Using `--tagsFilter=regression`, the group
script's expression, also collects all 31 Wiki executions.

## Controlled failures

Fail-fast used a fixture override for one process:

```sh
GITLAB_WIKI_EMPTY_PROJECT_ID=invalid-fixture \
  bun run test:wiki:bail -t 'TC_WIKI_GET_005|TC_WIKI_GET_006'
```

The runner exited with code 1 after `TC_WIKI_GET_005` rejected the nonnumeric
ID. The second smoke case did not execute. The isolated log directory had no
`execution.jsonl` file.

The shared CT configuration was also checked with the same switch used in
TODOist. Both smoke cases were selected and given an invalid project ID so
their setup would fail before making any requests:

```sh
for mode in false true; do
  out="$(mktemp -d)"
  VITEST_FAIL_FAST="$mode" VITEST_PARALLEL=false \
    GITLAB_WIKI_PROJECT_ID=invalid-fixture \
    CT_REPORT_OUTPUT="$out" LOG_OUTPUT_DIR="$out/logs" \
    bun run test tests/integration/wiki/wiki-smoke.spec.ts \
      --config scripts/ct/vitest.ct.config.ts --reporter=json \
      --outputFile="$out/results.json"
done
```

With `false`, both cases reached setup and failed. With `true`,
`TC_WIKI_GET_005` failed and `TC_WIKI_GET_006` was pending in the JSON
report. Both runs exited with code 1 and produced no HTTP log.

A temporary offline Vitest probe used the two independent comparisons from
the rename test with failing inputs. Its output contained both assertion
messages and the log statement after the assertions:

```text
Reached the next step after both checks
AssertionError: New slug is listed: expected false to be true
AssertionError: Old slug is absent from the list: expected true to be false
```

Vitest exited with code 1. The intentionally failing probe was removed after
the run.

## Contract and unit coverage

`bun run contract:wiki:check` matched the extracted upstream contract to the
snapshot. `bun run lint` and `bun run typecheck` passed.

| Unit metric | Baseline | Lab 6 |
| --- | ---: | ---: |
| Tests passed | 120 | 124 |
| Framework statements | 93.26% | 93.26% |
| Framework branches | 86.79% | 87.45% |
| Framework functions | 96.09% | 96.09% |
| Framework lines | 94.21% | 94.21% |
| Got client branches | 80.00% | 100.00% (10/10) |

Run `bun run test:coverage` to regenerate the V8 report. The GitLab
integration runs and coverage above were collected locally.
