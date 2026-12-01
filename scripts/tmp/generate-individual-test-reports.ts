import { generateTestReports } from '../generate-test-reports.ts';
import { environment } from '../../src/core/env.ts';

const config =
  process.argv[2] ??
  environment.ctConfig ??
  'scripts/tmp/vitest.ct-wiki.config.ts';

process.exitCode = generateTestReports(config);
