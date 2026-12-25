import { Router } from 'express';
import { db, audit } from '../db.js';
import { requireAuth } from '../auth.js';
import { cloudSync } from '../services/cloudSync.js';
import {
  calculateProgressiveIncentiveWithSources,
  getProgramSlabs,
  seedDefaultIncentiveSlabs,
  ensureDefaultUserPrograms,
} from '../services/incentives.js';
import {
  parseMonthlyWorkbook,
  computeMonthlyPayoutReport,
  buildMonthlyExportWorkbook,
} from '../services/monthlyPayout.js';

const router = Router();

// Strictly Admin & Finance only (TLs and Counselors are rejected with 403)
router.use(requireAuth(['finance', 'admin']));

function buildLedgerRows({ batchId = null, programId = null, tlId = null, statusFilter = null } = {}) {
  seedDefaultIncentiveSlabs();
  ensureDefaultUserPrograms();

  const whereBatch = [];
  const batchParams = [];
  if (batchId) {
    whereBatch.push('b.id = ?');
    batchParams.push(Number(batchId));
  }
  if (programId) {
    whereBatch.push('b.program_id = ?');
    batchParams.push(Number(programId));
  }
  const whereSql = whereBatch.length ? `WHERE ${whereBatch.join(' AND ')}` : '';

  const batches = db.prepare(`
    SELECT b.id, b.name, b.program_id, b.target, b.active, COALESCE(b.locked, 0) AS locked, b.start_date, b.end_date, b.created_at,
           p.name AS program_name, p.active AS program_active
    FROM batches b
    JOIN programs p ON p.id = b.program_id
    ${whereSql}
    ORDER BY b.active DESC, p.name ASC, b.id DESC
  `).all(...batchParams);

  const allCounselors = db.prepare(`
    SELECT u.id, u.name, u.employee_code, u.program_id, u.tl_id, u.active,
           tl.name AS tl_name
    FROM users u
    LEFT JOIN users tl ON tl.id = u.tl_id
    WHERE u.role = 'telecaller' AND u.active = 1
    ORDER BY u.name ASC
  `).all();

  const userProgMap = new Map();
  const upRows = db.prepare('SELECT user_id, program_id FROM user_programs').all();
  for (const r of upRows) {
    if (!userProgMap.has(r.user_id)) userProgMap.set(r.user_id, new Set());
    userProgMap.get(r.user_id).add(r.program_id);
  }

  const payouts = db.prepare('SELECT * FROM incentive_payouts').all();
  const payoutMap = new Map(payouts.map((p) => [`${p.batch_id}_${p.telecaller_id}_${p.program_id}`, p]));

  const rows = [];
  for (const b of batches) {
    const cutoff = b.created_at || b.start_date || '2000-01-01';
    const slabs = getProgramSlabs(b.program_id);

    // Fetch individual sales events chronologically per counselor so we can apply 60/40 Channel Partner split
    const saleEvents = db.prepare(`
      SELECT e.telecaller_id, COALESCE(e.lead_source, 'direct') AS lead_source
      FROM events e
      JOIN statuses s ON s.id = e.status_id
      WHERE e.program_id = ? AND e.voided = 0 AND s.is_sale = 1
        AND (e.batch_id = ? OR (e.batch_id IS NULL AND e.created_at >= ?))
      ORDER BY e.id ASC
    `).all(b.program_id, b.id, cutoff);
    const salesByTc = new Map();
    for (const ev of saleEvents) {
      if (!salesByTc.has(ev.telecaller_id)) salesByTc.set(ev.telecaller_id, []);
      salesByTc.get(ev.telecaller_id).push(ev);
    }

    for (const tc of allCounselors) {
      if (tlId && tc.tl_id !== Number(tlId)) continue;
      const assignedSet = userProgMap.get(tc.id);
      const isAssigned = assignedSet && assignedSet.size > 0
        ? assignedSet.has(b.program_id)
        : tc.program_id === b.program_id;
      const isMultiProgram = !!(assignedSet && assignedSet.size > 1);
      const tcEvents = salesByTc.get(tc.id) || [];
      const sysSales = tcEvents.length;
      const existingPayout = payoutMap.get(`${b.id}_${tc.id}_${b.program_id}`) || null;

      // Include active batch counselors assigned to this program, or completed batches if they have sales/payouts.
      // For legacy combo programs (e.g. "ABYBP / Bandhan", "Kotak Ops / Sky") whose counselors are split into individual programs,
      // omit the combo row from the active ledger unless a payout record explicitly exists for it (past events remain visible in Historical Data).
      const isLegacyCombo = b.program_name.includes('/');
      if (isLegacyCombo && !isAssigned && !existingPayout) continue;
      if (!b.active && sysSales === 0 && !existingPayout) continue;
      if (!isAssigned && sysSales === 0 && !existingPayout) continue;

      const calc = calculateProgressiveIncentiveWithSources(tcEvents, slabs);
      const status = existingPayout?.status || 'estimated';
      if (statusFilter && status !== statusFilter) continue;

      rows.push({
        batch_id: b.id,
        batch_name: b.name,
        batch_active: b.active,
        batch_locked: !!b.locked,
        start_date: b.start_date,
        end_date: b.end_date,
        program_id: b.program_id,
        program_name: b.program_name,
        telecaller_id: tc.id,
        telecaller_name: tc.name,
        employee_code: tc.employee_code,
        tl_id: tc.tl_id,
        tl_name: tc.tl_name || '—',
        is_multi_program: isMultiProgram,
        calc_type: calc.calc_type,
        system_sales: sysSales,
        direct_sales: calc.direct_sales,
        estimated_max_amount: calc.estimated_max_amount,
        estimated_net_amount: calc.estimated_net_amount,
        partner_share_amount: calc.partner_share_amount,
        current_rate: calc.current_rate,
        verified_sales: existingPayout?.verified_sales ?? null,
        channel_partner_sales: existingPayout?.channel_partner_sales ?? calc.channel_partner_sales,
        channel_deduction: existingPayout?.channel_deduction ?? calc.partner_share_amount,
        final_actual_amount: existingPayout?.final_actual_amount ?? null,
        status,
        remarks: existingPayout?.remarks || '',
        updated_at: existingPayout?.updated_at || null,
      });
    }
  }

  return { batches, rows };
}

