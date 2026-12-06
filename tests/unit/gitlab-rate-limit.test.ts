import { describe, expect, it, vi } from 'vitest';
import { skipIfGitLabRateLimited } from '@tests/support/gitlab-rate-limit.ts';

describe('skipIfGitLabRateLimited', () => {
  it('skips the live test when GitLab returns HTTP 429', () => {
    const skip = vi.fn((message?: string): never => {
      throw new Error(message);
    });

    expect(() => skipIfGitLabRateLimited(429, skip)).toThrow(/HTTP 429/);
    expect(skip).toHaveBeenCalledOnce();
  });

  it('does not skip other HTTP responses', () => {
    const skip = vi.fn((message?: string): never => {
      throw new Error(message);
    });

    expect(() => skipIfGitLabRateLimited(401, skip)).not.toThrow();
    expect(skip).not.toHaveBeenCalled();
  });
});
