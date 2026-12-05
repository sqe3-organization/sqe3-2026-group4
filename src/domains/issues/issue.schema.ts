import { z } from 'zod';

export const IssueSchema = z.object({
  id: z.number(),
  iid: z.number(),
  project_id: z.number(),
  title: z.string(),
  description: z.string().nullable().optional(),
  state: z.enum(['opened', 'closed']),
  created_at: z.string(),
  updated_at: z.string().optional(),
  closed_at: z.string().nullable().optional(),
  confidential: z.boolean().optional(),
  labels: z.array(z.string()),
  author: z
    .object({
      id: z.number(),
      username: z.string(),
      name: z.string().optional(),
      state: z.string().optional(),
    })
    .optional(),
  web_url: z.string().url().optional(),
});

export const IssueListSchema = z.array(IssueSchema);

// With ?with_labels_details=true GitLab returns objects instead of names.
export const LabelDetailSchema = z.object({
  id: z.number(),
  name: z.string(),
  color: z.string(),
  description: z.string().nullable(),
  text_color: z.string(),
});

export const IssueWithLabelDetailsSchema = IssueSchema.extend({
  labels: z.array(LabelDetailSchema),
});

// Error bodies: { message: "..." }, { message: { field: [...] } } or { error: "..." }.
export const IssueErrorSchema = z.union([
  z.object({ message: z.union([z.string(), z.record(z.string(), z.array(z.string()))]) }),
  z.object({ error: z.string() }),
]);

export type Issue = z.infer<typeof IssueSchema>;
