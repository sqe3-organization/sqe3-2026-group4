import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { RequestManager, requestManager } from '@/core/request-manager.ts';
import { logTestStep } from '@/core/logger.ts';
import { repositoryEndpoints } from '@/domains/repositories/repository.endpoints.ts';
import {
  RepositoryContext,
  expectValidBlob,
  expectValidFile,
  expectValidFileCommit,
  expectValidGitLabError,
  expectValidGitLabUser,
  expectValidTree,
  gitBlobSha,
  loadRepositoryCsvCases,
  loadRepositoryJsonDatasets,
} from '@tests/support/repositories.ts';

describe(
  'GitLab REST API v4 - Repositories LLTC',
  { tags: ['repositories'], timeout: 30_000 },
  () => {
    let ctx: RepositoryContext;
    const dynamicDatasets = loadRepositoryJsonDatasets();
    const csvCases = loadRepositoryCsvCases();

    beforeAll(async () => {
      ctx = new RepositoryContext();
      await ctx.init();
      expect(ctx.baseUrl).toBeDefined();
      expect(ctx.projectId).toBeDefined();
      expect(requestManager).toBeDefined();
    });

    afterAll(async () => {
      await ctx.cleanupAll('GLOBAL_TEARDOWN');
    }, 60_000);

    // -------------------------------------------------------------
    // Group 1: Smoke Suite (@smoke): read-only availability checks
    // -------------------------------------------------------------
    describe('01 - Smoke Suite (@smoke)', () => {
      it(
        'TC_REPO_SMOKE_001: @smoke Should verify service health via GET /version using RequestManager',
        { tags: ['smoke', 'functional', 'repositories'] },
        async () => {
          const response = await requestManager.request<{
            version: string;
            revision: string;
          }>('GET', 'version', {
            client: ctx.editorClient,
            testCase: 'TC_REPO_SMOKE_001',
          });

          expect(response.statusCode).toBe(200);
          expect(response.body.version).toBeDefined();
          logTestStep(
            'TC_REPO_SMOKE_001',
            `Service health verified: version=${response.body.version}`,
          );
        },
      );

      it(
        'TC_REPO_SMOKE_002: @smoke Should verify RequestManager Singleton enforces a unique global reference',
        { tags: ['smoke', 'functional', 'repositories'] },
        async () => {
          const instanceA = RequestManager.getInstance();
          const instanceB = RequestManager.getInstance();
          const instanceExported = requestManager;

          expect(instanceA).toBe(instanceB);
          expect(instanceB).toBe(instanceExported);
          expect(Object.is(instanceA, instanceExported)).toBe(true);

          const concurrentInstances = await Promise.all([
            RequestManager.getInstance(),
            RequestManager.getInstance(),
            RequestManager.getInstance(),
          ]);
          expect(concurrentInstances[0]).toBe(instanceA);
          expect(concurrentInstances[1]).toBe(instanceA);
          expect(concurrentInstances[2]).toBe(instanceA);
          logTestStep(
            'TC_REPO_SMOKE_002',
            'Verified Singleton instance reference identity across synchronous and concurrent calls',
          );
        },
      );

      it(
        'TC_REPO_SMOKE_003: @smoke Should list the pinned tree and confirm README.md is present',
        { tags: ['smoke', 'functional', 'repositories'] },
        async () => {
          const response = await ctx.getTreeViaManager(
            { ref: ctx.ref, recursive: 'false' },
            'TC_REPO_SMOKE_003',
          );
          expect(response.statusCode).toBe(200);
          expect(response.headers['content-type']).toContain(
            'application/json',
          );

          const tree = expectValidTree(response.body);
          expect(tree.length).toBeGreaterThan(0);
          expect(
            tree.some(
              (entry) => entry.name === 'README.md' && entry.type === 'blob',
            ),
          ).toBe(true);
          logTestStep(
            'TC_REPO_SMOKE_003',
            `Smoke tree listed: count=${tree.length}`,
          );
        },
      );

      it(
        'TC_REPO_SMOKE_004: @smoke Should authenticate the editor token via GET /user',
        { tags: ['smoke', 'functional', 'repositories'] },
        async () => {
          const response = await requestManager.request('GET', 'user', {
            client: ctx.editorClient,
            testCase: 'TC_REPO_SMOKE_004',
          });

          expect(response.statusCode).toBe(200);
          expect(response.headers['content-type']).toContain(
            'application/json',
          );

          const user = expectValidGitLabUser(response.body);
          expect(typeof user.id).toBe('number');
          expect(user.username.length).toBeGreaterThan(0);
          logTestStep(
            'TC_REPO_SMOKE_004',
            `Editor token authenticated as ${user.username}`,
          );
        },
      );
    });

    // -------------------------------------------------------------
    // Group 2: Read-only Repositories LLTCs (@regression)
    // -------------------------------------------------------------
    describe('02 - Read-only Repositories LLTCs (@regression)', () => {
      it(
        'TC_REPO_GET_001: @regression Should list root entries at the pinned revision',
        { tags: ['functional', 'regression', 'repositories'] },
        async () => {
          const response = await ctx.getTreeViaManager(
            { ref: ctx.ref, recursive: 'false' },
            'TC_REPO_GET_001',
          );
          const tree = expectValidTree(response.body);

          expect(tree.length).toBeGreaterThan(0);
          expect(
            tree.some(
              (entry) => entry.name === 'README.md' && entry.type === 'blob',
            ),
          ).toBe(true);
          expect(
            tree.some(
              (entry) => entry.name === 'docs' && entry.type === 'tree',
            ),
          ).toBe(true);
          expect(tree.some((entry) => entry.path.includes('/'))).toBe(false);
        },
      );

      it(
        'TC_REPO_GET_002: @regression Should list all nested entries recursively',
        { tags: ['functional', 'regression', 'repositories'] },
        async () => {
          const response = await ctx.getTreeViaManager(
            { ref: ctx.ref, recursive: 'true' },
            'TC_REPO_GET_002',
          );
          const tree = expectValidTree(response.body);

          expect(
            tree.some((entry) => entry.path === 'docs/activity-1.md'),
          ).toBe(true);
          expect(
            tree.some((entry) => entry.path.startsWith('docs/images/')),
          ).toBe(true);

          const readme = tree.find((entry) => entry.path === 'README.md');
          expect(readme).toBeDefined();
          expect(readme?.id).toBe(ctx.readmeBlobSha);
        },
      );

      it(
        'TC_REPO_GET_003: @regression Should restrict the listing to the docs directory',
        { tags: ['functional', 'regression', 'repositories'] },
        async () => {
          const response = await ctx.getTreeViaManager(
            { ref: ctx.ref, path: 'docs', recursive: 'false' },
            'TC_REPO_GET_003',
          );
          const tree = expectValidTree(response.body);

          expect(tree.length).toBeGreaterThan(0);
          expect(tree.every((entry) => entry.path.startsWith('docs/'))).toBe(
            true,
          );
          expect(
            tree.some((entry) => entry.path.startsWith('docs/images/')),
          ).toBe(false);
        },
      );

      it(
        'TC_REPO_GET_004: @regression Should resolve the encoded nested path docs%2Fimages',
        { tags: ['functional', 'regression', 'repositories'] },
        async () => {
          const response = await ctx.getTreeViaManager(
            { ref: ctx.ref, path: 'docs/images', recursive: 'false' },
            'TC_REPO_GET_004',
          );
          const tree = expectValidTree(response.body);

          expect(tree.length).toBeGreaterThan(0);
          expect(
            tree.every((entry) => /^docs\/images\/[^/]+$/.test(entry.path)),
          ).toBe(true);
        },
      );

      it(
        'TC_REPO_GET_005: @regression Should traverse one-entry tree pages without duplicates',
        {
          tags: ['boundary', 'functional', 'regression', 'repositories'],
          timeout: 30_000,
        },
        async () => {
          const firstPage = await ctx.getTreeViaManager(
            { ref: ctx.ref, per_page: 1, page: 1 },
            'TC_REPO_GET_005',
          );
          const pageOne = expectValidTree(firstPage.body);

          expect(pageOne).toHaveLength(1);
          expect(firstPage.headers['x-per-page']).toBe('1');
          expect(firstPage.headers['x-total-pages']).toBe('4');

          const collected = [];
          for (
            let page = 1;
            page <= Number(firstPage.headers['x-total-pages']);
            page += 1
          ) {
            const response = await ctx.getTreeViaManager(
              { ref: ctx.ref, per_page: 1, page },
              'TC_REPO_GET_005',
            );
            const pageEntries = expectValidTree(response.body);
            expect(pageEntries).toHaveLength(1);
            collected.push(...pageEntries);
          }

          expect(collected).toHaveLength(4);
          expect(new Set(collected.map((entry) => entry.id)).size).toBe(4);

          const root = expectValidTree(
            (
              await ctx.getTreeViaManager(
                { ref: ctx.ref, recursive: 'false' },
                'TC_REPO_GET_005',
              )
            ).body,
          );
          expect(collected.map((entry) => entry.path).sort()).toEqual(
            root.map((entry) => entry.path).sort(),
          );

          const beyondLastPage = await ctx.getTreeViaManager(
            { ref: ctx.ref, per_page: 1, page: 5 },
            'TC_REPO_GET_005',
          );
          expect(expectValidTree(beyondLastPage.body)).toHaveLength(0);
        },
      );

      it(
        'TC_REPO_GET_006: @regression Should reject a nonexistent revision and recover at a valid ref',
        { tags: ['negative', 'regression', 'repositories'] },
        async () => {
          const response = await ctx.getTreeViaManager(
            { ref: ctx.missingRef },
            'TC_REPO_GET_006',
          );

          expect(response.statusCode).toBe(404);
          const error = expectValidGitLabError(response.body);
          expect(typeof error.message).toBe('string');

          const recovery = await ctx.getTreeViaManager(
            { ref: ctx.ref, recursive: 'false' },
            'TC_REPO_GET_006',
          );
          expect(expectValidTree(recovery.body).length).toBeGreaterThan(0);
        },
      );

      it(
        'TC_REPO_GET_007: @regression Should reject a nonexistent tree path and recover at a valid path',
        { tags: ['negative', 'regression', 'repositories'] },
        async () => {
          const response = await ctx.getTreeViaManager(
            { ref: ctx.ref, path: ctx.missingPath },
            'TC_REPO_GET_007',
          );

          expect(response.statusCode).toBe(404);
          const error = expectValidGitLabError(response.body);
          expect(error.message).toMatch(/404.*not found/i);

          const recovery = await ctx.getTreeViaManager(
            { ref: ctx.ref, path: 'docs', recursive: 'false' },
            'TC_REPO_GET_007',
          );
          expect(expectValidTree(recovery.body).length).toBeGreaterThan(0);
        },
      );

      it(
        'TC_REPO_GET_008: @regression Should retrieve blob metadata and Base64 content with a verifiable SHA',
        { tags: ['functional', 'regression', 'repositories'] },
        async () => {
          const response = await ctx.getBlobViaManager(
            ctx.readmeBlobSha,
            'TC_REPO_GET_008',
          );

          expect(response.statusCode).toBe(200);
          expect(response.headers['content-type']).toContain(
            'application/json',
          );

          const blob = expectValidBlob(response.body);
          expect(blob.sha).toBe(ctx.readmeBlobSha);
          expect(blob.encoding).toBe('base64');
          expect(blob.size).toBe(194);

          const decoded = Buffer.from(blob.content, 'base64');
          expect(decoded.toString('utf8')).toContain('# Laboratorio Semana 1');
          expect(decoded).toHaveLength(blob.size);
          expect(gitBlobSha(decoded)).toBe(ctx.readmeBlobSha);
        },
      );

      it(
        'TC_REPO_GET_009: @regression Should retrieve raw UTF-8 blob bytes with a verifiable SHA',
        { tags: ['functional', 'regression', 'repositories'] },
        async () => {
          const response = await ctx.getRawBlobViaManager(
            ctx.readmeBlobSha,
            'TC_REPO_GET_009',
          );

          expect(response.statusCode).toBe(200);
          expect(response.body).toContain('# Laboratorio Semana 1');
          expect(gitBlobSha(Buffer.from(response.body, 'utf8'))).toBe(
            ctx.readmeBlobSha,
          );
        },
      );

      it(
        'TC_REPO_GET_010: @regression Should read a public tree without credentials and match the authenticated baseline',
        { tags: ['functional', 'negative', 'regression', 'repositories'] },
        async () => {
          const anonymous = await requestManager.request(
            'GET',
            repositoryEndpoints.tree(ctx.projectId),
            {
              client: ctx.anonymousClient,
              searchParams: { ref: ctx.ref, recursive: 'false' },
              testCase: 'TC_REPO_GET_010',
            },
          );
          const authenticated = await ctx.getTreeViaManager(
            { ref: ctx.ref, recursive: 'false' },
            'TC_REPO_GET_010',
          );

          const anonymousTree = expectValidTree(anonymous.body);
          const authenticatedTree = expectValidTree(authenticated.body);
          expect(anonymousTree.length).toBeGreaterThan(0);
          expect(
            anonymousTree.some((entry) => entry.name === 'README.md'),
          ).toBe(true);
          expect(anonymousTree).toEqual(authenticatedTree);
        },
      );

      it(
        'TC_REPO_GET_011: @regression Should reject an unavailable blob ID and recover at a valid blob',
        { tags: ['negative', 'regression', 'repositories'] },
        async () => {
          const response = await ctx.getBlobViaManager(
            ctx.missingBlobSha,
            'TC_REPO_GET_011',
          );

          expect(response.statusCode).toBe(404);
          const error = expectValidGitLabError(response.body);
          expect(typeof error.message).toBe('string');

          const recovery = await ctx.getBlobViaManager(
            ctx.readmeBlobSha,
            'TC_REPO_GET_011',
          );
          expect(recovery.statusCode).toBe(200);
        },
      );

      it(
        'TC_REPO_GET_012: @regression Should reject raw retrieval of an unavailable blob with an error payload',
        { tags: ['negative', 'regression', 'repositories'] },
        async () => {
          const response = await ctx.getRawBlobViaManager(
            ctx.missingBlobSha,
            'TC_REPO_GET_012',
          );

          expect(response.statusCode).toBe(404);
          expect(response.headers['content-type']).toContain(
            'application/json',
          );

          const error = expectValidGitLabError(JSON.parse(response.body));
          expect(error.message).toMatch(/not found/i);
        },
      );

      it(
        'TC_REPO_GET_013: @regression Should mask the private repository from anonymous reads and allow the editor',
        { tags: ['negative', 'regression', 'repositories'] },
        async () => {
          const anonymous = await requestManager.request(
            'GET',
            repositoryEndpoints.tree(ctx.privateProjectId),
            {
              client: ctx.anonymousClient,
              searchParams: { ref: ctx.privateRef },
              testCase: 'TC_REPO_GET_013',
            },
          );
          expect(anonymous.statusCode).toBe(404);

          const authenticated = await requestManager.request(
            'GET',
            repositoryEndpoints.tree(ctx.privateProjectId),
            {
              client: ctx.editorClient,
              searchParams: { ref: ctx.privateRef },
              testCase: 'TC_REPO_GET_013',
            },
          );
          expect(authenticated.statusCode).toBe(200);
          expect(expectValidTree(authenticated.body).length).toBeGreaterThan(0);
        },
      );

      it(
        'TC_REPO_GET_014: @regression Should reject an invalid token and recover with the editor token',
        { tags: ['negative', 'regression', 'repositories'] },
        async () => {
          const response = await requestManager.request(
            'GET',
            repositoryEndpoints.tree(ctx.projectId),
            {
              client: ctx.invalidTokenClient,
              searchParams: { ref: ctx.ref },
              testCase: 'TC_REPO_GET_014',
            },
          );

          expect(response.statusCode).toBe(401);
          const error = expectValidGitLabError(response.body);
          expect(error.message).toMatch(/401.*unauthorized/i);

          const recovery = await ctx.getTreeViaManager(
            { ref: ctx.ref, recursive: 'false' },
            'TC_REPO_GET_014',
          );
          expect(expectValidTree(recovery.body).length).toBeGreaterThan(0);
        },
      );

      it(
        'TC_REPO_E2E_001: @regression Should browse and read the same immutable file end to end',
        { tags: ['e2e', 'functional', 'regression', 'repositories'] },
        async () => {
          const root = expectValidTree(
            (
              await ctx.getTreeViaManager(
                { ref: ctx.ref, recursive: 'false' },
                'TC_REPO_E2E_001',
              )
            ).body,
          );
          expect(root.length).toBeGreaterThan(0);

          const recursive = expectValidTree(
            (
              await ctx.getTreeViaManager(
                { ref: ctx.ref, recursive: 'true' },
                'TC_REPO_E2E_001',
              )
            ).body,
          );
          const readme = recursive.find((entry) => entry.path === 'README.md');
          if (!readme) {
            throw new Error('README.md not found in the recursive tree');
          }
          const sha = readme.id;

          const blobResponse = await ctx.getBlobViaManager(
            sha,
            'TC_REPO_E2E_001',
          );
          expect(blobResponse.statusCode).toBe(200);
          const blob = expectValidBlob(blobResponse.body);
          expect(blob.sha).toBe(sha);
          expect(blob.size).toBe(194);

          const rawResponse = await ctx.getRawBlobViaManager(
            sha,
            'TC_REPO_E2E_001',
          );
          expect(rawResponse.statusCode).toBe(200);
          expect(rawResponse.body).toBe(
            Buffer.from(blob.content, 'base64').toString('utf8'),
          );

          const secondRecursive = expectValidTree(
            (
              await ctx.getTreeViaManager(
                { ref: ctx.ref, recursive: 'true' },
                'TC_REPO_E2E_001',
              )
            ).body,
          );
          expect(secondRecursive).toEqual(recursive);
        },
      );
    });

    // -------------------------------------------------------------
    // Group 3: Repository Files CRUD Lifecycle (@e2e)
    // -------------------------------------------------------------
    describe('03 - Repository Files CRUD Lifecycle (@e2e)', () => {
      const lifecyclePath = 'crud-lifecycle.md';
      const initialContent =
        '# CRUD lifecycle\n\nInitial version created by TC_REPO_CRUD_001.';
      const updatedContent =
        '# CRUD lifecycle\n\nUpdated version written by TC_REPO_CRUD_003.';

      it(
        'TC_REPO_CRUD_001: @regression Should create a file on an isolated test branch and verify commit metadata',
        { tags: ['e2e', 'functional', 'regression', 'repositories'] },
        async () => {
          await ctx.ensureTestCaseBranch('TC_REPO_CRUD_001');

          const response = await ctx.createFileViaManager(
            `${ctx.runDirectory}/${lifecyclePath}`,
            initialContent,
            'text',
            'TC_REPO_CRUD_001',
          );

          expect(response.statusCode).toBe(201);
          expect(response.headers['content-type']).toContain(
            'application/json',
          );

          const commit = expectValidFileCommit(response.body);
          expect(commit.file_path).toBe(`${ctx.runDirectory}/${lifecyclePath}`);
          expect(commit.branch).toBe(ctx.testBranch);

          const readBack = await ctx.getFileViaManager(
            `${ctx.runDirectory}/${lifecyclePath}`,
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
          const response = await ctx.getFileViaManager(
            `${ctx.runDirectory}/${lifecyclePath}`,
            'TC_REPO_CRUD_002',
          );

          expect(response.statusCode).toBe(200);
          const file = expectValidFile(response.body);
          expect(file.file_path).toBe(`${ctx.runDirectory}/${lifecyclePath}`);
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
          const response = await ctx.updateFileViaManager(
            `${ctx.runDirectory}/${lifecyclePath}`,
            updatedContent,
            'text',
            'TC_REPO_CRUD_003',
          );

          expect(response.statusCode).toBe(200);
          const commit = expectValidFileCommit(response.body);
          expect(commit.file_path).toBe(`${ctx.runDirectory}/${lifecyclePath}`);
          expect(commit.branch).toBe(ctx.testBranch);

          const verify = await ctx.getFileViaManager(
            `${ctx.runDirectory}/${lifecyclePath}`,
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
          const deleteResponse = await ctx.deleteFileViaManager(
            `${ctx.runDirectory}/${lifecyclePath}`,
            'TC_REPO_CRUD_004',
          );
          expect([200, 204]).toContain(deleteResponse.statusCode);

          const confirmResponse = await ctx.getFileViaManager(
            `${ctx.runDirectory}/${lifecyclePath}`,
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
        async () => {
          await ctx.ensureTestCaseBranch('TC_REPO_AUTH_001');

          const response = await ctx.createFileViaManager(
            `${ctx.runDirectory}/unauthorized.md`,
            'Anonymous clients must not create files',
            'text',
            'TC_REPO_AUTH_001',
            ctx.anonymousClient,
          );

          expect(response.statusCode).toBe(401);
          expectValidGitLabError(response.body);
          logTestStep(
            'TC_REPO_AUTH_001',
            'Anonymous creation rejected with 401',
          );
        },
      );

      it(
        'TC_REPO_AUTH_002: @regression Should reject a file creation attempt with an invalid token',
        { tags: ['negative', 'regression', 'repositories'] },
        async () => {
          const response = await ctx.createFileViaManager(
            `${ctx.runDirectory}/invalid-token.md`,
            'Invalid tokens must not create files',
            'text',
            'TC_REPO_AUTH_002',
            ctx.invalidTokenClient,
          );

          expect(response.statusCode).toBe(401);
          expectValidGitLabError(response.body);
          logTestStep(
            'TC_REPO_AUTH_002',
            'Invalid token creation rejected with 401',
          );
        },
      );
    });

    // -------------------------------------------------------------
    // Group 4: Dynamic JSON Datasets (@regression)
    // -------------------------------------------------------------
    describe('04 - Dynamic JSON Datasets (@regression): Repository Files', () => {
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
          async () => {
            if (testCase.negative_kind === 'unauthorized') {
              await ctx.ensureTestCaseBranch(testCase.case_id);
              const response = await ctx.createFileViaManager(
                `${ctx.runDirectory}/${testCase.file_path}`,
                testCase.content,
                testCase.encoding,
                testCase.case_id,
                ctx.anonymousClient,
              );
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
    });

    // -------------------------------------------------------------
    // Group 5: Parametric CSV Datasets (@regression)
    // -------------------------------------------------------------
    describe('05 - Parametric CSV Datasets (@regression): Repository Files', () => {
      for (const row of csvCases) {
        it(
          `${row.case_id}: @regression CSV Dataset: ${row.validation_rule}`,
          { tags: ['boundary', 'regression', 'repositories'] },
          async () => {
            await ctx.ensureTestCaseBranch(row.case_id);
            const filePath = `${ctx.runDirectory}/${row.file_path}`;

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
              const readBack = await ctx.getFileViaManager(
                filePath,
                row.case_id,
              );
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
    });
  },
);
