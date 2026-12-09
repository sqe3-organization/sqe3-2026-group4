import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  IssueContext,
  expectGitLabError,
  expectValidIssue,
  expectValidIssueList,
  liveIssues,
} from '@tests/support/issues/issues.ts';
import {
  IssueWithLabelDetailsSchema,
  type Issue,
} from '@/domains/issues/issue.schema.ts';

// Two fixtures are created once for the whole file: one opened and one closed
// and confidential. Every query is filtered by the run label, so issues from
// other files (or other people) in the project do not change the results.
describe.skipIf(!liveIssues.ready)(
  'Issues API - list and read (live GitLab)',
  { tags: ['issues'], timeout: 60_000 },
  () => {
    const ctx = new IssueContext('read');
    let opened: Issue;
    let closed: Issue;
    const iids = (body: unknown) => (body as Issue[]).map((issue) => issue.iid).sort();

    beforeAll(async () => {
      await ctx.init();
      const first = await ctx.create({ title: 'Read fixture A opened' }, 'SETUP');
      const second = await ctx.create(
        { title: 'Read fixture B closed', confidential: true },
        'SETUP',
      );
      expect(first.statusCode).toBe(201);
      expect(second.statusCode).toBe(201);
      opened = first.body as Issue;
      closed = second.body as Issue;
      const close = await ctx.update(closed.iid, { state_event: 'close' }, 'SETUP');
      expect(close.statusCode).toBe(200);
    }, 60_000);

    afterAll(async () => {
      await ctx.sweep();
    }, 60_000);

    it(
      'TC_ISSUE_READ_001: lists the project issues and the list matches both schemas',
      { tags: ['smoke', 'functional', 'regression'] },
      async () => {
        const response = await ctx.list({}, 'TC_ISSUE_READ_001');
        expect(response.statusCode).toBe(200);
        expect(response.headers['content-type']).toContain('application/json');
        expect(response.headers['x-page']).toBe('1');
        expect(response.headers['x-per-page']).toBe('20');
        expectValidIssueList(response.body);
      },
    );

    it.each([
      { state: 'opened', expected: () => [opened.iid] },
      { state: 'closed', expected: () => [closed.iid] },
      { state: 'all', expected: () => [opened.iid, closed.iid].sort() },
    ])(
      'TC_ISSUE_READ_002: filters by state=$state',
      { tags: ['functional', 'regression'] },
      async ({ state, expected }) => {
        const response = await ctx.list(
          { labels: ctx.runLabel, state },
          'TC_ISSUE_READ_002',
        );
        expect(response.statusCode).toBe(200);
        expect(iids(response.body)).toEqual(expected());
      },
    );

    it.each([
      { confidential: true, expected: () => [closed.iid] },
      { confidential: false, expected: () => [opened.iid] },
    ])(
      'TC_ISSUE_READ_003: filters by confidential=$confidential',
      { tags: ['functional', 'regression'] },
      async ({ confidential, expected }) => {
        const response = await ctx.list(
          { labels: ctx.runLabel, state: 'all', confidential },
          'TC_ISSUE_READ_003',
        );
        expect(response.statusCode).toBe(200);
        expect(iids(response.body)).toEqual(expected());
      },
    );

    it(
      'TC_ISSUE_READ_004: searches by text in the title',
      { tags: ['functional', 'regression'] },
      async () => {
        const response = await ctx.list(
          { labels: ctx.runLabel, state: 'all', search: 'fixture B', in: 'title' },
          'TC_ISSUE_READ_004',
        );
        expect(response.statusCode).toBe(200);
        expect(iids(response.body)).toEqual([closed.iid]);
      },
    );

    it(
      'TC_ISSUE_READ_005: paginates one issue per page',
      { tags: ['boundary', 'regression'] },
      async () => {
        const response = await ctx.list(
          { labels: ctx.runLabel, state: 'all', per_page: 1, page: 2 },
          'TC_ISSUE_READ_005',
        );
        expect(response.statusCode).toBe(200);
        expect(response.body).toHaveLength(1);
        expect(response.headers['x-page']).toBe('2');
        expect(response.headers['x-total']).toBe('2');
        expect(response.headers['x-total-pages']).toBe('2');
      },
    );

    it.each(['asc', 'desc'])(
      'TC_ISSUE_READ_006: orders by title %s',
      { tags: ['functional', 'regression'] },
      async (sort) => {
        const response = await ctx.list(
          { labels: ctx.runLabel, state: 'all', order_by: 'title', sort },
          'TC_ISSUE_READ_006',
        );
        expect(response.statusCode).toBe(200);
        const titles = (response.body as Issue[]).map((issue) => issue.title);
        const ordered = [...titles].sort();
        expect(titles).toEqual(sort === 'asc' ? ordered : ordered.reverse());
      },
    );

    it(
      'TC_ISSUE_READ_007: returns label objects with with_labels_details=true',
      { tags: ['functional', 'regression'] },
      async () => {
        const response = await ctx.list(
          { labels: ctx.runLabel, state: 'all', with_labels_details: true },
          'TC_ISSUE_READ_007',
        );
        expect(response.statusCode).toBe(200);
        const [first] = IssueWithLabelDetailsSchema.array().parse(response.body);
        expect(first?.labels.map((label) => label.name)).toContain(ctx.runLabel);
      },
    );

    it(
      'TC_ISSUE_READ_012: with_labels_details=false keeps labels as plain names',
      { tags: ['functional', 'regression'] },
      async () => {
        const response = await ctx.list(
          { labels: ctx.runLabel, state: 'all', with_labels_details: false },
          'TC_ISSUE_READ_012',
        );
        expect(expectValidIssueList(response.body)[0]?.labels).toContain(ctx.runLabel);
      },
    );

    it(
      'TC_ISSUE_READ_008: filters by a list of iids',
      { tags: ['functional', 'regression'] },
      async () => {
        const response = await ctx.list(
          { 'iids[]': opened.iid, state: 'all' },
          'TC_ISSUE_READ_008',
        );
        expect(response.statusCode).toBe(200);
        expect(iids(response.body)).toEqual([opened.iid]);
      },
    );

    it(
      'TC_ISSUE_READ_009: reads one issue by iid',
      { tags: ['smoke', 'functional', 'regression'] },
      async () => {
        const response = await ctx.get(closed.iid, 'TC_ISSUE_READ_009');
        expect(response.statusCode).toBe(200);
        const issue = expectValidIssue(response.body);
        expect(issue).toMatchObject({
          iid: closed.iid,
          title: 'Read fixture B closed',
          state: 'closed',
          confidential: true,
          project_id: ctx.projectNumericId,
        });
        expect(issue.closed_at).not.toBeNull();
      },
    );

    it(
      'TC_ISSUE_READ_010: answers 404 for an iid that does not exist',
      { tags: ['negative', 'regression'] },
      async () => {
        const response = await ctx.get(999_999_999, 'TC_ISSUE_READ_010');
        expectGitLabError(response, 404, /404 Not found/i);
      },
    );

    it.each<{ query: Record<string, string>; message: RegExp }>([
      { query: { state: 'finished' }, message: /state does not have a valid value/ },
      { query: { order_by: 'colour' }, message: /order_by does not have a valid value/ },
      { query: { sort: 'up' }, message: /sort does not have a valid value/ },
    ])(
      'TC_ISSUE_READ_011: rejects $query with 400',
      { tags: ['negative', 'regression'] },
      async ({ query, message }) => {
        const response = await ctx.list(query, 'TC_ISSUE_READ_011');
        expectGitLabError(response, 400, message);
      },
    );
  },
);
