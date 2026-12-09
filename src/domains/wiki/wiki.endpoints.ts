const pages = (projectId: string) => `projects/${projectId}/wikis`;

export const wikiEndpoints = {
  pages,
  attachments: (projectId: string) => `${pages(projectId)}/attachments`,
  page: (projectId: string, slug: string) =>
    `${pages(projectId)}/${encodeURIComponent(slug)}`,
} as const;
