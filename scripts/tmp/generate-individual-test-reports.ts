import { generateTestReports } from '@scripts/generate-test-reports.ts';
import { environment } from '@/core/env.ts';

const config =
  process.argv[2] ??
  environment.ctConfig ??
  'scripts/tmp/vitest.ct-wiki.config.ts';

process.exitCode = generateTestReports(config);
