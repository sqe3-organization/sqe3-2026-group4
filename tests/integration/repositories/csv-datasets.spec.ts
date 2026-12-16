import { describe, it, expect } from 'vitest';
import { logTestStep } from '@/core/logger.ts';
import {
  expectValidFile,
  expectValidGitLabError,
  gitBlobSha,
  loadRepositoryCsvCases,
} from '@tests/support/repositories/repositories.ts';
import { useRepositoryContext } from '@tests/support/repositories/repositories-fixture.ts';

describe(
  '05 - Parametric CSV Datasets (@regression): Repository Files',
  { tags: ['repositories'], timeout: 30_000 },
  () => {
    const ctx = useRepositoryContext();
    const csvCases = loadRepositoryCsvCases();

    for (const row of csvCases) {
      it(
        `${row.case_id}: @regression CSV Dataset: ${row.validation_rule}`,
        { tags: ['boundary', 'regression', 'repositories'] },
        async () => {
          await ctx.ensureTestCaseBranch(row.case_id);
          const filePath = `${ctx.runDirectory}/${row.file_path}`;

          if (
            row.validation_rule === 'error_file_exists' &&
            !ctx.trackedFilePathList().includes(filePath)
          ) {
            const seed = await ctx.createFileViaManager(
              filePath,
              'Seed file for duplicate-path CSV check',
              'text',
              `${row.case_id}_SEED`,
            );
            expect(seed.statusCode).toBe(201);
          }

          const response = await ctx.createFileViaManager(
            filePath,
            row.content,
            row.encoding,
            row.case_id,
          );

          expect(response.statusCode).toBe(row.expected_status);

          if (row.expected_status === 201) {
            const expected = Buffer.from(
              row.content,
              row.encoding === 'base64' ? 'base64' : 'utf8',
            );
            const readBack = await ctx.getFileViaManager(filePath, row.case_id);
            const stored = expectValidFile(readBack.body);
            const decoded = Buffer.from(stored.content ?? '', 'base64');
            expect(decoded).toEqual(expected);
            expect(gitBlobSha(decoded)).toBe(stored.blob_id);
            logTestStep(
              row.case_id,
              `CSV row verified with blob sha ${stored.blob_id}`,
            );
          } else {
            expectValidGitLabError(response.body);
            logTestStep(
              row.case_id,
              `CSV negative row rejected with expected status ${response.statusCode}`,
            );
          }
        },
      );
    }
  },
);
