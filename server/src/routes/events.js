import { Router } from 'express';
import { db, businessDate, recordUserLogin, getCounselorLoginStreakStatus, getTlInactiveCounselors } from '../db.js';
import { requireAuth } from '../auth.js';
import { recordEvent, undoEvent, getEventView, UNDO_SECONDS } from '../services/events.js';
import { getSnapshot, calculateCounselorRankTier, calculateBadges } from '../services/dashboard.js';
import { cloudSync } from '../services/cloudSync.js';
import {
  seedDefaultIncentiveSlabs,
  ensureDefaultUserPrograms,
  getCounselorPrograms,
  getCounselorIncentiveSummary,
} from '../services/incentives.js';

const router = Router();

router.get('/statuses', requireAuth(['tl', 'admin', 'telecaller']), (req, res) => {
  res.json(db.prepare(
    `SELECT id, code, label, is_sale, color FROM statuses WHERE active = 1 ORDER BY sort_order`
  ).all());
});

router.get('/team', requireAuth(['tl', 'admin']), (req, res) => {
  const today = businessDate();
  const now = new Date();
  const weekFrom = businessDate(new Date(now.getTime() - 6 * 86400_000));
  const where = req.user.role === 'tl' ? 'AND u.tl_id = ?' : '';
  const params = req.user.role === 'tl'
    ? [today, today, weekFrom, today, weekFrom, today, req.user.id]
    : [today, today, weekFrom, today, weekFrom, today];
  const rows = db.prepare(`
    SELECT u.id, u.name, u.photo_url, u.program_id, u.last_login_date, u.last_login_at,
           u.login_streak, u.highest_login_streak, p.name AS program_name, p.daily_target,
           COUNT(DISTINCT CASE WHEN e.business_date = ? THEN e.id END) AS updates_today,
           COALESCE(SUM(CASE WHEN e.business_date = ? AND s.is_sale = 1 THEN 1 ELSE 0 END), 0) AS sales_today,
           COALESCE(SUM(CASE WHEN e.business_date BETWEEN ? AND ? AND s.is_sale = 1 THEN 1 ELSE 0 END), 0) AS sales_week
    FROM users u
    LEFT JOIN programs p ON p.id = u.program_id
    LEFT JOIN events e ON e.telecaller_id = u.id AND e.business_date BETWEEN ? AND ? AND e.voided = 0
    LEFT JOIN statuses s ON s.id = e.status_id
    WHERE u.role = 'telecaller' AND u.active = 1 ${where}
    GROUP BY u.id ORDER BY u.name`).all(...params);

  const currDate = new Date(today + 'T00:00:00Z');
  const enriched = rows.map((r) => {
    let daysInactive = 999;
    if (r.last_login_date) {
      const lastD = new Date(r.last_login_date + 'T00:00:00Z');
      daysInactive = Math.max(0, Math.round((currDate - lastD) / 86400_000));
    }
    const isInactiveAlert = daysInactive > 4; // Missed > 4 days
    const isAtRisk = daysInactive >= 3 && daysInactive <= 4;
    return {
      ...r,
      days_inactive: daysInactive,
      is_inactive_alert: isInactiveAlert,
      is_at_risk: isAtRisk,
      streak_ended: isInactiveAlert,
    };
  });

  res.json(enriched);
});

router.get('/tl/attendance-alerts', requireAuth(['tl', 'admin']), (req, res) => {
  const tlId = req.user.role === 'tl' ? req.user.id : null;
  res.json(getTlInactiveCounselors(tlId));
});

