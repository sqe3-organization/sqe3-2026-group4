import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Got, Response } from 'got';
import { expect } from 'vitest';
import { createGitLabClient } from '@/core/client.ts';
import { DEFAULT_BASE_URL, environment } from '@/core/env.ts';
import { logTestStep } from '@/core/logger.ts';
import { requestManager } from '@/core/request-manager.ts';
import { repositoryEndpoints } from '@/domains/repositories/repository.endpoints.ts';
import { expectRepositoryTreeContract } from '@tests/support/repositories/repositories-contract.ts';
import {
  BlobSchema,
  GitLabErrorSchema,
  GitLabUserSchema,
  RepositoryFileCommitSchema,
  RepositoryFileSchema,
  RepositoryProjectSchema,
  RepositoryTreeSchema,
  type Blob,
  type GitLabError,
  type GitLabUser,
  type RepositoryFile,
  type RepositoryFileCommit,
  type RepositoryTree
} from '@/domains/repositories/repository.schema.ts';

export interface RepositoryJsonCase {
  case_id: string;
  description_scenario: string;
  file_path: string;
  content: string;
  encoding: string;
  expected_status: number;
  negative_kind?: 'duplicate' | 'missing_branch' | 'invalid_encoding' | 'unauthorized';
}

export interface RepositoryCsvCase {
  case_id: string;
  file_path: string;
  content: string;
  encoding: string;
  expected_status: number;
  validation_rule: string;
}

interface RepositoryDatasetFile {
  positive_boundary_cases: RepositoryJsonCase[];
  negative_edge_cases: RepositoryJsonCase[];
}

