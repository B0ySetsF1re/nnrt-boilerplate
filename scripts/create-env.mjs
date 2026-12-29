// Run by the npm scripts of apps/api and apps/web that work locally. Makes the settings for this
// computer, .env.development, from .env.example in the current folder. Git ignores that file, and
// one that exists is never changed.
import { constants, copyFileSync } from 'node:fs';

try {
  copyFileSync('.env.example', '.env.development', constants.COPYFILE_EXCL);
  console.log('Created .env.development from .env.example');
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}
