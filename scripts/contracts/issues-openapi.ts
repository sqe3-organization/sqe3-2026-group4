// Downloads GitLab's OpenAPI 3 document and keeps only the Issues operations.
//
//   bun scripts/contracts/issues-openapi.ts          refresh tests/contracts/issues/gitlab-issues.openapi.json
//   bun scripts/contracts/issues-openapi.ts --check  compare GitLab's current document with the
//                                          saved copy and exit 1 if something changed
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  extractContract,
  type OpenApiContract,
} from '@/core/openapi-contract.ts';

export const OPENAPI_URL =
  'https://gitlab.com/gitlab-org/gitlab/-/raw/master/doc/api/openapi/openapi_v3.yaml';
export const CONTRACT_PATH = 'tests/contracts/issues/gitlab-issues.openapi.json';
export const ISSUE_PATHS = [
  '/api/v4/projects/{id}/issues',
  '/api/v4/projects/{id}/issues/{issue_iid}',
];

async function readOpenApi(input?: string): Promise<string> {
  if (input) return readFileSync(input, 'utf-8');

  const response = await fetch(OPENAPI_URL);
  if (!response.ok) {
    throw new Error(`Could not download the OpenAPI document: HTTP ${response.status}`);
  }
  return response.text();
}

// Lists what changed between two contracts in a way a person can read.
export function describeDrift(saved: OpenApiContract, current: OpenApiContract): string[] {
  const changes: string[] = [];
  const operations = (contract: OpenApiContract) =>
    Object.entries(contract.paths).flatMap(([path, item]) =>
      Object.keys(item).map((method) => `${method.toUpperCase()} ${path}`),
    );
  const before = new Set(operations(saved));
  const after = new Set(operations(current));
  for (const op of after) if (!before.has(op)) changes.push(`new operation ${op}`);
  for (const op of before) if (!after.has(op)) changes.push(`removed operation ${op}`);

  for (const [path, item] of Object.entries(current.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      const old = saved.paths[path]?.[method];
      if (!old) continue;
      const names = (op: Record<string, unknown>) =>
        ((op.parameters as { name: string }[] | undefined) ?? []).map((p) => p.name);
      const oldNames = new Set(names(old));
      for (const name of names(operation)) {
        if (!oldNames.has(name)) changes.push(`${method.toUpperCase()} ${path}: new parameter ${name}`);
      }
      const codes = (op: Record<string, unknown>) => Object.keys((op.responses as object) ?? {});
      const oldCodes = new Set(codes(old));
      for (const code of codes(operation)) {
        if (!oldCodes.has(code)) changes.push(`${method.toUpperCase()} ${path}: new status ${code}`);
      }
    }
  }

  for (const [name, schema] of Object.entries(current.components.schemas)) {
    const old = saved.components.schemas[name];
    if (!old) {
      changes.push(`new schema ${name}`);
      continue;
    }
    const props = (s: Record<string, unknown>) => Object.keys((s.properties as object) ?? {});
    const oldProps = new Set(props(old));
    const newProps = new Set(props(schema));
    for (const p of newProps) if (!oldProps.has(p)) changes.push(`${name}: new property ${p}`);
    for (const p of oldProps) if (!newProps.has(p)) changes.push(`${name}: removed property ${p}`);
  }
  return changes;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const input = args.find((arg) => arg !== '--check');
  const text = await readOpenApi(input);
  const current = extractContract(Bun.YAML.parse(text), ISSUE_PATHS);
  const schemaCount = Object.keys(current.components.schemas).length;
  const operationCount = Object.values(current.paths).reduce(
    (total, item) => total + Object.keys(item).length,
    0,
  );

  if (!check) {
    const sha256 = createHash('sha256').update(text).digest('hex');
    const contract: OpenApiContract = {
      'x-source': {
        url: OPENAPI_URL,
        fetchedAt: new Date().toISOString(),
        sha256,
      },
      ...current,
    };
    mkdirSync(dirname(CONTRACT_PATH), { recursive: true });
    writeFileSync(CONTRACT_PATH, `${JSON.stringify(contract, null, 2)}\n`);
    console.log(`Saved ${CONTRACT_PATH}`);
    console.log(`  operations: ${operationCount}, schemas: ${schemaCount}`);
    console.log(`  source sha256: ${sha256.slice(0, 16)}...`);
    return;
  }

  if (!existsSync(CONTRACT_PATH)) {
    throw new Error(`${CONTRACT_PATH} does not exist, run without --check first`);
  }
  const saved = JSON.parse(readFileSync(CONTRACT_PATH, 'utf-8')) as OpenApiContract;
  const changes = describeDrift(saved, current);
  console.log(`Saved copy from ${saved['x-source']?.fetchedAt ?? 'unknown date'}`);
  if (changes.length === 0) {
    console.log(`No drift: ${operationCount} operations and ${schemaCount} schemas match GitLab's document.`);
    return;
  }
  console.log(`Drift found (${changes.length}):`);
  for (const change of changes) console.log(`  - ${change}`);
  process.exitCode = 1;
}

if (import.meta.main) await main();
