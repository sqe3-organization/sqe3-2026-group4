import { describe, it, expect } from 'vitest';
import { requestManager } from '@/core/request-manager.ts';
import { repositoryEndpoints } from '@/domains/repositories/repository.endpoints.ts';
import {
  expectValidBlob,
  expectValidGitLabError,
  expectValidTree,
  gitBlobSha,
} from '@tests/support/repositories/repositories.ts';
import { useRepositoryContext } from '@tests/support/repositories/repositories-fixture.ts';
import { skipIfGitLabRateLimited } from '@tests/support/gitlab-rate-limit.ts';

describe(
  '02 - Read-only Repositories LLTCs (@regression)',
  { tags: ['repositories'], timeout: 30_000 },
  () => {
    const ctx = useRepositoryContext();

    it(
      'TC_REPO_GET_001: @regression Should list root entries at the pinned revision',
      { tags: ['functional', 'regression', 'repositories'] },
      async () => {
        const response = await ctx.getTreeViaManager(
          { ref: ctx.ref, recursive: 'false' },
          'TC_REPO_GET_001',
        );
        expect(response.statusCode).toBe(200);
        const tree = expectValidTree(response.body);

        expect(tree.length).toBeGreaterThan(0);
        expect(
          tree.some(
            (entry) => entry.name === 'README.md' && entry.type === 'blob',
          ),
        ).toBe(true);
        expect(
          tree.some((entry) => entry.name === 'docs' && entry.type === 'tree'),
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
        expect(response.statusCode).toBe(200);
        const tree = expectValidTree(response.body);

        expect(tree.some((entry) => entry.path === 'docs/activity-1.md')).toBe(
          true,
        );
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
        expect(response.statusCode).toBe(200);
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
        expect(response.statusCode).toBe(200);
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
        expect(firstPage.statusCode).toBe(200);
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
        expect(response.headers['content-type']).toContain('application/json');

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
      async ({ skip }) => {
        const anonymous = await requestManager.request(
          'GET',
          repositoryEndpoints.tree(ctx.projectId),
          {
            client: ctx.anonymousClient,
            searchParams: { ref: ctx.ref, recursive: 'false' },
            testCase: 'TC_REPO_GET_010',
          },
        );
        skipIfGitLabRateLimited(anonymous.statusCode, skip);
        const authenticated = await ctx.getTreeViaManager(
          { ref: ctx.ref, recursive: 'false' },
          'TC_REPO_GET_010',
        );
        skipIfGitLabRateLimited(authenticated.statusCode, skip);

        const anonymousTree = expectValidTree(anonymous.body);
        const authenticatedTree = expectValidTree(authenticated.body);
        expect(anonymousTree.length).toBeGreaterThan(0);
        expect(anonymousTree.some((entry) => entry.name === 'README.md')).toBe(
          true,
        );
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
        expect(response.headers['content-type']).toContain('application/json');

        const error = expectValidGitLabError(JSON.parse(response.body));
        expect(error.message).toMatch(/not found/i);
      },
    );

    it(
      'TC_REPO_GET_013: @regression Should mask the private repository from anonymous reads and allow the editor',
      { tags: ['negative', 'regression', 'repositories'] },
      async ({ skip }) => {
        const anonymous = await requestManager.request(
          'GET',
          repositoryEndpoints.tree(ctx.privateProjectId),
          {
            client: ctx.anonymousClient,
            searchParams: { ref: ctx.privateRef },
            testCase: 'TC_REPO_GET_013',
          },
        );
        skipIfGitLabRateLimited(anonymous.statusCode, skip);
        expect(anonymous.statusCode).toBe(404);
        expectValidGitLabError(anonymous.body);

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
      async ({ skip }) => {
        const response = await requestManager.request(
          'GET',
          repositoryEndpoints.tree(ctx.projectId),
          {
            client: ctx.invalidTokenClient,
            searchParams: { ref: ctx.ref },
            testCase: 'TC_REPO_GET_014',
          },
        );

        skipIfGitLabRateLimited(response.statusCode, skip);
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
  },
);
