import { db } from '../db.js';
import { cloudSync } from './cloudSync.js';

export const SLAB_PRESETS = {
  diploma_ai_pgd: {
    label: 'Diploma – PGD (AI / PGD)',
    calc_type: 'per_admission',
    slabs: [
      { min_count: 1, max_count: 15, rate_per_sale: 0, label: 'Up to 15 (NIL)' },
      { min_count: 16, max_count: 18, rate_per_sale: 750, label: '16th–18th' },
      { min_count: 19, max_count: 21, rate_per_sale: 1000, label: '19th–21st' },
      { min_count: 22, max_count: 24, rate_per_sale: 1500, label: '22nd–24th' },
      { min_count: 25, max_count: null, rate_per_sale: 2000, label: '25th & above' },
    ],
  },
  diploma_bank_pgd: {
    label: 'Diploma – Bank Interview (PGD)',
    calc_type: 'per_admission',
    slabs: [
      { min_count: 1, max_count: 10, rate_per_sale: 0, label: 'Up to 10 (NIL)' },
      { min_count: 11, max_count: 13, rate_per_sale: 1500, label: '11th–13th' },
      { min_count: 14, max_count: 16, rate_per_sale: 2000, label: '14th–16th' },
      { min_count: 17, max_count: 19, rate_per_sale: 2500, label: '17th–19th' },
      { min_count: 20, max_count: null, rate_per_sale: 3000, label: '20th & above' },
    ],
  },
  non_diploma_99k: {
    label: 'Non-Diploma (Fee > ₹99,000)',
    calc_type: 'per_admission',
    slabs: [
      { min_count: 1, max_count: 8, rate_per_sale: 0, label: 'Up to 8 (NIL)' },
      { min_count: 9, max_count: 11, rate_per_sale: 750, label: '9th–11th' },
      { min_count: 12, max_count: 14, rate_per_sale: 1000, label: '12th–14th' },
      { min_count: 15, max_count: 17, rate_per_sale: 1500, label: '15th–17th' },
      { min_count: 18, max_count: null, rate_per_sale: 2000, label: '18th & above' },
    ],
  },
  dcb_under_99k: {
    label: 'DCB (Non-Diploma < ₹99,000)',
    calc_type: 'per_admission',
    slabs: [
      { min_count: 1, max_count: 10, rate_per_sale: 0, label: 'Up to 10 (NIL)' },
      { min_count: 11, max_count: 13, rate_per_sale: 500, label: '11th–13th' },
      { min_count: 14, max_count: 16, rate_per_sale: 750, label: '14th–16th' },
      { min_count: 17, max_count: 19, rate_per_sale: 1200, label: '17th–19th' },
      { min_count: 20, max_count: null, rate_per_sale: 1800, label: '20th & above' },
    ],
  },
  insurance_nbfc: {
    label: 'Insurance & NBFC (With Interview)',
    calc_type: 'per_admission',
    slabs: [
      { min_count: 1, max_count: 6, rate_per_sale: 0, label: 'Up to 6 (NIL)' },
      { min_count: 7, max_count: 9, rate_per_sale: 900, label: '7th–9th' },
      { min_count: 10, max_count: 12, rate_per_sale: 1200, label: '10th–12th' },
      { min_count: 13, max_count: 15, rate_per_sale: 1800, label: '13th–15th' },
      { min_count: 16, max_count: null, rate_per_sale: 2500, label: '16th & above' },
    ],
  },
  merit_list_pct: {
    label: 'Merit List Calling (Conversion %)',
    calc_type: 'conversion_pct',
    slabs: [
      { min_count: 0, max_count: 65, rate_per_sale: 0, label: 'Up to 65% (NIL)' },
      { min_count: 66, max_count: 70, rate_per_sale: 1000, label: '66%–70%' },
      { min_count: 71, max_count: 75, rate_per_sale: 2000, label: '71%–75%' },
      { min_count: 76, max_count: null, rate_per_sale: 3000, label: '76% & above' },
    ],
  },
};

export function resolvePresetKeyForProgram(programName) {
  const n = String(programName || '').toLowerCase().trim();
  if (!n) return 'non_diploma_99k';
  if (n.includes('icici') || n.includes('rbl')) return 'merit_list_pct';
  if (n.includes('dcb')) return 'dcb_under_99k';
  if (n.includes('axis retail') || n.includes('kotak next') || n.includes('kotak bank (pgd)') || n.includes('kotak pgd')) {
    return 'diploma_bank_pgd';
  }
  if (n.includes('idfc emerging') || n === 'abybp' || n.includes('axis bank (pgd)') || n.includes('axis pgd')) {
    return 'diploma_ai_pgd';
  }
  if (
    n.includes('mahindra') ||
    n.includes('grihum') ||
    n.includes('hdfc life') ||
    n.includes('tata aig') ||
    n.includes('care') ||
    n === 'abc' ||
    n.startsWith('abc ') ||
    n.includes('abcl')
  ) {
    return 'insurance_nbfc';
  }
  return 'non_diploma_99k';
}