/* Counselor profile and today's activity stats */
router.get('/counselor/me', requireAuth(['telecaller', 'tl', 'admin']), (req, res) => {
  const today = businessDate();
  const now = new Date();
  const weekFrom = businessDate(new Date(now.getTime() - 6 * 86400_000));
  const tcId = req.user.id;
  const user = db.prepare(`
    SELECT u.id, u.name, u.employee_code, u.role, u.photo_url, u.program_id,
           p.name AS program_name, p.daily_target AS program_target,
           tl.name AS tl_name
    FROM users u
    LEFT JOIN programs p ON p.id = u.program_id
    LEFT JOIN users tl ON tl.id = u.tl_id
    WHERE u.id = ? AND u.active = 1`).get(tcId);

  if (!user) return res.status(404).json({ error: 'User not found' });

  const activeBatch = user.program_id
    ? db.prepare('SELECT id, name, target, start_date, created_at FROM batches WHERE program_id = ? AND active = 1').get(user.program_id)
    : null;
  const activeCutoff = activeBatch ? (activeBatch.created_at || activeBatch.start_date || '2000-01-01') : null;
  const batchScopeSql = activeBatch
    ? ' AND (e.batch_id = ? OR (e.batch_id IS NULL AND e.created_at >= ?))'
    : '';
  const batchScopeParams = activeBatch ? [activeBatch.id, activeCutoff] : [];

  const statsWhere = activeBatch
    ? `WHERE e.telecaller_id = ? AND e.voided = 0${batchScopeSql}`
    : `WHERE e.telecaller_id = ? AND e.business_date = ? AND e.voided = 0`;
  const statsParams = activeBatch ? [tcId, ...batchScopeParams] : [tcId, today];

  const stats = db.prepare(`
    SELECT
      COUNT(e.id) AS total_today,
      COALESCE(SUM(CASE WHEN s.code = 'sale_closed' THEN 1 ELSE 0 END), 0) AS sales_today,
      COALESCE(SUM(CASE WHEN s.code = 'interested' THEN 1 ELSE 0 END), 0) AS interested_today,
      COALESCE(SUM(CASE WHEN s.code = 'follow_up' THEN 1 ELSE 0 END), 0) AS followup_today,
      COALESCE(SUM(CASE WHEN s.code = 'l1_selected' THEN 1 ELSE 0 END), 0) AS l1_today,
      COALESCE(SUM(CASE WHEN s.code = 'l2_selected' THEN 1 ELSE 0 END), 0) AS l2_today,
      COALESCE(SUM(CASE WHEN s.code = 'callback' THEN 1 ELSE 0 END), 0) AS callback_today,
      COALESCE(SUM(CASE WHEN s.code = 'not_interested' THEN 1 ELSE 0 END), 0) AS not_interested_today
    FROM events e
    JOIN statuses s ON s.id = e.status_id
    ${statsWhere}`).get(...statsParams);

  // Weekly sales for this counselor (scoped to active batch)
  const weekRow = db.prepare(`
    SELECT COALESCE(SUM(CASE WHEN s.is_sale = 1 THEN 1 ELSE 0 END), 0) AS sales_week
    FROM events e JOIN statuses s ON s.id = e.status_id
    WHERE e.telecaller_id = ? AND e.business_date BETWEEN ? AND ? AND e.voided = 0${batchScopeSql}
  `).get(tcId, weekFrom, today, ...batchScopeParams);
  stats.sales_week = weekRow?.sales_week || 0;

  // Personal rank on today's leaderboard
  const rankRow = db.prepare(`
    SELECT COUNT(*) + 1 AS rank
    FROM (
      SELECT e.telecaller_id, SUM(CASE WHEN s.is_sale = 1 THEN 1 ELSE 0 END) AS sales
      FROM events e JOIN statuses s ON s.id = e.status_id
      WHERE e.business_date = ? AND e.voided = 0
      GROUP BY e.telecaller_id
      HAVING sales > (
        SELECT COALESCE(SUM(CASE WHEN s2.is_sale=1 THEN 1 ELSE 0 END),0)
        FROM events e2 JOIN statuses s2 ON s2.id=e2.status_id
        WHERE e2.telecaller_id=? AND e2.business_date=? AND e2.voided=0
      )
    )
  `).get(today, tcId, today);
  stats.rank_today = rankRow?.rank || 1;

  // Total active callers today (for context: "rank X of Y")
  const activeTodayRow = db.prepare(`
    SELECT COUNT(DISTINCT e.telecaller_id) AS cnt
    FROM events e JOIN statuses s ON s.id = e.status_id
    WHERE e.business_date = ? AND e.voided = 0 AND s.is_sale = 1
  `).get(today);
  stats.active_callers_today = activeTodayRow?.cnt || 0;

  // RPG Rank Tier Progression
  const rankTier = calculateCounselorRankTier(stats.sales_today || 0);

  // Check if counselor is On Fire (2+ sales in last 60 minutes)
  const cutoff = new Date(Date.now() - 60 * 60_000).toISOString();
  const recentSalesHour = db.prepare(`
    SELECT COUNT(*) as n FROM events e
    JOIN statuses s ON s.id = e.status_id
    WHERE e.telecaller_id = ? AND e.voided = 0 AND s.is_sale = 1 AND e.created_at >= ?
  `).get(tcId, cutoff)?.n || 0;

  const isOnFire = recentSalesHour >= 2;

  const yday = businessDate(new Date(now.getTime() - 86400_000));
  const floorBadges = calculateBadges(today, yday);
  const counselorBadges = floorBadges[tcId] || [];

  // Ensure daily login is recorded for counselor
  recordUserLogin(tcId);
  const loginStreak = getCounselorLoginStreakStatus(tcId, today);

  const recent = db.prepare(`
    SELECT e.id, e.created_at, e.lead_ref, s.code, s.label, s.color, s.is_sale
    FROM events e
    JOIN statuses s ON s.id = e.status_id
    ${statsWhere}
    ORDER BY e.id DESC LIMIT 15`).all(...statsParams);

  // Lifetime stats across all batches & dates
  const lifetimeStats = db.prepare(`
    SELECT
      COUNT(e.id) AS total_updates,
      COALESCE(SUM(CASE WHEN s.is_sale = 1 THEN 1 ELSE 0 END), 0) AS total_sales,
      COALESCE(SUM(CASE WHEN s.code = 'l1_selected' THEN 1 ELSE 0 END), 0) AS total_l1,
      COALESCE(SUM(CASE WHEN s.code = 'l2_selected' THEN 1 ELSE 0 END), 0) AS total_l2
    FROM events e
    JOIN statuses s ON s.id = e.status_id
    WHERE e.telecaller_id = ? AND e.voided = 0
  `).get(tcId) || { total_updates: 0, total_sales: 0, total_l1: 0, total_l2: 0 };

  // Batch-wise personal sales & historical breakdown
  const batchHistory = user.program_id
    ? db.prepare(`
        SELECT b.id AS batch_id, b.name AS batch_name, b.target, b.active, b.start_date, b.end_date, b.created_at,
               (SELECT COUNT(*) FROM events e JOIN statuses s ON s.id = e.status_id
                WHERE e.telecaller_id = ? AND e.voided = 0 AND s.is_sale = 1
                  AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS my_sales,
               (SELECT COUNT(*) FROM events e JOIN statuses s ON s.id = e.status_id
                WHERE e.telecaller_id = ? AND e.voided = 0 AND s.code = 'l1_selected'
                  AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS my_l1,
               (SELECT COUNT(*) FROM events e JOIN statuses s ON s.id = e.status_id
                WHERE e.telecaller_id = ? AND e.voided = 0 AND s.code = 'l2_selected'
                  AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS my_l2,
               (SELECT COUNT(*) FROM events e
                WHERE e.telecaller_id = ? AND e.voided = 0
                  AND (e.batch_id = b.id OR (e.batch_id IS NULL AND e.created_at >= COALESCE(b.created_at, b.start_date, '2000-01-01')))) AS my_updates
        FROM batches b
        WHERE b.program_id = ?
        ORDER BY b.active DESC, b.id DESC
      `).all(tcId, tcId, tcId, tcId, user.program_id)
    : [];

  const activeBatchSummary = batchHistory.find((b) => b.active === 1) || null;

  // All-time historical sales list (latest 50)
  const historicalSales = db.prepare(`
    SELECT e.id, e.created_at, e.business_date, e.lead_ref,
           s.code, s.label, s.color, s.is_sale,
           b.name AS batch_name
    FROM events e
    JOIN statuses s ON s.id = e.status_id
    LEFT JOIN batches b ON b.id = e.batch_id
    WHERE e.telecaller_id = ? AND e.voided = 0 AND s.is_sale = 1
    ORDER BY e.id DESC
    LIMIT 50
  `).all(tcId);

  seedDefaultIncentiveSlabs();
  ensureDefaultUserPrograms();
  const assignedPrograms = getCounselorPrograms(tcId);
  const incentives = getCounselorIncentiveSummary(tcId);

  res.json({
    user,
    stats,
    rank_tier: rankTier,
    is_on_fire: isOnFire,
    recent_sales_last_hour: recentSalesHour,
    badges: counselorBadges,
    login_streak: loginStreak,
    can_spin_wheel: (stats.sales_today || 0) >= 1,
    recent,
    active_batch: activeBatchSummary,
    lifetime_stats: lifetimeStats,
    batch_history: batchHistory,
    historical_sales: historicalSales,
    assigned_programs: assignedPrograms,
    incentives,
  });
});

