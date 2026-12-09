import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { logTestStep } from '@/core/logger.ts';
import { requestManager } from '@/core/request-manager.ts';
import type { Issue } from '@/domains/issues/issue.schema.ts';
import {
  IssueContext,
  expectGitLabError,
  expectValidIssue,
  expectValidIssueList,
  liveIssues,
} from '@tests/support/issues/issues.ts';

// End-to-end flows. Each test does the whole flow by itself (in Lab 5 the
// steps were separate tests that shared one issue, so with --bail or in a
// different order the later steps broke for no real reason).
describe.skipIf(!liveIssues.ready)(
  'Issues API - end-to-end flows (live GitLab)',
  { tags: ['issues', 'e2e'], timeout: 120_000 },
  () => {
    const ctx = new IssueContext('flow');

    beforeAll(async () => {
      await ctx.init();
    }, 60_000);

    afterEach(async () => {
      const summary = await ctx.cleanupTracked();
      expect(summary.failed).toEqual([]);
    }, 60_000);

    afterAll(async () => {
      await ctx.sweep();
    }, 60_000);

    it(
      'TC_ISSUE_E2E_001: create, read, edit, close, reopen and delete an issue',
      { tags: ['smoke', 'functional', 'regression'] },
      async () => {
        const id = 'TC_ISSUE_E2E_001';
        const created = await ctx.create(
          { title: 'Login button does nothing', description: 'Steps: open /login, click', labels: 'bug' },
          id,
        );
        expect(created.statusCode).toBe(201);
        const issue = expectValidIssue(created.body);
        logTestStep(id, `created iid=${issue.iid}`);

        const read = await ctx.get(issue.iid, id);
        expect(read.statusCode).toBe(200);
        expect(expectValidIssue(read.body).title).toBe('Login button does nothing');

        const edited = await ctx.update(
          issue.iid,
          { title: 'Login button does nothing on Firefox', add_labels: 'triage' },
          id,
        );
        expect(edited.statusCode).toBe(200);
        const afterEdit = expectValidIssue(edited.body);
        expect(afterEdit.title).toBe('Login button does nothing on Firefox');
        expect(afterEdit.labels).toEqual(expect.arrayContaining(['bug', 'triage']));

        const reread = await ctx.get(issue.iid, id);
        expect((reread.body as Issue).title).toBe('Login button does nothing on Firefox');

        const closedResponse = await ctx.update(issue.iid, { state_event: 'close' }, id);
        expect(closedResponse.statusCode).toBe(200);
        expect(expectValidIssue(closedResponse.body).state).toBe('closed');

        const closedList = await ctx.list({ labels: ctx.runLabel, state: 'closed' }, id);
        expect(expectValidIssueList(closedList.body).map((i) => i.iid)).toEqual([issue.iid]);

        const reopened = await ctx.update(issue.iid, { state_event: 'reopen' }, id);
        expect(expectValidIssue(reopened.body).state).toBe('opened');

        const removed = await ctx.remove(issue.iid, id);
        expect(removed.statusCode).toBe(204);
        expectGitLabError(await ctx.get(issue.iid, id), 404, /404 Not found/i);
      },
    );

    it(
      'TC_ISSUE_E2E_002: moves an issue between labels and makes it confidential',
      { tags: ['functional', 'regression'] },
      async () => {
        const id = 'TC_ISSUE_E2E_002';
        const created = await ctx.create({ title: 'Typo on the pricing page', labels: 'docs,triage' }, id);
        expect(created.statusCode).toBe(201);
        const { iid } = created.body as Issue;

        const updated = await ctx.update(
          iid,
          { remove_labels: 'triage', add_labels: 'ready', confidential: true, issue_type: 'incident' },
          id,
        );
        expect(updated.statusCode).toBe(200);
        const issue = expectValidIssue(updated.body);
        expect.soft([...issue.labels].sort()).toEqual(['docs', 'ready', ctx.runLabel].sort());
        expect.soft(issue.confidential).toBe(true);
        expect.soft((updated.body as { issue_type?: string }).issue_type).toBe('incident');

        const found = await ctx.list(
          { labels: `${ctx.runLabel},ready`, confidential: true, issue_type: 'incident' },
          id,
        );
        expect((found.body as Issue[]).map((i) => i.iid)).toEqual([iid]);
      },
    );

    it(
      'TC_ISSUE_E2E_003: rejects wrong updates without changing the issue',
      { tags: ['negative', 'regression'] },
      async () => {
        const id = 'TC_ISSUE_E2E_003';
        const created = await ctx.create({ title: 'Original title' }, id);
        const { iid } = created.body as Issue;

        expectGitLabError(
          await ctx.update(iid, { state_event: 'archive' }, id),
          400,
          /state_event does not have a valid value/,
        );
        expectGitLabError(await ctx.update(iid, {}, id), 400, /at least one parameter must be provided/);
        expectGitLabError(await ctx.update(999_999_999, { title: 'x' }, id), 404, /404 Not found/i);

        const after = await ctx.get(iid, id);
        expect((after.body as Issue).title).toBe('Original title');
        expect((after.body as Issue).state).toBe('opened');
      },
    );

    it(
      'TC_ISSUE_E2E_004: deleting twice answers 404 the second time',
      { tags: ['negative', 'regression'] },
      async () => {
        const id = 'TC_ISSUE_E2E_004';
        const created = await ctx.create({ title: 'Delete me twice' }, id);
        const { iid } = created.body as Issue;
        expect((await ctx.remove(iid, id)).statusCode).toBe(204);
        // GET answers "404 Not found" but DELETE answers "404 Issue Not Found"
        expectGitLabError(await ctx.remove(iid, id), 404, /404 Issue Not Found/);
      },
    );

    // Added after the first coverage cut (see wiki/labs/l6/l6_yeraldin.md)
    it(
      'TC_ISSUE_E2E_005: replaces description and labels and makes the issue public again',
      { tags: ['functional', 'regression'] },
      async () => {
        const id = 'TC_ISSUE_E2E_005';
        const created = await ctx.create(
          { title: 'Export to CSV is slow', confidential: true, labels: 'performance' },
          id,
        );
        const { iid } = created.body as Issue;

        const updated = await ctx.update(
          iid,
          {
            description: 'Takes 40 s with 5000 rows',
            labels: ctx.withRunLabel('performance,backend'),
            confidential: false,
          },
          id,
        );
        expect(updated.statusCode).toBe(200);
        const issue = expectValidIssue(updated.body);
        expect.soft(issue.description).toBe('Takes 40 s with 5000 rows');
        expect.soft([...issue.labels].sort()).toEqual(['backend', 'performance', ctx.runLabel].sort());
        expect.soft(issue.confidential).toBe(false);
      },
    );

    it(
      'TC_ISSUE_E2E_006: refuses an edit made over an old version (lock_version)',
      { tags: ['negative', 'regression'] },
      async () => {
        const id = 'TC_ISSUE_E2E_006';
        const created = await ctx.create({ title: 'Two people edit me' }, id);
        const { iid } = created.body as Issue;
        // first person saves, so the version moves on
        expect((await ctx.update(iid, { title: 'Edited by Ana' }, id)).statusCode).toBe(200);

        // second person still has version 0 open in the browser
        const stale = await ctx.update(iid, { title: 'Edited by Luis', lock_version: 0 }, id);
        expectGitLabError(stale, 409);
        expect(((await ctx.get(iid, id)).body as Issue).title).toBe('Edited by Ana');
      },
    );

    it.each(['low', 'critical'])(
      'TC_ISSUE_E2E_007: creates an incident with severity %s and finds it by type',
      { tags: ['functional', 'regression'] },
      async (severity) => {
        const id = 'TC_ISSUE_E2E_007';
        const created = await ctx.create(
          { title: `API returns 500 (${severity})`, issue_type: 'incident', severity },
          id,
        );
        expect(created.statusCode, JSON.stringify(created.body)).toBe(201);
        expectValidIssue(created.body);
        expect((created.body as { severity?: string }).severity).toBe(severity.toUpperCase());

        const incidents = await ctx.list({ labels: ctx.runLabel, issue_type: 'incident' }, id);
        const issues = await ctx.list({ labels: ctx.runLabel, issue_type: 'issue' }, id);
        const iid = (created.body as Issue).iid;
        expect((incidents.body as Issue[]).map((i) => i.iid)).toContain(iid);
        expect((issues.body as Issue[]).map((i) => i.iid)).not.toContain(iid);
      },
    );

    it(
      'TC_ISSUE_E2E_008: answers 400 when the iid is not a number',
      { tags: ['negative', 'boundary', 'regression'] },
      async () => {
        const id = 'TC_ISSUE_E2E_008';
        const path = `projects/${ctx.project}/issues/abc`;
        for (const method of ['GET', 'DELETE'] as const) {
          const response = await requestManager.request(method, path, { client: ctx.owner, testCase: id });
          expectGitLabError(response, 400, /issue_iid is invalid/);
        }
      },
    );
  },
);
