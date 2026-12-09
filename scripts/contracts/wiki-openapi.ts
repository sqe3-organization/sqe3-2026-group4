import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { extractContract, loadContract } from '@/core/openapi-contract.ts';

const source =
  'https://gitlab.com/gitlab-org/gitlab/-/raw/master/doc/api/openapi/openapi_v3.yaml';
const contractPath = 'tests/contracts/wiki/gitlab-wiki.openapi.json';
const pages = '/api/v4/projects/{id}/wikis';

const args = process.argv.slice(2);
const check = args.includes('--check');
const input = args.find((arg) => arg !== '--check');
const text = input
  ? await readFile(input, 'utf8')
  : await fetch(source).then((response) => {
      if (!response.ok)
        throw new Error(
          `GitLab OpenAPI download failed: HTTP ${response.status}`,
        );
      return response.text();
    });
const contract = extractContract(Bun.YAML.parse(text), [
  pages,
  `${pages}/{slug}`,
  `${pages}/attachments`,
]);

if (check) {
  const { openapi, paths, components } = loadContract(contractPath);
  const saved = { openapi, paths, components };
  if (!isDeepStrictEqual(saved, contract)) {
    console.error(
      'Wiki OpenAPI differs from the saved contract. Refresh and review the diff.',
    );
    process.exitCode = 1;
  } else {
    console.log('Wiki OpenAPI matches the saved contract.');
  }
} else {
  const snapshot = {
    'x-source': {
      url: source,
      fetchedAt: new Date().toISOString(),
      sha256: createHash('sha256').update(text).digest('hex'),
    },
    ...contract,
  };
  await writeFile(contractPath, `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`Saved ${contractPath}`);
}
