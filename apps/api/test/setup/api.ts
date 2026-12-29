import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { type AddressInfo, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout } from 'node:timers/promises';

import { ConfigService } from '../../src/config/index.js';

import { runStatements } from './database.js';

const PACKAGE = resolve(import.meta.dirname, '../..');
const MAIN = join(PACKAGE, 'dist/main.js');
const START_TIMEOUT = 30_000;
/** Ends the API when the test process is gone, even if that was killed. */
const END_WITH_PARENT = 'data:text/javascript,process.once("disconnect", () => process.exit())';

export interface RunningApi {
  readonly origin: string;
  /** What the API has written so far. */
  readonly output: () => string;
  /** Stops the API and removes its database and files. */
  readonly stop: () => Promise<void>;
}

/**
 * Starts the built API on a free port, with uploads in a folder of its own and with a database of
 * its own unless TYPEORM_DATABASE is given. What isn't in `env` comes from the environment, or else
 * from .env.test. If the start fails, nothing is left behind.
 */
export async function startApi(env: Record<string, string> = {}): Promise<RunningApi> {
  if (!existsSync(MAIN)) throw new Error(`${MAIN} is missing. Run "npm run build" first`);
  // Adds .env.test to the environment. The API can't, since it runs in another folder.
  new ConfigService();

  const cleanUps: (() => Promise<unknown>)[] = [];
  /** The newest first. One that fails doesn't keep the others from running. */
  const stop = async (): Promise<void> => {
    const errors: unknown[] = [];
    for (const cleanUp of cleanUps.splice(0).reverse()) {
      await cleanUp().catch((error) => errors.push(error));
    }
    if (errors.length) throw new AggregateError(errors, 'Could not clean up after the API');
  };

  try {
    // Also the working directory, so that uploads stay out of the repo.
    const directory = await mkdtemp(join(tmpdir(), 'nnrtbp-e2e-'));
    cleanUps.push(() => rm(directory, { recursive: true, force: true }));
    // Has the picture of the sample admin.
    const picture = '40f6b7756228bd740dd93bac63709c50';
    await cp(join(PACKAGE, 'static', picture), join(directory, 'static', picture));

    let database = env.TYPEORM_DATABASE;
    if (!database) {
      // A new name, so that this can only ever drop what it created.
      database = `nnrtbp_e2e_${randomUUID().replaceAll('-', '')}`;
      await runStatements([`CREATE DATABASE ${database}`]);
      cleanUps.push(() => runStatements([`DROP DATABASE ${database} WITH (FORCE)`]));
    }

    const port = await freePort();
    const origin = `http://127.0.0.1:${port}`;
    const child = spawn(process.execPath, ['--import', END_WITH_PARENT, MAIN], {
      cwd: directory,
      env: {
        ...process.env,
        CDN: `${origin}/api/v1/files/download`,
        ...env,
        NODE_ENV: 'test',
        HOST: '127.0.0.1',
        PORT: `${port}`,
        STORE_DRIVER: 'local',
        STORE_DEST: '/static/',
        TYPEORM_DATABASE: database,
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    });
    let output = '';
    let ended = false;
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    const end = new Promise<void>((done) => {
      child.once('close', done).once('error', (error) => {
        output += error;
        done();
      });
    }).then(() => void (ended = true));
    cleanUps.push(async () => {
      child.kill();
      await Promise.race([end, setTimeout(5000, undefined, { ref: false })]);
      if (!ended) child.kill('SIGKILL');
      await end;
    });

    const deadline = Date.now() + START_TIMEOUT;
    const answers = () =>
      fetch(`${origin}/api/v1/status/live`).then(
        ({ status }) => status === 200,
        () => false,
      );
    while (!(await answers())) {
      if (ended) throw new Error(`The API stopped while starting:\n${output}`);
      if (Date.now() > deadline) throw new Error(`The API doesn't answer:\n${output}`);
      await setTimeout(50);
    }
    return { origin, output: () => output, stop };
  } catch (error) {
    await stop().catch((cause) => console.error(cause));
    throw error;
  }
}

export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done, fail) => {
    server.once('error', fail).listen(0, '127.0.0.1', done);
  });
  const { port } = server.address() as AddressInfo;
  await new Promise((done) => server.close(done));
  return port;
}
