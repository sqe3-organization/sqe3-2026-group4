import { describe, it, expect } from 'vitest';
import { requestManager } from '@/core/request-manager.ts';
import { logTestStep } from '@/core/logger.ts';
import { repositoryEndpoints } from '@/domains/repositories/repository.endpoints.ts';
import {
  expectValidFile,
  expectValidFileCommit,
  expectValidGitLabError,
  gitBlobSha,
} from '@tests/support/repositories.ts';
import { loadRepositoryJsonDatasets } from '@tests/support/repositories.ts';
import { useRepositoryContext } from '@tests/support/repositories-fixture.ts';
import { skipIfGitLabRateLimited } from '@tests/support/gitlab-rate-limit.ts';

describe(
  '04 - Dynamic JSON Datasets (@regression): Repository Files',
  { tags: ['repositories'], timeout: 30_000 },
  () => {
    const ctx = useRepositoryContext();
    const dynamicDatasets = loadRepositoryJsonDatasets();

    for (const testCase of dynamicDatasets.positive_boundary_cases) {
      it(
        `${testCase.case_id}: @regression Positive Boundary: ${testCase.description_scenario}`,
        { tags: ['boundary', 'functional', 'regression', 'repositories'] },
        async () => {
          await ctx.ensureTestCaseBranch(testCase.case_id);
          const filePath = `${ctx.runDirectory}/${testCase.file_path}`;

          const response = await ctx.createFileViaManager(
            filePath,
            testCase.content,
            testCase.encoding,
            testCase.case_id,
          );

          expect(response.statusCode).toBe(testCase.expected_status);
          expect(response.headers['content-type']).toContain(
            'application/json',
          );

          const commit = expectValidFileCommit(response.body);
          expect(commit.file_path).toBe(filePath);
          expect(commit.branch).toBe(ctx.testBranch);

          const expected = Buffer.from(
            testCase.content,
            testCase.encoding === 'base64' ? 'base64' : 'utf8',
          );
          const readBack = await ctx.getFileViaManager(
            filePath,
            testCase.case_id,
          );
          const stored = expectValidFile(readBack.body);
          const decoded = Buffer.from(stored.content ?? '', 'base64');
          expect(decoded).toEqual(expected);
          expect(gitBlobSha(decoded)).toBe(stored.blob_id);
          expect(ctx.getTrackedCount()).toBeGreaterThan(0);
          logTestStep(
            testCase.case_id,
            `Created and verified dataset file with blob sha ${stored.blob_id}`,
          );
        },
      );
    }

    for (const testCase of dynamicDatasets.negative_edge_cases) {
      it(
        `${testCase.case_id}: @regression Negative Edge Case: ${testCase.description_scenario}`,
        { tags: ['negative', 'regression', 'repositories'] },
        async ({ skip }) => {
          if (testCase.negative_kind === 'unauthorized') {
            await ctx.ensureTestCaseBranch(testCase.case_id);
            const response = await ctx.createFileViaManager(
              `${ctx.runDirectory}/${testCase.file_path}`,
              testCase.content,
              testCase.encoding,
              testCase.case_id,
              ctx.anonymousClient,
            );
            skipIfGitLabRateLimited(response.statusCode, skip);
            expect(response.statusCode).toBe(testCase.expected_status);
            expectValidGitLabError(response.body);
            logTestStep(
              testCase.case_id,
              `Negative case rejected with HTTP ${response.statusCode}`,
            );
            return;
          }

          await ctx.ensureTestCaseBranch(testCase.case_id);
          const filePath = `${ctx.runDirectory}/${testCase.file_path}`;

          if (testCase.negative_kind === 'duplicate') {
            const firstResponse = await ctx.createFileViaManager(
              filePath,
              testCase.content,
              testCase.encoding,
              `${testCase.case_id}_FIRST`,
            );
            expect(firstResponse.statusCode).toBe(201);
          }

          const payload: Record<string, unknown> = {
            content: testCase.content,
            encoding: testCase.encoding,
            commit_message: `SQE3 automated test ${testCase.case_id}: rejected create attempt`,
          };
          if (testCase.negative_kind !== 'missing_branch') {
            payload.branch = ctx.testBranch;
          }

          const response = await requestManager.request(
            'POST',
            repositoryEndpoints.file(ctx.writeProjectId, filePath),
            {
              client: ctx.editorClient,
              json: payload,
              testCase: testCase.case_id,
              ...(testCase.negative_kind === 'missing_branch' && {
                retry: {
                  limit: 1,
                  methods: ['POST'],
                  statusCodes: [502],
                },
              }),
            },
          );

          expect(response.statusCode).toBe(testCase.expected_status);
          expect(response.headers['content-type']).toContain(
            'application/json',
          );
          expectValidGitLabError(response.body);
          logTestStep(
            testCase.case_id,
            `Negative case rejected with HTTP ${response.statusCode}`,
          );
        },
      );
    }
  },
);
