import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('create-env.mjs', () => {
  const root = join(import.meta.dirname, '../../../..');
  let folder: string;

  const run = () =>
    execFileSync(process.execPath, [join(root, 'scripts/create-env.mjs')], {
      cwd: folder,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).toString();
  const created = () => readFileSync(join(folder, '.env.development'), 'utf8');

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'create-env-'));
  });
  afterEach(() => rmSync(folder, { recursive: true }));

  it('should copy .env.example once, and keep what was changed since', () => {
    writeFileSync(join(folder, '.env.example'), 'A=1\n');
    expect(run()).toContain('Created .env.development');
    expect(created()).toBe('A=1\n');

    writeFileSync(join(folder, '.env.development'), 'A=mine\n');
    expect(run()).toBe('');
    expect(created()).toBe('A=mine\n');
  });

  it('should fail without .env.example', () => {
    expect(run).toThrow('ENOENT');
  });

  it.each(['apps/api', 'apps/web'])('should keep the settings of %s out of git', (app) => {
    const secret = ['.env', '.env.development', '.env.production', '.env.local'];
    const shared = ['.env.example', '.env.test'];
    const ignored = execFileSync('git', ['check-ignore', '--no-index', ...secret, ...shared], {
      cwd: join(root, app),
    });
    expect(ignored.toString().trim().split('\n')).toEqual(secret);
  });
});
