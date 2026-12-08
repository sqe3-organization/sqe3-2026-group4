import { describe, it, expect } from 'vitest';
import { logTestStep } from '@/core/logger.ts';
import {
  expectValidFile,
  expectValidFileCommit,
  expectValidGitLabError,
  gitBlobSha,
} from '@tests/support/repositories/repositories.ts';
import { useRepositoryContext } from '@tests/support/repositories/repositories-fixture.ts';
import { skipIfGitLabRateLimited } from '@tests/support/gitlab-rate-limit.ts';

describe(
  '03 - Repository Files CRUD Lifecycle (@e2e)',
  { tags: ['repositories'], timeout: 30_000 },
  () => {
    const ctx = useRepositoryContext();

    const initialContent =
      '# CRUD lifecycle\n\nInitial version created by TC_REPO_CRUD_001.';
    const updatedContent =
      '# CRUD lifecycle\n\nUpdated version written by TC_REPO_CRUD_003.';

    async function seedFile(filePath: string, testCase: string): Promise<void> {
      await ctx.ensureTestCaseBranch(testCase);
      const seed = await ctx.createFileViaManager(
        filePath,
        initialContent,
        'text',
        testCase,
      );
      expect(seed.statusCode).toBe(201);
      expectValidFileCommit(seed.body);
    }

    it(
      'TC_REPO_CRUD_001: @regression Should create a file on an isolated test branch and verify commit metadata',
      { tags: ['e2e', 'functional', 'regression', 'repositories'] },
      async () => {
        const filePath = `${ctx.runDirectory}/create.md`;
        await ctx.ensureTestCaseBranch('TC_REPO_CRUD_001');

        const response = await ctx.createFileViaManager(
          filePath,
          initialContent,
          'text',
          'TC_REPO_CRUD_001',
        );

        expect(response.statusCode).toBe(201);
        expect(response.headers['content-type']).toContain('application/json');

        const commit = expectValidFileCommit(response.body);
        expect(commit.file_path).toBe(filePath);
        expect(commit.branch).toBe(ctx.testBranch);

        const readBack = await ctx.getFileViaManager(
          filePath,
          'TC_REPO_CRUD_001',
        );
        const created = expectValidFile(readBack.body);
        expect(created.content_sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(created.blob_id).toMatch(/^[0-9a-f]{40}$/);
        expect(created.commit_id).toMatch(/^[0-9a-f]{40}$/);
        logTestStep(
          'TC_REPO_CRUD_001',
          `File created on branch ${ctx.testBranch}`,
        );
      },
    );

    it(
      'TC_REPO_CRUD_002: @regression Should read the created file back and verify blob integrity',
      { tags: ['e2e', 'functional', 'regression', 'repositories'] },
      async () => {
        const filePath = `${ctx.runDirectory}/read.md`;
        await seedFile(filePath, 'TC_REPO_CRUD_002_SETUP');
        const response = await ctx.getFileViaManager(
          filePath,
          'TC_REPO_CRUD_002',
        );

        expect(response.statusCode).toBe(200);
        const file = expectValidFile(response.body);
        expect(file.file_path).toBe(filePath);
        expect(file.encoding).toBe('base64');

        const decoded = Buffer.from(file.content ?? '', 'base64');
        expect(decoded.toString('utf8')).toBe(initialContent);
        expect(gitBlobSha(decoded)).toBe(file.blob_id);
        logTestStep(
          'TC_REPO_CRUD_002',
          `File read back with verified blob sha ${file.blob_id}`,
        );
      },
    );

    it(
      'TC_REPO_CRUD_003: @regression Should update the file and confirm the new blob content',
      { tags: ['e2e', 'functional', 'regression', 'repositories'] },
      async () => {
        const filePath = `${ctx.runDirectory}/update.md`;
        await seedFile(filePath, 'TC_REPO_CRUD_003_SETUP');
        const response = await ctx.updateFileViaManager(
          filePath,
          updatedContent,
          'text',
          'TC_REPO_CRUD_003',
        );

        expect(response.statusCode).toBe(200);
        const commit = expectValidFileCommit(response.body);
        expect(commit.file_path).toBe(filePath);
        expect(commit.branch).toBe(ctx.testBranch);

        const verify = await ctx.getFileViaManager(
          filePath,
          'TC_REPO_CRUD_003',
        );
        const verified = expectValidFile(verify.body);
        const decoded = Buffer.from(verified.content ?? '', 'base64');
        expect(decoded.toString('utf8')).toBe(updatedContent);
        expect(gitBlobSha(decoded)).toBe(verified.blob_id);
        logTestStep(
          'TC_REPO_CRUD_003',
          'File updated and new content verified',
        );
      },
    );

    it(
      'TC_REPO_CRUD_004: @regression Should delete the file and confirm the removal with a 404 read',
      { tags: ['e2e', 'functional', 'regression', 'repositories'] },
      async () => {
        const filePath = `${ctx.runDirectory}/delete.md`;
        await seedFile(filePath, 'TC_REPO_CRUD_004_SETUP');
        const deleteResponse = await ctx.deleteFileViaManager(
          filePath,
          'TC_REPO_CRUD_004',
        );
        expect([200, 204]).toContain(deleteResponse.statusCode);

        const confirmResponse = await ctx.getFileViaManager(
          filePath,
          'TC_REPO_CRUD_004',
        );
        expect(confirmResponse.statusCode).toBe(404);
        expectValidGitLabError(confirmResponse.body);
        logTestStep(
          'TC_REPO_CRUD_004',
          'File deleted and removal confirmed with 404',
        );
      },
    );

    it(
      'TC_REPO_AUTH_001: @regression Should reject an anonymous file creation attempt',
      { tags: ['negative', 'regression', 'repositories'] },
      async ({ skip }) => {
        await ctx.ensureTestCaseBranch('TC_REPO_AUTH_001');

        const response = await ctx.createFileViaManager(
          `${ctx.runDirectory}/unauthorized.md`,
          'Anonymous clients must not create files',
          'text',
          'TC_REPO_AUTH_001',
          ctx.anonymousClient,
        );

        skipIfGitLabRateLimited(response.statusCode, skip);
        expect(response.statusCode).toBe(401);
        expectValidGitLabError(response.body);
        logTestStep('TC_REPO_AUTH_001', 'Anonymous creation rejected with 401');
      },
    );

    it(
      'TC_REPO_AUTH_002: @regression Should reject a file creation attempt with an invalid token',
      { tags: ['negative', 'regression', 'repositories'] },
      async ({ skip }) => {
        const response = await ctx.createFileViaManager(
          `${ctx.runDirectory}/invalid-token.md`,
          'Invalid tokens must not create files',
          'text',
          'TC_REPO_AUTH_002',
          ctx.invalidTokenClient,
        );

        skipIfGitLabRateLimited(response.statusCode, skip);
        expect(response.statusCode).toBe(401);
        expectValidGitLabError(response.body);
        logTestStep(
          'TC_REPO_AUTH_002',
          'Invalid token creation rejected with 401',
        );
      },
    );
  },
);
