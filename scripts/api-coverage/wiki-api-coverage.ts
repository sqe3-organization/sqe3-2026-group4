import { readFileSync } from 'node:fs';
import {
  buildOperations,
  matchOperation,
  parseTrafficLog,
  type TrafficEntry,
} from '@/core/api-coverage.ts';
import contract from '@tests/contracts/wiki/gitlab-wiki.openapi.json';

const logPath = process.argv[2];
if (!logPath) throw new Error('Usage: bun run coverage:wiki <execution.jsonl>');

const operations = buildOperations(contract);
const traffic = parseTrafficLog(readFileSync(logPath, 'utf8')).filter((entry) =>
  entry.testCase?.startsWith('TC_WIKI_'),
);
if (traffic.length === 0)
  throw new Error('The log contains no Wiki test requests.');

const seenOperations = new Set(
  traffic
    .filter((entry) => entry.statusCode >= 200 && entry.statusCode < 300)
    .map((entry) => matchOperation(operations, entry)?.key),
);

const isList = (entry: TrafficEntry) =>
  entry.method === 'GET' &&
  entry.statusCode === 200 &&
  entry.endpoint?.endsWith('/wikis');
const isUpdate = (entry: TrafficEntry) =>
  entry.method === 'PUT' && entry.statusCode === 200;

const scenarios: [string, (entry: TrafficEntry) => boolean | undefined][] = [
  [
    'List with page content',
    (entry) => isList(entry) && entry.query?.with_content === 'true',
  ],
  [
    'List without page content',
    (entry) => isList(entry) && entry.query?.with_content === 'false',
  ],
  [
    'Update content',
    (entry) => isUpdate(entry) && entry.bodyFields?.content !== undefined,
  ],
  [
    'Rename a page',
    (entry) => isUpdate(entry) && entry.bodyFields?.title !== undefined,
  ],
  [
    'Change format to AsciiDoc',
    (entry) => isUpdate(entry) && entry.bodyFields?.format === 'asciidoc',
  ],
  [
    'Render a page as HTML',
    (entry) =>
      entry.method === 'GET' &&
      entry.statusCode === 200 &&
      entry.query?.render_html === 'true',
  ],
  [
    'Read a historical version',
    (entry) =>
      entry.method === 'GET' &&
      entry.statusCode === 200 &&
      entry.query?.version !== undefined,
  ],
];

function print(label: string, rows: [string, boolean][]): void {
  const covered = rows.filter(([, seen]) => seen).length;
  const percent = ((covered / rows.length) * 100).toFixed(1);
  console.log(`\n${label} — ${covered}/${rows.length} (${percent}%)`);
  console.table(rows.map(([item, seen]) => ({ item, observed: seen })));
}

console.log(`Project Wiki API coverage from ${traffic.length} HTTP responses`);
print(
  'Documented operations with a successful response',
  operations.map(({ key }) => [key, seenOperations.has(key)]),
);
print(
  'Selected request scenarios with a successful response',
  scenarios.map(([label, matches]) => [label, traffic.some(matches)]),
);
