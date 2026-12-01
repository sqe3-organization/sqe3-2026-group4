# Lab 4 — Maddock García: Project Repositories

[Group lab](l4.md) · [Lab 2](../l2/l2_maddock.md)

## Activity 1 — Architecture, structure and configuration

The Repositories contribution is separated into endpoint builders and runtime
schemas under `src/domains/repositories/`. The integration suite is located at
[`tests/integration/repositories.spec.ts`](../../../tests/integration/repositories.spec.ts).
It uses the shared Got client factory with an editor client, an anonymous
client and an invalid-token client.

Repository configuration is supplied through `.env`: project ID, revision,
README blob SHA, private project ID and intentionally missing resource values.
No token or private project identifier is committed.

## Activity 2 — Shared framework patterns

At the time of this Lab 4 report, the repository tests were read-only and used
the shared Got client directly. The later Lab 5 implementation routes
Repositories requests through the Singleton `RequestManager` and adds
branch-isolated file CRUD with teardown; see [Maddock's Lab 5 report](../l5/l5_maddock.md).

## Activity 3 — Logging and reports

The repository tests validate HTTP status, response content type, tree/blob
schemas, anonymous access, invalid authentication and recovery after negative
requests. The framework-level logging and report generation is centralized in
`src/core/logger.ts` and `src/core/log-reporter.ts`, so the same report format
is used by the features that dispatch through the shared request manager.

## Activity 4 — Test maintenance and data integrity

The repository suite covers 16 checks: editor authentication, shallow and
recursive tree listing, path and pagination behavior, blob metadata and raw
content, public versus private access, invalid resources and one immutable
end-to-end read flow. SHA-1 verification prevents a response from being
accepted only because it returned HTTP 200.

## Activity 5 — Validation status

The automated checks are implemented. Live execution depends on a configured
editor token and repository values that contain the expected README and docs
tree. The suite must be reported as **implemented; live verification pending
credentials**, rather than as a passed live run.
