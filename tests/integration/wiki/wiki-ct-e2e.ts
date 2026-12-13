import { beforeAll, describe } from 'vitest';
import { environment } from '@/core/env.ts';
import { registerWikiE2E } from '@tests/support/wiki/wiki-e2e-cases.ts';

describe(
  'GitLab REST API v4 — Project Wiki LLTC (Matthew)',
  { concurrent: false, timeout: 60_000, tags: ['wiki', 'regression'] },
  () => {
    beforeAll(() => {
      if (
        !environment.gitlabWikiEmptyProjectId ||
        environment.gitlabWikiProjectId !== environment.gitlabWikiEmptyProjectId
      ) {
        throw new Error(
          'Parallel CT must run Wiki E2E on the empty Wiki project.',
        );
      }
    });
    registerWikiE2E();
  },
);
