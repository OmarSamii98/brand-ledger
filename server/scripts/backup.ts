// Usage: npm run backup  — writes a consistent snapshot to data/backups/
import { initDb, closeDb } from '../db';
import { DB_PATH } from '../config';
import { createBackup } from '../backup';

initDb(DB_PATH);
const file = createBackup('manual');
closeDb();
console.log(`Backup written to ${file}`);
