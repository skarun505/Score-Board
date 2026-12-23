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
  const spinStatus = getWheelSpinStatus(tcId, today, stats.sales_today || 0);

  res.json({
    user,
    stats,
    rank_tier: rankTier,
    is_on_fire: isOnFire,
    recent_sales_last_hour: recentSalesHour,
    badges: counselorBadges,
    login_streak: loginStreak,
    can_spin_wheel: spinStatus.spins_remaining > 0,
    spins_used: spinStatus.spins_used,
    spins_remaining: spinStatus.spins_remaining,
    spins_earned: spinStatus.spins_earned,
    recent,
    active_batch: activeBatchSummary,
    lifetime_stats: lifetimeStats,
    batch_history: batchHistory,
    historical_sales: historicalSales,
    assigned_programs: assignedPrograms,
    incentives,
  });
});

// Zero-storage in-memory tracker: 1 Wheel spin earned per sale closed today.
const dailyWheelSpins = new Map();

function getWheelSpinStatus(tcId, today, salesToday) {
  // Prune old date keys lazily so memory stays tiny
  if (dailyWheelSpins.size > 500) {
    for (const k of dailyWheelSpins.keys()) {
      if (!k.startsWith(`${today}:`)) dailyWheelSpins.delete(k);
    }
  }
  const key = `${today}:${tcId}`;
  const used = dailyWheelSpins.get(key) || 0;
  const earned = Math.max(0, salesToday || 0);
  const remaining = Math.max(0, earned - used);
  return { key, spins_earned: earned, spins_used: used, spins_remaining: remaining };
}

