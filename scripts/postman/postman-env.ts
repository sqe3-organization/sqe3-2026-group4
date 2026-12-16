import { mkdirSync, writeFileSync } from 'node:fs';
import { DEFAULT_BASE_URL, environment } from '@/core/env.ts';

interface PostmanVariable {
  key: string;
  value: string;
  type: 'secret';
  enabled: boolean;
}

interface PostmanEnvironment {
  name: string;
  values: PostmanVariable[];
  _postman_variable_scope: 'environment';
}

function required(value: string | undefined, name: string): string {
  if (!value)
    throw new Error(
      `Set ${name} in .env before generating the Postman environments.`,
    );

  return value;
}

function postmanEnvironment(
  name: string,
  values: Record<string, string>,
): PostmanEnvironment {
  return {
    name,
    values: Object.entries(values).map(([key, value]) => ({
      key,
      value,
      type: 'secret',
      enabled: true,
    })),
    _postman_variable_scope: 'environment',
  };
}

const baseUrl = environment.gitlabBaseUrl || DEFAULT_BASE_URL;
const environments: Record<string, () => PostmanEnvironment> = {
  'project-labels': () =>
    postmanEnvironment('SQE3 — Project labels', {
      base_url: baseUrl,
      project_id: required(
        environment.gitlabLabelsProjectId || environment.gitlabWikiProjectId,
        'GITLAB_LABELS_PROJECT_ID or GITLAB_WIKI_PROJECT_ID',
      ),
      token_label_manager: required(
        environment.gitlabLabelsTokenEditor,
        'GITLAB_LABELS_TOKEN_EDITOR or GITLAB_TOKEN_EDITOR',
      ),
      token_label_reader: required(
        environment.gitlabLabelsTokenReader,
        'GITLAB_LABELS_TOKEN_READER or GITLAB_TOKEN_READER',
      ),
    }),
  'project-issues': () => {
    const issuesToken = required(
      environment.gitlabIssuesToken,
      'GITLAB_ISSUES_TOKEN or GITLAB_TOKEN_EDITOR',
    );
    return postmanEnvironment('SQE3 — Project issues', {
      base_url: baseUrl,
      project_id: required(
        environment.gitlabIssuesProjectId || environment.gitlabWikiProjectId,
        'GITLAB_ISSUES_PROJECT_ID or GITLAB_WIKI_PROJECT_ID',
      ),
      token_reporter: issuesToken,
      token_owner: issuesToken,
      token_guest: 'invalid-token-sqe3',
    });
  },
  repositories: () =>
    postmanEnvironment('SQE3 — Repositories', {
      base_url: baseUrl,
      project_id: required(environment.gitlabProjectId, 'GITLAB_PROJECT_ID'),
      ref: required(environment.gitlabRepositoryRef, 'GITLAB_REPOSITORY_REF'),
      readme_blob_sha: required(
        environment.gitlabReadmeBlobSha,
        'GITLAB_README_BLOB_SHA',
      ),
      private_project_id: required(
        environment.gitlabPrivateProjectId,
        'GITLAB_PRIVATE_PROJECT_ID',
      ),
      private_ref: required(environment.gitlabPrivateRef, 'GITLAB_PRIVATE_REF'),
      missing_ref: required(environment.gitlabMissingRef, 'GITLAB_MISSING_REF'),
      missing_path: required(
        environment.gitlabMissingPath,
        'GITLAB_MISSING_PATH',
      ),
      missing_blob_sha: required(
        environment.gitlabMissingBlobSha,
        'GITLAB_MISSING_BLOB_SHA',
      ),
      token_editor: required(
        environment.gitlabRepositoriesToken,
        'GITLAB_REPOSITORIES_TOKEN or GITLAB_TOKEN_EDITOR',
      ),
    }),
  'project-wiki': () =>
    postmanEnvironment('SQE3 — Project wiki', {
      base_url: baseUrl,
      project_id: required(
        environment.gitlabWikiProjectId,
        'GITLAB_WIKI_PROJECT_ID',
      ),
      empty_project_id: required(
        environment.gitlabWikiEmptyProjectId,
        'GITLAB_WIKI_EMPTY_PROJECT_ID',
      ),
      token_editor: required(
        environment.gitlabWikiTokenEditor,
        'GITLAB_WIKI_TOKEN_EDITOR or GITLAB_TOKEN_EDITOR',
      ),
      token_reader: required(
        environment.gitlabWikiTokenReader,
        'GITLAB_WIKI_TOKEN_READER or GITLAB_TOKEN_READER',
      ),
    }),
};

const requested = process.argv[2];
if (requested && !Object.hasOwn(environments, requested)) {
  throw new Error(
    `Unknown Postman environment "${requested}". Choose one of ${Object.keys(environments).join(', ')}.`,
  );
}

const selectedEnvironments = Object.entries(environments)
  .filter(([slug]) => !requested || slug === requested)
  .map(([slug, build]) => ({ slug, content: build() }));

mkdirSync('reports/postman', { recursive: true });

for (const { slug, content } of selectedEnvironments) {
  const file = `reports/postman/${slug}.postman_environment.json`;
  writeFileSync(file, `${JSON.stringify(content, null, 2)}\n`, { mode: 0o600 });
  console.log(
    `${file} (${content.values.map((variable) => variable.key).join(', ')})`,
  );
}
