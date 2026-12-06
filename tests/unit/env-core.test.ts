import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_BASE_URL,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_USER_AGENT,
  environment,
  resolveGitLabRetryLimit,
  resolveGitLabToken,
  setTestRunLogPath,
} from '@/core/env.ts';

const getters: Array<[keyof typeof environment, string]> = [
  ['gitlabBaseUrl', 'GITLAB_BASE_URL'],
  ['gitlabRetryLimit', 'GITLAB_RETRY_LIMIT'],
  ['gitlabTokenEditor', 'GITLAB_TOKEN_EDITOR'],
  ['gitlabLabelsTokenEditor', 'GITLAB_LABELS_TOKEN_EDITOR'],
  ['gitlabToken', 'GITLAB_TOKEN'],
  ['glabToken', 'GLAB_TOKEN'],
  ['gitlabTokenReporter', 'GITLAB_TOKEN_REPORTER'],
  ['gitlabTokenOwner', 'GITLAB_TOKEN_OWNER'],
  ['gitlabTokenGuest', 'GITLAB_TOKEN_GUEST'],
  ['gitlabTokenReader', 'GITLAB_TOKEN_READER'],
  ['gitlabLabelsTokenReader', 'GITLAB_LABELS_TOKEN_READER'],
  ['gitlabProjectId', 'GITLAB_PROJECT_ID'],
  ['gitlabLabelsProjectId', 'GITLAB_LABELS_PROJECT_ID'],
  ['gitlabIssuesProjectId', 'GITLAB_ISSUES_PROJECT_ID'],
  ['gitlabIssuesToken', 'GITLAB_ISSUES_TOKEN'],
  ['gitlabForeignProjectId', 'GITLAB_FOREIGN_PROJECT_ID'],
  ['gitlabForeignIssueIid', 'GITLAB_FOREIGN_ISSUE_IID'],
  ['issuesTeardownPerf', 'ISSUES_TEARDOWN_PERF'],
  ['gitlabWikiProjectId', 'GITLAB_WIKI_PROJECT_ID'],
  ['gitlabWikiEmptyProjectId', 'GITLAB_WIKI_EMPTY_PROJECT_ID'],
  ['gitlabRepositoriesWriteProjectId', 'GITLAB_REPOSITORIES_WRITE_PROJECT_ID'],
  ['gitlabRepositoriesToken', 'GITLAB_REPOSITORIES_TOKEN'],
  ['gitlabRepositoryRef', 'GITLAB_REPOSITORY_REF'],
  ['gitlabReadmeBlobSha', 'GITLAB_README_BLOB_SHA'],
  ['gitlabPrivateProjectId', 'GITLAB_PRIVATE_PROJECT_ID'],
  ['gitlabPrivateRef', 'GITLAB_PRIVATE_REF'],
  ['gitlabMissingRef', 'GITLAB_MISSING_REF'],
  ['gitlabMissingPath', 'GITLAB_MISSING_PATH'],
  ['gitlabMissingBlobSha', 'GITLAB_MISSING_BLOB_SHA'],
  ['logOutputDir', 'LOG_OUTPUT_DIR'],
  ['logLevel', 'LOG_LEVEL'],
  ['ctReportOutput', 'CT_REPORT_OUTPUT'],
  ['ctConfig', 'CT_CONFIG'],
  ['testRunLogPath', 'SQE3_RUN_LOG_PATH'],
];

const originalEnv = { ...process.env };

beforeEach(() => {
  for (const [, key] of getters) delete process.env[key];
});

afterEach(() => {
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

describe('environment configuration', () => {
  it('exposes stable defaults', () => {
    expect(DEFAULT_BASE_URL).toBe('https://gitlab.com/api/v4');
    expect(DEFAULT_TIMEOUT_MS).toBe(10_000);
    expect(DEFAULT_USER_AGENT).toBe('SQE3-GitLab-Test-Framework/1.0');
    expect(Object.isFrozen(environment)).toBe(true);
  });

  it.each(getters)('reads %s from %s', (getter, key) => {
    process.env[key] = `value-for-${key}`;
    expect(environment[getter]).toBe(`value-for-${key}`);
  });

  it('prefers Labels-specific tokens and falls back to shared tokens', () => {
    process.env.GITLAB_TOKEN_EDITOR = 'shared-editor';
    process.env.GITLAB_TOKEN_READER = 'shared-reader';
    expect(environment.gitlabLabelsTokenEditor).toBe('shared-editor');
    expect(environment.gitlabLabelsTokenReader).toBe('shared-reader');

    process.env.GITLAB_LABELS_TOKEN_EDITOR = 'labels-editor';
    process.env.GITLAB_LABELS_TOKEN_READER = 'labels-reader';
    expect(environment.gitlabLabelsTokenEditor).toBe('labels-editor');
    expect(environment.gitlabLabelsTokenReader).toBe('labels-reader');
  });

  it('returns undefined when a variable is absent', () => {
    for (const [getter] of getters) expect(environment[getter]).toBeUndefined();
  });

  it('updates the test run log path', () => {
    setTestRunLogPath('/tmp/run.jsonl');
    expect(environment.testRunLogPath).toBe('/tmp/run.jsonl');
  });
});

describe('resolveGitLabToken', () => {
  it('prefers an explicit token', () => {
    process.env.GITLAB_TOKEN_EDITOR = 'editor';
    expect(resolveGitLabToken('explicit')).toBe('explicit');
  });

  it('falls back through editor, token, GLAB token and reporter', () => {
    process.env.GITLAB_TOKEN_EDITOR = 'editor';
    process.env.GITLAB_TOKEN = 'token';
    process.env.GLAB_TOKEN = 'glab';
    process.env.GITLAB_TOKEN_REPORTER = 'reporter';

    expect(resolveGitLabToken()).toBe('editor');
    delete process.env.GITLAB_TOKEN_EDITOR;
    expect(resolveGitLabToken()).toBe('token');
    delete process.env.GITLAB_TOKEN;
    expect(resolveGitLabToken()).toBe('glab');
    delete process.env.GLAB_TOKEN;
    expect(resolveGitLabToken()).toBe('reporter');
    delete process.env.GITLAB_TOKEN_REPORTER;
    expect(resolveGitLabToken()).toBe('');
  });
});

describe('resolveGitLabRetryLimit', () => {
  it('returns zero when unset', () => {
    expect(resolveGitLabRetryLimit()).toBe(0);
  });

  it('parses a non-negative integer', () => {
    process.env.GITLAB_RETRY_LIMIT = '3';
    expect(resolveGitLabRetryLimit()).toBe(3);
  });

  it.each(['-1', '1.5', 'not-a-number'])(
    'rejects the invalid limit %s',
    (value) => {
      process.env.GITLAB_RETRY_LIMIT = value;
      expect(() => resolveGitLabRetryLimit()).toThrow(
        'GITLAB_RETRY_LIMIT must be a non-negative integer.',
      );
    },
  );
});
