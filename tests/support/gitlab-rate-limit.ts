export function skipIfGitLabRateLimited(
  statusCode: number,
  skip: (message?: string) => never,
): void {
  if (statusCode === 429) {
    skip(
      'GitLab rate-limited this live request (HTTP 429); the assertion was not evaluated. Retry after the rate-limit window.',
    );
  }
}