router.get('/overview', (req, res) => {
  const { batch_id, program_id, tl_id, status } = req.query;
  const { batches, rows } = buildLedgerRows({
    batchId: batch_id || null,
    programId: program_id || null,
    tlId: tl_id || null,
    statusFilter: status || null,
  });

  const programs = db.prepare('SELECT id, name, active FROM programs ORDER BY active DESC, name ASC').all();
  const tls = db.prepare("SELECT id, name, employee_code FROM users WHERE role = 'tl' AND active = 1 ORDER BY name ASC").all();

  const summary = rows.reduce(
    (acc, r) => {
      acc.total_counselor_batches += 1;
      acc.total_system_sales += r.system_sales || 0;
      acc.total_estimated_max += r.estimated_max_amount || 0;
      if (r.final_actual_amount !== null && r.final_actual_amount !== undefined) {
        acc.total_final_actual += Number(r.final_actual_amount) || 0;
        acc.verified_count += 1;
      }
      if (r.status === 'paid') acc.paid_count += 1;
      return acc;
    },
    { total_counselor_batches: 0, total_system_sales: 0, total_estimated_max: 0, total_final_actual: 0, verified_count: 0, paid_count: 0 }
  );

  res.json({ summary, rows, batches, programs, tls });
});

router.get('/history', (req, res) => {
  const { program_id, batch_id, from, to, search } = req.query;
  const where = ['e.voided = 0', 's.is_sale = 1'];
  const params = [];

  if (program_id) {
    where.push('e.program_id = ?');
    params.push(Number(program_id));
  }
  if (batch_id) {
    where.push('e.batch_id = ?');
    params.push(Number(batch_id));
  }
  if (from) {
    where.push('e.business_date >= ?');
    params.push(String(from));
  }
  if (to) {
    where.push('e.business_date <= ?');
    params.push(String(to));
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim().toLowerCase()}%`;
    where.push('(LOWER(u.name) LIKE ? OR LOWER(u.employee_code) LIKE ? OR LOWER(COALESCE(e.lead_ref, \'\')) LIKE ?)');
    params.push(q, q, q);
  }

  const salesEvents = db.prepare(`
    SELECT e.id, e.business_date, e.created_at, e.lead_ref, COALESCE(e.lead_source, 'direct') AS lead_source,
           u.id AS telecaller_id, u.name AS telecaller_name, u.employee_code,
           tl.name AS tl_name,
           p.id AS program_id, p.name AS program_name,
           b.id AS batch_id, b.name AS batch_name, b.active AS batch_active
    FROM events e
    JOIN statuses s ON s.id = e.status_id
    JOIN users u ON u.id = e.telecaller_id
    LEFT JOIN users tl ON tl.id = e.tl_id
    JOIN programs p ON p.id = e.program_id
    LEFT JOIN batches b ON b.id = e.batch_id
    WHERE ${where.join(' AND ')}
    ORDER BY e.id DESC
    LIMIT 500
  `).all(...params);

  const batchSummary = db.prepare(`
    SELECT b.id AS batch_id, b.name AS batch_name, b.active, b.target, b.start_date, b.end_date,
           p.id AS program_id, p.name AS program_name,
           (SELECT COUNT(*) FROM events e JOIN statuses s ON s.id = e.status_id
            WHERE e.program_id = b.program_id AND e.voided = 0 AND s.is_sale = 1
              AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS total_sales,
           (SELECT COALESCE(SUM(ip.final_actual_amount), 0) FROM incentive_payouts ip WHERE ip.batch_id = b.id) AS total_verified_payout,
           (SELECT COUNT(*) FROM incentive_payouts ip WHERE ip.batch_id = b.id AND ip.status IN ('verified', 'paid')) AS verified_counselors
    FROM batches b
    JOIN programs p ON p.id = b.program_id
    ORDER BY b.active DESC, b.id DESC
  `).all();

  res.json({ sales_events: salesEvents, batch_summary: batchSummary });
});

function upsertPayoutRow(actorId, item) {
  const batchId = Number(item.batch_id);
  const telecallerId = Number(item.telecaller_id);
  const programId = Number(item.program_id);
  if (!batchId || !telecallerId || !programId) {
    throw new Error('batch_id, telecaller_id, and program_id are required.');
  }

  const batch = db.prepare('SELECT id, name, program_id, locked, start_date, created_at FROM batches WHERE id = ?').get(batchId);
  if (!batch) throw new Error(`Batch ID ${batchId} not found.`);
  if (batch.locked) throw new Error(`Batch "${batch.name}" is locked. Admin must unlock it before modifying payouts.`);

  const cutoff = batch.created_at || batch.start_date || '2000-01-01';
  const saleEvents = db.prepare(`
    SELECT e.id, COALESCE(e.lead_source, 'direct') AS lead_source
    FROM events e JOIN statuses s ON s.id = e.status_id
    WHERE e.telecaller_id = ? AND e.program_id = ? AND e.voided = 0 AND s.is_sale = 1
      AND (e.batch_id = ? OR (e.batch_id IS NULL AND e.created_at >= ?))
    ORDER BY e.id ASC
  `).all(telecallerId, programId, batchId, cutoff);
  const sysSales = saleEvents.length;

  const slabs = getProgramSlabs(programId);
  const calc = calculateProgressiveIncentiveWithSources(saleEvents, slabs);

  const verifiedSales = item.verified_sales !== '' && item.verified_sales !== null && item.verified_sales !== undefined
    ? Math.max(0, Number(item.verified_sales))
    : null;
  const channelSales = Math.max(0, Number(item.channel_partner_sales) || 0);
  const channelDeduction = Math.max(0, Number(item.channel_deduction) || 0);
  const finalActual = item.final_actual_amount !== '' && item.final_actual_amount !== null && item.final_actual_amount !== undefined
    ? Math.max(0, Number(item.final_actual_amount))
    : null;
  const allowedStatuses = ['estimated', 'verified', 'paid'];
  const status = allowedStatuses.includes(item.status)
    ? item.status
    : (finalActual !== null ? 'verified' : 'estimated');
  const remarks = item.remarks ? String(item.remarks).trim().slice(0, 300) : null;
  const nowIso = new Date().toISOString();

  db.prepare(`
    INSERT INTO incentive_payouts (
      batch_id, telecaller_id, program_id, system_sales, verified_sales,
      channel_partner_sales, channel_deduction, estimated_max_amount,
      final_actual_amount, status, remarks, updated_by, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(batch_id, telecaller_id, program_id) DO UPDATE SET
      system_sales = excluded.system_sales,
      verified_sales = excluded.verified_sales,
      channel_partner_sales = excluded.channel_partner_sales,
      channel_deduction = excluded.channel_deduction,
      estimated_max_amount = excluded.estimated_max_amount,
      final_actual_amount = excluded.final_actual_amount,
      status = excluded.status,
      remarks = excluded.remarks,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(
    batchId, telecallerId, programId, sysSales, verifiedSales,
    channelSales, channelDeduction, calc.estimated_max_amount,
    finalActual, status, remarks, actorId, nowIso
  );

  const saved = db.prepare(`
    SELECT * FROM incentive_payouts WHERE batch_id = ? AND telecaller_id = ? AND program_id = ?
  `).get(batchId, telecallerId, programId);
  if (saved) cloudSync.queueMutation('incentive_payouts', 'UPSERT', saved);
  return saved;
}

router.put('/payouts', (req, res) => {
  try {
    const saved = upsertPayoutRow(req.user.id, req.body || {});
    audit(req.user.id, 'finance.payout_update', 'incentive_payout', saved.id, {
      batch_id: saved.batch_id,
      telecaller_id: saved.telecaller_id,
      final_actual_amount: saved.final_actual_amount,
      status: saved.status,
    });
    res.json({ ok: true, payout: saved });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/payouts/bulk', (req, res) => {
  const { items = [] } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'No payout items provided.' });
  }

  const usersByCode = new Map(
    db.prepare("SELECT id, employee_code, program_id FROM users WHERE role = 'telecaller'").all()
      .map((u) => [u.employee_code.toUpperCase().trim(), u])
  );
  const progsByName = new Map(
    db.prepare('SELECT id, name FROM programs').all()
      .map((p) => [p.name.toLowerCase().trim(), p])
  );

  const errors = [];
  const saved = [];

  db.transaction(() => {
    items.forEach((raw, idx) => {
      try {
        const item = { ...raw };
        if (!item.telecaller_id && item.employee_code) {
          const u = usersByCode.get(String(item.employee_code).toUpperCase().trim());
          if (!u) throw new Error(`Employee code "${item.employee_code}" not found`);
          item.telecaller_id = u.id;
          if (!item.program_id && !item.program_name) item.program_id = u.program_id;
        }
        if (!item.program_id && item.program_name) {
          const p = progsByName.get(String(item.program_name).toLowerCase().trim());
          if (!p) throw new Error(`Program "${item.program_name}" not found`);
          item.program_id = p.id;
        }
        if (!item.batch_id && item.program_id) {
          if (item.batch_name) {
            const b = db.prepare('SELECT id FROM batches WHERE program_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?))')
              .get(Number(item.program_id), String(item.batch_name));
            if (!b) throw new Error(`Batch "${item.batch_name}" not found for program`);
            item.batch_id = b.id;
          } else {
            const b = db.prepare('SELECT id FROM batches WHERE program_id = ? AND active = 1 ORDER BY id DESC LIMIT 1')
              .get(Number(item.program_id));
            if (!b) throw new Error('No active batch found for program');
            item.batch_id = b.id;
          }
        }
        saved.push(upsertPayoutRow(req.user.id, item));
      } catch (e) {
        errors.push({ row: idx + 1, error: e.message });
      }
    });
  })();

  audit(req.user.id, 'finance.payout_bulk', 'incentive_payout', null, {
    updated_count: saved.length,
    error_count: errors.length,
  });

  res.json({
    ok: true,
    updated_count: saved.length,
    errors,
    message: `Updated ${saved.length} payout record(s)${errors.length ? ` (${errors.length} skipped)` : ''}.`,
  });
});

router.get('/slabs', (req, res) => {
  seedDefaultIncentiveSlabs();
  const programs = db.prepare('SELECT id, name, active FROM programs ORDER BY active DESC, name ASC').all();
  const result = programs.map((p) => ({
    ...p,
    slabs: getProgramSlabs(p.id),
  }));
  res.json(result);
});

router.put('/slabs/:programId', (req, res) => {
  const programId = Number(req.params.programId);
  const prog = db.prepare('SELECT id, name FROM programs WHERE id = ?').get(programId);
  if (!prog) return res.status(404).json({ error: 'Program not found.' });

  const { slabs = [], calc_type = 'per_admission' } = req.body || {};
  if (!Array.isArray(slabs) || slabs.length === 0) {
    return res.status(400).json({ error: 'At least one slab is required.' });
  }

  db.transaction(() => {
    db.prepare('DELETE FROM program_incentive_slabs WHERE program_id = ?').run(programId);
    cloudSync.queueMutation('program_incentive_slabs', 'DELETE_PROGRAM', { program_id: programId });

    const ins = db.prepare(`
      INSERT INTO program_incentive_slabs (program_id, slab_order, min_count, max_count, rate_per_sale, calc_type, label)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    slabs.forEach((s, idx) => {
      const min = Math.max(0, Number(s.min_count) || 0);
      const max = s.max_count !== '' && s.max_count !== null && s.max_count !== undefined ? Number(s.max_count) : null;
      const rate = Math.max(0, Number(s.rate_per_sale) || 0);
      const label = s.label ? String(s.label).trim() : (max !== null ? `${min}–${max}` : `${min}+`);
      const r = ins.run(programId, idx + 1, min, max, rate, calc_type, label);
      const row = db.prepare('SELECT * FROM program_incentive_slabs WHERE id = ?').get(r.lastInsertRowid);
      if (row) cloudSync.queueMutation('program_incentive_slabs', 'UPSERT', row);
    });
  })();

  audit(req.user.id, 'finance.slabs_update', 'program', programId, { program: prog.name, count: slabs.length });
  res.json({ ok: true, message: `Updated incentive slabs for ${prog.name}.`, slabs: getProgramSlabs(programId) });
});

router.post('/batches/:id/lock', (req, res) => {
  const batchId = Number(req.params.id);
  const { locked = true } = req.body || {};
  const wantLocked = locked ? 1 : 0;

  const batch = db.prepare('SELECT b.*, p.name AS program_name FROM batches b JOIN programs p ON p.id = b.program_id WHERE b.id = ?').get(batchId);
  if (!batch) return res.status(404).json({ error: 'Batch not found.' });

  if (!wantLocked && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Only an Administrator can unlock a finalized batch.' });
  }

  db.prepare('UPDATE batches SET locked = ? WHERE id = ?').run(wantLocked, batchId);
  const updatedBatch = db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId);
  if (updatedBatch) cloudSync.queueMutation('batches', 'UPSERT', updatedBatch);

  audit(req.user.id, wantLocked ? 'finance.batch_lock' : 'finance.batch_unlock', 'batch', batchId, {
    program: batch.program_name,
    batch: batch.name,
  });

  res.json({
    ok: true,
    locked: !!wantLocked,
    message: `Batch "${batch.name}" (${batch.program_name}) ${wantLocked ? 'locked' : 'unlocked'}.`,
  });
});

router.get('/audit', (req, res) => {
  const rows = db.prepare(`
    SELECT a.id, a.action, a.entity, a.entity_id, a.details, a.created_at,
           u.name AS actor_name, u.employee_code AS actor_code, u.role AS actor_role
    FROM audit_log a
    LEFT JOIN users u ON u.id = a.actor_id
    WHERE a.action LIKE 'finance.%'
    ORDER BY a.id DESC
    LIMIT 200
  `).all();
  res.json(rows.map((r) => ({
    ...r,
    details_parsed: (() => { try { return JSON.parse(r.details || '{}'); } catch { return {}; } })(),
  })));
});

router.get('/export.csv', (req, res) => {
  const { batch_id, program_id, tl_id, status } = req.query;
  const { rows } = buildLedgerRows({
    batchId: batch_id || null,
    programId: program_id || null,
    tlId: tl_id || null,
    statusFilter: status || null,
  });

  const headers = [
    'Employee Code',
    'Counselor Name',
    'Team Leader',
    'Program',
    'Batch',
    'Batch Status',
    'System Sales',
    'Estimated Max (INR)',
    'Verified Admissions',
    'Channel Partner Sales',
    'Channel Deduction (INR)',
    'Final Actual Incentive (INR)',
    'Payout Status',
    'Remarks',
    'Last Updated',
  ];

  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.map(esc).join(',')];
  for (const r of rows) {
    lines.push([
      r.employee_code,
      r.telecaller_name,
      r.tl_name,
      r.program_name,
      r.batch_name,
      r.batch_active ? 'Active' : 'Completed',
      r.system_sales,
      r.estimated_max_amount,
      r.verified_sales ?? '',
      r.channel_partner_sales ?? 0,
      r.channel_deduction ?? 0,
      r.final_actual_amount ?? '',
      r.status,
      r.remarks || '',
      r.updated_at || '',
    ].map(esc).join(','));
  }

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="incentive-payouts-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send('\uFEFF' + lines.join('\r\n'));
});

/* ---------- Monthly Excel/CSV Payout Import (Zero-Storage In-Memory Engine) ---------- */
const MONTHLY_SETTINGS_KEY = 'monthly_payout_settings_json';

function readMonthlySettings() {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(MONTHLY_SETTINGS_KEY);
    if (row?.value) return JSON.parse(row.value);
  } catch {}
  return {
    tl_split_pct: 75,
    policy_ineligible_tls: [],
    atl_map: { abyb: 'Pawan Maddeshiya' },
  };
}

router.get('/monthly-settings', (req, res) => {
  res.json(readMonthlySettings());
});

router.put('/monthly-settings', (req, res) => {
  const { tl_split_pct = 75, policy_ineligible_tls = [], atl_map = {} } = req.body || {};
  const payload = {
    tl_split_pct: Math.min(100, Math.max(0, Number(tl_split_pct) || 75)),
    policy_ineligible_tls: Array.isArray(policy_ineligible_tls) ? policy_ineligible_tls : [],
    atl_map: atl_map && typeof atl_map === 'object' ? atl_map : {},
  };
  const json = JSON.stringify(payload);
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(MONTHLY_SETTINGS_KEY, json);
  try { cloudSync.queueMutation('settings', 'UPSERT', { key: MONTHLY_SETTINGS_KEY, value: json }); } catch {}
  audit(req.user.id, 'finance.monthly_settings', 'settings', 0, payload);
  res.json({ ok: true, ...payload });
});

router.post('/monthly-import', (req, res) => {
  try {
    const saved = readMonthlySettings();
    const {
      file_base64,
      filename = 'upload.xlsx',
      tl_targets,
      tl_split_pct = saved.tl_split_pct,
      policy_ineligible_tls = saved.policy_ineligible_tls,
      atl_map = saved.atl_map,
    } = req.body || {};

    if (!file_base64) {
      return res.status(400).json({ error: 'Please upload an .xlsx or .csv file.' });
    }
    const cleanBase64 = String(file_base64).includes(',')
      ? String(file_base64).split(',').pop()
      : String(file_base64);
    const buf = Buffer.from(cleanBase64, 'base64');
    if (buf.length === 0) return res.status(400).json({ error: 'Uploaded file is empty.' });

    const parsed = parseMonthlyWorkbook(buf);
    const effectiveTlTargets = Array.isArray(tl_targets) && tl_targets.length > 0
      ? tl_targets
      : parsed.tl_targets;

    const report = computeMonthlyPayoutReport(parsed.rows, {
      tlTargets: effectiveTlTargets,
      tlSplitPct: Number(tl_split_pct) || 75,
      policyIneligibleTls: Array.isArray(policy_ineligible_tls) ? policy_ineligible_tls : [],
      atlMap: atl_map || {},
      employeeCodes: parsed.employee_codes || {},
    });

    audit(req.user.id, 'finance.monthly_import', 'finance', 0, {
      filename,
      rows: parsed.rows.length,
      grand_total: report.totals.grand_total,
    });

    res.json({
      ok: true,
      filename,
      sheet_name: parsed.sheet_name,
      anomalies: parsed.anomalies,
      tl_targets: effectiveTlTargets,
      ...report,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Failed to parse uploaded workbook.' });
  }
});

router.post('/monthly-export-xlsx', (req, res) => {
  try {
    const { report } = req.body || {};
    if (!report || !Array.isArray(report.summary_rows)) {
      return res.status(400).json({ error: 'Invalid report data to export.' });
    }
    const xlsxBuf = buildMonthlyExportWorkbook(report);
    const fname = `Incentive-Summary-${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    res.send(xlsxBuf);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to export Excel workbook.' });
  }
});

export default router;
