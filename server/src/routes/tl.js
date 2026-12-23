import { Router } from 'express';
import bcrypt from 'bcryptjs';
import fs from 'node:fs';
import path from 'node:path';
import { db, businessDate, audit, uploadsDir } from '../db.js';
import { requireAuth } from '../auth.js';
import { getSnapshot } from '../services/dashboard.js';
import { cloudSync } from '../services/cloudSync.js';
import { getCounselorPrograms, ensureDefaultUserPrograms } from '../services/incentives.js';
import {
  ALLOWED_BUILTIN_SOUNDS,
  decodeBase64Audio,
  deleteUploadedSoundFile,
  saveUploadedAsset,
  upsertSetting,
} from '../utils/audio.js';

const router = Router();
router.use(requireAuth(['tl', 'admin']));

const refresh = (req) => {
  const io = req.app.get('io');
  if (io) io.emit('snapshot', getSnapshot());
  setImmediate(() => cloudSync.reconcileHighWaterMark().catch(() => {}));
};

function getTlProgramIds(tlId) {
  const userRows = db.prepare(`
    SELECT DISTINCT u.program_id FROM users u
    JOIN programs p ON p.id = u.program_id
    WHERE u.active = 1 AND p.active = 1 AND u.program_id IS NOT NULL AND (u.tl_id = ? OR u.id = ?)
  `).all(tlId, tlId);
  const ownedRows = db.prepare(`
    SELECT id AS program_id FROM programs
    WHERE active = 1 AND tl_id = ?
  `).all(tlId);
  return [...new Set([...userRows.map((r) => r.program_id), ...ownedRows.map((r) => r.program_id)])];
}

function assertTlOwnsProgram(req, programId) {
  if (req.user.role !== 'tl') return true;
  return getTlProgramIds(req.user.id).includes(Number(programId));
}

function queueBatchSync(batchId) {
  try {
    const row = db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId);
    if (row) cloudSync.queueMutation('batches', 'UPSERT', row);
  } catch {
    // CloudSync optional
  }
}

function queueProgramSync(programId) {
  try {
    const row = db.prepare('SELECT * FROM programs WHERE id = ?').get(programId);
    if (row) cloudSync.queueMutation('programs', 'UPSERT', row);
  } catch {
    // CloudSync optional
  }
}

/**
 * GET /api/tl/programs
 * List active programs (scoped to TL's own programs for TLs, or all for Admin)
 */
router.get('/programs', (req, res) => {
  if (req.user.role === 'tl') {
    const progIds = getTlProgramIds(req.user.id);
    if (progIds.length === 0) return res.json([]);
    const placeholders = progIds.map(() => '?').join(',');
    const rows = db.prepare(`
      SELECT p.id, p.name, p.daily_target, COALESCE(p.paused, 0) AS paused,
             b.id AS batch_id, b.name AS batch_name, b.target AS batch_target, b.active AS batch_active
      FROM programs p
      LEFT JOIN batches b ON b.id = (
        SELECT id FROM batches WHERE program_id = p.id AND active = 1 ORDER BY id DESC LIMIT 1
      )
      WHERE p.active = 1 AND p.id IN (${placeholders})
      ORDER BY p.name
    `).all(...progIds);
    return res.json(rows);
  }

  const rows = db.prepare(`
    SELECT p.id, p.name, p.daily_target, COALESCE(p.paused, 0) AS paused,
           b.id AS batch_id, b.name AS batch_name, b.target AS batch_target, b.active AS batch_active
    FROM programs p
    LEFT JOIN batches b ON b.id = (
      SELECT id FROM batches WHERE program_id = p.id AND active = 1 ORDER BY id DESC LIMIT 1
    )
    WHERE p.active = 1
    ORDER BY p.name
  `).all();
  res.json(rows);
});

/**
 * POST /api/tl/programs
 * TL creates a new program for their own team (automatically creates its first active batch)
 */
router.post('/programs', (req, res) => {
  const { name, target = 50, batch_name = 'Batch 1', tl_id } = req.body || {};
  const progName = String(name || '').trim();
  if (!progName) return res.status(400).json({ error: 'Program name is required.' });

  const batchTarget = Number(target);
  if (isNaN(batchTarget) || batchTarget < 0) {
    return res.status(400).json({ error: 'Target must be a non-negative number.' });
  }

  const existing = db.prepare('SELECT id, active FROM programs WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))').get(progName);
  if (existing && existing.active === 1) {
    return res.status(409).json({ error: `Program "${progName}" already exists.` });
  }

  const ownerTlId = req.user.role === 'tl' ? req.user.id : (tl_id ? Number(tl_id) : null);
  const bName = String(batch_name || 'Batch 1').trim() || 'Batch 1';
  const today = businessDate();
  const nowIso = new Date().toISOString();

  let newProgId;
  if (existing && existing.active === 0) {
    db.prepare('UPDATE programs SET name = ?, daily_target = ?, tl_id = COALESCE(?, tl_id), active = 1 WHERE id = ?')
      .run(progName, batchTarget, ownerTlId, existing.id);
    newProgId = existing.id;
  } else {
    const pRes = db.prepare(`
      INSERT INTO programs (name, daily_target, tl_id, active)
      VALUES (?, ?, ?, 1)
    `).run(progName, batchTarget, ownerTlId);
    newProgId = Number(pRes.lastInsertRowid);
  }

  const bRes = db.prepare(`
    INSERT INTO batches (name, program_id, target, active, start_date, created_by, created_at)
    VALUES (?, ?, ?, 1, ?, ?, ?)
  `).run(bName, newProgId, batchTarget, today, req.user.id, nowIso);
  const newBatchId = Number(bRes.lastInsertRowid);

  try {
    const progRow = db.prepare('SELECT * FROM programs WHERE id = ?').get(newProgId);
    if (progRow) cloudSync.queueMutation('programs', 'UPSERT', progRow);
  } catch {}
  queueBatchSync(newBatchId);

  audit(req.user.id, 'program.create', 'program', newProgId, {
    name: progName,
    batch_name: bName,
    target: batchTarget,
    tl_id: ownerTlId,
  });

  refresh(req);

  res.status(201).json({
    ok: true,
    id: newProgId,
    name: progName,
    batch_id: newBatchId,
    batch_name: bName,
    target: batchTarget,
    message: `Program "${progName}" (${bName}, Target: ${batchTarget}) created successfully!`,
  });
});

/**
 * PATCH /api/tl/programs/:id/pause
 * Pause or resume a program on the TV dashboard (backend sales continue normally)
 */
