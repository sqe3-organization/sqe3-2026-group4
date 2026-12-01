import { inject } from 'vitest';
import { setTestRunLogPath } from '@/core/env.ts';

setTestRunLogPath(inject('runLogPath'));
