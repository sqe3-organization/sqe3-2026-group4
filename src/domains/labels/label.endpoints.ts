const labels = (projectId: string) => `projects/${projectId}/labels`;

export const labelEndpoints = {
  labels,
  label: (projectId: string, identifier: number | string) =>
    `${labels(projectId)}/${encodeURIComponent(String(identifier))}`,
} as const;