router.patch('/programs/:id/pause', (req, res) => {
  const progId = Number(req.params.id);
  const prog = db.prepare('SELECT * FROM programs WHERE id = ?').get(progId);
  if (!prog) return res.status(404).json({ error: 'Program not found.' });

  if (!assertTlOwnsProgram(req, progId)) {
    return res.status(403).json({ error: 'You can only pause/resume programs belonging to your own team.' });
  }

  const nextPaused = req.body?.paused === undefined
    ? (prog.paused ? 0 : 1)
    : (req.body.paused ? 1 : 0);

  db.prepare('UPDATE programs SET paused = ? WHERE id = ?').run(nextPaused, progId);

  try {
    const updatedProg = db.prepare('SELECT * FROM programs WHERE id = ?').get(progId);
    if (updatedProg) cloudSync.queueMutation('programs', 'UPSERT', updatedProg);
  } catch {}

  audit(req.user.id, nextPaused ? 'program.pause' : 'program.resume', 'program', progId, {
    name: prog.name,
    paused: nextPaused,
  });
  refresh(req);

  res.json({
    ok: true,
    id: progId,
    paused: nextPaused,
    message: nextPaused
      ? `"${prog.name}" paused on TV dashboard (backend sales still active).`
      : `"${prog.name}" resumed and live on TV dashboard!`,
  });
});

/**
 * DELETE /api/tl/programs/:id
 * Deactivate/remove a program from TL's active team (preserves historical events & batches)
 */
router.delete('/programs/:id', (req, res) => {
  const progId = Number(req.params.id);
  const prog = db.prepare('SELECT * FROM programs WHERE id = ?').get(progId);
  if (!prog) return res.status(404).json({ error: 'Program not found.' });

  if (!assertTlOwnsProgram(req, progId)) {
    return res.status(403).json({ error: 'You can only remove programs belonging to your own team.' });
  }

  const today = businessDate();
  const activeBatchesToDeactivate = db.prepare('SELECT id FROM batches WHERE program_id = ? AND active = 1').all(progId);

  db.transaction(() => {
    db.prepare('UPDATE programs SET active = 0 WHERE id = ?').run(progId);
    db.prepare('UPDATE batches SET active = 0, end_date = COALESCE(end_date, ?) WHERE program_id = ? AND active = 1')
      .run(today, progId);
  })();

  try {
    const updatedProg = db.prepare('SELECT * FROM programs WHERE id = ?').get(progId);
    if (updatedProg) cloudSync.queueMutation('programs', 'UPSERT', updatedProg);
  } catch {}
  activeBatchesToDeactivate.forEach((b) => queueBatchSync(b.id));

  audit(req.user.id, 'program.delete', 'program', progId, { name: prog.name });
  refresh(req);

  res.json({
    ok: true,
    message: `Program "${prog.name}" removed from active programs.`,
  });
});

/**
 * GET /api/tl/batches
 * List batches (scoped to TL's own programs for TLs, or all for Admin)
 */
router.get('/batches', (req, res) => {
  let where = 'WHERE p.active = 1';
  let params = [];
  if (req.user.role === 'tl') {
    const progIds = getTlProgramIds(req.user.id);
    if (progIds.length === 0) return res.json([]);
    where = `WHERE p.active = 1 AND b.program_id IN (${progIds.map(() => '?').join(',')})`;
    params = progIds;
  }

  const rows = db.prepare(`
    SELECT b.id, b.name, b.program_id, b.target, b.active, b.start_date, b.end_date, b.created_at,
           p.name AS program_name,
           (SELECT COUNT(*) FROM events e JOIN statuses s ON s.id = e.status_id
            WHERE e.program_id = b.program_id AND e.voided = 0 AND s.is_sale = 1
              AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS sales,
           (SELECT COUNT(*) FROM events e JOIN statuses s ON s.id = e.status_id
            WHERE e.program_id = b.program_id AND e.voided = 0 AND s.code = 'l1_selected'
              AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS l1_count,
           (SELECT COUNT(*) FROM events e JOIN statuses s ON s.id = e.status_id
            WHERE e.program_id = b.program_id AND e.voided = 0 AND s.code = 'l2_selected'
              AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS l2_count,
           (SELECT COUNT(*) FROM events e
            WHERE e.program_id = b.program_id AND e.voided = 0
              AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS total_updates
    FROM batches b
    JOIN programs p ON p.id = b.program_id
    ${where}
    ORDER BY b.active DESC, p.name ASC, b.id DESC
  `).all(...params);
  res.json(rows);
});

/**
 * GET /api/tl/batches/:id/history
 * Full historical breakdown (counselors + events) for any batch belonging to TL's programs
 */
router.get('/batches/:id/history', (req, res) => {
  const batchId = Number(req.params.id);
  const batch = db.prepare(`
    SELECT b.*, p.name AS program_name
    FROM batches b
    JOIN programs p ON p.id = b.program_id
    WHERE b.id = ?
  `).get(batchId);
  if (!batch) return res.status(404).json({ error: 'Batch not found.' });

  if (!assertTlOwnsProgram(req, batch.program_id)) {
    return res.status(403).json({ error: 'You can only view batch history for your own team programs.' });
  }

  const cutoff = batch.created_at || batch.start_date || '2000-01-01';

  const counselors = db.prepare(`
    SELECT u.id, u.name, u.employee_code,
           COALESCE(SUM(CASE WHEN s.is_sale = 1 THEN 1 ELSE 0 END), 0) AS sales,
           COALESCE(SUM(CASE WHEN s.code = 'l1_selected' THEN 1 ELSE 0 END), 0) AS l1,
           COALESCE(SUM(CASE WHEN s.code = 'l2_selected' THEN 1 ELSE 0 END), 0) AS l2,
           COALESCE(SUM(CASE WHEN s.code = 'interested' THEN 1 ELSE 0 END), 0) AS interested,
           COALESCE(SUM(CASE WHEN s.code = 'follow_up' THEN 1 ELSE 0 END), 0) AS followup,
           COUNT(e.id) AS total_updates
    FROM events e
    JOIN users u ON u.id = e.telecaller_id
    JOIN statuses s ON s.id = e.status_id
    WHERE e.program_id = ? AND e.voided = 0
      AND (e.batch_id = ? OR (e.batch_id IS NULL AND e.created_at >= ?))
    GROUP BY u.id
    ORDER BY sales DESC, total_updates DESC, u.name ASC
  `).all(batch.program_id, batch.id, cutoff);

  const events = db.prepare(`
    SELECT e.id, e.created_at, e.business_date, e.lead_ref,
           u.name AS telecaller_name, u.employee_code,
           s.code AS status_code, s.label AS status_label, s.color AS status_color, s.is_sale
    FROM events e
    JOIN users u ON u.id = e.telecaller_id
    JOIN statuses s ON s.id = e.status_id
    WHERE e.program_id = ? AND e.voided = 0
      AND (e.batch_id = ? OR (e.batch_id IS NULL AND e.created_at >= ?))
    ORDER BY e.id DESC
    LIMIT 200
  `).all(batch.program_id, batch.id, cutoff);

  const summary = counselors.reduce(
    (acc, c) => ({
      sales: acc.sales + c.sales,
      l1: acc.l1 + c.l1,
      l2: acc.l2 + c.l2,
      interested: acc.interested + c.interested,
      followup: acc.followup + c.followup,
      total_updates: acc.total_updates + c.total_updates,
    }),
    { sales: 0, l1: 0, l2: 0, interested: 0, followup: 0, total_updates: 0 }
  );

  res.json({ batch, summary, counselors, events });
});

