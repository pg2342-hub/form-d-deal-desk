export interface Env {
  DB: D1Database;
  SEC_USER_AGENT: string; // secret: "<name> <contact email>", per SEC fair-access policy
  ADMIN_TOKEN?: string; // secret: lets the owner trigger an ingest run by hand
  BACKFILL_DAYS?: string;
  PARSE_BATCH?: string;
  PUBLIC_URL?: string;
}
