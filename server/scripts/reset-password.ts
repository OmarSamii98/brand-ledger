// Usage: npm run reset-password -- partner@email.com "NewPassword123"
// Run on the server machine if a partner forgets their password.
import { initDb, closeDb, getDb, nowIso } from '../db';
import { DB_PATH } from '../config';
import { hashPassword } from '../auth';

const [email, password] = process.argv.slice(2);
if (!email || !password || password.length < 8) {
  console.error('Usage: npm run reset-password -- <email> <new-password (min 8 chars)>');
  process.exit(1);
}
initDb(DB_PATH);
const hash = await hashPassword(password);
const info = getDb().prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE email = ?').run(hash, nowIso(), email.toLowerCase());
if (Number(info.changes) === 1) {
  getDb().prepare('DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = ?)').run(email.toLowerCase());
  console.log(`Password updated for ${email}. All their sessions were signed out.`);
} else {
  console.error(`No partner found with email ${email}`);
  process.exitCode = 1;
}
closeDb();
