const { createRequire } = require('node:module');
const { readFile } = require('node:fs/promises');
const path = require('node:path');

const requireFromServer = createRequire(path.resolve(process.cwd(), 'server', 'package.json'));
const { createClient } = requireFromServer('@supabase/supabase-js');
const { listAllUsers } = require('./auth_preflight.js');

const CREDS_PATH = path.resolve(process.cwd(), '.demo_credentials.json');
const EXPECTED_HOST = 'wscobdchavyfrwqmagso.supabase.co';
const CLINIC_IDS = [
  'c1111111-0000-4000-8000-000000000001', // Metro Health Center
  'c2222222-0000-4000-8000-000000000002', // Sunrise Specialty Clinic
];
const OBSOLETE_EMAILS = [
  'dr.sharma@example.medislot.test',
  'dr.patel@example.medislot.test',
  'admin.metro@example.medislot.test',
  'admin.sunrise@example.medislot.test',
];

const normalize = (v) => String(v ?? '').trim().toLowerCase();

async function loadCredentials() {
  const raw = await readFile(CREDS_PATH, 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed.accounts) || parsed.accounts.length !== 3) {
    throw new Error('.demo_credentials.json must contain exactly 3 accounts.');
  }
  for (const acc of parsed.accounts) {
    if (!acc.email || !acc.password || acc.password.length < 16) {
      throw new Error(`Invalid or weak password (<16 chars) for ${acc.email || 'unknown'}`);
    }
  }
  return parsed.accounts;
}

function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  }
  const parsed = new URL(url);
  if (parsed.hostname !== EXPECTED_HOST) {
    throw new Error(`Refusing unexpected Supabase host: ${parsed.hostname}`);
  }
  return createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
}

