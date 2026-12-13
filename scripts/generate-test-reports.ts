import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { environment } from '@/core/env.ts';

export function generateTestReports(
  config = 'scripts/vitest.ct.config.ts',
): number {
  const reportRoot = resolve('reports/ct');
  mkdirSync(reportRoot, { recursive: true });
  const reportDir = mkdtempSync(join(reportRoot, 'run-'));
  console.log(`CT reports: ${reportDir}`);

  const result = spawnSync('bun', ['run', 'test', '--config', config], {
    env: {
      ...process.env,
      CT_REPORT_OUTPUT: reportDir,
      LOG_OUTPUT_DIR: join(reportDir, 'logs'),
    },
    stdio: 'inherit',
  });

  if (result.error) console.error(result.error.message);
  return result.status ?? 1;
}

if (import.meta.main) {
  const {
    gitlabWikiProjectId,
    gitlabWikiEmptyProjectId,
    gitlabWikiTokenEditor,
    gitlabWikiTokenReader,
    gitlabToken,
    glabToken,
    gitlabIssuesProjectId,
    gitlabIssuesToken,
    gitlabLabelsProjectId,
    gitlabLabelsTokenEditor,
    gitlabRepositoriesWriteProjectId,
    gitlabProjectId,
    gitlabRepositoriesToken,
  } = environment;
  const required = [
    ['GITLAB_WIKI_PROJECT_ID', gitlabWikiProjectId],
    ['GITLAB_WIKI_EMPTY_PROJECT_ID', gitlabWikiEmptyProjectId],
    [
      'GITLAB_WIKI_TOKEN_EDITOR or GITLAB_TOKEN_EDITOR (legacy: GITLAB_TOKEN, GLAB_TOKEN)',
      gitlabWikiTokenEditor || gitlabToken || glabToken,
    ],
    ['GITLAB_WIKI_TOKEN_READER or GITLAB_TOKEN_READER', gitlabWikiTokenReader],
    ['GITLAB_ISSUES_PROJECT_ID', gitlabIssuesProjectId],
    ['GITLAB_ISSUES_TOKEN or GITLAB_TOKEN_EDITOR', gitlabIssuesToken],
    ['GITLAB_LABELS_PROJECT_ID', gitlabLabelsProjectId],
    [
      'GITLAB_LABELS_TOKEN_EDITOR or GITLAB_TOKEN_EDITOR',
      gitlabLabelsTokenEditor,
    ],
    [
      'GITLAB_REPOSITORIES_WRITE_PROJECT_ID or GITLAB_PROJECT_ID',
      gitlabRepositoriesWriteProjectId || gitlabProjectId,
    ],
    [
      'GITLAB_REPOSITORIES_TOKEN or GITLAB_TOKEN_EDITOR',
      gitlabRepositoriesToken,
    ],
  ];
  const missing = required
    .filter(([, value]) => !value?.trim())
    .map(([name]) => name);

  if (missing.length > 0) {
    console.error(
      `Configure the GitLab integration settings before running shared CT:\n- ${missing.join('\n- ')}`,
    );
    process.exitCode = 1;
  } else if (gitlabLabelsTokenEditor?.startsWith('glpat-test-')) {
    console.error('Shared CT requires a live Labels editor token.');
    process.exitCode = 1;
  } else {
    process.exitCode = generateTestReports();
  }
}
