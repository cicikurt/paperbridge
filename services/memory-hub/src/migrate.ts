import pg from "pg";
import { databaseConfig } from "./db.js";
import {
  MigrationHistoryError,
  readMigrations,
  runMigrations,
} from "./migrations.js";

let stage = "configuration";
let client: pg.Client | undefined;
try {
  const config = await databaseConfig();
  const migrations = await readMigrations();
  stage = "database connection";
  client = new pg.Client(config);
  client.on("error", () => {});
  await client.connect();
  stage = "migration";
  const applied = await runMigrations(client, migrations);
  console.info(
    applied.length
      ? `Migrations applied: ${applied.join(", ")}`
      : "Schema already up to date",
  );
} catch (error) {
  const reason =
    error instanceof MigrationHistoryError
      ? "migration history mismatch"
      : stage;
  console.error(`Memory Hub migration failed: ${reason}`);
  process.exitCode = 1;
} finally {
  await client?.end();
}