// 120 fun, office-friendly perks across 5 weighted rarity tiers (Common -> Mythic).
// Zero DB storage — kept in memory and broadcast live to the 108" TV on every spin.
const WHEEL_PERKS = [
  // ── COMMON (35) ──
  { id: 'choc', label: '🍫 Gourmet Chocolate Bar', rarity: 'Common', icon: 'fa-cookie-bite', color: '#ec4899' },
  { id: 'chai', label: '🍵 Hot Masala Chai Treat', rarity: 'Common', icon: 'fa-mug-hot', color: '#d97706' },
  { id: 'samosa', label: '🥟 Hot Samosa & Chutney Break', rarity: 'Common', icon: 'fa-utensils', color: '#ea580c' },
  { id: 'cookies', label: '🍪 Fresh Cookie Pack at Desk', rarity: 'Common', icon: 'fa-cookie', color: '#b45309' },
  { id: 'chips', label: '🍟 Crispy Chips / Snack Bag', rarity: 'Common', icon: 'fa-bag-shopping', color: '#ca8a04' },
  { id: 'cold_drink', label: '🥤 Chilled Soft Drink / Soda', rarity: 'Common', icon: 'fa-bottle-droplet', color: '#0284c7' },
  { id: 'juice', label: '🧃 Fresh Fruit Juice Box', rarity: 'Common', icon: 'fa-glass-water', color: '#16a34a' },
  { id: 'ice_cream', label: '🍦 Ice Cream Cup / Cone', rarity: 'Common', icon: 'fa-ice-cream', color: '#f472b6' },
  { id: 'candy', label: '🍬 Mystery Candy Jar Pick', rarity: 'Common', icon: 'fa-candy-cane', color: '#e11d48' },
  { id: 'stretch_5', label: '🧘 5-Min Stretch & Walk Pass', rarity: 'Common', icon: 'fa-person-walking', color: '#0d9488' },
  { id: 'water_break', label: '💧 Hydration + Balcony Fresh Air', rarity: 'Common', icon: 'fa-wind', color: '#06b6d4' },
  { id: 'song_1', label: '🎵 Pick 1 Floor Hype Song', rarity: 'Common', icon: 'fa-music', color: '#6366f1' },
  { id: 'high_five', label: '🙌 Round of High-Fives from Team', rarity: 'Common', icon: 'fa-hands-clapping', color: '#8b5cf6' },
  { id: 'sticky_note', label: '📝 Golden Appreciation Sticky Note', rarity: 'Common', icon: 'fa-note-sticky', color: '#eab308' },
  { id: 'meme_share', label: '😂 Drop 1 Meme in Team Group', rarity: 'Common', icon: 'fa-face-laugh-squint', color: '#f59e0b' },
  { id: 'desk_clean', label: '✨ 5-Min Desk Reset Break', rarity: 'Common', icon: 'fa-broom', color: '#14b8a6' },
  { id: 'shoutout_chat', label: '📣 Team Group Shoutout Post', rarity: 'Common', icon: 'fa-bullhorn', color: '#2563eb' },
  { id: 'snack_pick', label: '🍿 Pantry First-Pick Rights', rarity: 'Common', icon: 'fa-star', color: '#d97706' },
  { id: 'coffee_refill', label: '☕ Priority Coffee Machine Pass', rarity: 'Common', icon: 'fa-mug-saucer', color: '#92400e' },
  { id: 'quote_day', label: '💬 Pick Tomorrow’s Floor Quote', rarity: 'Common', icon: 'fa-quote-left', color: '#4f46e5' },
  { id: 'emoji_nick', label: '😎 Choose Your Day Emoji Tag', rarity: 'Common', icon: 'fa-icons', color: '#9333ea' },
  { id: 'fist_bump', label: '👊 TL Fist Bump & Applause', rarity: 'Common', icon: 'fa-hand-fist', color: '#0891b2' },
  { id: 'popcorn', label: '🍿 Butter Popcorn Tub', rarity: 'Common', icon: 'fa-bowl-food', color: '#ca8a04' },
  { id: 'mint', label: '🌿 Mint / Gum Pack for Desk', rarity: 'Common', icon: 'fa-leaf', color: '#10b981' },
  { id: 'tea_time', label: '🫖 5-Min Bonus Tea Sip Break', rarity: 'Common', icon: 'fa-mug-hot', color: '#b45309' },
  { id: 'pen_upgrade', label: '🖊️ Fancy Pen Upgrade from TL', rarity: 'Common', icon: 'fa-pen-nib', color: '#334155' },
  { id: 'fun_fact', label: '🧠 Share Today’s Floor Fun Fact', rarity: 'Common', icon: 'fa-lightbulb', color: '#eab308' },
  { id: 'clap_10', label: '👏 10-Second Floor Clap Wave', rarity: 'Common', icon: 'fa-hands', color: '#7c3aed' },
  { id: 'window_peek', label: '🌤️ 3-Min Sunlight Refresh Break', rarity: 'Common', icon: 'fa-sun', color: '#f59e0b' },
  { id: 'photo_bomb', label: '📸 Team Victory Selfie Moment', rarity: 'Common', icon: 'fa-camera', color: '#ec4899' },
  { id: 'muffin', label: '🧁 Bakery Muffin / Cupcake', rarity: 'Common', icon: 'fa-cake-candles', color: '#db2777' },
  { id: 'donut', label: '🍩 Glazed Donut Treat', rarity: 'Common', icon: 'fa-circle-dot', color: '#f43f5e' },
  { id: 'peanuts', label: '🥜 Roasted Masala Peanuts Pack', rarity: 'Common', icon: 'fa-seedling', color: '#a16207' },
  { id: 'maggi_vibe', label: '🍜 Hot Noodles / Soup Cup', rarity: 'Common', icon: 'fa-bowl-rice', color: '#ea580c' },
  { id: 'lucky_token', label: '🍀 Lucky Charm Sticker for Desk', rarity: 'Common', icon: 'fa-clover', color: '#16a34a' },

  // ── RARE (30) ──
  { id: 'tl_coffee', label: '☕ Team Leader Buys You Coffee', rarity: 'Rare', icon: 'fa-mug-hot', color: '#d97706' },
  { id: 'music_choice', label: '🎧 Control Floor Playlist (30 min)', rarity: 'Rare', icon: 'fa-headphones', color: '#3b82f6' },
  { id: 'extra_10', label: '⏱️ +10 Min Extra Break Today', rarity: 'Rare', icon: 'fa-stopwatch', color: '#0284c7' },
  { id: 'cold_coffee', label: '🧋 Iced / Cold Coffee Delivered', rarity: 'Rare', icon: 'fa-whiskey-glass', color: '#0369a1' },
  { id: 'milkshake', label: '🥤 Thick Milkshake Treat', rarity: 'Rare', icon: 'fa-blender', color: '#ec4899' },
  { id: 'seat_swap', label: '💺 Favorite Seat Pick for Today', rarity: 'Rare', icon: 'fa-chair', color: '#6366f1' },
  { id: 'pair_buddy', label: '🤝 Pick Your Power-Hour Buddy', rarity: 'Rare', icon: 'fa-user-group', color: '#0ea5e9' },
  { id: 'snack_combo', label: '🍱 Double Snack Combo Pack', rarity: 'Rare', icon: 'fa-box-open', color: '#f97316' },
  { id: 'pizza_slice', label: '🍕 Cheesy Pizza Slice Treat', rarity: 'Rare', icon: 'fa-pizza-slice', color: '#ea580c' },
  { id: 'burger_bite', label: '🍔 Mini Burger / Roll Treat', rarity: 'Rare', icon: 'fa-burger', color: '#d97706' },
  { id: 'brownie', label: '🍫 Warm Chocolate Brownie', rarity: 'Rare', icon: 'fa-square', color: '#78350f' },
  { id: 'lounge_10', label: '🛋️ 10-Min Chill Zone Pass', rarity: 'Rare', icon: 'fa-couch', color: '#0d9488' },
  { id: 'tl_hype', label: '🎤 TL Gives Live Mic Shoutout', rarity: 'Rare', icon: 'fa-microphone', color: '#2563eb' },
  { id: 'nickname_day', label: '🏷️ Boss Nickname for the Day', rarity: 'Rare', icon: 'fa-tag', color: '#7c3aed' },
  { id: 'tv_wave', label: '👋 Live Wave Moment at Floor', rarity: 'Rare', icon: 'fa-tv', color: '#0284c7' },
  { id: 'game_pick', label: '🎯 Pick Next 5-Min Team Game', rarity: 'Rare', icon: 'fa-gamepad', color: '#8b5cf6' },
  { id: 'mocktail', label: '🍹 Chilled Mocktail / Lime Soda', rarity: 'Rare', icon: 'fa-martini-glass-citrus', color: '#06b6d4' },
  { id: 'waffle', label: '🧇 Crispy Waffle Dessert', rarity: 'Rare', icon: 'fa-table-cells', color: '#b45309' },
  { id: 'momos', label: '🥟 Steamed / Fried Momos Plate', rarity: 'Rare', icon: 'fa-utensils', color: '#dc2626' },
  { id: 'lassi', label: '🥛 Sweet Lassi / Mango Shake', rarity: 'Rare', icon: 'fa-glass-water', color: '#eab308' },
  { id: 'pastry', label: '🍰 Bakery Pastry Slice', rarity: 'Rare', icon: 'fa-cake-candles', color: '#db2777' },
  { id: 'desk_plant', label: '🪴 Cute Mini Desk Vibe Badge', rarity: 'Rare', icon: 'fa-seedling', color: '#15803d' },
  { id: 'trivia_host', label: '❓ Host Today’s Quick Trivia', rarity: 'Rare', icon: 'fa-circle-question', color: '#4f46e5' },
  { id: 'bell_dj', label: '🔔 Ring the Sale Bell Twice!', rarity: 'Rare', icon: 'fa-bell', color: '#f59e0b' },
  { id: 'victory_walk', label: '🚶 Victory Lap Around the Floor', rarity: 'Rare', icon: 'fa-person-running', color: '#10b981' },
  { id: 'chai_team', label: '🫖 Pick Tomorrow’s Snack Menu', rarity: 'Rare', icon: 'fa-list-check', color: '#ca8a04' },
  { id: 'insta_reel', label: '🎬 Cameo in Team Celebration Reel', rarity: 'Rare', icon: 'fa-clapperboard', color: '#e11d48' },
  { id: 'sunglass_hour', label: '🕶️ Cool Shades Hour at Desk', rarity: 'Rare', icon: 'fa-glasses', color: '#1e293b' },
  { id: 'energy_drink', label: '⚡ Energy Drink / Iced Latte', rarity: 'Rare', icon: 'fa-bolt', color: '#2563eb' },
  { id: 'fruit_bowl', label: '🍓 Fresh Cut Fruit Bowl', rarity: 'Rare', icon: 'fa-apple-whole', color: '#16a34a' },

  // ── EPIC (25) ──
  { id: 'early_break', label: '🚀 15-Min Early Friday Logout', rarity: 'Epic', icon: 'fa-rocket', color: '#10b981' },
  { id: 'lunch_treat', label: '🍛 Sponsored Team Lunch Bite', rarity: 'Epic', icon: 'fa-utensils', color: '#059669' },
  { id: 'coffee_week', label: '☕ Coffee Treat from TL (2 Days)', rarity: 'Epic', icon: 'fa-mug-hot', color: '#9333ea' },
  { id: 'late_login_15', label: '⏰ 15-Min Late Login Pass', rarity: 'Epic', icon: 'fa-clock', color: '#7c3aed' },
  { id: 'playlist_day', label: '🎶 DJ of the Floor (Full Hour)', rarity: 'Epic', icon: 'fa-radio', color: '#6d28d9' },
  { id: 'biryani_treat', label: '🍚 Biryani / Special Bowl Treat', rarity: 'Epic', icon: 'fa-bowl-food', color: '#c026d3' },
  { id: 'pizza_party_mini', label: '🍕 Mini Personal Pizza Treat', rarity: 'Epic', icon: 'fa-pizza-slice', color: '#ea580c' },
  { id: 'no_warmups', label: '😎 Skip Tomorrow’s Roll-Call Pitch', rarity: 'Epic', icon: 'fa-shield-halved', color: '#0ea5e9' },
  { id: 'mvp_badge', label: '🏅 MVP Ribbon on Desk Today', rarity: 'Epic', icon: 'fa-medal', color: '#8b5cf6' },
  { id: 'desert_box', label: '🧁 Premium Dessert Box', rarity: 'Epic', icon: 'fa-gift', color: '#ec4899' },
  { id: 'extra_20', label: '🌴 +20 Min Bonus Lunch Break', rarity: 'Epic', icon: 'fa-umbrella-beach', color: '#14b8a6' },
  { id: 'movie_pick', label: '🍿 Pick Friday Chill Movie Clip', rarity: 'Epic', icon: 'fa-film', color: '#6366f1' },
  { id: 'team_toast', label: '🥂 Sparkling Juice Floor Toast', rarity: 'Epic', icon: 'fa-champagne-glasses', color: '#f59e0b' },
  { id: 'coach_seat', label: '👑 Sit in TL Chair for 15 Min', rarity: 'Epic', icon: 'fa-crown', color: '#a855f7' },
  { id: 'photo_frame', label: '🖼️ Wall of Fame Mini Print', rarity: 'Epic', icon: 'fa-image', color: '#059669' },
  { id: 'snack_hamper', label: '🎁 Surprise Mini Snack Hamper', rarity: 'Epic', icon: 'fa-basket-shopping', color: '#db2777' },
  { id: 'power_hour_boss', label: '⚔️ Name Today’s Power Hour Battle', rarity: 'Epic', icon: 'fa-swords', color: '#dc2626' },
  { id: 'sound_pick', label: '🔊 Choose Next Victory Bell Sound', rarity: 'Epic', icon: 'fa-volume-high', color: '#2563eb' },
  { id: 'cert_print', label: '📜 Signed “Top Closer” Certificate', rarity: 'Epic', icon: 'fa-certificate', color: '#7c3aed' },
  { id: 'cafe_voucher', label: '🧋 Premium Café Drink Treat', rarity: 'Epic', icon: 'fa-mug-saucer', color: '#b45309' },
  { id: 'buddy_coffee', label: '☕ Coffee for You + 1 Friend', rarity: 'Epic', icon: 'fa-users', color: '#0891b2' },
  { id: 'spin_again', label: '🎰 Bonus Re-Spin Token!', rarity: 'Epic', icon: 'fa-rotate', color: '#10b981' },
  { id: 'standing_applause', label: '🎺 Trumpet Walk-Up Entrance', rarity: 'Epic', icon: 'fa-trophy', color: '#d97706' },
  { id: 'wrap_up_vip', label: '✨ VIP End-of-Day Shoutout', rarity: 'Epic', icon: 'fa-wand-magic-sparkles', color: '#9333ea' },
  { id: 'double_sticker', label: '🌟 Double Hall-of-Fame Star', rarity: 'Epic', icon: 'fa-star', color: '#eab308' },

  // ── LEGENDARY (20) ──
  { id: 'hall_of_fame', label: '⭐ Featured Star on 108" TV', rarity: 'Legendary', icon: 'fa-star', color: '#f59e0b' },
  { id: 'applause', label: '👏 Floor-Wide Standing Ovation', rarity: 'Legendary', icon: 'fa-hands-clapping', color: '#eab308' },
  { id: 'early_30', label: '🏁 30-Min Early Logout Pass', rarity: 'Legendary', icon: 'fa-flag-checkered', color: '#f59e0b' },
  { id: 'late_30', label: '😴 30-Min Late Login Pass', rarity: 'Legendary', icon: 'fa-bed', color: '#d97706' },
  { id: 'tl_lunch_full', label: '🍽️ Team Leader Buys Your Lunch', rarity: 'Legendary', icon: 'fa-utensils', color: '#ea580c' },
  { id: 'golden_avatar', label: '👑 Crowned “Sales Royalty” Today', rarity: 'Legendary', icon: 'fa-crown', color: '#f59e0b' },
  { id: 'golden_bell', label: '🔔 Honorary Bell Master (Full Day)', rarity: 'Legendary', icon: 'fa-bell', color: '#eab308' },
  { id: 'captain_day', label: '🛡️ Team Captain for Tomorrow', rarity: 'Legendary', icon: 'fa-shield', color: '#f59e0b' },
  { id: 'premium_gift', label: '🎁 Surprise Mystery Desk Gift', rarity: 'Legendary', icon: 'fa-gifts', color: '#d97706' },
  { id: 'pizza_for_duo', label: '🍕 Pizza Feast (You + 1 Friend)', rarity: 'Legendary', icon: 'fa-pizza-slice', color: '#ea580c' },
  { id: 'vip_parking', label: '🚗 VIP Prime Parking Spot Pass', rarity: 'Legendary', icon: 'fa-car', color: '#ca8a04' },
  { id: 'manager_praise', label: '🏆 Manager Personal Shoutout Email', rarity: 'Legendary', icon: 'fa-envelope-open-text', color: '#f59e0b' },
  { id: 'dress_pick', label: '👕 Pick Friday Casual Theme', rarity: 'Legendary', icon: 'fa-shirt', color: '#d97706' },
  { id: 'dj_full_day', label: '🎧 Floor Music Boss (All Day)', rarity: 'Legendary', icon: 'fa-headphones', color: '#b45309' },
  { id: 'celebration_cake', label: '🎂 Mini Celebration Cake Cut', rarity: 'Legendary', icon: 'fa-cake-candles', color: '#f43f5e' },
  { id: 'legend_poster', label: '🌟 Legend Banner Mention on TV', rarity: 'Legendary', icon: 'fa-award', color: '#eab308' },
  { id: 'coffee_buddy_vip', label: '☕ Coffee Date with Floor Lead', rarity: 'Legendary', icon: 'fa-mug-hot', color: '#c2410c' },
  { id: 'extra_break_45', label: '🏖️ +30 Min Bonus Chill Break', rarity: 'Legendary', icon: 'fa-sun', color: '#f59e0b' },
  { id: 'trophy_desk', label: '🏆 Keep the Floor Trophy (24h)', rarity: 'Legendary', icon: 'fa-trophy', color: '#eab308' },
  { id: 'encore_spin', label: '💫 Legendary Lucky Star Badge', rarity: 'Legendary', icon: 'fa-sparkles', color: '#f59e0b' },

  // ── MYTHIC (10) ──
  { id: 'mythic_jackpot', label: '💎 JACKPOT: Floor Legend Crown', rarity: 'Mythic', icon: 'fa-gem', color: '#e11d48' },
  { id: 'mythic_halfday', label: '🔥 MYTHIC: 1-Hour Early Weekend!', rarity: 'Mythic', icon: 'fa-fire', color: '#dc2626' },
  { id: 'mythic_feast', label: '🍗 MYTHIC: Team Victory Feast Pick', rarity: 'Mythic', icon: 'fa-crown', color: '#be123c' },
  { id: 'mythic_exec', label: '🤝 MYTHIC: Executive Lunch Table', rarity: 'Mythic', icon: 'fa-star', color: '#e11d48' },
  { id: 'mythic_vip_day', label: '👑 MYTHIC: Full-Day VIP Royal Pass', rarity: 'Mythic', icon: 'fa-crown', color: '#9f1239' },
  { id: 'mythic_party', label: '🎉 MYTHIC: Unlock Floor Mini-Party', rarity: 'Mythic', icon: 'fa-champagne-glasses', color: '#e11d48' },
  { id: 'mythic_anthem', label: '🎺 MYTHIC: Personal Floor Anthem', rarity: 'Mythic', icon: 'fa-music', color: '#be185d' },
  { id: 'mythic_golden', label: '🏆 MYTHIC: Golden Hall-of-Fame Title', rarity: 'Mythic', icon: 'fa-trophy', color: '#dc2626' },
  { id: 'mythic_box', label: '🎁 MYTHIC: Grand Mystery Swag Box', rarity: 'Mythic', icon: 'fa-box-open', color: '#be123c' },
  { id: 'mythic_wish', label: '✨ MYTHIC: Make a Fun Team Wish!', rarity: 'Mythic', icon: 'fa-wand-magic-sparkles', color: '#e11d48' },
];

