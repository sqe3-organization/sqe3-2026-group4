// API coverage of the Issues suite.
//
//   bun scripts/api-coverage/issues-api-coverage.ts                 newest run in logs/
//   bun scripts/api-coverage/issues-api-coverage.ts <execution.jsonl> [label]
//
// Prints the ten criteria and the TCL level, and writes
// reports/coverage/issues-api-coverage-<label>.md with the missing items.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { computeCoverage, parseTrafficLog, type FlowDefinition } from '@/core/api-coverage.ts';
import { environment } from '@/core/env.ts';
import { loadContract } from '@/core/openapi-contract.ts';
import { CONTRACT_PATH } from '@scripts/contracts/issues-openapi.ts';

const LIST = '/api/v4/projects/{id}/issues';
const ITEM = '/api/v4/projects/{id}/issues/{issue_iid}';

// The flows from the Issues test plan (Lab 1) that matter for a user.
export const ISSUE_FLOWS: FlowDefinition[] = [
  { name: 'create then read', steps: [`POST ${LIST}`, `GET ${ITEM}`] },
  { name: 'create then find in list', steps: [`POST ${LIST}`, `GET ${LIST}`] },
  { name: 'create, edit, read again', steps: [`POST ${LIST}`, `PUT ${ITEM}`, `GET ${ITEM}`] },
  { name: 'close then filter closed', steps: [`POST ${LIST}`, `PUT ${ITEM}`, `GET ${LIST}`] },
  { name: 'delete then 404', steps: [`POST ${LIST}`, `DELETE ${ITEM}`, `GET ${ITEM}`] },
];

function newestLog(): string {
  const root = resolve(environment.logOutputDir || 'logs');
  const runs = existsSync(root)
    ? readdirSync(root).filter((name) => name.startsWith('run-')).sort().reverse()
    : [];
  for (const run of runs) {
    const file = join(root, run, 'execution.jsonl');
    if (existsSync(file) && readFileSync(file, 'utf-8').includes('/issues')) return file;
  }
  throw new Error('No run with Issues requests found in logs/. Run bun run test:issues first.');
}

const pct = (covered: number, total: number) =>
  total === 0 ? '  -  ' : `${((covered / total) * 100).toFixed(1).padStart(5)}%`;

const logPath = process.argv[2] ?? newestLog();
const label = process.argv[3] ?? 'latest';
const result = computeCoverage(
  loadContract(CONTRACT_PATH),
  parseTrafficLog(readFileSync(logPath, 'utf-8')),
  ISSUE_FLOWS,
);

console.log(`Issues API coverage (${label})`);
console.log(`log: ${logPath}`);
console.log(`requests matched to the contract: ${result.matched}, outside it: ${result.unmatched}\n`);
console.log('Criterion                              Covered   Total  Coverage');
console.log('-------------------------------------  -------  ------  --------');
for (const c of result.criteria) {
  console.log(
    `${c.name.padEnd(37)}  ${String(c.covered).padStart(7)}  ${String(c.total).padStart(6)}  ${pct(c.covered, c.total)}`,
  );
}
console.log(`\nTest Coverage Level reached: TCL${result.tcl}`);
if (result.undocumentedStatus.length > 0) {
  console.log(`Status codes seen but not in GitLab's document: ${result.undocumentedStatus.join(', ')}`);
}

const lines = [
  `# Issues API coverage (${label})`,
  '',
  `Log: \`${logPath}\``,
  '',
  '| Criterion | Covered | Total | Coverage |',
  '| --- | ---: | ---: | ---: |',
  ...result.criteria.map((c) => `| ${c.name} | ${c.covered} | ${c.total} | ${pct(c.covered, c.total).trim()} |`),
  '',
  `TCL reached: **TCL${result.tcl}**`,
  '',
  '## Not covered',
  '',
  ...result.criteria.flatMap((c) =>
    c.missing.length === 0 ? [] : [`### ${c.name}`, '', ...c.missing.map((m) => `- ${m}`), ''],
  ),
];
const outDir = resolve('reports/coverage');
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, `issues-api-coverage-${label}.md`);
writeFileSync(outFile, `${lines.join('\n')}\n`);
writeFileSync(join(outDir, `issues-api-coverage-${label}.json`), JSON.stringify(result, null, 2));
console.log(`\nDetail of the missing items: ${outFile}`);