/**
 * POST /api/tl/batches
 * Create a new batch for a program and set as active (resets live team counters for fresh leads)
 */
router.post('/batches', (req, res) => {
  const { program_id, name, target, set_active = true } = req.body || {};
  if (!program_id) return res.status(400).json({ error: 'Program is required.' });
  if (!name || !name.trim()) return res.status(400).json({ error: 'Batch name is required.' });
  const batchTarget = Number(target);
  if (isNaN(batchTarget) || batchTarget < 0) {
    return res.status(400).json({ error: 'Target must be a non-negative number.' });
  }

  if (!assertTlOwnsProgram(req, program_id)) {
    return res.status(403).json({ error: 'You can only create batches for your own team programs.' });
  }

  const prog = db.prepare('SELECT id, name FROM programs WHERE id = ? AND active = 1').get(program_id);
  if (!prog) return res.status(404).json({ error: 'Program not found.' });

  const cleanName = name.trim();
  const dupBatch = db.prepare(`
    SELECT id FROM batches
    WHERE program_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?))
  `).get(program_id, cleanName);
  if (dupBatch) {
    return res.status(409).json({
      error: `Batch "${cleanName}" already exists for ${prog.name}. Please edit the existing batch or choose a new batch name.`,
    });
  }

  const today = businessDate();
  const nowIso = new Date().toISOString();
  const deactivatedIds = set_active
    ? db.prepare('SELECT id FROM batches WHERE program_id = ? AND active = 1').all(program_id).map((r) => r.id)
    : [];

  if (set_active) {
    db.prepare('UPDATE batches SET active = 0, end_date = COALESCE(end_date, ?) WHERE program_id = ? AND active = 1')
      .run(today, program_id);
    db.prepare('UPDATE programs SET daily_target = ? WHERE id = ?').run(batchTarget, program_id);
  }

  const r = db.prepare(`
    INSERT INTO batches (name, program_id, target, active, start_date, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(cleanName, program_id, batchTarget, set_active ? 1 : 0, today, req.user.id, nowIso);

  const newBatchId = Number(r.lastInsertRowid);
  deactivatedIds.forEach((id) => queueBatchSync(id));
  queueBatchSync(newBatchId);
  if (set_active) queueProgramSync(program_id);

  audit(req.user.id, 'batch.create', 'batch', newBatchId, {
    program: prog.name,
    name: name.trim(),
    target: batchTarget,
    active: !!set_active,
  });

  refresh(req);

  res.status(201).json({
    ok: true,
    batch_id: newBatchId,
    message: `Batch "${name.trim()}" for ${prog.name} created with target ${batchTarget}. Live team data reset for the new batch!`,
  });
});

/**
 * PUT /api/tl/batches/:id
 * Update batch target or activate batch
 */
router.put('/batches/:id', (req, res) => {
  const batchId = Number(req.params.id);
  const { target, name, active } = req.body || {};

  const b = db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId);
  if (!b) return res.status(404).json({ error: 'Batch not found.' });

  if (!assertTlOwnsProgram(req, b.program_id)) {
    return res.status(403).json({ error: 'You can only update batches for your own team programs.' });
  }

  const newTarget = target !== undefined ? Number(target) : b.target;
  const newName = name !== undefined ? name.trim() : b.name;
  const newActive = active !== undefined ? (active ? 1 : 0) : b.active;
  const today = businessDate();

  if (name !== undefined && newName && newName.toLowerCase() !== b.name.toLowerCase()) {
    const dupBatch = db.prepare(`
      SELECT id FROM batches
      WHERE program_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) AND id != ?
    `).get(b.program_id, newName, batchId);
    if (dupBatch) {
      return res.status(409).json({ error: `Batch "${newName}" already exists for this program.` });
    }
  }

  const deactivatedIds = (newActive === 1 && b.active !== 1)
    ? db.prepare('SELECT id FROM batches WHERE program_id = ? AND active = 1 AND id != ?').all(b.program_id, batchId).map((r) => r.id)
    : [];

  if (newActive === 1 && b.active !== 1) {
    db.prepare('UPDATE batches SET active = 0, end_date = COALESCE(end_date, ?) WHERE program_id = ? AND active = 1')
      .run(today, b.program_id);
  }

  db.prepare(`
    UPDATE batches
    SET target = ?, name = ?, active = ?
    WHERE id = ?
  `).run(newTarget, newName, newActive, batchId);

  if (newActive === 1) {
    db.prepare('UPDATE programs SET daily_target = ? WHERE id = ?').run(newTarget, b.program_id);
  }

  deactivatedIds.forEach((id) => queueBatchSync(id));
  queueBatchSync(batchId);
  if (newActive === 1) queueProgramSync(b.program_id);
  audit(req.user.id, 'batch.update', 'batch', batchId, { target: newTarget, name: newName, active: newActive });
  refresh(req);

  res.json({
    ok: true,
    message: `Batch "${newName}" updated successfully.`,
  });
});

/**
 * DELETE /api/tl/batches/:id
 * Delete a batch belonging to this TL's team programs
 */
router.delete('/batches/:id', (req, res) => {
  const batchId = Number(req.params.id);
  const b = db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId);
  if (!b) return res.status(404).json({ error: 'Batch not found.' });

  if (!assertTlOwnsProgram(req, b.program_id)) {
    return res.status(403).json({ error: 'You can only delete batches for your own team programs.' });
  }

  db.transaction(() => {
    db.prepare('UPDATE events SET batch_id = NULL WHERE batch_id = ?').run(batchId);
    db.prepare('DELETE FROM batches WHERE id = ?').run(batchId);

    // If the deleted batch was active, promote the most recent remaining batch (if any)
    if (b.active === 1) {
      const latest = db.prepare('SELECT * FROM batches WHERE program_id = ? ORDER BY id DESC LIMIT 1').get(b.program_id);
      if (latest) {
        db.prepare('UPDATE batches SET active = 1, end_date = NULL WHERE id = ?').run(latest.id);
        db.prepare('UPDATE programs SET daily_target = ? WHERE id = ?').run(latest.target, b.program_id);
        queueBatchSync(latest.id);
        queueProgramSync(b.program_id);
      }
    }
  })();

  try {
    cloudSync.queueMutation('batches', 'DELETE', { id: batchId });
  } catch {}

  audit(req.user.id, 'batch.delete', 'batch', batchId, { name: b.name, program_id: b.program_id });
  refresh(req);

  res.json({
    ok: true,
    message: `Batch "${b.name}" deleted successfully.`,
  });
});

/**
 * POST /api/tl/programs/:id/batch-target
 * Quick-set target for program's active batch
 */
router.post('/programs/:id/batch-target', (req, res) => {
  const progId = Number(req.params.id);
  const { target, batch_name } = req.body || {};
  const newTarget = Number(target);
  if (isNaN(newTarget) || newTarget < 0) {
    return res.status(400).json({ error: 'Target must be a valid number.' });
  }

  if (!assertTlOwnsProgram(req, progId)) {
    return res.status(403).json({ error: 'You can only update targets for your own team programs.' });
  }

  const prog = db.prepare('SELECT id, name FROM programs WHERE id = ?').get(progId);
  if (!prog) return res.status(404).json({ error: 'Program not found.' });

  let activeBatch = db.prepare('SELECT * FROM batches WHERE program_id = ? AND active = 1').get(progId);
  const nowIso = new Date().toISOString();
  const today = businessDate();

  if (activeBatch) {
    if (batch_name && batch_name.trim()) {
      const dupBatch = db.prepare(`
        SELECT id FROM batches
        WHERE program_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) AND id != ?
      `).get(progId, batch_name.trim(), activeBatch.id);
      if (dupBatch) {
        return res.status(409).json({ error: `Batch "${batch_name.trim()}" already exists for ${prog.name}.` });
      }
    }
    db.prepare('UPDATE batches SET target = ?, name = COALESCE(?, name) WHERE id = ?')
      .run(newTarget, batch_name ? batch_name.trim() : null, activeBatch.id);
    queueBatchSync(activeBatch.id);
  } else {
    const r = db.prepare(`
      INSERT INTO batches (name, program_id, target, active, start_date, created_by, created_at)
      VALUES (?, ?, ?, 1, ?, ?, ?)
    `).run(batch_name ? batch_name.trim() : 'Batch 1', progId, newTarget, today, req.user.id, nowIso);
    activeBatch = { id: Number(r.lastInsertRowid), name: batch_name || 'Batch 1' };
    queueBatchSync(activeBatch.id);
  }

  db.prepare('UPDATE programs SET daily_target = ? WHERE id = ?').run(newTarget, progId);
  queueProgramSync(progId);
  audit(req.user.id, 'program.target_set', 'program', progId, { target: newTarget });
  refresh(req);

  res.json({
    ok: true,
    message: `Target for ${prog.name} (${activeBatch.name}) updated to ${newTarget} sales.`,
  });
});

/**
 * GET /api/tl/counselors
 * Returns all counselors under this TL (or all if admin) with today's metrics
 * and daily adjustment status
 */
router.get('/counselors', (req, res) => {
  const today = businessDate();
  const now = new Date();
  const weekFrom = businessDate(new Date(now.getTime() - 6 * 86400_000));
  const isTl = req.user.role === 'tl';
  const where = isTl ? 'AND u.tl_id = ?' : '';
  const params = isTl
    ? [today, weekFrom, today, req.user.id]
    : [today, weekFrom, today];

  const rows = db.prepare(`
    SELECT u.id, u.name, u.employee_code, u.role, u.photo_url, u.program_id, u.tl_id, u.active,
           p.name AS program_name, p.daily_target,
           tl.name AS tl_name,
           b.id AS active_batch_id, b.name AS active_batch_name, b.target AS active_batch_target,
           COUNT(DISTINCT e.id) AS updates_today,
           COALESCE(SUM(CASE WHEN s.code = 'sale_closed' THEN 1 ELSE 0 END), 0) AS sales_today,
           COALESCE(SUM(CASE WHEN s.code = 'l1_selected' THEN 1 ELSE 0 END), 0) AS l1_today,
           COALESCE(SUM(CASE WHEN s.code = 'l2_selected' THEN 1 ELSE 0 END), 0) AS l2_today,
           COALESCE(SUM(CASE WHEN s.code = 'interested' THEN 1 ELSE 0 END), 0) AS interested_today,
           COALESCE(SUM(CASE WHEN s.code = 'follow_up' THEN 1 ELSE 0 END), 0) AS followup_today,
           COALESCE(SUM(CASE WHEN e.business_date BETWEEN ? AND ? AND s.is_sale = 1 THEN 1 ELSE 0 END), 0) AS sales_week
    FROM users u
    LEFT JOIN programs p ON p.id = u.program_id
    LEFT JOIN users tl ON tl.id = u.tl_id
    LEFT JOIN batches b ON b.id = (
      SELECT id FROM batches WHERE program_id = u.program_id AND active = 1 ORDER BY id DESC LIMIT 1
    )
    LEFT JOIN events e ON e.telecaller_id = u.id AND e.voided = 0
      AND (
        (b.id IS NOT NULL AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.program_id = u.program_id AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01'))))
        OR (b.id IS NULL AND e.business_date = ?)
      )
    LEFT JOIN statuses s ON s.id = e.status_id
    WHERE u.role = 'telecaller' AND u.active = 1 ${where}
    GROUP BY u.id
    ORDER BY u.name
  `).all(...params);

  // Check adjustments already used today
  const adjustments = db.prepare(`
    SELECT telecaller_id, status_code, new_count
    FROM daily_adjustments
    WHERE business_date = ?
  `).all(today);

  const adjMap = {};
  adjustments.forEach((a) => {
    adjMap[`${a.telecaller_id}_${a.status_code}`] = true;
  });

  ensureDefaultUserPrograms();
  const enriched = rows.map((r) => ({
    ...r,
    assigned_programs: getCounselorPrograms(r.id),
    adjustment_used: {
      sale_closed: !!adjMap[`${r.id}_sale_closed`],
      l1_selected: !!adjMap[`${r.id}_l1_selected`],
      l2_selected: !!adjMap[`${r.id}_l2_selected`],
    },
  }));

  res.json(enriched);
});

/**
 * POST /api/tl/counselors
 * TL manually adds a new counselor directly to their team
 */
router.post('/counselors', (req, res) => {
  const { name, employee_code, program_id, pin, photo_url } = req.body || {};
  const code = String(employee_code || '').trim().toUpperCase();
  const counselorName = String(name || '').trim();

  if (!counselorName || !code) {
    return res.status(400).json({ error: 'Name and Employee Code are required.' });
  }

  // Check code uniqueness
  const existing = db.prepare('SELECT id FROM users WHERE employee_code = ?').get(code);
  if (existing) {
    return res.status(409).json({ error: `Employee code ${code} is already assigned to another user.` });
  }

  const tlId = req.user.role === 'tl' ? req.user.id : (Number(req.body.tl_id) || req.user.id);
  const progId = program_id ? Number(program_id) : (req.user.program_id || null);
  if (progId && !assertTlOwnsProgram(req, progId)) {
    return res.status(403).json({ error: 'You can only assign counselors to your own team programs.' });
  }
  const pinToHash = String(pin || '111111').trim();
  const pinHash = bcrypt.hashSync(pinToHash, 10);

  const r = db.prepare(`
    INSERT INTO users (name, role, employee_code, pin_hash, program_id, tl_id, photo_url, active)
    VALUES (?, 'telecaller', ?, ?, ?, ?, ?, 1)
  `).run(counselorName, code, pinHash, progId, tlId, photo_url || null);

  const newId = Number(r.lastInsertRowid);
  try {
    const createdUser = db.prepare('SELECT * FROM users WHERE id = ?').get(newId);
    if (createdUser) cloudSync.queueMutation('users', 'UPSERT', createdUser);
  } catch {}
  audit(req.user.id, 'counselor.create', 'user', newId, { name: counselorName, employee_code: code, tl_id: tlId });

  refresh(req);
  res.status(201).json({
    id: newId,
    name: counselorName,
    employee_code: code,
    program_id: progId,
    tl_id: tlId,
    photo_url: photo_url || null,
  });
});

/**
 * PATCH /api/tl/counselors/:id
 * TL edits counselor details (name, employee_code, program_id, pin, photo, active)
 */
router.patch('/counselors/:id', (req, res) => {
  const counselorId = Number(req.params.id);
  const tc = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'telecaller'").get(counselorId);
  if (!tc) return res.status(404).json({ error: 'Counselor not found.' });

  if (req.user.role === 'tl' && tc.tl_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only edit counselors in your own team.' });
  }

  const { name, employee_code, program_id, program_ids, pin, photo_url, active } = req.body || {};
  const sets = [];
  const vals = [];

  if (name !== undefined) { sets.push('name = ?'); vals.push(String(name).trim()); }
  if (employee_code !== undefined) {
    const code = String(employee_code).trim().toUpperCase();
    const clash = db.prepare('SELECT id FROM users WHERE employee_code = ? AND id != ?').get(code, counselorId);
    if (clash) return res.status(409).json({ error: `Employee code ${code} is already taken.` });
    sets.push('employee_code = ?'); vals.push(code);
  }
  if (program_id !== undefined) {
    if (program_id && !assertTlOwnsProgram(req, program_id)) {
      return res.status(403).json({ error: 'You can only assign counselors to your own team programs.' });
    }
    sets.push('program_id = ?'); vals.push(program_id ? Number(program_id) : null);
  }
  if (photo_url !== undefined) { sets.push('photo_url = ?'); vals.push(photo_url || null); }
  if (active !== undefined) { sets.push('active = ?'); vals.push(active ? 1 : 0); }
  if (pin) {
    sets.push('pin_hash = ?');
    vals.push(bcrypt.hashSync(String(pin).trim(), 10));
  }

  if (sets.length === 0 && !Array.isArray(program_ids)) return res.json(tc);

  if (sets.length > 0) {
    db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...vals, counselorId);
  }
  if (Array.isArray(program_ids)) {
    const validIds = program_ids.map(Number).filter((id) => id > 0 && assertTlOwnsProgram(req, id));
    db.prepare('DELETE FROM user_programs WHERE user_id = ?').run(counselorId);
    cloudSync.queueMutation('user_programs', 'DELETE_USER', { user_id: counselorId });
    const insUP = db.prepare('INSERT OR IGNORE INTO user_programs (user_id, program_id) VALUES (?, ?)');
    validIds.forEach((pid) => {
      insUP.run(counselorId, pid);
      cloudSync.queueMutation('user_programs', 'UPSERT', { user_id: counselorId, program_id: pid });
    });
    if (validIds.length > 0 && program_id === undefined) {
      db.prepare('UPDATE users SET program_id = ? WHERE id = ?').run(validIds[0], counselorId);
    }
  } else if (program_id) {
    db.prepare('INSERT OR IGNORE INTO user_programs (user_id, program_id) VALUES (?, ?)').run(counselorId, Number(program_id));
    cloudSync.queueMutation('user_programs', 'UPSERT', { user_id: counselorId, program_id: Number(program_id) });
  }
  try {
    const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(counselorId);
    if (updatedUser) cloudSync.queueMutation('users', 'UPSERT', updatedUser);
  } catch {}
  audit(req.user.id, 'counselor.update', 'user', counselorId, { fields: Object.keys(req.body) });

  refresh(req);
  res.json({ ok: true, message: 'Counselor updated successfully.' });
});

/**
 * POST /api/tl/counselors/:id/custom-count
 * Custom count entry and 1-time daily rechange safeguard for Sales, L1, L2
 */
router.post('/counselors/:id/custom-count', (req, res) => {
  const counselorId = Number(req.params.id);
  const tc = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'telecaller' AND active = 1").get(counselorId);
  if (!tc) return res.status(404).json({ error: 'Counselor not found.' });

  if (req.user.role === 'tl' && tc.tl_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only adjust counts for counselors in your team.' });
  }

  const { status_code, count } = req.body || {};
  const allowedStatuses = ['sale_closed', 'l1_selected', 'l2_selected', 'interested', 'follow_up'];
  if (!allowedStatuses.includes(status_code)) {
    return res.status(400).json({ error: `Invalid status. Must be one of: ${allowedStatuses.join(', ')}` });
  }

  const newCount = Number(count);
  if (isNaN(newCount) || newCount < 0 || newCount > 500) {
    return res.status(400).json({ error: 'Count must be a valid non-negative number (0-500).' });
  }

  const today = businessDate();
  const st = db.prepare('SELECT id, code, label, is_sale FROM statuses WHERE code = ?').get(status_code);
  if (!st) return res.status(400).json({ error: 'Status not found in database.' });

  // TLs and Admins can adjust custom counts multiple times (counselor-only 1-time daily limit is enforced in /api/counselor/custom-count)
  const existingAdj = db.prepare(`
    SELECT * FROM daily_adjustments
    WHERE telecaller_id = ? AND status_code = ? AND business_date = ?
  `).get(counselorId, status_code, today);

  // Scope count to counselor's active batch (fallback to today only if no active batch)
  const activeBatch = tc.program_id
    ? db.prepare('SELECT id, name, start_date, created_at FROM batches WHERE program_id = ? AND active = 1').get(tc.program_id)
    : null;
  const activeCutoff = activeBatch ? (activeBatch.created_at || activeBatch.start_date || '2000-01-01') : null;

  const currentEvents = activeBatch
    ? db.prepare(`
        SELECT id, created_at FROM events
        WHERE telecaller_id = ? AND status_id = ? AND voided = 0
          AND (batch_id = ? OR (batch_id IS NULL AND created_at >= ?))
        ORDER BY id DESC
      `).all(counselorId, st.id, activeBatch.id, activeCutoff)
    : db.prepare(`
        SELECT id, created_at FROM events
        WHERE telecaller_id = ? AND status_id = ? AND business_date = ? AND voided = 0
        ORDER BY id DESC
      `).all(counselorId, st.id, today);

  const currentCount = currentEvents.length;
  const now = new Date();
  const nowIso = now.toISOString();

  if (newCount > currentCount) {
    const toAdd = newCount - currentCount;
    const ins = db.prepare(`
      INSERT INTO events (telecaller_id, program_id, tl_id, batch_id, status_id, lead_ref, created_by, created_at, business_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (let i = 0; i < toAdd; i++) {
      ins.run(
        tc.id,
        tc.program_id,
        tc.tl_id,
        activeBatch ? activeBatch.id : null,
        st.id,
        `Custom count (${i + 1}/${toAdd})`,
        req.user.id,
        nowIso,
        today
      );
    }
  } else if (newCount < currentCount) {
    const toVoid = currentCount - newCount;
    const eventsToVoid = currentEvents.slice(0, toVoid);
    const upd = db.prepare(`
      UPDATE events
      SET voided = 1, voided_by = ?, voided_at = ?, void_reason = ?
      WHERE id = ?
    `);
    eventsToVoid.forEach((ev) => {
      upd.run(req.user.id, nowIso, `Rechanged custom count to ${newCount}`, ev.id);
      const updatedEv = db.prepare('SELECT * FROM events WHERE id = ?').get(ev.id);
      if (updatedEv) cloudSync.queueMutation('events', 'UPDATE', updatedEv);
    });
  }

  // Record or update daily adjustment record
  if (existingAdj) {
    db.prepare(`
      UPDATE daily_adjustments
      SET old_count = ?, new_count = ?, adjusted_by = ?, created_at = ?
      WHERE id = ?
    `).run(currentCount, newCount, req.user.id, nowIso, existingAdj.id);
    const updatedAdj = db.prepare('SELECT * FROM daily_adjustments WHERE id = ?').get(existingAdj.id);
    if (updatedAdj) cloudSync.queueMutation('daily_adjustments', 'UPDATE', updatedAdj);
  } else {
    const info = db.prepare(`
      INSERT INTO daily_adjustments (telecaller_id, status_code, business_date, adjusted_by, old_count, new_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(counselorId, status_code, today, req.user.id, currentCount, newCount, nowIso);
    const createdAdj = db.prepare('SELECT * FROM daily_adjustments WHERE id = ?').get(info.lastInsertRowid);
    if (createdAdj) cloudSync.queueMutation('daily_adjustments', 'INSERT', createdAdj);
  }

  audit(req.user.id, 'custom_count.set', 'counselor', counselorId, {
    status: status_code,
    old_count: currentCount,
    new_count: newCount,
    rechange_used: true,
  });

  refresh(req);
  res.json({
    ok: true,
    status_code,
    status_label: st.label,
    old_count: currentCount,
    new_count: newCount,
    remaining_rechanges_today: 0,
    message: `Count for ${st.label} successfully set to ${newCount}. Daily rechange recorded.`,
  });
});

/**
 * POST /api/tl/broadcast
 * TL or Admin broadcasts a live motivational ticker message to the 108" TV
 */
router.post('/broadcast', (req, res) => {
  const { message, style = 'fire', active = true } = req.body || {};
  const msg = String(message || '').trim();

  const upsert = db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `);
  upsert.run('tv_broadcast_message', msg);
  upsert.run('tv_broadcast_style', style);
  upsert.run('tv_broadcast_active', active && msg ? '1' : '0');

  audit(req.user.id, 'tl.broadcast', 'tv', null, { message: msg, style, active });

  const io = req.app.get('io');
  if (io) {
    io.emit('tv_broadcast', { message: msg, style, active: active && !!msg });
    io.emit('snapshot', getSnapshot());
  }

  res.json({ ok: true, message: 'Broadcast updated on TV.' });
});

/**
 * GET /api/tl/reports/summary
 * TL Report Center: Full team summary, hourly velocity, and WhatsApp copy text.
 * Supports ?from=YYYY-MM-DD&to=YYYY-MM-DD for historical counselor data.
 */
router.get('/reports/summary', (req, res) => {
  const today = businessDate();
  const from = req.query.from || today;
  const to = req.query.to || from;
  const isHistoricalRange = from !== today || to !== today || req.query.include_history === '1';
  const isTl = req.user.role === 'tl';
  const where = isTl ? 'AND u.tl_id = ?' : '';
  const params = isTl ? [req.user.id] : [];

  // Team counselors
  const teamMembers = db.prepare(`
    SELECT u.id, u.name, u.employee_code, u.photo_url, p.name AS program_name, p.daily_target
    FROM users u
    LEFT JOIN programs p ON p.id = u.program_id
    WHERE u.role = 'telecaller' AND u.active = 1 ${where}
    ORDER BY u.name
  `).all(...params);

  const tcIds = teamMembers.map((m) => m.id);

  let countsRows = [];
  let dailySalesRows = [];
  // When viewing a single day, show the 7-day daily trend ending on `to`
  const chartFrom = from === to
    ? businessDate(new Date(new Date(`${to}T12:00:00Z`).getTime() - 6 * 86400_000))
    : from;

  if (tcIds.length > 0) {
    const inClause = `(${tcIds.join(',')})`;
    const batchClause = isHistoricalRange
      ? ''
      : "AND (b.id IS NULL OR e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))";
    const batchJoin = isHistoricalRange
      ? ''
      : 'LEFT JOIN batches b ON b.program_id = e.program_id AND b.active = 1';

    countsRows = db.prepare(`
      SELECT e.telecaller_id, s.code, COUNT(*) AS count
      FROM events e
      JOIN statuses s ON s.id = e.status_id
      ${batchJoin}
      WHERE e.telecaller_id IN ${inClause} AND e.business_date BETWEEN ? AND ? AND e.voided = 0
        ${batchClause}
      GROUP BY e.telecaller_id, s.code
    `).all(from, to);

    dailySalesRows = db.prepare(`
      SELECT e.business_date AS day, COUNT(*) AS count
      FROM events e
      JOIN statuses s ON s.id = e.status_id
      WHERE e.telecaller_id IN ${inClause} AND e.business_date BETWEEN ? AND ? AND e.voided = 0 AND s.is_sale = 1
      GROUP BY e.business_date
      ORDER BY e.business_date ASC
    `).all(chartFrom, to);
  }

  const countsMap = {};
  countsRows.forEach((c) => {
    if (!countsMap[c.telecaller_id]) countsMap[c.telecaller_id] = {};
    countsMap[c.telecaller_id][c.code] = c.count;
  });

  const memberStats = teamMembers.map((m) => {
    const c = countsMap[m.id] || {};
    const sales = c.sale_closed || 0;
    const l1 = c.l1_selected || 0;
    const l2 = c.l2_selected || 0;
    const interested = c.interested || 0;
    const followup = c.follow_up || 0;
    const total = Object.values(c).reduce((sum, v) => sum + v, 0);
    return {
      ...m,
      sales,
      l1,
      l2,
      interested,
      followup,
      total_updates: total,
    };
  }).sort((a, b) => b.sales - a.sales || b.total_updates - a.total_updates);

  // Daily sales series (last 7 days or selected date range, capped at 14 most recent days for clean chart)
  const dailyMap = Object.fromEntries(dailySalesRows.map((r) => [r.day, r.count]));
  const dailySales = [];
  const startMs = new Date(`${chartFrom}T12:00:00Z`).getTime();
  const endMs = new Date(`${to}T12:00:00Z`).getTime();
  const totalDays = Math.max(1, Math.round((endMs - startMs) / 86400_000) + 1);
  const stepStartMs = totalDays > 14 ? endMs - 13 * 86400_000 : startMs;
  for (let ms = stepStartMs; ms <= endMs; ms += 86400_000) {
    const dStr = new Date(ms).toISOString().slice(0, 10);
    dailySales.push({
      date: dStr,
      label: dStr.slice(5), // MM-DD
      count: dailyMap[dStr] || 0,
    });
  }

  const totalSales = memberStats.reduce((sum, m) => sum + m.sales, 0);
  const totalL1 = memberStats.reduce((sum, m) => sum + m.l1, 0);
  const totalL2 = memberStats.reduce((sum, m) => sum + m.l2, 0);
  const totalInterested = memberStats.reduce((sum, m) => sum + m.interested, 0);
  const totalFollowup = memberStats.reduce((sum, m) => sum + m.followup, 0);
  const totalUpdates = memberStats.reduce((sum, m) => sum + m.total_updates, 0);
  const activeCallers = memberStats.filter((m) => m.total_updates > 0).length;

  // Formatted WhatsApp text
  const tlName = req.user.name;
  let whatsapp = `📊 *DAILY SALES & FLOOR REPORT*\n`;
  whatsapp += `👔 *Team Leader:* ${tlName}\n`;
  whatsapp += `📅 *Date:* ${today}\n`;
  whatsapp += `━━━━━━━━━━━━━━━━━━━━\n`;
  whatsapp += `🏆 *Sales Closed:* ${totalSales}\n`;
  whatsapp += `📋 *L1 Selected:* ${totalL1} | 🎖️ *L2 Selected:* ${totalL2}\n`;
  whatsapp += `💬 *Interested:* ${totalInterested} | 📅 *Follow-ups:* ${totalFollowup}\n`;
  whatsapp += `📞 *Active Counselors:* ${activeCallers} of ${memberStats.length} logged\n`;
  whatsapp += `━━━━━━━━━━━━━━━━━━━━\n`;
  whatsapp += `⭐ *COUNSELOR PERFORMANCE:*\n`;
  memberStats.forEach((m, idx) => {
    const trophy = idx === 0 && m.sales > 0 ? '🥇 ' : idx === 1 && m.sales > 0 ? '🥈 ' : idx === 2 && m.sales > 0 ? '🥉 ' : '• ';
    whatsapp += `${trophy}${m.name} (${m.employee_code}): *${m.sales} sales* | L1: ${m.l1} | L2: ${m.l2} | Total: ${m.total_updates}\n`;
  });
  whatsapp += `━━━━━━━━━━━━━━━━━━━━\n`;
  whatsapp += `🚀 *Live Sales Command Center - Floor Update*`;

  res.json({
    date: from === to ? from : `${from} → ${to}`,
    from,
    to,
    tl_name: tlName,
    totals: {
      sales: totalSales,
      l1: totalL1,
      l2: totalL2,
      interested: totalInterested,
      followup: totalFollowup,
      updates: totalUpdates,
      active_callers: activeCallers,
      total_callers: memberStats.length,
    },
    daily_sales: dailySales,
    members: memberStats,
    whatsapp_text: whatsapp,
  });
});

/**
 * GET /api/tl/counselors/:id/history
 * Full batch-wise & historical sales breakdown for a specific counselor
 */
router.get('/counselors/:id/history', (req, res) => {
  const tcId = Number(req.params.id);
  const tc = db.prepare(`
    SELECT u.id, u.name, u.employee_code, u.program_id, u.tl_id, p.name AS program_name
    FROM users u
    LEFT JOIN programs p ON p.id = u.program_id
    WHERE u.id = ? AND u.role = 'telecaller'
  `).get(tcId);
  if (!tc) return res.status(404).json({ error: 'Counselor not found.' });
  if (req.user.role === 'tl' && tc.tl_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only view history for counselors in your own team.' });
  }

  const lifetime = db.prepare(`
    SELECT
      COUNT(e.id) AS total_updates,
      COALESCE(SUM(CASE WHEN s.is_sale = 1 THEN 1 ELSE 0 END), 0) AS total_sales,
      COALESCE(SUM(CASE WHEN s.code = 'l1_selected' THEN 1 ELSE 0 END), 0) AS total_l1,
      COALESCE(SUM(CASE WHEN s.code = 'l2_selected' THEN 1 ELSE 0 END), 0) AS total_l2
    FROM events e
    JOIN statuses s ON s.id = e.status_id
    WHERE e.telecaller_id = ? AND e.voided = 0
  `).get(tcId);

  const batches = tc.program_id
    ? db.prepare(`
        SELECT b.id AS batch_id, b.name AS batch_name, b.target, b.active, b.start_date, b.end_date,
               (SELECT COUNT(*) FROM events e JOIN statuses s ON s.id = e.status_id
                WHERE e.telecaller_id = ? AND e.voided = 0 AND s.is_sale = 1
                  AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS sales,
               (SELECT COUNT(*) FROM events e JOIN statuses s ON s.id = e.status_id
                WHERE e.telecaller_id = ? AND e.voided = 0 AND s.code = 'l1_selected'
                  AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS l1,
               (SELECT COUNT(*) FROM events e JOIN statuses s ON s.id = e.status_id
                WHERE e.telecaller_id = ? AND e.voided = 0 AND s.code = 'l2_selected'
                  AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS l2,
               (SELECT COUNT(*) FROM events e
                WHERE e.telecaller_id = ? AND e.voided = 0
                  AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS updates
        FROM batches b
        WHERE b.program_id = ?
        ORDER BY b.active DESC, b.id DESC
      `).all(tcId, tcId, tcId, tcId, tc.program_id)
    : [];

  const events = db.prepare(`
    SELECT e.id, e.created_at, e.business_date, e.lead_ref,
           s.code AS status_code, s.label AS status_label, s.color AS status_color, s.is_sale,
           b.name AS batch_name
    FROM events e
    JOIN statuses s ON s.id = e.status_id
    LEFT JOIN batches b ON b.id = e.batch_id
    WHERE e.telecaller_id = ? AND e.voided = 0
    ORDER BY e.id DESC
    LIMIT 100
  `).all(tcId);

  res.json({ counselor: tc, lifetime, batches, events });
});

/**
 * GET /api/tl/reports/export.csv
 * Date range CSV export for TL's team
 */
router.get('/reports/export.csv', (req, res) => {
  const today = businessDate();
  const from = req.query.from || today;
  const to = req.query.to || from;
  const isTl = req.user.role === 'tl';
  const where = isTl ? 'AND e.tl_id = ?' : '';
  const params = isTl ? [from, to, req.user.id] : [from, to];

  const rows = db.prepare(`
    SELECT e.business_date, e.created_at, p.name AS program, tl.name AS tl, u.name AS telecaller,
           u.employee_code, s.label AS status, s.code AS status_code, e.lead_ref, e.voided, e.void_reason
    FROM events e
    JOIN users u ON u.id = e.telecaller_id
    JOIN users tl ON tl.id = e.tl_id
    JOIN programs p ON p.id = e.program_id
    JOIN statuses s ON s.id = e.status_id
    WHERE e.business_date BETWEEN ? AND ? ${where}
    ORDER BY e.id DESC
  `).all(...params);

  const header = 'date,time_utc,program,tl,telecaller_name,employee_code,status,lead_ref,voided,void_reason';
  const body = rows.map((r) => [
    r.business_date,
    r.created_at,
    `"${(r.program || '').replace(/"/g, '""')}"`,
    `"${(r.tl || '').replace(/"/g, '""')}"`,
    `"${(r.telecaller || '').replace(/"/g, '""')}"`,
    r.employee_code,
    `"${(r.status || '').replace(/"/g, '""')}"`,
    `"${(r.lead_ref || '').replace(/"/g, '""')}"`,
    r.voided ? '1' : '0',
    `"${(r.void_reason || '').replace(/"/g, '""')}"`,
  ].join(',')).join('\n');

  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="team_sales_${from}_to_${to}.csv"`);
  res.send(`${header}\n${body}`);
});

/* ---------- Team Leader Based Sales Closure Sound System ---------- */

function resolveTargetTl(req) {
  if (req.user.role === 'tl') {
    return { id: req.user.id, name: req.user.name };
  }
  const requestedId = Number(req.query?.tl_id || req.body?.tl_id);
  if (requestedId) {
    const tl = db.prepare("SELECT id, name FROM users WHERE id = ? AND role = 'tl' AND active = 1").get(requestedId);
    if (tl) return tl;
  }
  const firstTl = db.prepare("SELECT id, name FROM users WHERE role = 'tl' AND active = 1 ORDER BY id LIMIT 1").get();
  return firstTl || { id: req.user.id, name: req.user.name };
}

function getTlSoundConfig(tlId) {
  const getSetting = (k) => db.prepare('SELECT value FROM settings WHERE key = ?').get(k)?.value ?? '';
  return {
    sale_sound: getSetting(`tl_sale_sound_${tlId}`),
    sale_sound_url: getSetting(`tl_sale_sound_url_${tlId}`),
    sale_sound_name: getSetting(`tl_sale_sound_name_${tlId}`),
    global_sale_sound: getSetting('sale_sound') || 'bell',
  };
}

/**
 * GET /api/tl/sound
 * Get the current TL's sales closure sound configuration
 */
router.get('/sound', (req, res) => {
  const targetTl = resolveTargetTl(req);
  const config = getTlSoundConfig(targetTl.id);
  const tls = req.user.role === 'admin'
    ? db.prepare("SELECT id, name, employee_code FROM users WHERE role = 'tl' AND active = 1 ORDER BY name").all()
    : undefined;
  res.json({
    tl_id: targetTl.id,
    tl_name: targetTl.name,
    ...config,
    ...(tls ? { tls } : {}),
  });
});

/**
 * PUT /api/tl/sound
 * Select a built-in sound, custom uploaded sound, or floor default ('') for this TL's team
 */
router.put('/sound', (req, res) => {
  const targetTl = resolveTargetTl(req);
  const { sale_sound = '' } = req.body || {};
  const val = String(sale_sound).trim();
  const currentUrl = db.prepare('SELECT value FROM settings WHERE key = ?').get(`tl_sale_sound_url_${targetTl.id}`)?.value;

  if (val !== '' && !ALLOWED_BUILTIN_SOUNDS.includes(val) && val !== currentUrl) {
    return res.status(400).json({ error: 'Invalid sound selection.' });
  }

  upsertSetting(`tl_sale_sound_${targetTl.id}`, val);
  audit(req.user.id, 'tl.update_sound', 'user', targetTl.id, { tl_name: targetTl.name, sale_sound: val || 'global_default' });
  refresh(req);

  res.json({
    ok: true,
    tl_id: targetTl.id,
    tl_name: targetTl.name,
    ...getTlSoundConfig(targetTl.id),
  });
});

/**
 * POST /api/tl/sound/upload
 * Upload custom MP3/WAV/OGG/M4A/AAC winning sound for this TL's team
 */
router.post('/sound/upload', (req, res, next) => {
  try {
    const targetTl = resolveTargetTl(req);
    const { audio, filename: originalName } = req.body || {};
    const { buf, ext, mime } = decodeBase64Audio(audio);

    const prevUrl = db.prepare('SELECT value FROM settings WHERE key = ?').get(`tl_sale_sound_url_${targetTl.id}`)?.value;
    deleteUploadedSoundFile(prevUrl);

    const ts = Date.now();
    const filename = `tl_sound_${targetTl.id}_${ts}.${ext}`;
    saveUploadedAsset(filename, mime, buf);

    const soundUrl = `/uploads/${filename}`;
    const displayName = originalName || `Custom ${ext.toUpperCase()} Sound`;

    upsertSetting(`tl_sale_sound_${targetTl.id}`, soundUrl);
    upsertSetting(`tl_sale_sound_url_${targetTl.id}`, soundUrl);
    upsertSetting(`tl_sale_sound_name_${targetTl.id}`, displayName);

    audit(req.user.id, 'tl.upload_sound', 'user', targetTl.id, { tl_name: targetTl.name, filename, displayName });
    refresh(req);

    res.json({
      ok: true,
      tl_id: targetTl.id,
      tl_name: targetTl.name,
      sound_url: soundUrl,
      sound_name: displayName,
      ...getTlSoundConfig(targetTl.id),
    });
  } catch (e) {
    next(e);
  }
});

/**
 * DELETE /api/tl/sound/custom
 * Remove custom uploaded audio for this TL's team and revert to floor default
 */
router.delete('/sound/custom', (req, res, next) => {
  try {
    const targetTl = resolveTargetTl(req);
    const currentUrl = db.prepare('SELECT value FROM settings WHERE key = ?').get(`tl_sale_sound_url_${targetTl.id}`)?.value;
    deleteUploadedSoundFile(currentUrl);

    upsertSetting(`tl_sale_sound_${targetTl.id}`, '');
    upsertSetting(`tl_sale_sound_url_${targetTl.id}`, '');
    upsertSetting(`tl_sale_sound_name_${targetTl.id}`, '');

    audit(req.user.id, 'tl.reset_sound', 'user', targetTl.id, { tl_name: targetTl.name });
    refresh(req);

    res.json({
      ok: true,
      tl_id: targetTl.id,
      tl_name: targetTl.name,
      message: 'Custom team sound removed; reverted to floor default.',
      ...getTlSoundConfig(targetTl.id),
    });
  } catch (e) {
    next(e);
  }
});

export default router;
