// Load profiles shared by the GitLab load spec and the local Gitea comparison,
// so both targets get exactly the same traffic.
export const ISSUE_LOAD_PROFILES = {
  baseline: { ratePerSecond: 1, durationSeconds: 60, maxInFlight: 4 },
  step: { ratePerSecond: 2, durationSeconds: 60, maxInFlight: 6 },
  peak: { ratePerSecond: 4, durationSeconds: 30, maxInFlight: 10 },
} as const;
export type IssueLoadProfile = keyof typeof ISSUE_LOAD_PROFILES;

// Each iteration asks for a different amount of data, so the runs show how the
// response size changes the response time.
export const ISSUE_LOAD_VARIANTS = ['LIST_1', 'LIST_20', 'LIST_100', 'DETAIL'] as const;
export type IssueLoadVariant = (typeof ISSUE_LOAD_VARIANTS)[number];

export const SEED_ISSUES = 100;
export const P95_LIMIT_MS = 3_000;

export function selectProfiles(value: string | undefined): IssueLoadProfile[] {
  return (value ?? '')
    .split(',')
    .map((name) => name.trim())
    .flatMap((name) => (name === 'all' ? Object.keys(ISSUE_LOAD_PROFILES) : [name]))
    .filter((name): name is IssueLoadProfile => name in ISSUE_LOAD_PROFILES);
}

export function variantFor(iteration: number): IssueLoadVariant {
  return ISSUE_LOAD_VARIANTS[iteration % ISSUE_LOAD_VARIANTS.length] as IssueLoadVariant;
}

export function pageSize(variant: IssueLoadVariant): number {
  return variant === 'DETAIL' ? 1 : Number(variant.split('_')[1]);
}
