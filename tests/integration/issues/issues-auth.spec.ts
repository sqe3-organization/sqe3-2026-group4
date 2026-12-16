import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { requestManager } from '@/core/request-manager.ts';
import { issueEndpoints } from '@/domains/issues/issue.endpoints.ts';
import {
  IssueContext,
  expectGitLabError,
  liveIssues,
} from '@tests/support/issues/issues.ts';
import { skipIfGitLabRateLimited } from '@tests/support/gitlab-rate-limit.ts';

// The 403 cases use an issue in a public project where the owner token has
// no rights (gitlab-org/gitlab by default), so nothing can change there.
describe.skipIf(!liveIssues.ready)(
  'Issues API - authentication and permissions (live GitLab)',
  { tags: ['issues', 'negative'], timeout: 60_000 },
  () => {
    const ctx = new IssueContext('auth');
    let visibility = 'private';

    beforeAll(async () => {
      await ctx.init();
      const project = await requestManager.request<{ visibility: string }>(
        'GET',
        `projects/${ctx.project}`,
        { client: ctx.owner, testCase: 'SETUP' },
      );
      visibility = project.body.visibility;
    }, 60_000);

    afterAll(async () => {
      await ctx.sweep();
    }, 60_000);

    it(
      'TC_ISSUE_AUTH_001: rejects an invalid token with 401',
      { tags: ['smoke', 'regression'] },
      async ({ skip }) => {
        const response = await ctx.list({}, 'TC_ISSUE_AUTH_001', ctx.invalidToken);
        skipIfGitLabRateLimited(response.statusCode, skip);
        expectGitLabError(response, 401, /401 Unauthorized/);
      },
    );

    it(
      'TC_ISSUE_AUTH_002: does not create an issue with an invalid token',
      { tags: ['regression'] },
      async ({ skip }) => {
        const response = await requestManager.request(
          'POST',
          issueEndpoints.issues(ctx.project),
          {
            client: ctx.invalidToken,
            json: { title: 'Must not exist', labels: ctx.runLabel },
            testCase: 'TC_ISSUE_AUTH_002',
          },
        );
        skipIfGitLabRateLimited(response.statusCode, skip);
        expectGitLabError(response, 401, /401 Unauthorized/);

        const check = await ctx.list({ labels: ctx.runLabel, state: 'all' }, 'TC_ISSUE_AUTH_002');
        expect(check.body).toEqual([]);
      },
    );

    it(
      'TC_ISSUE_AUTH_003: hides a private project from anonymous users',
      { tags: ['regression'] },
      async ({ skip }) => {
        const response = await ctx.list({}, 'TC_ISSUE_AUTH_003', ctx.anonymous);
        skipIfGitLabRateLimited(response.statusCode, skip);
        if (visibility === 'private') {
          // GitLab answers 404, not 403, so it does not reveal that the project exists
          expectGitLabError(response, 404, /404 Project Not Found/);
        } else {
          expect(response.statusCode).toBe(200);
        }
      },
    );

    it(
      'TC_ISSUE_AUTH_004: forbids deleting an issue of a project the user does not own',
      { tags: ['regression'] },
      async () => {
        const response = await requestManager.request(
          'DELETE',
          issueEndpoints.issue(liveIssues.foreignProjectId, liveIssues.foreignIssueIid),
          { client: ctx.owner, testCase: 'TC_ISSUE_AUTH_004' },
        );
        expectGitLabError(response, 403, /403 Forbidden/);
      },
    );

    it(
      'TC_ISSUE_AUTH_005: forbids editing an issue of a project the user does not own',
      { tags: ['regression'] },
      async () => {
        const response = await requestManager.request(
          'PUT',
          issueEndpoints.issue(liveIssues.foreignProjectId, liveIssues.foreignIssueIid),
          {
            client: ctx.owner,
            json: { title: 'Should be rejected' },
            testCase: 'TC_ISSUE_AUTH_005',
          },
        );
        expectGitLabError(response, 403, /403 Forbidden/);
      },
    );

    it(
      'TC_ISSUE_AUTH_006: answers 404 when creating an issue in a project that does not exist',
      { tags: ['regression'] },
      async () => {
        const response = await requestManager.request(
          'POST',
          issueEndpoints.issues(encodeURIComponent('Y3r/no-such-project-sqe3')),
          { client: ctx.owner, json: { title: 'Nowhere' }, testCase: 'TC_ISSUE_AUTH_006' },
        );
        expectGitLabError(response, 404, /404 Project Not Found/);
      },
    );
  },
);
