import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
const supabaseModule = await import(pathToFileURL(require.resolve('@supabase/supabase-js', { paths: [resolve(process.cwd(), 'server')] })).href);
const { createClient } = supabaseModule;
import { randomUUID } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { listAllUsers } from './auth_preflight.js';

const TARGETS = [
  'dr.sharma@example.medislot.test',
  'dr.patel@example.medislot.test',
  'admin.metro@example.medislot.test',
  'admin.sunrise@example.medislot.test',
  'patient.demo@example.medislot.test',
];
const RECOVERY_PATH = resolve(process.cwd(), '.auth_recovery.json');
const normalize = (value) => String(value ?? '').trim().toLowerCase();

function requiredConfig() {
  if (process.env.MEDISLOT_ALLOW_AUTH_CREATION !== 'YES') {
    throw new Error('Creation blocked. Set MEDISLOT_ALLOW_AUTH_CREATION=YES only after explicit approval.');
  }
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const password = process.env.MEDISLOT_DEMO_PASSWORD;
  if (!url || !key || !password || password.length < 12) {
    throw new Error('SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and a 12+ character MEDISLOT_DEMO_PASSWORD are required.');
  }
  const parsed = new URL(url);
  if (parsed.hostname !== 'wscobdchavyfrwqmagso.supabase.co') {
    throw new Error(`Refusing unexpected Supabase project host: ${parsed.hostname}`);
  }
  return { url, key, password };
}

async function writeJournal(journal) {
  const temporary = `${RECOVERY_PATH}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(journal, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  await rename(temporary, RECOVERY_PATH);
}

async function readJournal() {
  try {
    const value = JSON.parse(await readFile(RECOVERY_PATH, 'utf8'));
    if (!Array.isArray(value.entries)) throw new Error('Invalid recovery journal shape');
    return value;
  } catch (error) {
    if (error.code === 'ENOENT') return { version: 1, project: 'wscobdchavyfrwqmagso', entries: [] };
    throw error;
  }
}

async function main() {
  const { url, key, password } = requiredConfig();
  const client = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
  const journal = await readJournal();

  // Full paginated preflight immediately before the first mutation.
  const existingUsers = await listAllUsers(client);
  const existing = new Set(existingUsers.map((u) => normalize(u.email)));
  const alreadyPresent = TARGETS.filter((email) => existing.has(email));
  if (alreadyPresent.length) {
    throw new Error(`Fail closed: target Auth accounts already exist; no accounts created: ${alreadyPresent.join(', ')}. Reconcile manually; never auto-confirm or overwrite.`);
  }
  if (journal.entries.some((entry) => TARGETS.includes(entry.email))) {
    throw new Error('Recovery journal already contains target entries. Reconcile before retrying.');
  }

  for (const email of TARGETS) {
    // Write intent before each remote call. A pending entry means the remote
    // request may have succeeded even if the process died before recording ID.
    journal.entries.push({ email, state: 'pending', started_at: new Date().toISOString() });
    await writeJournal(journal);

    const { data, error } = await client.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { demo_seed: 'medislot-phase2', synthetic: true },
    });
    if (error) {
      journal.entries[journal.entries.length - 1].state = 'error';
      journal.entries[journal.entries.length - 1].error = error.message;
      await writeJournal(journal);
      throw new Error(`Auth creation failed for ${email}: ${error.message}. Stop and reconcile; do not retry blindly.`);
    }
    if (!data?.user?.id || normalize(data.user.email) !== email || !data.user.email_confirmed_at) {
      journal.entries[journal.entries.length - 1].state = 'created_unverified';
      journal.entries[journal.entries.length - 1].user_id = data?.user?.id ?? null;
      await writeJournal(journal);
      throw new Error(`Created account did not satisfy identity/confirmation postconditions for ${email}. Stop for manual reconciliation.`);
    }
    journal.entries[journal.entries.length - 1] = {
      email,
      state: 'created',
      user_id: data.user.id,
      created_at: data.user.created_at ?? new Date().toISOString(),
    };
    await writeJournal(journal);
    console.log(`Created synthetic demo Auth identity: ${email} (${data.user.id})`);
  }
  console.log(`Completed. Recovery journal: ${RECOVERY_PATH}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