const RARITY_WEIGHTS = {
  Common: 40,
  Rare: 30,
  Epic: 18,
  Legendary: 9,
  Mythic: 3,
};

function pickWeightedWheelPerk() {
  const totalWeight = Object.values(RARITY_WEIGHTS).reduce((a, b) => a + b, 0);
  let r = Math.random() * totalWeight;
  let chosenRarity = 'Common';
  for (const [rarity, weight] of Object.entries(RARITY_WEIGHTS)) {
    r -= weight;
    if (r <= 0) {
      chosenRarity = rarity;
      break;
    }
  }
  const pool = WHEEL_PERKS.filter((p) => p.rarity === chosenRarity);
  const finalPool = pool.length ? pool : WHEEL_PERKS;
  return finalPool[Math.floor(Math.random() * finalPool.length)];
}

router.get(['/counselor/wheel-info', '/events/counselor/wheel-info'], requireAuth(['telecaller', 'tl', 'admin']), (req, res) => {
  const counts = WHEEL_PERKS.reduce((acc, p) => {
    acc[p.rarity] = (acc[p.rarity] || 0) + 1;
    return acc;
  }, {});
  res.json({
    total_perks: WHEEL_PERKS.length,
    counts,
    weights: RARITY_WEIGHTS,
    preview: WHEEL_PERKS.slice().sort(() => Math.random() - 0.5).slice(0, 12).map((p) => p.label),
  });
});