export function loadRepositoryJsonDatasets(): RepositoryDatasetFile {
  const filePath = path.resolve(process.cwd(), 'tests/data/repositories/repositories-dynamic-datasets.json');
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

export function loadRepositoryCsvCases(): RepositoryCsvCase[] {
  const filePath = path.resolve(process.cwd(), 'tests/data/repositories/repositories-edge-cases.csv');
  const raw = fs.readFileSync(filePath, 'utf-8').trim().split('\n');
  const [headerLine, ...dataLines] = raw;
  if (!headerLine) return [];

  return dataLines.map((line) => {
    const parts =
      line.match(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)?.map((s) =>
        s.replace(/^,/, '').replace(/^"|"$/g, '').trim()
      ) ?? [];
    return {
      case_id: parts[0] ?? '',
      file_path: parts[1] ?? '',
      content: parts[2] ?? '',
      encoding: parts[3] ?? 'text',
      expected_status: Number(parts[4] || 201),
      validation_rule: parts[5] ?? ''
    };
  });
}

export function expectValidTree(body: unknown): RepositoryTree {
  expectRepositoryTreeContract(body);
  return RepositoryTreeSchema.parse(body);
}

export function expectValidBlob(body: unknown): Blob {
  return BlobSchema.parse(body);
}

export function expectValidFile(body: unknown): RepositoryFile {
  return RepositoryFileSchema.parse(body);
}

export function expectValidFileCommit(body: unknown): RepositoryFileCommit {
  return RepositoryFileCommitSchema.parse(body);
}

export function expectValidGitLabUser(body: unknown): GitLabUser {
  return GitLabUserSchema.parse(body);
}

export function expectValidGitLabError(body: unknown): GitLabError {
  return GitLabErrorSchema.parse(body);
}

export function gitBlobSha(bytes: Buffer): string {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

export class RepositoryContext {
  readonly projectId: string;
  readonly writeProjectId: string;
  readonly ref: string;
  readonly readmeBlobSha: string;
  readonly privateProjectId: string;
  readonly privateRef: string;
  readonly missingRef: string;
  readonly missingPath: string;
  readonly missingBlobSha: string;
  baseUrl: string;
  readonly runDirectory: string;
  readonly testBranch: string;
  defaultBranch = '';
  editorClient!: Got;
  anonymousClient!: Got;
  invalidTokenClient!: Got;
  private readonly trackedFilePaths = new Set<string>();
  private readonly token = environment.gitlabRepositoriesToken?.trim() ?? '';
  private branchCreated = false;
  private writeRepositoryEmpty = false;

  constructor() {
    this.projectId = environment.gitlabProjectId || '86160682';
    this.writeProjectId =
      environment.gitlabRepositoriesWriteProjectId ||
      environment.gitlabProjectId ||
      this.projectId;
    this.ref =
      environment.gitlabRepositoryRef ||
      'bee3de554beadc2569fc232da1b807d2f0d47d72';
    this.readmeBlobSha =
      environment.gitlabReadmeBlobSha ||
      '38475efa6b4cd07666eacc81bafcb9d9c5b4664a';
    this.privateProjectId = environment.gitlabPrivateProjectId || '86430922';
    this.privateRef = environment.gitlabPrivateRef || 'master';
    this.missingRef =
      environment.gitlabMissingRef || 'sqe3-missing-ref-nonexistent';
    this.missingPath =
      environment.gitlabMissingPath || 'sqe3-absent-path-nonexistent';
    this.missingBlobSha =
      environment.gitlabMissingBlobSha ||
      '0000000000000000000000000000000000000000';
    this.baseUrl = environment.gitlabBaseUrl || DEFAULT_BASE_URL;
    this.runDirectory = `sqe3-auto-tests/${randomUUID()}`;
    this.testBranch = this.runDirectory;
    this.rebuildClients();
  }

  async init(): Promise<void> {
    expect(this.token, 'Set GITLAB_REPOSITORIES_TOKEN to run the live Repositories tests.')
      .not.toBe('');

    const response = await requestManager.request(
      'GET',
      repositoryEndpoints.project(this.writeProjectId),
      { client: this.editorClient, testCase: 'GLOBAL_SETUP' }
    );
    expect(
      response.statusCode,
      `Expected access to GitLab fixture project ${this.writeProjectId} using GITLAB_REPOSITORIES_TOKEN.`,
    ).toBe(200);
    const project = RepositoryProjectSchema.parse(response.body);
    this.defaultBranch = project.default_branch;
    this.writeRepositoryEmpty = project.empty_repo;
    logTestStep(
      'GLOBAL_SETUP',
      `Initialized RepositoryContext on ${this.baseUrl}: read project ${this.projectId}, write project ${this.writeProjectId} (default branch ${this.defaultBranch}), test branch ${this.testBranch}`
    );
  }

  private rebuildClients(): void {
    const userAgent = 'SQE3-GitLab-Test-Framework/1.0 (Repositories-Module)';
    const clientFor = (token: string) => {
      const client = createGitLabClient({ baseUrl: this.baseUrl, token, userAgent });
      if (environment.gitlabRetryLimit !== undefined) return client;

      return client.extend({
        retry: {
          limit: 2,
          methods: ['GET'],
          statusCodes: [],
          errorCodes: ['ECONNRESET'],
        },
      });
    };
    this.editorClient = clientFor(this.token);
    this.anonymousClient = clientFor('');
    this.invalidTokenClient = clientFor('invalid-token-sqe3');
  }

  trackedFilePathList(): string[] {
    return Array.from(this.trackedFilePaths);
  }

  getTrackedCount(): number {
    return this.trackedFilePaths.size;
  }

  branchReady(): boolean {
    return this.branchCreated;
  }

  async getTreeViaManager(
    searchParams: Record<string, string | number>,
    testCase = 'TC_REPO_TREE'
  ): Promise<Response<RepositoryTree | Record<string, unknown>>> {
    return requestManager.request<RepositoryTree>(
      'GET',
      repositoryEndpoints.tree(this.projectId),
      { client: this.editorClient, searchParams, testCase }
    );
  }

  async getBlobViaManager(
    sha: string,
    testCase = 'TC_REPO_BLOB'
  ): Promise<Response<Blob | Record<string, unknown>>> {
    return requestManager.request<Blob>('GET', repositoryEndpoints.blob(this.projectId, sha), {
      client: this.editorClient,
      testCase
    });
  }

  async getRawBlobViaManager(
    sha: string,
    testCase = 'TC_REPO_RAW_BLOB'
  ): Promise<Response<string>> {
    return requestManager.request('GET', repositoryEndpoints.rawBlob(this.projectId, sha), {
      client: this.editorClient,
      responseType: 'text',
      testCase
    });
  }

  async ensureTestCaseBranch(testCase: string): Promise<void> {
    if (this.branchCreated) return;
    if (this.writeRepositoryEmpty || this.defaultBranch.startsWith('sqe3-auto-tests/')) {
      throw new Error(
        `Initialize fixture project ${this.writeProjectId} with a permanent default branch before running write tests.`,
      );
    }
    const bootstrapPath = `${this.runDirectory}/bootstrap.md`;
    const response = await this.createFileViaManager(
      bootstrapPath,
      'Framework bootstrap file created by the automated setup hook',
      'text',
      `${testCase}_BRANCH_SETUP`
    );
    expect(response.statusCode).toBe(201);
    logTestStep(`${testCase}_BRANCH_SETUP`, `Created isolated test branch ${this.testBranch}`);
  }

  async createFileViaManager(
    filePath: string,
    content: string,
    encoding: string,
    testCase = 'TC_REPO_FILE_CREATE',
    client: Got = this.editorClient,
    includeBranch = true
  ): Promise<Response<RepositoryFile | Record<string, unknown>>> {
    const payload: Record<string, unknown> = {
      content,
      encoding,
      commit_message: `SQE3 automated test ${testCase}: create ${filePath}`
    };
    if (includeBranch) payload.branch = this.testBranch;
    if (!this.branchCreated && includeBranch) payload.start_branch = this.defaultBranch;

    const response = await requestManager.request<RepositoryFile>(
      'POST',
      repositoryEndpoints.file(this.writeProjectId, filePath),
      { client, json: payload, testCase }
    );

    if (response.statusCode === 201) {
      this.branchCreated = true;
      this.trackedFilePaths.add(filePath);
    }
    return response;
  }

  async getFileViaManager(
    filePath: string,
    testCase = 'TC_REPO_FILE_GET'
  ): Promise<Response<RepositoryFile | Record<string, unknown>>> {
    return requestManager.request<RepositoryFile>(
      'GET',
      repositoryEndpoints.file(this.writeProjectId, filePath),
      { client: this.editorClient, searchParams: { ref: this.testBranch }, testCase }
    );
  }

  async updateFileViaManager(
    filePath: string,
    content: string,
    encoding: string,
    testCase = 'TC_REPO_FILE_UPDATE'
  ): Promise<Response<RepositoryFile | Record<string, unknown>>> {
    const response = await requestManager.request<RepositoryFile>(
      'PUT',
      repositoryEndpoints.file(this.writeProjectId, filePath),
      {
        client: this.editorClient,
        json: {
          branch: this.testBranch,
          content,
          encoding,
          commit_message: `SQE3 automated test ${testCase}: update ${filePath}`
        },
        testCase
      }
    );
    return response;
  }

  async deleteFileViaManager(
    filePath: string,
    testCase = 'TC_REPO_FILE_DELETE',
    client: Got = this.editorClient
  ): Promise<Response<unknown>> {
    const response = await requestManager.request(
      'DELETE',
      repositoryEndpoints.file(this.writeProjectId, filePath),
      {
        client,
        json: {
          branch: this.testBranch,
          commit_message: `SQE3 automated test ${testCase}: delete ${filePath}`
        },
        testCase
      }
    );
    if (response.statusCode === 204 || response.statusCode === 200) {
      this.trackedFilePaths.delete(filePath);
    }
    return response;
  }

  async deleteBranchViaManager(testCase = 'TC_REPO_BRANCH_DELETE'): Promise<Response<unknown>> {
    return requestManager.request(
      'DELETE',
      repositoryEndpoints.branch(this.writeProjectId, this.testBranch),
      { client: this.editorClient, testCase }
    );
  }

  async cleanupAll(testCase = 'TEARDOWN_CLEANUP'): Promise<void> {
    const leftovers = this.trackedFilePathList();
    logTestStep(
      testCase,
      `Executing automated post-condition teardown: ${leftovers.length} tracked files and test branch ${this.testBranch}`
    );

    for (const filePath of leftovers) {
      try {
        const response = await this.deleteFileViaManager(filePath, `${testCase}_FILE`);
        logTestStep(
          `${testCase}_FILE`,
          `Teardown: deleted tracked file ${filePath} (HTTP ${response.statusCode})`
        );
      } catch (err: unknown) {
        logTestStep(
          `${testCase}_FILE`,
          `Teardown: failed to delete tracked file ${filePath}: ${err}`
        );
      } finally {
        this.trackedFilePaths.delete(filePath);
      }
    }

    if (!this.branchCreated) return;

    const response = await this.deleteBranchViaManager(`${testCase}_BRANCH`);
    expect(response.statusCode, `Could not delete test branch ${this.testBranch}`).toBe(204);
    this.branchCreated = false;
    logTestStep(
      `${testCase}_BRANCH`,
      `Teardown: removed isolated test branch ${this.testBranch} (HTTP ${response.statusCode})`
    );
  }
}
