import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import IORedis from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { redisOptions, WORKER_TUNING } from './redis';

// rediss:// (Upstash and other hosted Redis) must speak TLS, naming the host;
// redis:// (the compose service) stays plain. BullMQ needs
// maxRetriesPerRequest null either way.
describe('redisOptions', () => {
  it('turns TLS on for rediss://, verified against the host name, and keeps BullMQ’s settings', () => {
    expect(redisOptions('rediss://default:secret@eu1-example-12345.upstash.io:6379')).toEqual({
      maxRetriesPerRequest: null,
      tls: { servername: 'eu1-example-12345.upstash.io' },
    });
    expect(redisOptions('redis://redis:6379')).toEqual({ maxRetriesPerRequest: null });
  });

  it('polls gently when idle (hosted Redis bills per command)', () => {
    expect(WORKER_TUNING).toEqual({ drainDelay: 60, stalledInterval: 300_000 });
  });
});

describe('the first bytes ioredis sends', () => {
  let server: Server;
  let port: number;
  const first: Buffer[] = [];

  beforeAll(async () => {
    server = createServer((socket) => {
      socket.once('data', (chunk) => {
        first.push(chunk);
        socket.destroy();
      });
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((ok) => server.close(() => ok())));

  async function hello(url: string): Promise<Buffer> {
    first.length = 0;
    const client = new IORedis(url, { ...redisOptions(url), lazyConnect: true, retryStrategy: () => null, enableOfflineQueue: false });
    client.on('error', () => undefined);
    await client.connect().catch(() => undefined);
    for (let i = 0; i < 50 && first.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    client.disconnect();
    return first[0] ?? Buffer.alloc(0);
  }

  it('opens rediss:// with a TLS ClientHello naming the host', async () => {
    const bytes = await hello(`rediss://default:pw@localhost:${port}`);
    expect(bytes[0]).toBe(0x16); // TLS handshake record
    expect(bytes[5]).toBe(0x01); // ClientHello
    expect(bytes.includes(Buffer.from('localhost'))).toBe(true); // SNI
    expect(bytes.includes(Buffer.from('AUTH'))).toBe(false); // nothing in the clear
  });

  it('opens redis:// in plain text', async () => {
    const bytes = await hello(`redis://default:pw@localhost:${port}`);
    expect(bytes.toString('latin1')).toMatch(/AUTH|INFO|\*\d/);
  });
});
