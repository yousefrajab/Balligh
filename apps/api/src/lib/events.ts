import type { Request, Response } from 'express';

/**
 * Live updates over Server-Sent Events: each signed-in tab keeps one GET /api/v1/events open and the
 * server pushes small events to it (a new chat message, a read receipt). One process holds the
 * connections in memory, which is enough for this project; several servers would need a shared broker.
 */
const clients = new Map<number, Set<Response>>();

export type LiveEvent =
  | { type: 'message'; reportId: number; messageId: number; side: 'REPORTER' | 'STAFF' | 'SYSTEM' }
  | { type: 'read'; reportId: number; side: 'REPORTER' | 'STAFF' };

export function subscribe(req: Request, res: Response, userId: number) {
  res.set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // let nginx pass events through unbuffered
  });
  res.flushHeaders();
  res.write('retry: 5000\n\n');

  const set = clients.get(userId) ?? new Set<Response>();
  set.add(res);
  clients.set(userId, set);

  // A comment line every 25 s keeps proxies from closing an idle connection.
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(ping);
    set.delete(res);
    if (!set.size) clients.delete(userId);
  });
}

export function publish(userIds: Iterable<number>, event: LiveEvent) {
  const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  for (const id of new Set(userIds)) for (const res of clients.get(id) ?? []) res.write(payload);
}

export const connectedUsers = () => clients.size;
