import { AsyncLocalStorage } from 'async_hooks';
import { NextFunction, Request, Response } from 'express';

/** Per-request facts that code deep in a service may need (the audit log's IP). */
export interface RequestContext {
  ip?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function requestContextMiddleware(req: Request, _res: Response, next: NextFunction): void {
  storage.run({ ip: req.ip }, next);
}

export function currentRequestContext(): RequestContext | undefined {
  return storage.getStore();
}
