import { appendFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import pino, { type Logger } from 'pino';
import { environment } from '@/core/env.ts';

export const LOG_FILE_NAME = 'execution.jsonl';

export function createRunLogPath(): string {
  const root = resolve(environment.logOutputDir || 'logs');
  mkdirSync(root, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const directory = mkdtempSync(join(root, `run-${timestamp}-`));
  return join(directory, LOG_FILE_NAME);
}

let activeLog: { path: string; logger: Logger } | undefined;

function getLogger(): Logger {
  const logPath =
    environment.testRunLogPath || activeLog?.path || createRunLogPath();
  if (activeLog?.path === logPath) return activeLog.logger;
  const logger = pino(
    {
      level: environment.logLevel || 'info',
      base: { framework: 'SQE3-GitLab-API' },
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    {
      write(line) {
        appendFileSync(logPath, line, { mode: 0o600 });
      },
    },
  );
  activeLog = { path: logPath, logger };
  return logger;
}

interface RequestLogMeta {
  method: string;
  durationMs: number;
  testCase?: string;
  endpoint?: string;
  query?: Record<string, string>;
  bodyFields?: Record<string, string>;
}

interface ResponseLogMeta {
  statusCode: number;
  contentType?: string;
  responseProps?: string[];
}

export function logApiTransaction(meta: RequestLogMeta & ResponseLogMeta): void {
  const { method, statusCode, durationMs, testCase, ...traffic } = meta;
  const level =
    statusCode >= 500 ? 'error' : statusCode >= 400 ? 'warn' : 'info';
  getLogger()[level](
    {
      category: 'HTTP_REQUEST',
      method,
      statusCode,
      latencyMs: durationMs,
      testCase,
      ...traffic,
    },
    `HTTP ${method} returned ${statusCode}`,
  );
}

export function logRequestFailure(
  meta: RequestLogMeta & { statusCode?: number; errorCode: string },
): void {
  const { method, statusCode, durationMs, testCase, errorCode, endpoint } =
    meta;
  getLogger().error(
    {
      category: 'REQUEST_FAILURE',
      method,
      statusCode,
      latencyMs: durationMs,
      testCase,
      errorCode,
      endpoint,
    },
    `HTTP ${method} failed (${errorCode})`,
  );
}

export function logTestStep(testCase: string, message: string): void {
  getLogger().info({ category: 'TEST_STEP', testCase }, message);
}
