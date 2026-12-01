const repository = (projectId: string) => `projects/${projectId}/repository`;
const blob = (projectId: string, sha: string) =>
  `${repository(projectId)}/blobs/${sha}`;

export const repositoryEndpoints = {
  project: (projectId: string) => `projects/${projectId}`,
  tree: (projectId: string) => `${repository(projectId)}/tree`,
  blob,
  rawBlob: (projectId: string, sha: string) => `${blob(projectId, sha)}/raw`,
  file: (projectId: string, filePath: string) =>
    `${repository(projectId)}/files/${encodeURIComponent(filePath)}`,
  branch: (projectId: string, name: string) =>
    `${repository(projectId)}/branches/${encodeURIComponent(name)}`,
} as const;
