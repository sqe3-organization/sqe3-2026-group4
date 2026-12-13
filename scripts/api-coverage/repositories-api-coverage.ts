import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  computeCoverage,
  parseTrafficLog,
  type FlowDefinition,
} from '@/core/api-coverage.ts';
import { environment } from '@/core/env.ts';
import { loadContract } from '@/core/openapi-contract.ts';
import { CONTRACT_PATH } from '@scripts/contracts/repositories-openapi.ts';

const TREE = '/api/v4/projects/{id}/repository/tree';
const BLOB = '/api/v4/projects/{id}/repository/blobs/{sha}';
const RAW_BLOB = '/api/v4/projects/{id}/repository/blobs/{sha}/raw';
const FILE = '/api/v4/projects/{id}/repository/files/{file_path}';

export const REPOSITORY_FLOWS: FlowDefinition[] = [
  {
    name: 'tree to blob and raw blob',
    steps: [`GET ${TREE}`, `GET ${BLOB}`, `GET ${RAW_BLOB}`],
  },
  { name: 'create then read file', steps: [`POST ${FILE}`, `GET ${FILE}`] },
  {
    name: 'create, update, read file',
    steps: [`POST ${FILE}`, `PUT ${FILE}`, `GET ${FILE}`],
  },
  {
    name: 'create, delete, verify 404',
    steps: [`POST ${FILE}`, `DELETE ${FILE}`, `GET ${FILE}`],
  },
];

function newestLog(): string {
  const root = resolve(environment.logOutputDir || 'logs');
  const runs = existsSync(root)
    ? readdirSync(root)
        .filter((name) => name.startsWith('run-'))
        .sort()
        .reverse()
    : [];
  for (const run of runs) {
    const file = join(root, run, 'execution.jsonl');
    if (existsSync(file) && readFileSync(file, 'utf-8').includes('/repository/'))
      return file;
  }
  throw new Error(
    'No run with Repositories requests found in logs/. Run bun run test:repositories first.',
  );
}

const pct = (covered: number, total: number) =>
  total === 0 ? '  -  ' : `${((covered / total) * 100).toFixed(1).padStart(5)}%`;

const logPath = process.argv[2] ?? newestLog();
const label = process.argv[3] ?? 'latest';
const traffic = parseTrafficLog(readFileSync(logPath, 'utf-8')).filter(
  (entry) => entry.endpoint?.includes('/repository/'),
);
const result = computeCoverage(
  loadContract(CONTRACT_PATH),
  traffic,
  REPOSITORY_FLOWS,
);

console.log(`Repositories API coverage (${label})`);
console.log(`log: ${logPath}`);
console.log(
  `requests matched to the contract: ${result.matched}, outside it: ${result.unmatched}\n`,
);
console.log('Criterion                              Covered   Total  Coverage');
console.log('-------------------------------------  -------  ------  --------');
for (const c of result.criteria) {
  console.log(
    `${c.name.padEnd(37)}  ${String(c.covered).padStart(7)}  ${String(c.total).padStart(6)}  ${pct(c.covered, c.total)}`,
  );
}
console.log(`\nTest Coverage Level reached: TCL${result.tcl}`);
if (result.undocumentedStatus.length > 0) {
  console.log(
    `Status codes seen but not in GitLab's document: ${result.undocumentedStatus.join(', ')}`,
  );
}

const lines = [
  `# Repositories API coverage (${label})`,
  '',
  `Log: \`${logPath}\``,
  '',
  '| Criterion | Covered | Total | Coverage |',
  '| --- | ---: | ---: | ---: |',
  ...result.criteria.map(
    (c) =>
      `| ${c.name} | ${c.covered} | ${c.total} | ${pct(c.covered, c.total).trim()} |`,
  ),
  '',
  `TCL reached: **TCL${result.tcl}**`,
  '',
  '## Not covered',
  '',
  ...result.criteria.flatMap((c) =>
    c.missing.length === 0
      ? []
      : [`### ${c.name}`, '', ...c.missing.map((m) => `- ${m}`), ''],
  ),
];
const outDir = resolve('reports/coverage');
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, `repositories-api-coverage-${label}.md`);
writeFileSync(outFile, `${lines.join('\n')}\n`);
writeFileSync(
  join(outDir, `repositories-api-coverage-${label}.json`),
  JSON.stringify(result, null, 2),
);
console.log(`\nDetail of the missing items: ${outFile}`);
