import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { IsOptional, IsString, Matches, MinLength } from 'class-validator';
import { parse } from 'dotenv';
import { describe, expect, it } from 'vitest';

import { AppSecrets, forDeployment, namesOf, readAppSecrets } from './app-secrets.js';

class Example {
  @Matches(/^sk_/)
  public readonly STRIPE_KEY: string;

  @IsOptional()
  @IsString()
  @MinLength(8)
  public readonly MAIL_KEY?: string;
}

class Empty {}

describe('readAppSecrets', () => {
  it('should take only the secrets of the class, exactly as they are', () => {
    const env = { STRIPE_KEY: 'sk_1', MAIL_KEY: '0012345678', OTHER: 'x' };
    expect(readAppSecrets(env, Example)).toEqual({ STRIPE_KEY: 'sk_1', MAIL_KEY: '0012345678' });
  });

  // GitHub passes a secret that isn't set as an empty text.
  it.each([{ STRIPE_KEY: 'sk_1' }, { STRIPE_KEY: 'sk_1', MAIL_KEY: '' }])(
    'should leave out an optional one without a value: %o',
    (env) => {
      expect(readAppSecrets(env, Example)).toEqual({ STRIPE_KEY: 'sk_1' });
    },
  );

  it.each([{}, { STRIPE_KEY: '' }])('should refuse a missing one: %o', (env) => {
    expect(() => readAppSecrets(env, Example)).toThrow('STRIPE_KEY is not set');
  });

  it('should name every invalid one, and never show a value', () => {
    const read = () => readAppSecrets({ STRIPE_KEY: 'pk_private', MAIL_KEY: 'private' }, Example);
    expect(read).toThrow(/STRIPE_KEY must match.*\n.*MAIL_KEY must be longer/);
    expect(read).not.toThrow('private');
  });

  it('should accept a project without any', () => {
    expect(readAppSecrets({ OTHER: 'x' }, Empty)).toEqual({});
  });
});

describe('forDeployment', () => {
  const version = (secrets: Record<string, string>) => forDeployment(secrets).version;

  it('should list the names, and have a version that Terraform can keep', () => {
    const { values, names } = forDeployment({ B: '2', A: '1' });
    expect({ values, names }).toEqual({ values: { A: '1', B: '2' }, names: ['A', 'B'] });
    expect(Number.isSafeInteger(version({ A: '1' }))).toBe(true);
  });

  it('should change the version with the secrets, and only then', () => {
    expect(version({ A: '1', B: '2' })).toBe(version({ B: '2', A: '1' }));
    const others = [{ A: '1' }, { A: '1', B: '3' }, { A: '2', B: '1' }, { A: '1', C: '2' }];
    const versions = [{ A: '1', B: '2' }, ...others].map(version);
    expect(new Set(versions).size).toBe(versions.length);
  });
});

/** A secret has to be named in each of these, or it is missing somewhere. */
describe('the secrets of this project', () => {
  const read = (path: string) =>
    readFileSync(join(import.meta.dirname, '../../../..', path), 'utf8');
  const names = namesOf(AppSecrets);

  it('should be passed to the deployment by cd.yaml, and no others', () => {
    const passed = [...read('.github/workflows/cd.yaml').matchAll(/(\w+): \$\{\{ secrets\.(\w+)/g)]
      .map(([, variable, secret]) => {
        expect(variable).toBe(secret);
        return secret;
      })
      .filter((name) => !['GITHUB_TOKEN', 'RELEASE_DEPLOY_KEY'].includes(name));
    expect(passed.sort()).toEqual([...names].sort());
  });

  it.each(['.env.example', '.env.test'])('should have a local value in %s', (file) => {
    expect(() => readAppSecrets(parse(read(`apps/api/${file}`)))).not.toThrow();
  });

  it('should be set for the api container in docker-compose.yaml', () => {
    const compose = read('docker-compose.yaml');
    for (const name of names) expect(compose).toContain(`      ${name}: `);
  });
});
