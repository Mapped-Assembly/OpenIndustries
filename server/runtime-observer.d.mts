import type { IncomingMessage, ServerResponse } from 'node:http';
/** Create a read-only proxy to one configured loopback origin. */
export function runtimeObserver(endpoint?: string): (request: IncomingMessage, response: ServerResponse) => Promise<void>;
