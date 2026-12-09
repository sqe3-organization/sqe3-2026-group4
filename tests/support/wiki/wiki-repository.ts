import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const execGit = promisify(execFile);

export class WikiRepository {
  constructor(
    private readonly directory: string,
    private readonly remote: string,
    private readonly token: string,
  ) {}

  private async git(...args: string[]): Promise<string> {
    const { stdout } = await execGit(
      'git',
      ['-c', 'credential.helper=', ...args],
      {
        cwd: this.directory,
        timeout: 15_000,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: '0',
          GIT_CONFIG_COUNT: '1',
          GIT_CONFIG_KEY_0: `http.${this.remote}.extraHeader`,
          GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`oauth2:${this.token}`).toString('base64')}`,
        },
      },
    );
    return stdout;
  }

  async initialize(): Promise<void> {
    await this.git('init', '--quiet');
  }

  async pageRevision(slug: string): Promise<string> {
    await this.git('fetch', '--quiet', '--no-tags', this.remote, 'HEAD');
    return (
      await this.git(
        'log',
        '-1',
        '--format=%H',
        'FETCH_HEAD',
        '--',
        `${slug}.md`,
      )
    ).trim();
  }

  async readFile(branch: string, path: string): Promise<string> {
    await this.git(
      'fetch',
      '--quiet',
      '--no-tags',
      this.remote,
      `refs/heads/${branch}`,
    );
    return this.git('show', `FETCH_HEAD:${path}`);
  }

  async withBranch<T>(name: string, use: () => Promise<T>): Promise<T> {
    const ref = `refs/heads/${name}`;
    await this.git('fetch', '--quiet', '--no-tags', this.remote, 'HEAD');
    await this.git(
      'push',
      '--quiet',
      `--force-with-lease=${ref}:`,
      this.remote,
      `FETCH_HEAD:${ref}`,
    );
    try {
      return await use();
    } finally {
      await this.removeBranch(ref);
    }
  }

  private async removeBranch(ref: string): Promise<void> {
    await this.git('push', '--quiet', this.remote, `:${ref}`);
    const remaining = await this.git('ls-remote', '--heads', this.remote, ref);
    if (remaining.trim())
      throw new Error(`Could not remove Wiki test branch ${ref}.`);
  }
}

export async function withWikiRepository<T>(
  remote: URL,
  token: string,
  use: (repository: WikiRepository) => Promise<T>,
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), 'sqe3-wiki-'));
  try {
    const repository = new WikiRepository(directory, remote.href, token);
    await repository.initialize();
    return await use(repository);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
