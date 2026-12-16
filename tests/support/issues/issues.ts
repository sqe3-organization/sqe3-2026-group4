import { readFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import type { Got, Response } from 'got';
import { expect } from 'vitest';
import { createGitLabClient } from '@/core/client.ts';
import { runWithConcurrency } from '@/core/concurrency.ts';
import { environment } from '@/core/env.ts';
import { readGitLabError, type GitLabError } from '@/core/gitlab-error.ts';
import { logTestStep } from '@/core/logger.ts';
import { ContractValidator, loadContract } from '@/core/openapi-contract.ts';
import { requestManager } from '@/core/request-manager.ts';
import { issueEndpoints } from '@/domains/issues/issue.endpoints.ts';
import {
  IssueErrorSchema,
  IssueListSchema,
  IssueSchema,
  type Issue,
} from '@/domains/issues/issue.schema.ts';

// ---------------------------------------------------------------------------
// Datasets
// ---------------------------------------------------------------------------

export interface DynamicJsonCase {
  case_id: string;
  description_scenario: string;
  payload: {
    title?: string;
    description?: string;
    labels?: string;
    confidential?: boolean;
    issue_type?: string;
  };
  expected_status: number;
  expected_error?: string;
  sanitization_check?: boolean;
}

export interface CsvEdgeCase {
  case_id: string;
  title: string;
  description: string;
  labels: string;
  confidential: boolean;
  expected_status: number;
  validation_rule: string;
}

export function loadDynamicJsonDatasets(): {
  positive_boundary_cases: DynamicJsonCase[];
  negative_edge_cases: DynamicJsonCase[];
} {
  const filePath = resolve('tests/data/issues/issues-dynamic-datasets.json');
  return JSON.parse(readFileSync(filePath, 'utf-8'));
}

// Splits one CSV line. A quoted value can contain commas, and "" inside quotes
// is an escaped quote (the Lab 5 version kept both quotes in the title).
export function splitCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quoted && char === '"' && line[i + 1] === '"') {
      current += '"';
      i++;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      values.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  values.push(current);
  return values.map((value) => value.trim());
}

export function loadCsvEdgeCases(): CsvEdgeCase[] {
  const filePath = resolve('tests/data/issues/issues-edge-cases.csv');
  const [header, ...rows] = readFileSync(filePath, 'utf-8').trim().split('\n');
  if (!header) return [];
  return rows.map((line) => {
    const [caseId, title, description, labels, confidential, status, rule] =
      splitCsvLine(line);
    return {
      case_id: caseId ?? '',
      title: title ?? '',
      description: description ?? '',
      labels: labels ?? '',
      confidential: confidential === 'true',
      expected_status: Number(status),
      validation_rule: rule ?? '',
    };
  });
}

// ---------------------------------------------------------------------------
// Schema checks: Zod (our contract) + Ajv against GitLab's OpenAPI document
// ---------------------------------------------------------------------------

export const ISSUES_CONTRACT_PATH = 'tests/contracts/issues/gitlab-issues.openapi.json';

// Fields that must always come back in an issue and can never be null.
export const CORE_ISSUE_FIELDS = [
  'id',
  'iid',
  'project_id',
  'title',
  'state',
  'created_at',
  'updated_at',
  'labels',
  'author',
  'confidential',
  'web_url',
];

const contract = new ContractValidator(loadContract(ISSUES_CONTRACT_PATH), {
  APIEntitiesIssue: CORE_ISSUE_FIELDS,
  APIEntitiesIssueDetails: CORE_ISSUE_FIELDS,
});

export function expectContract(
  schemaName: string,
  body: unknown,
  options: { list?: boolean } = {},
): void {
  const result = contract.validate(schemaName, body, options);
  expect(result.errors, `response does not match ${schemaName}`).toEqual([]);
}

export function expectValidIssue(body: unknown, schemaName = 'APIEntitiesIssueDetails'): Issue {
  expectContract(schemaName, body);
  return IssueSchema.parse(body);
}

export function expectValidIssueList(body: unknown): Issue[] {
  expectContract('APIEntitiesIssue', body, { list: true });
  return IssueListSchema.parse(body);
}

export function expectGitLabError(
  response: Response<unknown>,
  status: number,
  message?: RegExp,
): GitLabError {
  expect(response.statusCode).toBe(status);
  expect(response.headers['content-type']).toContain('application/json');
  IssueErrorSchema.parse(response.body);
  const error = readGitLabError(response.statusCode, response.body);
  expect(error).toBeDefined();
  if (message) expect(error?.message).toMatch(message);
  return error as GitLabError;
}

// ---------------------------------------------------------------------------
// Live context
// ---------------------------------------------------------------------------

export const liveIssues = {
  projectId: environment.gitlabIssuesProjectId ?? '',
  token: environment.gitlabIssuesToken ?? '',
  foreignProjectId: environment.gitlabForeignProjectId || '278964',
  foreignIssueIid: Number(environment.gitlabForeignIssueIid || 1),
  get ready(): boolean {
    return this.projectId !== '' && this.token !== '';
  },
};

if (!liveIssues.ready) {
  console.warn(
    'Issues live suite skipped: set GITLAB_ISSUES_PROJECT_ID and GITLAB_ISSUES_TOKEN (see .env.example).',
  );
}

type Query = Record<string, string | number | boolean>;

