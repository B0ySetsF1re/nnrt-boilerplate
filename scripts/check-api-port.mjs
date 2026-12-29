// Run by `npm run dev` before the apps start. If something else already answers on the API's port,
// the web app would talk to that instead, and the new API couldn't start.
import { connect } from 'node:net';

const port = Number(process.env.PORT || 8080);

const taken = await new Promise((resolve) => {
  const socket = connect(port, 'localhost');
  socket
    .on('connect', () => {
      socket.end();
      resolve(true);
    })
    .on('error', () => resolve(false));
});
if (taken) {
  console.error(`Port ${port}, which the API needs, is already in use.`);
  process.exit(1);
}
