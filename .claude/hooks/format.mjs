// Formats the file that Claude has just edited or written, with Prettier or, for Terraform, with
// `terraform fmt`. Whatever goes wrong here, a syntax error in a half-finished file included, the
// edit stays as it is: this never fails. CI and the pre-commit hook check the formatting for real.
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { text } from 'node:stream/consumers';

const root = realpathSync(join(import.meta.dirname, '../..'));

try {
  // Links resolved, so that a link in the repo can't lead to a file outside of it.
  const file = realpathSync(JSON.parse(await text(process.stdin)).tool_input.file_path);
  if (file.startsWith(root + sep)) {
    const options = { cwd: root, stdio: 'ignore', timeout: 10_000 };
    if (/\.(tf|tfvars|tftest\.hcl)$/.test(file)) {
      execFileSync('terraform', ['fmt', file], options);
    } else {
      const prettier = join(root, 'node_modules/prettier/bin/prettier.cjs');
      execFileSync(process.execPath, [prettier, '--write', '--ignore-unknown', file], options);
    }
  }
} catch {
  // On purpose, see above.
}