const WHEEL_PERKS = [
  { id: 'coffee', label: '☕ Team Leader Buys You Coffee', rarity: 'Rare', icon: 'fa-mug-hot', color: '#d97706' },
  { id: 'applause', label: '👏 Floor-Wide Standing Ovation', rarity: 'Legendary', icon: 'fa-hands-clapping', color: '#8b5cf6' },
  { id: 'early_break', label: '🚀 15-Minute Early Friday Logout', rarity: 'Epic', icon: 'fa-rocket', color: '#10b981' },
  { id: 'hall_of_fame', label: '⭐ Featured Star on 108" TV', rarity: 'Legendary', icon: 'fa-star', color: '#f59e0b' },
  { id: 'music_choice', label: '🎧 Floor Music Playlist Choice', rarity: 'Rare', icon: 'fa-headphones', color: '#3b82f6' },
  { id: 'chocolate', label: '🍫 Gourmet Chocolate / Snack', rarity: 'Common', icon: 'fa-cookie-bite', color: '#ec4899' },
];

router.post(['/counselor/spin-wheel', '/events/counselor/spin-wheel'], requireAuth(['telecaller', 'tl', 'admin']), (req, res) => {
  const tcId = req.user.id;
  const today = businessDate();
  const salesToday = db.prepare(`
    SELECT COUNT(*) AS n FROM events e
    JOIN statuses s ON s.id = e.status_id
    WHERE e.telecaller_id = ? AND e.business_date = ? AND e.voided = 0 AND s.is_sale = 1
  `).get(tcId, today)?.n || 0;

  if (salesToday < 1) {
    return res.status(400).json({ error: 'Close at least 1 sale today to unlock the Wheel of Fortune!' });
  }

  const selectedPerk = WHEEL_PERKS[Math.floor(Math.random() * WHEEL_PERKS.length)];

  // Broadcast celebration to TV
  const io = req.app.get('io');
  if (io) {
    io.emit('celebration:wheel', {
      counselor_name: req.user.name,
      photo_url: req.user.photo_url || null,
      perk: selectedPerk.label,
      rarity: selectedPerk.rarity,
      icon: selectedPerk.icon,
      color: selectedPerk.color,
    });
  }

  res.json({
    ok: true,
    perk: selectedPerk,
    message: `🎉 Congratulations! You unlocked: ${selectedPerk.label}`,
  });
});

