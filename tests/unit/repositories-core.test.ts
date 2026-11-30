import { describe, it, expect } from 'vitest';
import { repositoryEndpoints } from '@/domains/repositories/repository.endpoints.ts';
import {
  TreeEntrySchema,
  RepositoryTreeSchema,
  BlobSchema,
  GitLabUserSchema,
  GitLabErrorSchema,
  RepositoryFileCommitSchema,
  RepositoryFileSchema
} from '@/domains/repositories/repository.schema.ts';

describe('Unit Tests: Repository Domain Endpoints and Schemas (Maddock García)', () => {
  describe('1. repositoryEndpoints Route Builders', () => {
    it('UNIT_REPO_EP_001: Should construct the tree endpoint path', () => {
      expect(repositoryEndpoints.tree('86160682')).toBe('projects/86160682/repository/tree');
    });

    it('UNIT_REPO_EP_002: Should construct the blob endpoint path with a SHA-40 value', () => {
      const sha = '38475efa6b4cd07666eacc81bafcb9d9c5b4664a';
      expect(repositoryEndpoints.blob('86160682', sha)).toBe(
        `projects/86160682/repository/blobs/${sha}`
      );
    });

    it('UNIT_REPO_EP_003: Should construct the raw blob endpoint path', () => {
      const sha = '0000000000000000000000000000000000000000';
      expect(repositoryEndpoints.rawBlob('86160682', sha)).toBe(
        `projects/86160682/repository/blobs/${sha}/raw`
      );
    });

    it('UNIT_REPO_EP_004: Should construct the project endpoint path', () => {
      expect(repositoryEndpoints.project('88312763')).toBe('projects/88312763');
    });

    it('UNIT_REPO_EP_005: Should URL-encode slashes in file paths for the files endpoint', () => {
      expect(repositoryEndpoints.file('86160682', 'docs/readme.md')).toBe(
        'projects/86160682/repository/files/docs%2Freadme.md'
      );
    });

    it('UNIT_REPO_EP_006: Should URL-encode slashes in branch names for the branches endpoint', () => {
      expect(repositoryEndpoints.branch('86160682', 'sqe3-auto-tests/1745000000')).toBe(
        'projects/86160682/repository/branches/sqe3-auto-tests%2F1745000000'
      );
    });
  });

  describe('2. TreeEntrySchema and RepositoryTreeSchema Zod Validation', () => {
    const validEntry = {
      id: '38475efa6b4cd07666eacc81bafcb9d9c5b4664a',
      name: 'README.md',
      type: 'blob',
      path: 'README.md',
      mode: '100644'
    };

    it('UNIT_REPO_TREE_001: Should parse a compliant blob tree entry', () => {
      const entry = TreeEntrySchema.parse(validEntry);
      expect(entry.type).toBe('blob');
      expect(entry.path).toBe('README.md');
    });

    it('UNIT_REPO_TREE_002: Should accept tree and commit entry types', () => {
      expect(TreeEntrySchema.parse({ ...validEntry, type: 'tree' }).type).toBe('tree');
      expect(TreeEntrySchema.parse({ ...validEntry, type: 'commit' }).type).toBe('commit');
    });

    it('UNIT_REPO_TREE_003: Should reject an invalid entry type', () => {
      expect(() =>
        TreeEntrySchema.parse({ ...validEntry, type: 'symlink' })
      ).toThrow();
    });

    it('UNIT_REPO_TREE_004: Should reject an entry missing the path field', () => {
      const { path: _path, ...withoutPath } = validEntry;
      expect(() => TreeEntrySchema.parse(withoutPath)).toThrow();
    });

    it('UNIT_REPO_TREE_005: Should parse an array of entries and reject non-array input', () => {
      const tree = RepositoryTreeSchema.parse([validEntry]);
      expect(tree).toHaveLength(1);
      expect(() => RepositoryTreeSchema.parse(validEntry)).toThrow();
    });
  });

  describe('3. BlobSchema Zod Validation', () => {
    const validBlob = {
      sha: '38475efa6b4cd07666eacc81bafcb9d9c5b4664a',
      size: 194,
      encoding: 'base64',
      content: 'IyBMYWJvcmF0b3JpbyBTZW1hbmEgMQ=='
    };

    it('UNIT_REPO_BLOB_001: Should parse a compliant blob payload', () => {
      const blob = BlobSchema.parse(validBlob);
      expect(blob.encoding).toBe('base64');
      expect(blob.size).toBe(194);
    });

    it('UNIT_REPO_BLOB_002: Should reject a blob with a non-base64 encoding literal', () => {
      expect(() => BlobSchema.parse({ ...validBlob, encoding: 'utf8' })).toThrow();
    });

    it('UNIT_REPO_BLOB_003: Should reject a blob missing content', () => {
      const { content: _content, ...withoutContent } = validBlob;
      expect(() => BlobSchema.parse(withoutContent)).toThrow();
    });
  });

  describe('4. RepositoryFileSchema Zod Validation', () => {
    const validFile = {
      file_path: 'docs/dataset.md',
      blob_id: '38475efa6b4cd07666eacc81bafcb9d9c5b4664a',
      commit_id: 'bee3de554beadc2569fc232da1b807d2f0d47d72',
      content_sha256: 'a'.repeat(64),
      encoding: 'base64',
      branch: 'sqe3-auto-tests/1745000000',
      ref: 'sqe3-auto-tests/1745000000',
      last_commit_id: 'bee3de554beadc2569fc232da1b807d2f0d47d72',
      content: 'QURNSUUpg==',
      size: 42
    };

    it('UNIT_REPO_FILE_001: Should parse a compliant repository file payload', () => {
      const file = RepositoryFileSchema.parse(validFile);
      expect(file.file_path).toBe('docs/dataset.md');
      expect(file.branch).toBe('sqe3-auto-tests/1745000000');
    });

    it('UNIT_REPO_FILE_002: Should allow payloads without optional branch, ref and content fields', () => {
      const file = RepositoryFileSchema.parse({
        file_path: validFile.file_path,
        blob_id: validFile.blob_id,
        commit_id: validFile.commit_id,
        content_sha256: validFile.content_sha256,
        encoding: validFile.encoding
      });
      expect(file.branch).toBeUndefined();
      expect(file.content).toBeUndefined();
    });
    it('UNIT_REPO_FILE_003: Should reject a payload missing the blob_id', () => {
      const { blob_id: _blobId, ...withoutBlobId } = validFile;
      expect(() => RepositoryFileSchema.parse(withoutBlobId)).toThrow();
    });

    it('UNIT_REPO_FILE_004: Should reject a payload missing the commit_id', () => {
      const { commit_id: _commitId, ...withoutCommitId } = validFile;
      expect(() => RepositoryFileSchema.parse(withoutCommitId)).toThrow();
    });

    it('UNIT_REPO_FILE_005: Should reject a payload missing the content_sha256', () => {
      const { content_sha256: _sha, ...withoutSha } = validFile;
      expect(() => RepositoryFileSchema.parse(withoutSha)).toThrow();
    });

    it('UNIT_REPO_FILE_COMMIT_001: Should parse a create/update response with path and branch only', () => {
      const commit = RepositoryFileCommitSchema.parse({
        file_path: 'docs/dataset.md',
        branch: 'sqe3-auto-tests/1745000000'
      });
      expect(commit.file_path).toBe('docs/dataset.md');
      expect(commit.branch).toBe('sqe3-auto-tests/1745000000');
    });

    it('UNIT_REPO_FILE_COMMIT_002: Should reject a create response missing the branch', () => {
      expect(() => RepositoryFileCommitSchema.parse({ file_path: 'docs/dataset.md' })).toThrow();
    });
  });

  describe('5. GitLabUserSchema and GitLabErrorSchema Validation', () => {
    it('UNIT_REPO_USER_001: Should parse a compliant GitLab user payload', () => {
      const user = GitLabUserSchema.parse({ id: 12345678, username: 'maddock' });
      expect(user.id).toBe(12345678);
      expect(user.username).toBe('maddock');
    });

    it('UNIT_REPO_USER_002: Should reject a user payload missing the username', () => {
      expect(() => GitLabUserSchema.parse({ id: 12345678 })).toThrow();
    });

    it('UNIT_REPO_ERR_001: Should parse a compliant GitLab error payload', () => {
      const error = GitLabErrorSchema.parse({ message: '404 Not Found' });
      expect(error.message).toBe('404 Not Found');
    });

    it('UNIT_REPO_ERR_002: Should reject an error payload without a message field', () => {
      expect(() => GitLabErrorSchema.parse({ message: '' })).not.toThrow();
      expect(() => GitLabErrorSchema.parse({})).toThrow();
    });
  });
});
