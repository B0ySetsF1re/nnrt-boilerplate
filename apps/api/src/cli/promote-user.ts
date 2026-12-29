import { main } from './promote-user.command.js';

// Always runs: a check for being the main module isn't possible on every Node version.
process.exitCode = await main(process.argv.slice(2));