router.post('/events', requireAuth(['tl', 'admin', 'telecaller']), (req, res, next) => {
  try {
    let { telecaller_id, status_code, lead_ref, confirm_duplicate, program_id, lead_source } = req.body || {};
    if (req.user.role === 'telecaller') {
      telecaller_id = req.user.id;
    }
    const r = recordEvent({
      actor: req.user,
      telecallerId: Number(telecaller_id),
      statusCode: status_code,
      leadRef: lead_ref,
      confirmDuplicate: !!confirm_duplicate,
      programId: program_id ? Number(program_id) : undefined,
      leadSource: lead_source,
    });
    const event = { ...getEventView(r.id), milestone: r.milestone };
    const io = req.app.get('io');
    if (io) {
      io.emit('event:new', event);
      io.emit('snapshot', getSnapshot());
      if (r.slabUnlocked) {
        const slabAlertSetting = db.prepare("SELECT value FROM settings WHERE key = 'tv_slab_alerts_enabled'").get()?.value;
        if (slabAlertSetting !== '0') {
          io.emit('celebration:slab', r.slabUnlocked);
        }
      }
    }
    res.status(201).json({ event, undo_seconds: UNDO_SECONDS });
  } catch (e) { next(e); }
});

router.post('/events/:id/undo', requireAuth(['tl', 'admin', 'telecaller']), (req, res, next) => {
  try {
    undoEvent(req.user, Number(req.params.id));
    const io = req.app.get('io');
    if (io) io.emit('snapshot', getSnapshot());
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/**
 * POST /api/counselor/custom-count & /api/events/counselor/custom-count
 * Counselor sets custom count for their own status with 1-time daily rechange safeguard
 */
router.post(['/counselor/custom-count', '/counselors/custom-count', '/events/counselor/custom-count'], requireAuth(['telecaller', 'tl', 'admin']), (req, res) => {
  const counselorId = (req.user.role === 'admin' || req.user.role === 'tl') && req.body.telecaller_id
    ? Number(req.body.telecaller_id)
    : req.user.id;
  const tc = db.prepare("SELECT * FROM users WHERE id = ? AND active = 1").get(counselorId);
  if (!tc) return res.status(404).json({ error: 'Counselor not found.' });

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
  if (!st) return res.status(400).json({ error: 'Status not found.' });

  // 1-Time Daily Rechange Safeguard (strictly for counselors; TLs & Admins can edit multiple times)
  const existingAdj = db.prepare(`
    SELECT * FROM daily_adjustments
    WHERE telecaller_id = ? AND status_code = ? AND business_date = ?
  `).get(counselorId, status_code, today);

  if (existingAdj && req.user.role === 'telecaller') {
    return res.status(400).json({
      error: `Daily value for ${st.label} has already been adjusted today (set to ${existingAdj.new_count}). ` +
             `You can only rechange your count once per day. Please contact your TL or Admin for further updates.`,
      code: 'DAILY_RECHANGE_LIMIT_REACHED',
      already_adjusted: true,
      current_count: existingAdj.new_count,
    });
  }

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
      ins.run(tc.id, tc.program_id || 1, tc.tl_id || null, activeBatch ? activeBatch.id : null, st.id, `Counselor custom count (${i + 1}/${toAdd})`, req.user.id, nowIso, today);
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

  if (existingAdj) {
    db.prepare(`
      UPDATE daily_adjustments
      SET old_count = ?, new_count = ?, adjusted_by = ?, created_at = ?
      WHERE id = ?
    `).run(currentCount, newCount, req.user.id, nowIso, existingAdj.id);
    const updated = db.prepare('SELECT * FROM daily_adjustments WHERE id = ?').get(existingAdj.id);
    if (updated) cloudSync.queueMutation('daily_adjustments', 'UPDATE', updated);
  } else {
    const info = db.prepare(`
      INSERT INTO daily_adjustments (telecaller_id, status_code, business_date, adjusted_by, old_count, new_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(counselorId, status_code, today, req.user.id, currentCount, newCount, nowIso);
    const created = db.prepare('SELECT * FROM daily_adjustments WHERE id = ?').get(info.lastInsertRowid);
    if (created) cloudSync.queueMutation('daily_adjustments', 'INSERT', created);
  }

  // Trigger high-water mark sync to capture any bulk-inserted/voided custom count events
  setImmediate(() => cloudSync.reconcileHighWaterMark().catch(() => {}));

  const io = req.app.get('io');
  if (io) io.emit('snapshot', getSnapshot());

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

export default router;
