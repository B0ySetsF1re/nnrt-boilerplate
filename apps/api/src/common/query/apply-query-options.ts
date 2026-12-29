import {
  EntityPropertyNotFoundError,
  FindOptionsUtils,
  type EntityMetadata,
  type ObjectLiteral,
  type SelectQueryBuilder,
} from 'typeorm';

export interface QueryOptions {
  select?: string[];
  order?: Record<string, 'ASC' | 'DESC'>;
  skip?: number;
  take?: number;
  cache?: number | null;
  loadEagerRelations?: boolean;
}

/**
 * Applies the options a client can send to a query. The names in `select` and `order` are only
 * looked up in the entity's metadata, never put in the query themselves.
 * @param access withHidden allows columns marked `select: false`. Without it they are ignored
 * @throws EntityPropertyNotFoundError for a name the entity doesn't have
 */
export function applyQueryOptions<E extends ObjectLiteral>(
  qb: SelectQueryBuilder<E>,
  options: QueryOptions = {},
  { withHidden = false }: { withHidden?: boolean } = {},
): SelectQueryBuilder<E> {
  const { metadata } = qb.expressionMap.mainAlias;
  const pathsOf = (columns: EntityMetadata['columns']): string[] =>
    columns
      .filter(({ isSelect }) => isSelect || withHidden)
      .map(({ propertyPath }) => `${qb.alias}.${propertyPath}`);

  if (options.loadEagerRelations !== false) {
    FindOptionsUtils.joinEagerRelations(qb, qb.alias, metadata);
  }

  // Replaces the default selection, the eager relations' columns included.
  const select = options.select?.flatMap((name) => {
    if (!metadata.hasColumnWithPropertyPath(name)) {
      throw new EntityPropertyNotFoundError(name, metadata);
    }
    return pathsOf(metadata.findColumnsWithPropertyPath(name));
  });
  // A name given twice would make the query fail.
  if (select?.length) qb.select([...new Set(select)]);

  for (const [name, direction] of Object.entries(options.order ?? {})) {
    const column = metadata.findColumnWithPropertyPath(name);
    if (!column) throw new EntityPropertyNotFoundError(name, metadata);
    for (const path of pathsOf([column])) qb.addOrderBy(path, direction);
  }

  // Postgres rounds a fractional LIMIT, but TypeORM would then work out a wrong total.
  if (options.skip) qb.skip(Math.round(options.skip));
  if (options.take) qb.take(Math.round(options.take));
  if (options.cache) qb.cache(options.cache);

  return qb;
}
