import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 1,
  idleTimeoutMillis: 5000,
  connectionTimeoutMillis: 10000,
  ssl: { rejectUnauthorized: false },
});

const countTables = [
  'patients', 'therapists', 'treatment_rooms', 'treatment_plans',
  'treatment_sessions', 'appointments', 'invoices', 'payments',
  'cash_custody_accounts', 'cash_handovers', 'financial_movements',
  'payroll_records', 'payment_settlements', 'refund_requests',
  'medical_attachments', 'body_annotations', 'audit_logs',
  'technical_issues', 'payment_methods', 'users',
];

async function readRows(client, sql) {
  const result = await client.query(sql);
  return result.rows;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  if (!process.env.DATABASE_URL) {
    res.status(503).json({ ok: false, error: 'Preview database is not configured' });
    return;
  }

  let client;
  try {
    client = await pool.connect();
    await client.query('BEGIN READ ONLY');

    const meta = await readRows(client,
      "SELECT key, value FROM schema_meta WHERE key IN ('dataset_type','dataset_version','seeded_at') ORDER BY key"
    );
    const counts = await readRows(client, `
      SELECT table_name, row_count::int
      FROM (
        SELECT 'patients' table_name, count(*) row_count FROM patients
        UNION ALL SELECT 'therapists', count(*) FROM therapists
        UNION ALL SELECT 'treatment_rooms', count(*) FROM treatment_rooms
        UNION ALL SELECT 'treatment_plans', count(*) FROM treatment_plans
        UNION ALL SELECT 'treatment_sessions', count(*) FROM treatment_sessions
        UNION ALL SELECT 'appointments', count(*) FROM appointments
        UNION ALL SELECT 'invoices', count(*) FROM invoices
        UNION ALL SELECT 'payments', count(*) FROM payments
        UNION ALL SELECT 'cash_custody_accounts', count(*) FROM cash_custody_accounts
        UNION ALL SELECT 'cash_handovers', count(*) FROM cash_handovers
        UNION ALL SELECT 'financial_movements', count(*) FROM financial_movements
        UNION ALL SELECT 'payroll_records', count(*) FROM payroll_records
        UNION ALL SELECT 'payment_settlements', count(*) FROM payment_settlements
        UNION ALL SELECT 'refund_requests', count(*) FROM refund_requests
        UNION ALL SELECT 'medical_attachments', count(*) FROM medical_attachments
        UNION ALL SELECT 'body_annotations', count(*) FROM body_annotations
        UNION ALL SELECT 'audit_logs', count(*) FROM audit_logs
        UNION ALL SELECT 'technical_issues', count(*) FROM technical_issues
        UNION ALL SELECT 'payment_methods', count(*) FROM payment_methods
        UNION ALL SELECT 'users', count(*) FROM users
      ) t ORDER BY table_name
    `);
    const patients = await readRows(client, `
      SELECT id, json->>'fullName' AS name, json->>'chiefComplaint' AS complaint,
             json->>'diagnosis' AS diagnosis, json->>'status' AS status
      FROM patients ORDER BY id LIMIT 25
    `);
    const appointments = await readRows(client, `
      SELECT id, json->>'date' AS date, json->>'time' AS time,
             json->>'patientId' AS patient_id, json->>'therapistId' AS therapist_id,
             json->>'status' AS status, json->>'visitType' AS visit_type
      FROM appointments ORDER BY json->>'date', json->>'time' LIMIT 40
    `);
    const invoices = await readRows(client, `
      SELECT invoice_number, json->>'patientId' AS patient_id,
             (json->>'total')::numeric AS total,
             (json->>'paid')::numeric AS paid,
             (json->>'remaining')::numeric AS remaining,
             json->>'status' AS status
      FROM invoices ORDER BY invoice_number LIMIT 30
    `);
    const financialMovements = await readRows(client, `
      SELECT id, movement_type, status, json->>'description' AS description,
             (json->>'amount')::numeric AS amount, json->>'date' AS date
      FROM financial_movements ORDER BY created_at DESC LIMIT 30
    `);
    const payroll = await readRows(client, `
      SELECT id, employee_id, period_start, period_end, status,
             json->>'employeeName' AS employee_name,
             (json->>'netSalary')::numeric AS net_salary
      FROM payroll_records ORDER BY period_start DESC LIMIT 30
    `);
    const settlements = await readRows(client, `
      SELECT id, method, status, settlement_date,
             (json->>'grossAmount')::numeric AS gross_amount,
             (json->>'fees')::numeric AS fees,
             (json->>'netAmount')::numeric AS net_amount,
             json->>'reference' AS reference
      FROM payment_settlements ORDER BY settlement_date DESC LIMIT 30
    `);

    await client.query('COMMIT');
    res.status(200).json({
      ok: true,
      readOnly: true,
      environment: 'isolated-neon-demo-branch',
      meta: Object.fromEntries(meta.map((row) => [row.key, row.value])),
      counts,
      samples: { patients, appointments, invoices, financialMovements, payroll, settlements },
    });
  } catch (error) {
    if (client) {
      try { await client.query('ROLLBACK'); } catch {}
    }
    console.error('Clinic OS demo preview read failed:', error);
    res.status(500).json({ ok: false, error: 'Unable to read preview database' });
  } finally {
    client?.release();
  }
}
