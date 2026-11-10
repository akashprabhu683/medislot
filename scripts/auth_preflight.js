import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url);
const supabaseModule = await import(pathToFileURL(require.resolve('@supabase/supabase-js', { paths: [resolve(process.cwd(), 'server')] })).href);
const { createClient } = supabaseModule;

const TARGETS = [
  'dr.sharma@example.medislot.test',
  'dr.patel@example.medislot.test',
  'admin.metro@example.medislot.test',
  'admin.sunrise@example.medislot.test',
  'patient.demo@example.medislot.test',
];
const normalize = (value) => String(value ?? '').trim().toLowerCase();

function config() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');
  const parsed = new URL(url);
  if (parsed.hostname !== 'wscobdchavyfrwqmagso.supabase.co') {
    throw new Error(`Refusing unexpected Supabase project host: ${parsed.hostname}`);
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export async function listAllUsers(client) {
  const users = [];
  const pageSize = 100;
  for (let page = 1; ; page += 1) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: pageSize });
    if (error) throw new Error(`Auth listUsers page ${page} failed: ${error.message}`);
    const batch = data?.users ?? [];
    users.push(...batch);
    if (batch.length < pageSize) break;
  }
  return users;
}

export async function runPreflight() {
  const client = config();
  const users = await listAllUsers(client);
  const matches = new Map(TARGETS.map((email) => [email, []]));
  for (const user of users) {
    const email = normalize(user.email);
    if (matches.has(email)) matches.get(email).push(user);
  }

  const report = TARGETS.map((email) => {
    const rows = matches.get(email);
    return {
      email,
      count: rows.length,
      confirmed: rows.length === 1 && Boolean(rows[0].email_confirmed_at),
      userId: rows.length === 1 ? rows[0].id : null,
    };
  });
  const duplicates = report.filter((row) => row.count > 1);
  if (duplicates.length) throw new Error(`Duplicate normalized target emails: ${duplicates.map((r) => r.email).join(', ')}`);
  const existing = report.filter((row) => row.count === 1);
  return {
    project: new URL(process.env.SUPABASE_URL).hostname,
    scannedUsers: users.length,
    targets: report,
    existingTargets: existing.length,
    missingTargets: report.filter((row) => row.count === 0).length,
    allFiveConfirmed: report.every((row) => row.confirmed),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runPreflight()
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
      if (report.existingTargets !== 0) process.exitCode = 2;
    })
    .catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
}
