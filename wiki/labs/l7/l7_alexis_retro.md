# Lab 7 — Alexis Frene: retrospective and peer feedback

[Final presentation pack](l7_alexis_final.md)

## Meeting plan

| Item | Time | Owner |
| --- | ---: | --- |
| Each group shows its load results (endpoint, load, p50/p95, errors) | 5 min per group | All groups |
| Compare slowest requests and explain the differences | 15 min | All groups |
| Feedback on each group's framework | 5 min per group | All groups |
| Actions and owner for each action | 10 min | All groups |

Questions I will ask other groups: which API and endpoint, how many records,
which tool and runner (laptop or cloud), what p50 and p95 they saw, and
whether their API returned 429. Without the same method the numbers cannot be
compared.

## My feedback to my teammates

Constructive points, based on the code and the Lab 6 reports:

**Yeraldin — Issues.** The strongest analysis in the project: the API coverage
levels, the parameter gap table and the measurement of batched teardown are
concrete and repeatable. Next step: turn the 23 "possible now" parameters into
cases so the coverage level moves past TCL3, and keep the JSON coverage report
as a CT artifact so cuts can be compared over time.

**Maddock — Repositories.** Good isolation design: one branch per test, UUID
paths, teardown that reports failures. The blocker is access, not code: 19
write cases still get 403. Fix the token membership or point CT at a project
where the account can write, then keep the successful run as evidence.

**Matthew — Wiki.** Clear documentation and honest reporting, including the
cases that did not improve (parallel was slower). The schema work with the
OpenAPI snapshot and the Ajv/Zod split is well explained. Next step: finish
the revision and attachment fixtures, and record the first full GitHub Actions
run with all four features.

**General.** The four suites share the request manager, schemas and logging,
which makes the framework look like one product. The weak point is execution
evidence: several claims depend on local runs with credentials the team could
not always reproduce. A single commands page with the expected result of each
command would make the demo safer.

## Feedback I received

To complete during the meeting. Format: what was observed, what to change,
who does it, by when.

| From | Observation | Action | Owner | Due |
| --- | --- | --- | --- | --- |
| | | | | |
| | | | | |

## What I take from the lab

- Load numbers without percentiles are not useful: the average hid a 10 s
  timeout at 10 users.
- The same tool cannot do everything: Postman is the best demo tool for load,
  Vitest is the best tool for correctness, and a small probe joins them using
  the framework's own transport.
- Rate limits are part of the API contract. A client that ignores
  `Retry-After` makes the problem worse.

## Action items

| Action | Owner | Status |
| --- | --- | --- |
| Run the Postman performance matrix and save the three result screenshots | Alexis | Pending |
| Fill the cross-team comparison table after the meeting | Alexis | Pending |
| Ask the team to fix the Repositories write access (DEF-06) | Maddock | Open |
| Add a retry-with-backoff option that honours `Retry-After` | Alexis | Proposed |
| Put the load probe in CT as an optional manual job | Alexis | Proposed |
