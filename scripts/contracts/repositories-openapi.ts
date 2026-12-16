import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { extractContract, loadContract } from '@/core/openapi-contract.ts';

export const OPENAPI_URL =
  'https://gitlab.com/gitlab-org/gitlab/-/raw/master/doc/api/openapi/openapi_v3.yaml';
export const CONTRACT_PATH =
  'tests/contracts/repositories/gitlab-repositories.openapi.json';
export const REPOSITORY_PATHS = [
  '/api/v4/projects/{id}/repository/tree',
  '/api/v4/projects/{id}/repository/blobs/{sha}',
  '/api/v4/projects/{id}/repository/blobs/{sha}/raw',
  '/api/v4/projects/{id}/repository/files/{file_path}',
  '/api/v4/projects/{id}/repository/branches/{branch}',
];

if (import.meta.main) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const input = args.find((arg) => arg !== '--check');
  const text = input
    ? await readFile(input, 'utf8')
    : await fetch(OPENAPI_URL).then((response) => {
        if (!response.ok) {
          throw new Error(
            `GitLab OpenAPI download failed: HTTP ${response.status}`,
          );
        }
        return response.text();
      });
  const contract = extractContract(Bun.YAML.parse(text), REPOSITORY_PATHS);

  if (check) {
    const { openapi, paths, components } = loadContract(CONTRACT_PATH);
    const saved = { openapi, paths, components };
    if (!isDeepStrictEqual(saved, contract)) {
      console.error(
        'Repositories OpenAPI differs from the saved contract. Refresh and review the diff.',
      );
      process.exitCode = 1;
    } else {
      console.log('Repositories OpenAPI matches the saved contract.');
    }
  } else {
    const snapshot = {
      'x-source': {
        url: OPENAPI_URL,
        fetchedAt: new Date().toISOString(),
        sha256: createHash('sha256').update(text).digest('hex'),
      },
      ...contract,
    };
    await mkdir(dirname(CONTRACT_PATH), { recursive: true });
    await writeFile(CONTRACT_PATH, `${JSON.stringify(snapshot, null, 2)}\n`);
    console.log(`Saved ${CONTRACT_PATH}`);
  }
}
