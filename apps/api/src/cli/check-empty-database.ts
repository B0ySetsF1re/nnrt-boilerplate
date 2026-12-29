import { main } from './check-empty-database.command.js';

// Always runs: a check for being the main module isn't possible on every Node version.
process.exitCode = await main();
