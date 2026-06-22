import { Request, Response, NextFunction } from 'express';
import { ZodError, ZodTypeAny } from 'zod';

// Add a 'source' argument that defaults to 'body'
export const validateRequest = (schema: ZodTypeAny, source: 'body' | 'params' | 'query' = 'body') => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      // Use the source to decide what to validate
      await schema.parseAsync(req[source]);
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(400).json({
          success: false,
          message: 'Validation failed',
          errors: error.issues.map(e => ({ path: e.path, message: e.message }))
        });
      }
      next(error);
    }
  };
};
