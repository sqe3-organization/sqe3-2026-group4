import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DEFAULT_BASE_URL, environment } from '@/core/env.ts';

const profile = process.argv[2] ?? 'baseline';
if (profile !== 'baseline' && profile !== 'comparison') {
  throw new Error('Choose the baseline or comparison Wiki load profile.');
}

const k6 = Bun.which('k6');
if (!k6) throw new Error('Install Grafana k6 and add it to PATH.');

const project = environment.gitlabWikiProjectId?.trim();
const token = environment.gitlabWikiTokenReader?.trim();
if (!project || !/^\d+$/.test(project) || !token) {
  throw new Error(
    'Configure a numeric GITLAB_WIKI_PROJECT_ID and GITLAB_WIKI_TOKEN_READER.',
  );
}

const root = resolve('reports/performance/wiki');
mkdirSync(root, { recursive: true });
const runDir = mkdtempSync(join(root, `${profile}-`));
const summary = join(runDir, 'summary.json');
const logPath = join(runDir, 'k6.log');
console.log(`Wiki performance summary: ${summary}`);
console.log(`Wiki performance log: ${logPath}`);

const child = Bun.spawn([k6, 'run', 'tests/performance/wiki/wiki-list.k6.js'], {
  env: {
    ...Bun.env,
    GITLAB_BASE_URL: environment.gitlabBaseUrl || DEFAULT_BASE_URL,
    GITLAB_WIKI_PROJECT_ID: project,
    GITLAB_WIKI_TOKEN_READER: token,
    WIKI_LOAD_PROFILE: profile,
    WIKI_LOAD_SUMMARY: summary,
  },
  stdout: 'pipe',
  stderr: 'pipe',
});

const log = Bun.file(logPath).writer();
async function record(
  stream: ReadableStream<Uint8Array>,
  output: NodeJS.WriteStream,
): Promise<void> {
  for await (const chunk of stream) {
    output.write(chunk);
    log.write(chunk);
  }
}

try {
  const [exitCode] = await Promise.all([
    child.exited,
    record(child.stdout, process.stdout),
    record(child.stderr, process.stderr),
  ]);
  process.exitCode = exitCode;
} finally {
  await log.end();
}
