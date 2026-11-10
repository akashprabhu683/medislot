const { createRequire } = require('node:module');
const path = require('node:path');
const requireFromServer = createRequire(path.resolve(process.cwd(), 'server', 'package.json'));
const { createClient } = requireFromServer('@supabase/supabase-js');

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

async function listAllUsers(client) {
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

async function runPreflight() {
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

if (require.main === module) {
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

module.exports = { TARGETS, listAllUsers, runPreflight };