router.post(['/counselor/spin-wheel', '/events/counselor/spin-wheel'], requireAuth(['telecaller', 'tl', 'admin']), (req, res) => {
  const tcId = req.user.id;
  const today = businessDate();
  const salesToday = db.prepare(`
    SELECT COUNT(*) AS n FROM events e
    JOIN statuses s ON s.id = e.status_id
    WHERE e.telecaller_id = ? AND e.business_date = ? AND e.voided = 0 AND s.is_sale = 1
  `).get(tcId, today)?.n || 0;

  const spinStatus = getWheelSpinStatus(tcId, today, salesToday);
  if (spinStatus.spins_earned < 1) {
    return res.status(400).json({ error: 'Close at least 1 sale today to unlock the Wheel of Fortune!' });
  }
  if (spinStatus.spins_remaining < 1) {
    return res.status(400).json({ error: 'No spins left today! Close another sale to earn your next spin.' });
  }

  dailyWheelSpins.set(spinStatus.key, spinStatus.spins_used + 1);
  const updatedSpinsLeft = Math.max(0, spinStatus.spins_remaining - 1);

  const selectedPerk = pickWeightedWheelPerk();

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
    total_perks: WHEEL_PERKS.length,
    spins_remaining: updatedSpinsLeft,
    spins_used: spinStatus.spins_used + 1,
    spins_earned: spinStatus.spins_earned,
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
      const progRow = event?.program?.id
        ? db.prepare('SELECT COALESCE(paused, 0) AS paused FROM programs WHERE id = ?').get(event.program.id)
        : null;
      if (!progRow?.paused) {
        io.emit('event:new', event);
      }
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
