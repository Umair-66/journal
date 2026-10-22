import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

// Validates a request body (or param) against a shared zod schema. The same
// schemas validate the web forms, so the two can never disagree.
export class ZodPipe<S extends z.ZodType> implements PipeTransform<unknown, z.output<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        message: 'Validation failed',
        issues: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    return result.data;
  }
}
