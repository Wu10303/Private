import { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from './errors.js';

export function requireBody(request: FastifyRequest, allowEmpty = false): unknown {
  const body = request.body;
  if (body === undefined) {
    if (allowEmpty) return {};
    throw new AppError(400, 'INVALID_JSON', '请求体不是合法的 JSON');
  }
  return body;
}

export function sendData(reply: FastifyReply, status: number, data: unknown) {
  return reply.code(status).send({ data });
}
