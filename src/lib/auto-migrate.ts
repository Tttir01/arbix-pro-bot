import { pool } from "@/db";
import { initializeAppSchema } from "./schema-initializer";

let schemaVerified = false;

/** Ensures application tables exist automatically on first boot. */
export async function ensureSchemaTablesExist(): Promise<void> {
  if (schemaVerified) return;

  await initializeAppSchema(pool);
  schemaVerified = true;
}
