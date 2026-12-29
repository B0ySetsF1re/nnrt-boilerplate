import { forDeployment, readAppSecrets } from '../config/index.js';

// Used by scripts/app-secrets.sh. The output holds the values, so it must not reach a log.
try {
  console.log(JSON.stringify(forDeployment(readAppSecrets(process.env))));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
