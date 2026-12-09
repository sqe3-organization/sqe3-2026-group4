import { check } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter, Trend } from 'k6/metrics';

const rates = { baseline: 1, comparison: 2 };
const profile = __ENV.WIKI_LOAD_PROFILE;
const rate = rates[profile];
const duration = '16s';
const vus = profile === 'comparison' ? 4 : 1;
const baseUrl = __ENV.GITLAB_BASE_URL?.replace(/\/+$/, '');
const project = __ENV.GITLAB_WIKI_PROJECT_ID;
const token = __ENV.GITLAB_WIKI_TOKEN_READER;
if (!rate || !baseUrl || !project || !token || !__ENV.WIKI_LOAD_SUMMARY) {
  throw new Error('Run this scenario through bun run test:performance:wiki.');
}

const payloadBytes = new Trend('wiki_payload_bytes');
const pageCount = new Trend('wiki_pages_per_response');
const rateLimited = new Counter('wiki_rate_limited');
const variants = ['summary', 'content'];

export const options = {
  scenarios: {
    list: {
      executor: 'constant-arrival-rate',
      rate,
      duration,
      timeUnit: '1s',
      preAllocatedVUs: vus,
      maxVUs: vus,
    },
  },
  summaryTrendStats: ['avg', 'min', 'med', 'p(95)', 'max'],
  thresholds: {
    checks: ['rate==1'],
    dropped_iterations: ['count==0'],
    http_req_failed: ['rate==0'],
    wiki_rate_limited: ['count==0'],
    ...Object.fromEntries(
      variants.flatMap((variant) => [
        [`http_req_duration{variant:${variant}}`, ['p(95)<3000']],
        [`http_reqs{variant:${variant}}`, ['count>0']],
        [`wiki_payload_bytes{variant:${variant}}`, ['min>=2']],
        [`wiki_pages_per_response{variant:${variant}}`, ['min>=0']],
      ]),
    ),
  },
};

export default function listWiki() {
  const variant = variants[exec.scenario.iterationInTest % variants.length];
  const withContent = variant === 'content';
  const tags = { variant };
  const response = http.get(
    `${baseUrl}/projects/${project}/wikis?with_content=${withContent}&per_page=10&page=1`,
    {
      headers: { Accept: 'application/json', 'PRIVATE-TOKEN': token },
      redirects: 0,
      timeout: '4s',
      tags: { ...tags, name: 'GET /projects/:id/wikis' },
    },
  );

  rateLimited.add(Number(response.status === 429));
  if (response.status === 429) {
    const responseHeaders = Object.fromEntries(
      Object.entries(response.headers).map(([name, value]) => [
        name.toLowerCase(),
        value,
      ]),
    );
    const headers = [
      'Retry-After',
      'RateLimit-Remaining',
      'RateLimit-ResetTime',
      'X-Request-Id',
    ];
    const details = headers.map(
      (name) =>
        `${name}=${responseHeaders[name.toLowerCase()] ?? 'unavailable'}`,
    );
    exec.test.abort(
      `GitLab returned HTTP 429 on ${variant}. ${details.join(', ')}`,
    );
  }

  let pages;
  try {
    pages = response.json();
  } catch {
    pages = null;
  }
  check(
    response,
    { 'wiki list returned HTTP 200': (result) => result.status === 200 },
    tags,
  );
  if (
    check(
      pages,
      {
        'wiki list returned the requested representation': (rows) =>
          Array.isArray(rows) &&
          rows.every(
            (row) =>
              typeof row?.slug === 'string' &&
              (withContent
                ? typeof row.content === 'string'
                : !Object.hasOwn(row, 'content')),
          ),
      },
      tags,
    )
  ) {
    pageCount.add(pages.length, tags);
    payloadBytes.add(
      encodeURIComponent(response.body).replace(/%[\dA-F]{2}/g, '.').length,
      tags,
    );
  }
}

export function handleSummary(data) {
  const report = { profile, rate, duration, vus, ...data };
  const totals = [
    `Requests: ${data.metrics.http_reqs?.values.count ?? 0}`,
    `HTTP 429: ${data.metrics.wiki_rate_limited?.values.count ?? 0}`,
    `Dropped iterations: ${data.metrics.dropped_iterations?.values.count ?? 0}`,
  ];
  const lines = variants.map((variant) => {
    const samples =
      data.metrics[`http_reqs{variant:${variant}}`]?.values.count ?? 0;
    const p95 =
      data.metrics[`http_req_duration{variant:${variant}}`]?.values['p(95)'];
    return `${variant}: ${samples} requests, p95 ${p95?.toFixed(2) ?? 'unavailable'} ms`;
  });
  return {
    [__ENV.WIKI_LOAD_SUMMARY]: `${JSON.stringify(report, null, 2)}\n`,
    stdout: `\n${[...totals, ...lines].join('\n')}\n`,
  };
}
