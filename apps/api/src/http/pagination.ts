import type { Request } from 'express';
import { z } from 'zod';

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
});

export function parsePagination(req: Request) {
  const { page, pageSize, search } = querySchema.parse(req.query);
  return { page, pageSize, search, skip: (page - 1) * pageSize, take: pageSize };
}

export function pageResponse<T>(items: T[], total: number, page: number, pageSize: number) {
  return { items, total, page, pageSize, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
}