async function main() {
  const isExecute = process.argv.includes('--execute');
  if (isExecute && process.env.MEDISLOT_ALLOW_DEMO_STANDARDIZATION !== 'YES') {
    throw new Error('Execution blocked. Set MEDISLOT_ALLOW_DEMO_STANDARDIZATION=YES to run --execute.');
  }

  const mode = isExecute ? 'EXECUTE' : 'DRY_RUN';
  const accounts = await loadCredentials();
  const sb = getSupabaseAdmin();
  const users = await listAllUsers(sb);
  const byEmail = new Map(users.map((u) => [normalize(u.email), u]));

  const report = {
    mode,
    project: EXPECTED_HOST,
    planned_actions: [],
    executed_actions: [],
  };

  const patientCred = accounts.find((a) => a.role === 'patient');
  const doctorCred = accounts.find((a) => a.role === 'doctor');
  const adminCred = accounts.find((a) => a.role === 'clinic_admin');

  // 1. Patient Auth (reuse existing + password reset)
  const existingPatient = byEmail.get(normalize(patientCred.email));
  if (!existingPatient) {
    throw new Error(`Expected existing patient Auth account ${patientCred.email} not found.`);
  }
  report.planned_actions.push({
    step: 'auth_patient_password_reset',
    email: patientCred.email,
    user_id: existingPatient.id,
    action: 'updateUserById({ password: "[REDACTED]" })',
  });
  if (isExecute) {
    const { error } = await sb.auth.admin.updateUserById(existingPatient.id, { password: patientCred.password });
    if (error) throw error;
    report.executed_actions.push(`Reset password for ${patientCred.email}`);
  }

  // 2. Doctor & Clinic Admin Auth (create if missing)
  const resolvedIds = { patient: existingPatient.id };
  for (const cred of [doctorCred, adminCred]) {
    const existing = byEmail.get(normalize(cred.email));
    if (existing) {
      resolvedIds[cred.role] = existing.id;
      report.planned_actions.push({
        step: `auth_${cred.role}_reuse`,
        email: cred.email,
        user_id: existing.id,
        action: 'Already exists; would update password',
      });
      if (isExecute) {
        const { error } = await sb.auth.admin.updateUserById(existing.id, { password: cred.password });
        if (error) throw error;
        report.executed_actions.push(`Updated password for existing ${cred.email}`);
      }
    } else {
      report.planned_actions.push({
        step: `auth_${cred.role}_create`,
        email: cred.email,
        action: 'auth.admin.createUser({ email, password: "[REDACTED]", email_confirm: true })',
      });
      if (isExecute) {
        const { data, error } = await sb.auth.admin.createUser({
          email: cred.email,
          password: cred.password,
          email_confirm: true,
          user_metadata: { demo_seed: 'medislot-standardized', synthetic: true },
        });
        if (error) throw error;
        resolvedIds[cred.role] = data.user.id;
        report.executed_actions.push(`Created Auth user ${cred.email} (${data.user.id})`);
      }
    }
  }

  // 3. Disable obsolete Auth identities (preserve historical FK integrity)
  for (const oldEmail of OBSOLETE_EMAILS) {
    const oldUser = byEmail.get(normalize(oldEmail));
    if (!oldUser) continue;
    report.planned_actions.push({
      step: 'auth_disable_obsolete',
      email: oldEmail,
      user_id: oldUser.id,
      action: 'Ban auth login (876000h) & mark app_metadata.disabled_demo_account=true; preserve historical DB records',
    });
    if (isExecute) {
      const { error } = await sb.auth.admin.updateUserById(oldUser.id, {
        ban_duration: '876000h',
        app_metadata: { ...(oldUser.app_metadata || {}), disabled_demo_account: true },
      });
      if (error) throw error;
      report.executed_actions.push(`Disabled Auth login for ${oldEmail}`);
    }
  }

  // 4. Operational relationship migration (dry-run summary; executed only with --execute)
  report.planned_actions.push(
    { step: 'db_profiles_upsert', action: 'Upsert profiles for doctor.demo and admin.demo' },
    { step: 'db_user_roles_upsert', action: 'Assign doctor role to doctor.demo and clinic_admin role to admin.demo' },
    { step: 'db_clinic_admins_assign', action: `Assign admin.demo to both clinics: ${CLINIC_IDS.join(', ')}` },
    { step: 'db_doctor_setup', action: 'Upsert doctors row, doctor_specializations, doctor_clinics (both clinics), and services for doctor.demo; preserve all existing doctor_clinics, services, appointments, and audit_logs' },
    { step: 'db_obsolete_deactivate', action: 'Deactivate obsolete demo profiles (is_active=false) and remove obsolete clinic_admins rows; preserve appointments & audit_logs' }
  );

  if (isExecute) {
    // Resolve role IDs
    const { data: roles, error: roleErr } = await sb.from('roles').select('id,name').in('name', ['doctor', 'clinic_admin']);
    if (roleErr) throw roleErr;
    const roleMap = Object.fromEntries(roles.map((r) => [r.name, r.id]));

    // Upsert profiles
    const { error: profErr } = await sb.from('profiles').upsert([
      { id: resolvedIds.doctor, email: doctorCred.email, full_name: 'Demo Doctor', phone_e164: '+919845000010', is_active: true },
      { id: resolvedIds.clinic_admin, email: adminCred.email, full_name: 'Demo Clinic Admin', phone_e164: '+919845000011', is_active: true },
    ], { onConflict: 'id' });
    if (profErr) throw profErr;

    // Upsert user_roles
    const { error: urErr } = await sb.from('user_roles').upsert([
      { profile_id: resolvedIds.doctor, role_id: roleMap.doctor },
      { profile_id: resolvedIds.clinic_admin, role_id: roleMap.clinic_admin },
    ], { onConflict: 'profile_id,role_id' });
    if (urErr) throw urErr;

    // Assign clinic_admins for both clinics (partial unique index requires select-then-insert)
    for (const clinicId of CLINIC_IDS) {
      const { data: existingCa, error: caCheckErr } = await sb.from('clinic_admins')
        .select('id')
        .eq('profile_id', resolvedIds.clinic_admin)
        .eq('clinic_id', clinicId)
        .eq('is_active', true);
      if (caCheckErr) throw caCheckErr;
      if (existingCa.length > 1) {
        throw new Error(`Duplicate active clinic_admins rows for clinic ${clinicId}`);
      }
      if (existingCa.length === 0) {
        const { error: caErr } = await sb.from('clinic_admins').insert({
          profile_id: resolvedIds.clinic_admin,
          clinic_id: clinicId,
          is_active: true,
        });
        if (caErr) throw caErr;
      }
    }

    // Ensure doctor entity exists
    const { data: docRow, error: docErr } = await sb.from('doctors')
      .upsert({ profile_id: resolvedIds.doctor }, { onConflict: 'profile_id' })
      .select('id')
      .single();
    if (docErr) throw docErr;

    // Assign valid specializations to doctor.demo
    const { data: specs, error: specErr } = await sb.from('specializations')
      .select('id,name')
      .in('name', ['General Medicine', 'Cardiology', 'Pediatrics']);
    if (specErr) throw specErr;
    const specMap = Object.fromEntries((specs || []).map((s) => [s.name, s.id]));

    for (const specId of Object.values(specMap)) {
      const { error: dsErr } = await sb.from('doctor_specializations').upsert(
        { doctor_id: docRow.id, specialization_id: specId },
        { onConflict: 'doctor_id,specialization_id' }
      );
      if (dsErr) throw dsErr;
    }

    // Create new doctor_clinics & services for doctor.demo at both clinics (never mutate existing rows)
    const generalSpecId = specMap['General Medicine'];
    if (!generalSpecId) throw new Error('General Medicine specialization not found.');

    for (const clinicId of CLINIC_IDS) {
      const { data: dcRow, error: dcErr } = await sb.from('doctor_clinics')
        .upsert({ doctor_id: docRow.id, clinic_id: clinicId, is_active: false }, { onConflict: 'doctor_id,clinic_id' })
        .select('id')
        .single();
      if (dcErr) throw dcErr;

      const { error: svcErr } = await sb.from('doctor_clinic_services').upsert({
        doctor_clinic_id: dcRow.id,
        specialization_id: generalSpecId,
        display_name: 'General Medical Consultation [Demo]',
        description: 'Standardized demo consultation service.',
        duration_minutes: 30,
        slot_interval_minutes: 30,
        buffer_before_minutes: 0,
        buffer_after_minutes: 0,
        is_active: true,
      }, { onConflict: 'doctor_clinic_id,specialization_id' });
      if (svcErr) throw svcErr;
    }

    // Deactivate obsolete profiles & remove obsolete clinic_admins
    const oldProfileIds = OBSOLETE_EMAILS.map((e) => byEmail.get(e)?.id).filter(Boolean);
    if (oldProfileIds.length) {
      const { error: delCaErr } = await sb.from('clinic_admins').delete().in('profile_id', oldProfileIds);
      if (delCaErr) throw delCaErr;
      const { error: deactErr } = await sb.from('profiles').update({ is_active: false }).in('id', oldProfileIds);
      if (deactErr) throw deactErr;
    }
    report.executed_actions.push('Completed operational DB relationship setup.');
  }

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
