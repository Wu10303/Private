export class AppError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface FieldIssue {
  path: string;
  message: string;
}

export function validationError(details: FieldIssue[], message = '请求参数校验失败'): AppError {
  return new AppError(400, 'VALIDATION_ERROR', message, details);
}

export function notFoundError(code: string, message: string, details?: unknown): AppError {
  return new AppError(404, code, message, details);
}
