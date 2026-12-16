import { describe, it, expect } from 'vitest';
import { RequestManager, requestManager } from '@/core/request-manager.ts';
import { logTestStep } from '@/core/logger.ts';
import { GitLabVersionSchema } from '@/domains/repositories/repository.schema.ts';
import {
  assertSoftly,
  throwSoftAssertionFailures,
} from '@/core/soft-assertions.ts';
import {
  expectValidGitLabUser,
  expectValidTree,
} from '@tests/support/repositories/repositories.ts';
import { useRepositoryContext } from '@tests/support/repositories/repositories-fixture.ts';

describe(
  '01 - Smoke Suite (@smoke)',
  { tags: ['repositories'], timeout: 30_000 },
  () => {
    const ctx = useRepositoryContext();

    it(
      'TC_REPO_SMOKE_001: @smoke Should verify service health via GET /version using RequestManager',
      { tags: ['smoke', 'functional', 'repositories'] },
      async () => {
        const response = await requestManager.request('GET', 'version', {
          client: ctx.editorClient,
          testCase: 'TC_REPO_SMOKE_001',
        });

        expect(response.statusCode).toBe(200);
        const version = GitLabVersionSchema.parse(response.body);
        logTestStep(
          'TC_REPO_SMOKE_001',
          `Service health verified: version=${version.version}`,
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
        throwSoftAssertionFailures(
          assertSoftly([
            () => expect(concurrentInstances[0]).toBe(instanceA),
            () => expect(concurrentInstances[1]).toBe(instanceA),
            () => expect(concurrentInstances[2]).toBe(instanceA),
          ]),
        );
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
        expect(response.headers['content-type']).toContain('application/json');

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
        expect(response.headers['content-type']).toContain('application/json');

        const user = expectValidGitLabUser(response.body);
        expect(typeof user.id).toBe('number');
        expect(user.username.length).toBeGreaterThan(0);
        logTestStep(
          'TC_REPO_SMOKE_004',
          `Editor token authenticated as ${user.username}`,
        );
      },
    );
  },
);
