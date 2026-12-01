import { initDb, closeDb } from './db';
import { createApp } from './app';
import { DB_PATH, HOST, ON_RAILWAY, PORT } from './config';

if (ON_RAILWAY && !process.env.RAILWAY_VOLUME_MOUNT_PATH && !process.env.DATA_DIR) {
  console.warn('\n  WARNING: no Railway volume attached — data will be LOST on every redeploy. Attach a volume to this service.\n');
}
import { scheduleBackups } from './backup';
import { closeAllStreams } from './realtime';

initDb(DB_PATH);
const app = createApp();
const server = app.listen(PORT, HOST, () => {
  console.log(`\n  Brand Ledger API running on http://localhost:${PORT}`);
  console.log(`  Database: ${DB_PATH}\n`);
});
scheduleBackups();

function shutdown() {
  console.log('Shutting down…');
  closeAllStreams();
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
