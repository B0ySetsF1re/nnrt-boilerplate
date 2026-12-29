import type { IncomingMessage } from 'node:http';

/** Whether the client hung up, by the state of its connection and not by any error. */
export function clientLeft(request: IncomingMessage): boolean {
  return request.socket.destroyed || (request.destroyed && !request.complete);
}