// The shared client waits 10 s. From the GitHub runner GitLab sometimes takes
// longer than that, and a CT run failed only because of it.
const ISSUES_TIMEOUT_MS = 30_000;

export interface CleanupSummary {
  removed: number;
  failed: number[];
  durationMs: number;
}

export class IssueContext {
  readonly runLabel: string;
  readonly project: string;
  projectNumericId = 0;
  readonly owner: Got;
  readonly invalidToken: Got;
  readonly anonymous: Got;
  private readonly created = new Set<number>();

  // `scope` goes into the run label so each spec file only sees and deletes
  // its own issues, also when the files run in parallel.
  constructor(scope: string) {
    this.runLabel = `sqe3-l6-${scope}-${Date.now().toString(36)}`;
    this.project = encodeURIComponent(liveIssues.projectId);
    const timeoutMs = ISSUES_TIMEOUT_MS;
    this.owner = createGitLabClient({ token: liveIssues.token, timeoutMs });
    this.invalidToken = createGitLabClient({ token: 'glpat-invalid-on-purpose', timeoutMs });
    this.anonymous = createGitLabClient({ token: '', timeoutMs });
  }

  async init(): Promise<void> {
    const response = await requestManager.request<{ id: number }>(
      'GET',
      `projects/${this.project}`,
      { client: this.owner, testCase: 'SETUP' },
    );
    if (response.statusCode !== 200) {
      throw new Error(
        `Cannot open project ${liveIssues.projectId} with the owner token (HTTP ${response.statusCode})`,
      );
    }
    this.projectNumericId = response.body.id;
    logTestStep(
      'SETUP',
      `Project ${liveIssues.projectId} (id ${this.projectNumericId}), run label ${this.runLabel}`,
    );
  }

  withRunLabel(labels?: string): string {
    return [labels, this.runLabel].filter(Boolean).join(',');
  }

  async create(
    payload: Record<string, unknown>,
    testCase: string,
  ): Promise<Response<Issue | Record<string, unknown>>> {
    const json = { ...payload, labels: this.withRunLabel(payload.labels as string | undefined) };
    const response = await requestManager.request<Issue>(
      'POST',
      issueEndpoints.issues(this.project),
      { client: this.owner, json, testCase },
    );
    const iid = (response.body as Issue | undefined)?.iid;
    if (response.statusCode === 201 && iid) this.created.add(iid);
    return response;
  }

  get(iid: number, testCase: string, client = this.owner) {
    return requestManager.request<Issue | Record<string, unknown>>(
      'GET',
      issueEndpoints.issue(this.project, iid),
      { client, testCase },
    );
  }

  list(query: Query, testCase: string, client = this.owner) {
    return requestManager.request<Issue[] | Record<string, unknown>>(
      'GET',
      issueEndpoints.issues(this.project),
      { client, testCase, searchParams: query },
    );
  }

  update(iid: number, payload: Record<string, unknown>, testCase: string) {
    return requestManager.request<Issue | Record<string, unknown>>(
      'PUT',
      issueEndpoints.issue(this.project, iid),
      { client: this.owner, json: payload, testCase },
    );
  }

  async remove(iid: number, testCase: string, client = this.owner) {
    const response = await requestManager.request(
      'DELETE',
      issueEndpoints.issue(this.project, iid),
      { client, testCase },
    );
    if (response.statusCode === 204) this.created.delete(iid);
    return response;
  }

  tracked(): number[] {
    return [...this.created];
  }

  // Deletes what the tests created, five requests at a time by default.
  async cleanupTracked(testCase = 'TEARDOWN', limit = 5): Promise<CleanupSummary> {
    const iids = this.tracked();
    const start = performance.now();
    const results = await runWithConcurrency(iids, limit, (iid) => this.remove(iid, testCase));
    const failed = iids.filter((_, index) => {
      const result = results[index];
      return result?.status !== 'fulfilled' || ![204, 404].includes(result.value.statusCode);
    });
    for (const iid of iids) if (!failed.includes(iid)) this.created.delete(iid);
    const summary = {
      removed: iids.length - failed.length,
      failed,
      durationMs: Math.round(performance.now() - start),
    };
    if (iids.length > 0) {
      logTestStep(
        testCase,
        `Removed ${summary.removed}/${iids.length} issues in ${summary.durationMs} ms` +
          (failed.length ? `, could not remove: ${failed.join(', ')}` : ''),
      );
    }
    return summary;
  }

  // Last safety net: anything still carrying this run's label (for example an
  // issue from a test that crashed before tracking it) is deleted, and then
  // the label that GitLab created on the fly is removed too.
  async sweep(): Promise<void> {
    const leftovers = await this.list(
      { labels: this.runLabel, state: 'all', per_page: 100 },
      'TEARDOWN_SWEEP',
    );
    if (Array.isArray(leftovers.body)) {
      for (const issue of leftovers.body as Issue[]) this.created.add(issue.iid);
    }
    await this.cleanupTracked('TEARDOWN_SWEEP');
    const label = await requestManager.request(
      'DELETE',
      `projects/${this.project}/labels/${encodeURIComponent(this.runLabel)}`,
      { client: this.owner, testCase: 'TEARDOWN_SWEEP' },
    );
    logTestStep('TEARDOWN_SWEEP', `Label ${this.runLabel} removed (HTTP ${label.statusCode})`);
  }
}
