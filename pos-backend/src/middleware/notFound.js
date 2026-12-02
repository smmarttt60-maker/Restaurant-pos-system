import { AppError } from '../lib/AppError.js';

export const notFound = (_req, _res, next) => {
  next(new AppError(404, 'NOT_FOUND', 'The requested resource was not found.'));
};
