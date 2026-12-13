import { existsSync } from 'node:fs';

const envFileLoadGuard = Symbol.for('sqe3.env-file-loaded');
if (!Reflect.get(process, envFileLoadGuard)) {
  if (existsSync('.env')) process.loadEnvFile('.env');
  Reflect.set(process, envFileLoadGuard, true);
}

export const DEFAULT_BASE_URL = 'https://gitlab.com/api/v4';
export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_USER_AGENT = 'SQE3-GitLab-Test-Framework/1.0';

export const environment = Object.freeze({
  get gitlabBaseUrl() {
    return process.env.GITLAB_BASE_URL;
  },
  get gitlabRetryLimit() {
    return process.env.GITLAB_RETRY_LIMIT;
  },
  get gitlabTokenEditor() {
    return process.env.GITLAB_TOKEN_EDITOR;
  },
  get gitlabLabelsTokenEditor() {
    return (
      process.env.GITLAB_LABELS_TOKEN_EDITOR || process.env.GITLAB_TOKEN_EDITOR
    );
  },
  get gitlabToken() {
    return process.env.GITLAB_TOKEN;
  },
  get glabToken() {
    return process.env.GLAB_TOKEN;
  },
  get gitlabTokenReporter() {
    return process.env.GITLAB_TOKEN_REPORTER;
  },
  get gitlabTokenOwner() {
    return process.env.GITLAB_TOKEN_OWNER;
  },
  get gitlabTokenGuest() {
    return process.env.GITLAB_TOKEN_GUEST;
  },
  get gitlabTokenReader() {
    return process.env.GITLAB_TOKEN_READER;
  },
  get gitlabLabelsTokenReader() {
    return (
      process.env.GITLAB_LABELS_TOKEN_READER || process.env.GITLAB_TOKEN_READER
    );
  },
  get gitlabProjectId() {
    return process.env.GITLAB_PROJECT_ID;
  },
  get gitlabLabelsProjectId() {
    return process.env.GITLAB_LABELS_PROJECT_ID;
  },
  get gitlabIssuesProjectId() {
    return process.env.GITLAB_ISSUES_PROJECT_ID;
  },
  get gitlabIssuesToken() {
    return process.env.GITLAB_ISSUES_TOKEN || process.env.GITLAB_TOKEN_EDITOR;
  },
  get gitlabForeignProjectId() {
    return process.env.GITLAB_FOREIGN_PROJECT_ID;
  },
  get gitlabForeignIssueIid() {
    return process.env.GITLAB_FOREIGN_ISSUE_IID;
  },
  get issuesTeardownPerf() {
    return process.env.ISSUES_TEARDOWN_PERF;
  },
  get issuesLoadProfile() {
    return process.env.ISSUES_LOAD_PROFILE;
  },
  get giteaBaseUrl() {
    return process.env.GITEA_BASE_URL;
  },
  get giteaToken() {
    return process.env.GITEA_TOKEN;
  },
  get giteaRepository() {
    return process.env.GITEA_REPOSITORY;
  },
  get gitlabWikiTokenEditor() {
    return (
      process.env.GITLAB_WIKI_TOKEN_EDITOR || process.env.GITLAB_TOKEN_EDITOR
    );
  },
  get gitlabWikiTokenReader() {
    return (
      process.env.GITLAB_WIKI_TOKEN_READER || process.env.GITLAB_TOKEN_READER
    );
  },
  get gitlabWikiProjectId() {
    return process.env.GITLAB_WIKI_PROJECT_ID;
  },
  get gitlabWikiEmptyProjectId() {
    return process.env.GITLAB_WIKI_EMPTY_PROJECT_ID;
  },
  get gitlabRepositoriesWriteProjectId() {
    return process.env.GITLAB_REPOSITORIES_WRITE_PROJECT_ID;
  },
  get gitlabRepositoriesToken() {
    return (
      process.env.GITLAB_REPOSITORIES_TOKEN || process.env.GITLAB_TOKEN_EDITOR
    );
  },
  get gitlabRepositoryRef() {
    return process.env.GITLAB_REPOSITORY_REF;
  },
  get gitlabReadmeBlobSha() {
    return process.env.GITLAB_README_BLOB_SHA;
  },
  get gitlabPrivateProjectId() {
    return process.env.GITLAB_PRIVATE_PROJECT_ID;
  },
  get gitlabPrivateRef() {
    return process.env.GITLAB_PRIVATE_REF;
  },
  get gitlabMissingRef() {
    return process.env.GITLAB_MISSING_REF;
  },
  get gitlabMissingPath() {
    return process.env.GITLAB_MISSING_PATH;
  },
  get gitlabMissingBlobSha() {
    return process.env.GITLAB_MISSING_BLOB_SHA;
  },
  get logOutputDir() {
    return process.env.LOG_OUTPUT_DIR;
  },
  get logLevel() {
    return process.env.LOG_LEVEL;
  },
  get vitestParallel() {
    return process.env.VITEST_PARALLEL;
  },
  get vitestFailFast() {
    return process.env.VITEST_FAIL_FAST;
  },
  get ctReportOutput() {
    return process.env.CT_REPORT_OUTPUT;
  },
  get ctConfig() {
    return process.env.CT_CONFIG;
  },
  get testRunLogPath() {
    return process.env.SQE3_RUN_LOG_PATH;
  },
});

export function setTestRunLogPath(path: string): void {
  process.env.SQE3_RUN_LOG_PATH = path;
}

export interface GitLabClientConfig {
  baseUrl?: string;
  token?: string;
  timeoutMs?: number;
  userAgent?: string;
}

export function resolveGitLabToken(token?: string): string {
  return (
    token ??
    environment.gitlabTokenEditor ??
    environment.gitlabToken ??
    environment.glabToken ??
    environment.gitlabTokenReporter ??
    ''
  );
}

export function resolveGitLabRetryLimit(): number {
  const limit = Number(environment.gitlabRetryLimit ?? 0);

  if (!Number.isSafeInteger(limit) || limit < 0) {
    throw new Error('GITLAB_RETRY_LIMIT must be a non-negative integer.');
  }

  return limit;
}
