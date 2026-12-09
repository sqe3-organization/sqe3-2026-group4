import { join } from 'node:path';
import { environment } from '../../src/core/env.ts';
import { defineConfig } from 'vitest/config';
import baseConfig from '../../vitest.config.ts';

const reportDir = environment.ctReportOutput;
if (!reportDir)
  throw new Error('Run this configuration through the CT report script.');

export default defineConfig({
  ...baseConfig,
  test: {
    ...baseConfig.test,
    include: ['tests/integration/**/*.spec.ts'],
    bail: environment.vitestFailFast === 'true' ? 1 : 0,
    fileParallelism: environment.vitestParallel === 'true',
    maxWorkers: 2,
    reporters: [
      'default',
      ['junit', { outputFile: join(reportDir, 'junit.xml') }],
      ['html', { outputDir: reportDir, singleFile: true }],
    ],
  },
});
