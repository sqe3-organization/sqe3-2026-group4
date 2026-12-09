import { environment } from '@/core/env.ts';

const mode = process.argv[2] ?? 'parallel';
if (mode !== 'parallel' && mode !== 'serial') {
  throw new Error('Choose parallel or serial for the Wiki isolation PoC.');
}

const primary = environment.gitlabWikiProjectId ?? environment.gitlabProjectId;
const secondary = environment.gitlabWikiEmptyProjectId;
if (
  !primary ||
  !secondary ||
  !/^\d+$/.test(primary) ||
  !/^\d+$/.test(secondary)
) {
  throw new Error('Configure numeric Wiki project IDs before running the PoC.');
}
if (primary === secondary) {
  throw new Error(
    'Configure two different Wiki projects before running the PoC.',
  );
}

const smokeSpec = 'tests/integration/wiki/wiki-smoke.spec.ts';
const regressionSpec = 'tests/integration/wiki/wiki.spec.ts';

async function run(
  label: string,
  project: string,
  spec: string,
  filter: string[],
): Promise<number> {
  console.log(`\nWiki isolation | ${label}`);
  try {
    const child = Bun.spawn(
      ['bun', 'run', 'test', spec, '--no-file-parallelism', ...filter],
      {
        env: { ...Bun.env, GITLAB_WIKI_PROJECT_ID: project },
        stdout: 'inherit',
        stderr: 'inherit',
      },
    );
    const code = await child.exited;
    console.log(`Wiki isolation | ${label} exited with code ${code}`);
    return code;
  } catch (error) {
    console.error(`Wiki isolation | ${label} could not run`, error);
    return 1;
  }
}

const start = performance.now();
const preflight = await run('smoke before writes', primary, smokeSpec, []);
if (preflight !== 0) {
  process.exitCode = preflight;
} else {
  const runMain = () =>
    run('primary — CRUD', primary, regressionSpec, ['--tagsFilter=!e2e']);
  const runSecondary = () =>
    run('secondary — E2E', secondary, regressionSpec, ['--tagsFilter=e2e']);

  const writers =
    mode === 'parallel'
      ? await Promise.all([runMain(), runSecondary()])
      : [await runMain(), await runSecondary()];
  const empty = await run('verify secondary cleanup', primary, smokeSpec, [
    '-t',
    'TC_WIKI_GET_005',
  ]);

  const writesPassed = writers.every((code) => code === 0);
  console.log(
    `Wiki isolation | ${mode} | ${((performance.now() - start) / 1000).toFixed(2)} s`,
  );
  process.exitCode = writesPassed && empty === 0 ? 0 : 1;
}
