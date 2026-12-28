// A phone's line to the server. It can be slow, cut, or silent, as when there is no signal: then a connection
// looks open to both sides and carries nothing.
import { connect, createServer } from 'node:net';

export async function openLine(port) {
  const calls = new Set();
  const line = {
    /** How long everything takes to get across, each way. */
    delayMs: 0,
    /** Whether a new connection gets through. */
    works: true,
    /** Ends every connection, and both sides hear of it. */
    cut() {
      for (const { phone, server } of calls) {
        phone.destroy();
        server.destroy();
      }
    },
    /** From now on the connections there are carry nothing, and nobody is told. A new one does get through. */
    silence() {
      for (const call of calls) call.silent = true;
    },
    close() {
      line.cut();
      exchange.close();
    },
  };
  const exchange = createServer((phone) => {
    if (!line.works) return void phone.destroy();
    const server = connect(port, '127.0.0.1');
    const call = { phone, server, silent: false };
    calls.add(call);
    for (const [from, to] of [[phone, server], [server, phone]]) {
      from.on('data', (data) => setTimeout(() => call.silent || to.write(data), line.delayMs));
      from.on('error', () => {});
      from.on('close', () => call.silent || to.destroy());
    }
  });
  await new Promise((done) => exchange.listen(0, '127.0.0.1', done));
  line.base = `http://127.0.0.1:${exchange.address().port}`;
  return line;
}
