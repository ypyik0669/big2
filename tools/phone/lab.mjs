// The lab: stands in front of the game server and adds a recorder to every page it serves, so a real
// phone in a real hand can be watched from this computer. Point the public tunnel at it, not at the game.
//
//   phone ── tunnel ──> :8723 (this, recorder added) ──> :8722 (the game, untouched)
//   this computer ────> 127.0.0.1:8724 (orders and results; never reachable through the tunnel)
//
//   node tools/phone/lab.mjs                      start it
//   curl 127.0.0.1:8724/devices                   who is connected
//   curl 127.0.0.1:8724/run --data 'return 1+1'   run something on the phone that connected last (?id= picks one)
//
// What the phone sends goes to tools/phone/logs/<device>.jsonl, one event per line.
import { randomUUID } from 'node:crypto';
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const GAME = { host: '127.0.0.1', port: Number(process.env.GAME_PORT ?? 8722) };
const PORT = Number(process.env.LAB_PORT ?? 8723);
const CONTROL_PORT = Number(process.env.LAB_CONTROL_PORT ?? 8724);
const LOGS = process.env.LAB_LOGS ?? fileURLToPath(new URL('./logs', import.meta.url));
const RECORDER = fileURLToPath(new URL('./recorder.js', import.meta.url));
const MAX_LOG_BYTES = 2_000_000;
const ORDER_WAIT_MS = 120_000;

await mkdir(LOGS, { recursive: true });

/** Pages that are connected now. */
const devices = new Map();
/** Orders on their way to a page: the script it will fetch, and who waits for the answer. */
const orders = new Map();

const readBody = (req, limit) =>
  new Promise((done, reject) => {
    const parts = [];
    let size = 0;
    req.on('data', (part) => {
      size += part.length;
      if (size > limit) {
        reject(new Error('too large'));
        req.destroy();
      } else parts.push(part);
    });
    req.on('end', () => done(Buffer.concat(parts).toString()));
    req.on('error', reject);
  });

async function saveLog(req, res) {
  const { id, events } = JSON.parse(await readBody(req, MAX_LOG_BYTES));
  if (!/^[a-z0-9]{6,20}$/.test(id) || !Array.isArray(events)) return res.writeHead(400).end();
  await appendFile(`${LOGS}/${id}.jsonl`, events.map((event) => `${JSON.stringify(event)}\n`).join(''));
  res.writeHead(204).end();
}

const lab = createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://lab');
  const script = { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' };
  if (pathname === '/__lab/recorder.js') {
    readFile(RECORDER).then((body) => res.writeHead(200, script).end(body));
    return;
  }
  if (pathname === '/__lab/log' && req.method === 'POST') {
    saveLog(req, res).catch(() => res.writeHead(400).end());
    return;
  }
  const order = orders.get(pathname.match(/^\/__lab\/order\/([\w-]+)\.js$/)?.[1]);
  if (order) {
    res.writeHead(200, script).end(`window.__lab.run(${JSON.stringify(order.id)}, async () => {\n${order.code}\n});`);
    return;
  }
  if (pathname.startsWith('/__lab/')) {
    res.writeHead(404).end();
    return;
  }

  // Everything else is the game. Its page gets the recorder as the first script; the rest passes untouched.
  const headers = { ...req.headers, 'accept-encoding': 'identity' };
  const upstream = request({ ...GAME, path: req.url, method: req.method, headers }, (answer) => {
    if (!String(answer.headers['content-type']).startsWith('text/html')) {
      res.writeHead(answer.statusCode, answer.headers);
      answer.pipe(res);
      return;
    }
    const parts = [];
    answer.on('data', (part) => parts.push(part));
    answer.on('end', () => {
      const page = Buffer.concat(parts).toString().replace('<head>', '<head><script src="/__lab/recorder.js"></script>');
      const { 'content-length': _, ...rest } = answer.headers;
      res.writeHead(answer.statusCode, { ...rest, 'cache-control': 'no-store' }).end(page);
    });
  });
  upstream.on('error', () => res.writeHead(502).end('The game server is not running.'));
  req.pipe(upstream);
});

// The game's own connection is passed through byte for byte; the lab's connection carries orders.
const orderSockets = new WebSocketServer({ noServer: true, maxPayload: MAX_LOG_BYTES });
lab.on('upgrade', (req, socket, head) => {
  const { pathname, searchParams } = new URL(req.url, 'http://lab');
  if (pathname === '/__lab/ws') {
    orderSockets.handleUpgrade(req, socket, head, (ws) => {
      const id = searchParams.get('id') ?? '';
      // The tunnel adds this header, so its presence tells a phone on the internet from a test page on this computer.
      const outside = 'cf-connecting-ip' in req.headers;
      const device = { id, ws, outside, agent: String(req.headers['user-agent']), since: new Date().toISOString() };
      devices.delete(id);
      devices.set(id, device);
      console.log(`+ ${id} ${outside ? 'outside' : 'this computer'} ${device.agent}`);
      ws.on('message', (data) => {
        const { orderId, ok, value } = JSON.parse(data.toString());
        orders.get(orderId)?.answer({ ok, value });
      });
      ws.on('close', () => {
        if (devices.get(id) === device) devices.delete(id);
        console.log(`- ${id}`);
      });
    });
    return;
  }
  const upstream = connect(GAME, () => {
    const lines = [`${req.method} ${req.url} HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    upstream.write(`${lines.join('\r\n')}\r\n\r\n`);
    if (head.length) upstream.write(head);
    upstream.pipe(socket).pipe(upstream);
  });
  const drop = () => {
    upstream.destroy();
    socket.destroy();
  };
  upstream.on('error', drop);
  socket.on('error', drop);
  upstream.on('close', drop);
  socket.on('close', drop);
});

const control = createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://control');
  const reply = (status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(`${JSON.stringify(value, null, 1)}\n`);
  if (pathname === '/devices') return reply(200, [...devices.values()].map(({ id, outside, agent, since }) => ({ id, outside, agent, since })));
  if (pathname !== '/run') return reply(404, 'Use /devices or /run');
  const device = devices.get(searchParams.get('id')) ?? [...devices.values()].at(-1);
  if (!device) return reply(503, 'No device is connected');
  const order = { id: randomUUID(), code: await readBody(req, MAX_LOG_BYTES) };
  const answered = new Promise((done) => {
    order.answer = done;
    setTimeout(() => done({ ok: false, value: 'The device did not answer' }), ORDER_WAIT_MS).unref();
  });
  orders.set(order.id, order);
  device.ws.send(JSON.stringify({ orderId: order.id }));
  const result = await answered;
  orders.delete(order.id);
  reply(result.ok ? 200 : 500, result.value ?? null);
});

lab.listen(PORT, '127.0.0.1', () => console.log(`Lab for phones on http://127.0.0.1:${PORT} (tunnel this one)`));
control.listen(CONTROL_PORT, '127.0.0.1', () => console.log(`Orders from this computer on http://127.0.0.1:${CONTROL_PORT}`));
