# Lab 4 — Framework architecture

[Back to Lab 4](l4.md)

## Architecture

```mermaid
flowchart TD
  subgraph tests["Test layer — tests/"]
    specs["Vitest specs and assertions"]
    fixtures["Fixtures, datasets and cleanup"]
    specs --> fixtures
  end
  subgraph domains["Business layer — src/domains/"]
    endpoints["Wiki, Issues, Labels and Repositories endpoints"]
    schemas["Feature response schemas"]
  end
  subgraph core["Core layer — src/core/"]
    manager["Singleton RequestManager"]
    client["Got client"]
    env["GitLab configuration"]
    logger["Pino logger"]
    reports["Log reports"]
    manager --> client
    client --> env
    manager --> logger
    logger --> reports
  end
  fixtures --> endpoints
  specs --> endpoints
  fixtures --> schemas
  specs --> schemas
  fixtures --> manager
  specs --> manager
  client -->|"HTTP"| gitlab["GitLab REST API"]
```

| Layer | Responsibility |
| --- | --- |
| Test | `tests/unit/` validates the shared core. `tests/integration/` defines feature scenarios and assertions. `tests/support/` manages fixtures, data and cleanup, and `tests/setup/` prepares the environment and per-run log path. |
| Business | `src/domains/` groups endpoint builders and Zod response schemas by feature, including Labels routes and schemas. |
| Core | `src/core/` configures Got, sends requests through the shared `RequestManager`, records Pino events and summarizes the execution log. |

Wiki, Issues and Repositories dispatch HTTP requests through the shared
`RequestManager`. Labels is dual-mode: with `GITLAB_LABELS_PROJECT_ID` and
`GITLAB_TOKEN_EDITOR` it dispatches every case through the shared
`RequestManager` to GitLab, and without them it uses a deterministic in-memory
double. Both modes use the Labels domain routes and response schemas. Live
labels use unique UUID-prefixed names and remove every created label during
teardown.

## Folder structure

```text
src/
├── core/                    # Environment, HTTP client, request manager, logs and reports
└── domains/
    ├── issues/              # Issue routes and schemas
    ├── labels/              # Label routes and schemas
    ├── repositories/        # Repository routes and schemas
    └── wiki/                # Wiki routes and schemas
tests/
├── data/
├── integration/
├── setup/
├── support/
└── unit/
```
