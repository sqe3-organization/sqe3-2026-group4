# Lab 4 — Alexis Frene: Project Labels

[Group lab](l4.md) · [Lab 3](../l3/l3_alexis.md)

This report documents the Project labels contribution using the current
framework structure under `src/core`, `src/domains` and `tests`.

## Activity 1 — Architecture, structure and configuration

The Labels suite uses the shared framework layers documented in the
[architecture diagram](architecture.md#architecture): Vitest tests and
fixtures, domain schemas, the core request manager, the Got client and the
Pino/reporting layer. The label response contracts are defined in
[`src/domains/labels/label.schema.ts`](../../../src/domains/labels/label.schema.ts).

The test data is kept in `tests/data/labels/labels-dynamic-datasets.json` and is
validated before use by `tests/support/labels/labels-datasets.ts`. Credentials and
project IDs remain outside the repository in `.env` or Postman environments.
Oxlint is the repository linter and the shared `package.json` scripts provide
the execution commands.

## Activity 2 — Singleton request manager

The Singleton is implemented by [`RequestManager`](../../../src/core/request-manager.ts),
which has a private constructor, a static `getInstance()` method and the
shared `requestManager` export. `TC_LABEL_L4_001` verifies that repeated calls
return the same instance.

At the time of Lab 4, the Labels cases used a deterministic in-memory contract
double so they could run without credentials. Lab 6 added Label endpoint
builders and a credential-gated live check through the shared request manager;
see [Alexis's Lab 6 report](../l6/l6_alexis.md).

## Activity 3 — Logging and reports

The Labels hooks use `logTestStep` to record setup, fixture creation and
teardown events. The shared logger records safe metadata only:

- `INFO`: setup steps and successful HTTP responses.
- `WARN`: expected 4xx responses and other warnings.
- `ERROR`: 5xx responses and transport failures.

Vitest creates `execution.jsonl`; `log-reporter.ts` generates
`execution-report.json` and `execution-report.md` for runs that emit events.
Tokens, cookies and request payload secrets are not written to the logs.

## Activity 4 — Test context, datasets and GenAI procedure

Each Labels case receives a fresh `LabelApiDouble` in `beforeEach`. A UUID
keeps names unique, and `afterEach` removes only resources created by the
current test. The dynamic JSON file contains four create variants and four
update variants. Zod rejects missing or unsupported fields before execution.

Prompt used to create the initial dataset:

```text
Generate a JSON dataset for a TypeScript Vitest contract suite for the GitLab
Project labels REST API v4. Return an object with create and update arrays.
Create four distinct synthetic rows per array. Every create row must contain
name, color and description. Every update row must contain name, color and
description. Use valid six-digit hexadecimal colors or CSS color names, include
one Unicode description, and include boundary-oriented names such as archived
or priority-zero without adding fields that the existing assertions do not
support. Return valid JSON only. Do not include tokens, project IDs, URLs or
undocumented API limits.
```

The generated rows were reviewed against the TypeScript input type, validated
with Zod, executed by the suite and cleaned up after each case.

## Activity 5 — Written tests, layers and validation

The historical Lab 4 suite had 21 contract tests. Its single spec has since
been split into read, mutation, lifecycle and live files. Run the current
integration suite with `bun run test:labels:serial`.

This result is local contract evidence, not a live GitLab execution result. A
live run still requires a dedicated project, manager token and reader token.
