import { z } from 'zod';
import rawDatasets from '@tests/data/labels/labels-dynamic-datasets.json';

const labelVariant = z.strictObject({
  name: z.string().trim().min(1),
  color: z.string().trim().min(1),
  description: z.string().min(1),
});

export const labelsDatasets = z
  .strictObject({
    create: z.array(labelVariant).min(1),
    update: z.array(labelVariant).min(1),
  })
  .parse(rawDatasets);
