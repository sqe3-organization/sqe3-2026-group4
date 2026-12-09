import { defineConfig } from 'vitest/config';
import { environment } from '../../src/core/env.ts';
import baseConfig from '../../vitest.config.ts';
import ctConfig from './vitest.ct.config.ts';

const emptyProject = environment.gitlabWikiEmptyProjectId;
if (!emptyProject) throw new Error('Configure GITLAB_WIKI_EMPTY_PROJECT_ID.');

const projectTest = { ...baseConfig.test, bail: ctConfig.test?.bail };

export default defineConfig({
  ...ctConfig,
  test: {
    ...ctConfig.test,
    projects: [
      {
        ...baseConfig,
        extends: false,
        test: {
          ...projectTest,
          name: 'integration',
          include: ['tests/integration/**/*.spec.ts'],
          exclude: ['tests/integration/wiki/wiki-smoke.spec.ts'],
          env: { CT_WIKI_SPLIT: 'true' },
        },
      },
      {
        ...baseConfig,
        extends: false,
        test: {
          ...projectTest,
          name: 'wiki-e2e',
          include: ['tests/integration/wiki/wiki-ct-e2e.ts'],
          env: { GITLAB_WIKI_PROJECT_ID: emptyProject },
        },
      },
    ],
  },
});
