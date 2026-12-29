import { createHash } from 'node:crypto';

import { getMetadataStorage, validateSync } from 'class-validator';

/**
 * The secrets a project gets from others, such as the key of a payment service. The database
 * password and the key for the tokens aren't among them: Terraform makes those.
 *
 * Each deployment takes them from GitHub and stops if one is missing or wrong. The API checks them
 * again when it starts. docs/secrets.md says how to add one:
 *
 *   @Matches(/^sk_/)
 *   public readonly STRIPE_KEY: string;
 *
 * Add `@IsOptional()` if the API works without it. Then read it with `ConfigService.getString`.
 */
export class AppSecrets {}

type Type<T> = new () => T;

/** The properties of the class that have a rule. */
export function namesOf(type: Type<object>): string[] {
  const rules = getMetadataStorage().getTargetValidationMetadatas(type, '', false, false);
  return [...new Set(rules.map(({ propertyName }) => propertyName))];
}

/** Picks the secrets out of the environment. The error names all that are wrong, without values. */
export function readAppSecrets(
  env: NodeJS.ProcessEnv,
  type: Type<object> = AppSecrets,
): Record<string, string> {
  const names = namesOf(type);
  // A class without rules would count as an unknown object.
  if (!names.length) return {};

  const secrets = Object.fromEntries(
    names.filter((name) => env[name]).map((name) => [name, env[name]]),
  );
  const problems = validateSync(Object.assign(new type(), secrets)).map(
    ({ property, constraints }) =>
      secrets[property] ? Object.values(constraints).join(', ') : `${property} is not set`,
  );
  if (problems.length) throw new Error(`Secrets:\n${problems.map((it) => `- ${it}`).join('\n')}`);
  return secrets;
}

/**
 * What Terraform needs. It never keeps the values, so it can't see whether they changed. It
 * compares the version, the start of their hash. That is no secret: whoever sees it can check a
 * guess, so only values that nobody can guess belong here.
 */
export function forDeployment(secrets: Record<string, string>): {
  values: Record<string, string>;
  names: string[];
  version: number;
} {
  const names = Object.keys(secrets).sort();
  const values = Object.fromEntries(names.map((name) => [name, secrets[name]]));
  const hash = createHash('sha256').update(JSON.stringify(values)).digest('hex');
  return { values, names, version: parseInt(hash.slice(0, 8), 16) };
}
