import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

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

function loadDotEnv(path = '.env'): Record<string, string> {
  const values: Record<string, string> = {};

  let raw = '';
  try {
    raw = readFileSync(path, 'utf8');
  } catch {
    throw new Error(
      `Missing ${path}. Copy .env.example to .env and fill it in.`,
    );
  }

  for (const line of raw.split('\n')) {
    const match = line.match(/^([A-Z_]+)=(.*)$/);
    if (!match?.[1]) continue;
    values[match[1]] = (match[2] ?? '').trim();
  }

  return values;
}

function required(env: Record<string, string>, name: string): string {
  const value = env[name] ?? '';

  if (!value)
    throw new Error(
      `Set ${name} in .env before generating the Postman environments.`,
    );

  return value;
}

function environment(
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

const env = loadDotEnv();
const baseUrl = env.GITLAB_BASE_URL || 'https://gitlab.com/api/v4';
const editor = required(env, 'GITLAB_TOKEN_EDITOR');
const reader = required(env, 'GITLAB_TOKEN_READER');
const writableProject = required(env, 'GITLAB_WIKI_PROJECT_ID');

const environments: Record<string, PostmanEnvironment> = {
  'project-labels': environment('SQE3 — Project labels', {
    base_url: baseUrl,
    project_id: writableProject,
    token_label_manager: editor,
    token_label_reader: reader,
  }),
  'project-issues': environment('SQE3 — Project issues', {
    base_url: baseUrl,
    project_id: writableProject,
    token_reporter: editor,
    token_owner: editor,
    token_guest: 'invalid-token-sqe3',
  }),
  repositories: environment('SQE3 — Repositories', {
    base_url: baseUrl,
    project_id: required(env, 'GITLAB_PROJECT_ID'),
    ref: required(env, 'GITLAB_REPOSITORY_REF'),
    readme_blob_sha: required(env, 'GITLAB_README_BLOB_SHA'),
    private_project_id: required(env, 'GITLAB_PRIVATE_PROJECT_ID'),
    private_ref: required(env, 'GITLAB_PRIVATE_REF'),
    missing_ref: required(env, 'GITLAB_MISSING_REF'),
    missing_path: required(env, 'GITLAB_MISSING_PATH'),
    missing_blob_sha: required(env, 'GITLAB_MISSING_BLOB_SHA'),
    token_editor: editor,
  }),
  'project-wiki': environment('SQE3 — Project wiki', {
    base_url: baseUrl,
    project_id: writableProject,
    empty_project_id: required(env, 'GITLAB_WIKI_EMPTY_PROJECT_ID'),
    token_editor: editor,
    token_reader: reader,
  }),
};

mkdirSync('reports/postman', { recursive: true });

for (const [slug, content] of Object.entries(environments)) {
  const file = `reports/postman/${slug}.postman_environment.json`;
  writeFileSync(file, `${JSON.stringify(content, null, 2)}\n`, { mode: 0o600 });
  console.log(
    `${file} (${content.values.map((variable) => variable.key).join(', ')})`,
  );
}
