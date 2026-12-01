import type { Request, Response } from 'express';

/**
 * Server-Sent Events hub. Every mutation broadcasts a small "changed" event;
 * clients react by refetching, so both partners always see identical data.
 */
interface Client {
  id: number;
  userId: number;
  res: Response;
}

const clients = new Set<Client>();
let nextId = 1;

export interface ChangeEvent {
  type: 'change';
  entity: 'expense' | 'settlement' | 'category' | 'user' | 'settings';
  action: string;
  actorId: number;
  actorName: string;
  summary: string;
}

export interface PresenceEvent {
  type: 'presence';
  online: number[];
}

function send(res: Response, payload: ChangeEvent | PresenceEvent | { type: 'hello'; online: number[] }) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export function onlineUserIds(): number[] {
  return [...new Set([...clients].map((c) => c.userId))];
}

export function broadcast(event: ChangeEvent) {
  for (const c of clients) send(c.res, event);
}

function broadcastPresence() {
  const event: PresenceEvent = { type: 'presence', online: onlineUserIds() };
  for (const c of clients) send(c.res, event);
}

export function sseHandler(req: Request, res: Response) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n\n');
  const client: Client = { id: nextId++, userId: req.user!.id, res };
  clients.add(client);
  send(res, { type: 'hello', online: onlineUserIds() });
  broadcastPresence();

  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(client);
    broadcastPresence();
  });
}

export function closeAllStreams() {
  for (const c of clients) c.res.end();
  clients.clear();
}
