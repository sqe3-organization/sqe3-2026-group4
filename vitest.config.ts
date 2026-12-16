import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
      '@tests': path.resolve(import.meta.dirname, './tests'),
      '@scripts': path.resolve(import.meta.dirname, './scripts'),
    },
  },
  test: {
    globals: true,
    coverage: {
      include: ['src/**/*.ts'],
    },
    tags: [
      { name: 'wiki', description: 'GitLab Project Wiki' },
      { name: 'issues', description: 'GitLab Project Issues' },
      { name: 'labels', description: 'GitLab Project Labels' },
      { name: 'repositories', description: 'GitLab Project Repositories' },
      { name: 'smoke', description: 'Read-only checks for basic availability' },
      { name: 'functional', description: 'Expected feature behavior' },
      {
        name: 'boundary',
        description: 'Behavior at an input or state boundary',
      },
      { name: 'negative', description: 'Rejection and authorization checks' },
      { name: 'e2e', description: 'Multi-step end-to-end flows' },
      { name: 'regression', description: 'Full regression test suite' },
      { name: 'performance', description: 'Load profiles run on demand' },
    ],
    globalSetup: ['./tests/setup/log-run.ts'],
    setupFiles: ['./tests/setup/load-env.ts'],
  },
});
