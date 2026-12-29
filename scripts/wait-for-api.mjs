// Run by `npm run dev` next to the apps. `nest start --watch` stays alive when the API exits, so
// without this an API that can't start would leave the web app running on its own. Exits with 1,
// which stops both, when the API can't start, and with 0 once it answers.
import { connect } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

const port = Number(process.env.PORT || 8080);
// Longer than the API's ten tries to reach the database, 3 s apart.
const seconds = 60;

function fail(message) {
  console.error(message);
  process.exit(1);
}

// The API takes seconds to start, so whatever listens now is something else.
const taken = await new Promise((resolve) => {
  const socket = connect(port, 'localhost');
  socket.on('connect', () => resolve(true)).on('error', () => resolve(false));
  socket.on('connect', () => socket.end());
});
if (taken) fail(`Port ${port}, which the API needs, is already in use.`);

const url = `http://localhost:${port}/api/v1/status/live`;
const deadline = Date.now() + seconds * 1000;
while (Date.now() < deadline) {
  const response = await fetch(url, { signal: AbortSignal.timeout(2000) }).catch(() => undefined);
  if (response?.ok) process.exit(0);
  await sleep(500);
}
fail(`The API did not answer on ${url} within ${seconds} s. Its errors are above.`);
