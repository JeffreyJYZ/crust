/**
 * The two bounds `crust:database` places on one plugin instance. Both are per plugin instance, so
 * per app: two apps in one process never share a count, and two names in one app do.
 */

/** Open SQLite connections one app may hold at once. A 17th open is refused until one closes. */
export const MAX_OPEN_CONNECTIONS = 16;

/** Rows `database.query` may materialise. One more row is refused before it is made into a result. */
export const MAX_QUERY_ROWS = 10_000;
