import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  IssueContext,
  expectGitLabError,
  expectValidIssue,
  liveIssues,
  loadCsvEdgeCases,
  loadDynamicJsonDatasets,
} from '@tests/support/issues/issues.ts';

// Every row of the JSON and CSV datasets becomes a real POST to GitLab.
// Field checks use expect.soft, so one run shows every wrong field of an
// issue instead of stopping at the first one.
const datasets = loadDynamicJsonDatasets();
const csvRows = loadCsvEdgeCases();

describe.skipIf(!liveIssues.ready)(
  'Issues API - create from datasets (live GitLab)',
  { tags: ['issues'], timeout: 60_000 },
  () => {
    const ctx = new IssueContext('create');

    beforeAll(async () => {
      await ctx.init();
    }, 60_000);

    // Teardown per test: whatever the test created is deleted right after it.
    afterEach(async () => {
      const summary = await ctx.cleanupTracked();
      expect(summary.failed).toEqual([]);
    }, 60_000);

    afterAll(async () => {
      await ctx.sweep();
    }, 60_000);

    const labelsOf = (labels?: string) =>
      (labels ? labels.split(',').map((label) => label.trim()) : []).concat(ctx.runLabel);

    for (const row of datasets.positive_boundary_cases) {
      it(
        `${row.case_id}: creates an issue - ${row.description_scenario}`,
        { tags: ['boundary', 'functional', 'regression'] },
        async () => {
          const response = await ctx.create(row.payload, row.case_id);
          expect(response.statusCode, JSON.stringify(response.body)).toBe(row.expected_status);
          const issue = expectValidIssue(response.body);

          expect.soft(issue.title).toBe(row.payload.title);
          expect.soft(issue.description ?? null).toBe(row.payload.description ?? null);
          expect.soft(issue.state).toBe('opened');
          expect.soft(issue.project_id).toBe(ctx.projectNumericId);
          expect.soft(issue.confidential).toBe(row.payload.confidential ?? false);
          expect.soft([...issue.labels].sort()).toEqual(labelsOf(row.payload.labels).sort());
          if (row.payload.issue_type) {
            expect.soft((response.body as { issue_type?: string }).issue_type).toBe(
              row.payload.issue_type,
            );
          }
        },
      );
    }

    for (const row of datasets.negative_edge_cases) {
      it(
        `${row.case_id}: ${row.description_scenario}`,
        { tags: ['negative', 'regression'] },
        async () => {
          const response = await ctx.create(row.payload, row.case_id);
          if (row.sanitization_check) {
            // GitLab stores the text as it is and escapes it when it renders
            // the page, so the API gives back the original string.
            expect(response.statusCode).toBe(201);
            const issue = expectValidIssue(response.body);
            expect.soft(issue.description).toBe(row.payload.description);
            return;
          }
          const pattern = row.expected_error ? new RegExp(row.expected_error, 'i') : undefined;
          expectGitLabError(response, row.expected_status, pattern);
        },
      );
    }

    for (const row of csvRows) {
      it(
        `${row.case_id}: CSV row - ${row.validation_rule}`,
        { tags: ['boundary', 'regression'] },
        async () => {
          const response = await ctx.create(
            {
              title: row.title,
              description: row.description,
              labels: row.labels,
              confidential: row.confidential,
            },
            row.case_id,
          );
          expect(response.statusCode, JSON.stringify(response.body)).toBe(row.expected_status);
          if (row.expected_status !== 201) {
            expectGitLabError(response, row.expected_status);
            return;
          }
          const issue = expectValidIssue(response.body);
          expect.soft(issue.title).toBe(row.title);
          expect.soft(issue.state).toBe('opened');
          expect.soft(issue.confidential).toBe(row.confidential);
          expect.soft([...issue.labels].sort()).toEqual(labelsOf(row.labels).sort());
        },
      );
    }
  },
);
