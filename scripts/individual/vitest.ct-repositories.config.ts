import { defineConfig } from 'vitest/config';
import ctConfig from '../ct/vitest.ct.config.ts';

export default defineConfig({
  ...ctConfig,
  test: {
    ...ctConfig.test,
    include: ['tests/integration/repositories/**/*.spec.ts'],
  },
});