let slabsSeededOnce = false;
export function seedDefaultIncentiveSlabs(force = false) {
  if (slabsSeededOnce && !force) return;
  const programs = db.prepare('SELECT id, name FROM programs').all();
  const countStmt = db.prepare('SELECT COUNT(*) AS c FROM program_incentive_slabs WHERE program_id = ?');
  const insStmt = db.prepare(`
    INSERT INTO program_incentive_slabs (program_id, slab_order, min_count, max_count, rate_per_sale, calc_type, label)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const p of programs) {
    const existing = countStmt.get(p.id)?.c || 0;
    if (existing > 0) continue;

    const presetKey = resolvePresetKeyForProgram(p.name);
    const preset = SLAB_PRESETS[presetKey];
    preset.slabs.forEach((s, idx) => {
      const r = insStmt.run(p.id, idx + 1, s.min_count, s.max_count, s.rate_per_sale, preset.calc_type, s.label);
      const inserted = db.prepare('SELECT * FROM program_incentive_slabs WHERE id = ?').get(r.lastInsertRowid);
      if (inserted) cloudSync.queueMutation('program_incentive_slabs', 'UPSERT', inserted);
    });
  }
  slabsSeededOnce = true;
}

let userProgramsSyncedOnce = false;
export function ensureDefaultUserPrograms(force = false) {
  if (userProgramsSyncedOnce && !force) return;
  const users = db.prepare("SELECT id, program_id FROM users WHERE role = 'telecaller' AND active = 1 AND program_id IS NOT NULL").all();
  const programs = db.prepare('SELECT id, name FROM programs WHERE active = 1').all();
  const progById = new Map(programs.map((p) => [p.id, p]));
  const progByName = new Map(programs.map((p) => [p.name.toLowerCase().trim(), p]));

  const hasAnyStmt = db.prepare('SELECT COUNT(*) AS c FROM user_programs WHERE user_id = ?');
  const insStmt = db.prepare('INSERT OR IGNORE INTO user_programs (user_id, program_id) VALUES (?, ?)');
  const delComboStmt = db.prepare('DELETE FROM user_programs WHERE user_id = ? AND program_id = ?');

  const comboAbybpBandhan = progByName.get('abybp / bandhan');
  const comboKotakOpsSky = progByName.get('kotak ops / sky');
  const abybp = progByName.get('abybp');
  const bandhan = progByName.get('bandhan');
  const ops = progByName.get('kotak ops');
  const sky = progByName.get('kotak sky');

  // Always split any existing combo user_programs rows into separate individual programs
  if (comboAbybpBandhan && abybp && bandhan) {
    const comboUsers = db.prepare('SELECT user_id FROM user_programs WHERE program_id = ?').all(comboAbybpBandhan.id);
    for (const cu of comboUsers) {
      delComboStmt.run(cu.user_id, comboAbybpBandhan.id);
      insStmt.run(cu.user_id, abybp.id);
      insStmt.run(cu.user_id, bandhan.id);
    }
  }
  if (comboKotakOpsSky && ops && sky) {
    const comboUsers = db.prepare('SELECT user_id FROM user_programs WHERE program_id = ?').all(comboKotakOpsSky.id);
    for (const cu of comboUsers) {
      delComboStmt.run(cu.user_id, comboKotakOpsSky.id);
      insStmt.run(cu.user_id, ops.id);
      insStmt.run(cu.user_id, sky.id);
    }
  }

  for (const u of users) {
    if ((hasAnyStmt.get(u.id)?.c || 0) > 0) continue;
    const p = progById.get(u.program_id);
    if (!p) continue;
    const pname = p.name.toLowerCase().trim();

    if (pname === 'abybp / bandhan') {
      if (abybp) insStmt.run(u.id, abybp.id);
      if (bandhan) insStmt.run(u.id, bandhan.id);
      if (!abybp && !bandhan) insStmt.run(u.id, p.id);
    } else if (pname === 'kotak ops / sky') {
      if (ops) insStmt.run(u.id, ops.id);
      if (sky) insStmt.run(u.id, sky.id);
      if (!ops && !sky) insStmt.run(u.id, p.id);
    } else {
      insStmt.run(u.id, p.id);
    }
  }
  userProgramsSyncedOnce = true;
}

export function getCounselorPrograms(userId) {
  const rows = db.prepare(`
    SELECT p.id, p.name, p.daily_target, p.tl_id
    FROM user_programs up
    JOIN programs p ON p.id = up.program_id
    WHERE up.user_id = ? AND p.active = 1
    ORDER BY p.name ASC
  `).all(userId);

  if (rows.length > 0) return rows;

  return db.prepare(`
    SELECT p.id, p.name, p.daily_target, p.tl_id
    FROM users u
    JOIN programs p ON p.id = u.program_id
    WHERE u.id = ? AND p.active = 1
  `).all(userId);
}

/**
 * Progressive / marginal slab calculation:
 * Each admission is paid ONLY at the rate of the slab it falls into.
 */
export function calculateProgressiveIncentive(salesCount, slabs = []) {
  const count = Math.max(0, Number(salesCount) || 0);
  const sorted = [...slabs].sort((a, b) => a.min_count - b.min_count);
  if (sorted.length === 0) {
    return {
      sales_count: count,
      calc_type: 'per_admission',
      estimated_max_amount: 0,
      current_rate: 0,
      next_slab: null,
      breakdown: [],
    };
  }

  const calcType = sorted[0].calc_type || 'per_admission';

  if (calcType === 'conversion_pct') {
    let matched = null;
    for (const s of sorted) {
      if (count >= s.min_count && (s.max_count === null || s.max_count === undefined || count <= s.max_count)) {
        matched = s;
      }
    }
    const nextSlab = sorted.find((s) => s.min_count > count && s.rate_per_sale > (matched?.rate_per_sale || 0)) || null;
    return {
      sales_count: count,
      calc_type: 'conversion_pct',
      estimated_max_amount: matched ? matched.rate_per_sale : 0,
      current_rate: matched ? matched.rate_per_sale : 0,
      next_slab: nextSlab
        ? {
            min_count: nextSlab.min_count,
            rate_per_sale: nextSlab.rate_per_sale,
            sales_needed: nextSlab.min_count - count,
            label: nextSlab.label,
          }
        : null,
      breakdown: sorted.map((s) => ({
        label: s.label || `${s.min_count}%${s.max_count ? `–${s.max_count}%` : '+'}`,
        min_count: s.min_count,
        max_count: s.max_count,
        rate_per_sale: s.rate_per_sale,
        count_in_slab: matched?.id === s.id ? 1 : 0,
        amount: matched?.id === s.id ? s.rate_per_sale : 0,
        unlocked: count >= s.min_count,
      })),
    };
  }

  let totalAmount = 0;
  let currentRate = 0;
  const breakdown = [];

  for (const s of sorted) {
    const min = Number(s.min_count);
    const max = s.max_count === null || s.max_count === undefined ? null : Number(s.max_count);
    let inSlab = 0;
    if (count >= min) {
      const upper = max !== null ? Math.min(count, max) : count;
      inSlab = Math.max(0, upper - min + 1);
      if (inSlab > 0) currentRate = Number(s.rate_per_sale) || 0;
    }
    const amount = inSlab * (Number(s.rate_per_sale) || 0);
    totalAmount += amount;
    breakdown.push({
      label: s.label || (max !== null ? `${min}–${max}` : `${min}+`),
      min_count: min,
      max_count: max,
      rate_per_sale: Number(s.rate_per_sale) || 0,
      count_in_slab: inSlab,
      amount,
      unlocked: count >= min,
    });
  }

  // Find next higher-paying slab not yet reached
  const nextSlabRow = sorted.find((s) => s.min_count > count && Number(s.rate_per_sale) > 0) || null;

  return {
    sales_count: count,
    calc_type: 'per_admission',
    estimated_max_amount: totalAmount,
    current_rate: currentRate,
    next_slab: nextSlabRow
      ? {
          min_count: nextSlabRow.min_count,
          rate_per_sale: nextSlabRow.rate_per_sale,
          sales_needed: nextSlabRow.min_count - count,
          label: nextSlabRow.label,
        }
      : null,
    breakdown,
  };
}

/**
 * Chronological progressive calculation with 60% Counselor / 40% Channel Partner split.
 * Direct sales earn 100% of their slab rate; Channel Partner sales earn 60% (40% goes to partner).
 */
export function calculateProgressiveIncentiveWithSources(salesEvents = [], slabs = []) {
  const base = calculateProgressiveIncentive(salesEvents.length, slabs);
  if (base.calc_type === 'conversion_pct') {
    return {
      ...base,
      direct_sales: salesEvents.filter((e) => e.lead_source !== 'channel_partner').length,
      channel_partner_sales: salesEvents.filter((e) => e.lead_source === 'channel_partner').length,
      estimated_net_amount: base.estimated_max_amount,
      partner_share_amount: 0,
    };
  }

  const sortedSlabs = [...slabs].sort((a, b) => a.min_count - b.min_count);
  let directSales = 0;
  let partnerSales = 0;
  let netAmount = 0;
  let partnerShare = 0;

  salesEvents.forEach((ev, idx) => {
    const pos = idx + 1;
    const slab = sortedSlabs.find(
      (s) => pos >= Number(s.min_count) && (s.max_count === null || s.max_count === undefined || pos <= Number(s.max_count))
    );
    const rate = Number(slab?.rate_per_sale) || 0;
    if (ev.lead_source === 'channel_partner') {
      partnerSales += 1;
      const counselorPortion = Math.round(rate * 0.6);
      netAmount += counselorPortion;
      partnerShare += rate - counselorPortion;
    } else {
      directSales += 1;
      netAmount += rate;
    }
  });

  return {
    ...base,
    direct_sales: directSales,
    channel_partner_sales: partnerSales,
    estimated_net_amount: netAmount,
    partner_share_amount: partnerShare,
  };
}

export function getProgramSlabs(programId) {
  return db.prepare(`
    SELECT id, program_id, slab_order, min_count, max_count, rate_per_sale, calc_type, label
    FROM program_incentive_slabs
    WHERE program_id = ?
    ORDER BY slab_order ASC, min_count ASC
  `).all(programId);
}

export function getCounselorIncentiveSummary(userId) {
  const assignedPrograms = getCounselorPrograms(userId);
  const programSummaries = [];
  let totalEstimatedMax = 0;
  let totalEstimatedNet = 0;
  let totalPartnerShare = 0;
  let totalVerifiedFinal = 0;
  let hasAnyVerified = false;

  for (const prog of assignedPrograms) {
    const activeBatch = db.prepare(`
      SELECT id, name, target, start_date, created_at
      FROM batches
      WHERE program_id = ? AND active = 1
      ORDER BY id DESC LIMIT 1
    `).get(prog.id);

    const slabs = getProgramSlabs(prog.id);
    if (!activeBatch) {
      programSummaries.push({
        program_id: prog.id,
        program_name: prog.name,
        batch_id: null,
        batch_name: null,
        sales_count: 0,
        ...calculateProgressiveIncentiveWithSources([], slabs),
        payout_record: null,
      });
      continue;
    }

    const cutoff = activeBatch.created_at || activeBatch.start_date || '2000-01-01';
    const salesEvents = db.prepare(`
      SELECT e.id, COALESCE(e.lead_source, 'direct') AS lead_source
      FROM events e
      JOIN statuses s ON s.id = e.status_id
      WHERE e.telecaller_id = ?
        AND e.program_id = ?
        AND e.voided = 0
        AND s.is_sale = 1
        AND (e.batch_id = ? OR (e.batch_id IS NULL AND e.created_at >= ?))
      ORDER BY e.id ASC
    `).all(userId, prog.id, activeBatch.id, cutoff);

    const calc = calculateProgressiveIncentiveWithSources(salesEvents, slabs);
    totalEstimatedMax += calc.estimated_max_amount;
    totalEstimatedNet += calc.estimated_net_amount;
    totalPartnerShare += calc.partner_share_amount;

    const payout = db.prepare(`
      SELECT id, batch_id, verified_sales, channel_partner_sales, channel_deduction,
             estimated_max_amount, final_actual_amount, status, remarks, updated_at
      FROM incentive_payouts
      WHERE batch_id = ? AND telecaller_id = ? AND program_id = ?
    `).get(activeBatch.id, userId, prog.id) || null;

    if (payout && payout.final_actual_amount !== null && payout.final_actual_amount !== undefined) {
      totalVerifiedFinal += Number(payout.final_actual_amount) || 0;
      hasAnyVerified = true;
    }

    programSummaries.push({
      program_id: prog.id,
      program_name: prog.name,
      batch_id: activeBatch.id,
      batch_name: activeBatch.name,
      batch_target: activeBatch.target,
      ...calc,
      payout_record: payout,
    });
  }

  // Also fetch historical verified/paid batch payouts
  const historicalPayouts = db.prepare(`
    SELECT ip.*, b.name AS batch_name, p.name AS program_name
    FROM incentive_payouts ip
    JOIN batches b ON b.id = ip.batch_id
    JOIN programs p ON p.id = ip.program_id
    WHERE ip.telecaller_id = ?
    ORDER BY ip.updated_at DESC, ip.id DESC
    LIMIT 20
  `).all(userId);

  return {
    total_estimated_max: totalEstimatedMax,
    total_estimated_net: totalEstimatedNet,
    total_partner_share: totalPartnerShare,
    total_verified_final: hasAnyVerified ? totalVerifiedFinal : null,
    programs: programSummaries,
    historical_payouts: historicalPayouts,
  };
}
