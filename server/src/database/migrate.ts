import { initializeDatabase, pool } from './db';

async function main(): Promise<void> {
  await initializeDatabase();
  console.log('Meshly Postgres migrations completed successfully.');
  await pool.end();
  process.exit(0);
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
