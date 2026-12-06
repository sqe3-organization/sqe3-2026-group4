import { z } from 'zod';

export const GitLabVersionSchema = z.object({
  version: z.string().min(1),
  revision: z.string().min(1),
});

export const RepositoryProjectSchema = z.object({
  default_branch: z.string().min(1),
  empty_repo: z.boolean(),
});

export const TreeEntrySchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(['blob', 'tree', 'commit']),
  path: z.string(),
  mode: z.string(),
});

export const RepositoryTreeSchema = z.array(TreeEntrySchema);

export const BlobSchema = z.object({
  sha: z.string(),
  size: z.number(),
  encoding: z.literal('base64'),
  content: z.string(),
});

export const GitLabUserSchema = z.object({
  id: z.number(),
  username: z.string(),
});

export const GitLabErrorSchema = z.object({
  message: z.string(),
});

export const RepositoryFileCommitSchema = z.object({
  file_path: z.string(),
  branch: z.string(),
});

export const RepositoryFileSchema = z.object({
  file_path: z.string(),
  blob_id: z.string(),
  commit_id: z.string(),
  content_sha256: z.string(),
  encoding: z.string(),
  branch: z.string().optional(),
  ref: z.string().optional(),
  last_commit_id: z.string().optional(),
  content: z.string().optional(),
  size: z.number().optional(),
});

export type RepositoryTree = z.infer<typeof RepositoryTreeSchema>;
export type Blob = z.infer<typeof BlobSchema>;
export type GitLabUser = z.infer<typeof GitLabUserSchema>;
export type GitLabError = z.infer<typeof GitLabErrorSchema>;
export type RepositoryFile = z.infer<typeof RepositoryFileSchema>;
export type RepositoryFileCommit = z.infer<typeof RepositoryFileCommitSchema>;
