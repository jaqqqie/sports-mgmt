import postgres from "postgres";

export type Sql = postgres.Sql;
export type Tx = postgres.TransactionSql;

/**
 * One pool for the API (role `api_service`, ADR 0001). `prepare: false` keeps it safe behind a
 * transaction pooler. Query text and parameters are never logged.
 */
export function createPool(databaseUrl: string, opts: { max?: number } = {}): Sql {
  return postgres(databaseUrl, {
    max: opts.max ?? 10,
    prepare: false,
    onnotice: () => {},
    connection: { application_name: "sm-api" },
  });
}
