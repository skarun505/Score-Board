import * as XLSX from 'xlsx';

/**
 * Exact DSA slabs from "Current Slabs" sheet in Sep'26 Final Copy 1.xlsx.
 */
export const EXCEL_DSA_SLABS = {
  abyb_hdfc: {
    label: 'ABYB & HDFC Bank',
    slabs: [
      { min: 1, max: 10, rate: 0, label: '0 to 10' },
      { min: 11, max: 13, rate: 1000, label: '11th to 13th' },
      { min: 14, max: 16, rate: 1500, label: '14th to 16th' },
      { min: 17, max: 19, rate: 2000, label: '17th to 19th' },
      { min: 20, max: null, rate: 2500, label: '20th and above' },
    ],
  },
  non_diploma_99k: {
    label: 'Non-Diploma (> ₹99k)',
    slabs: [
      { min: 1, max: 8, rate: 0, label: '0 to 8' },
      { min: 9, max: 11, rate: 750, label: '9th to 11th' },
      { min: 12, max: 14, rate: 1000, label: '12th to 14th' },
      { min: 15, max: 17, rate: 1500, label: '15th to 17th' },
      { min: 18, max: null, rate: 2000, label: '18th and above' },
    ],
  },
  insurance_nbfc: {
    label: 'Insurance & NBFC',
    slabs: [
      { min: 1, max: 6, rate: 0, label: '0 to 6' },
      { min: 7, max: 9, rate: 900, label: '7th to 9th' },
      { min: 10, max: 12, rate: 1200, label: '10th to 12th' },
      { min: 13, max: 15, rate: 1800, label: '13th to 15th' },
      { min: 16, max: null, rate: 2500, label: '16th and above' },
    ],
  },
  diploma_bank: {
    label: 'Bank Diploma (Bank Interview)',
    slabs: [
      { min: 1, max: 10, rate: 0, label: '0 to 10' },
      { min: 11, max: 13, rate: 1500, label: '11th to 13th' },
      { min: 14, max: 16, rate: 2000, label: '14th to 16th' },
      { min: 17, max: 19, rate: 2500, label: '17th to 19th' },
      { min: 20, max: null, rate: 3000, label: '20th and above' },
    ],
  },
  diploma_ai: {
    label: 'Bank Diploma (AI Interview)',
    slabs: [
      { min: 1, max: 15, rate: 0, label: '1 to 15' },
      { min: 16, max: 18, rate: 750, label: '16th to 18th' },
      { min: 19, max: 21, rate: 1000, label: '19th to 21st' },
      { min: 22, max: 24, rate: 1500, label: '22nd to 24th' },
      { min: 25, max: null, rate: 2000, label: '25th and above' },
    ],
  },
  dcb: {
    label: 'DCB (< ₹99k)',
    slabs: [
      { min: 1, max: 10, rate: 0, label: '0 to 10' },
      { min: 11, max: 13, rate: 500, label: '11th to 13th' },
      { min: 14, max: 16, rate: 750, label: '14th to 16th' },
      { min: 17, max: 19, rate: 1200, label: '17th to 19th' },
      { min: 20, max: null, rate: 1800, label: '20th and above' },
    ],
  },
};

/**
 * Exact TL slabs from "Current Slabs" sheet (right side).
 */
export const EXCEL_TL_SLABS = {
  diploma_ai: [
    { minPct: 0, maxPct: 95, amount: 0 },
    { minPct: 95.01, maxPct: 105, amount: 5000 },
    { minPct: 105.01, maxPct: 115, amount: 10000 },
    { minPct: 115.01, maxPct: 125, amount: 17000 },
    { minPct: 125.01, maxPct: null, amount: 25000 },
  ],
  non_diploma_99k: [
    { minPct: 0, maxPct: 95, amount: 0 },
    { minPct: 95.01, maxPct: 105, amount: 5000 },
    { minPct: 105.01, maxPct: 115, amount: 9000 },
    { minPct: 115.01, maxPct: 125, amount: 15000 },
    { minPct: 125.01, maxPct: null, amount: 20000 },
  ],
  insurance_nbfc: [
    { minPct: 0, maxPct: 89.99, amount: 0 },
    { minPct: 90, maxPct: 100, amount: 4000 },
    { minPct: 100.01, maxPct: 110, amount: 7000 },
    { minPct: 110.01, maxPct: 120, amount: 12000 },
    { minPct: 120.01, maxPct: null, amount: 20000 },
  ],
  diploma_bank: [
    { minPct: 0, maxPct: 95, amount: 0 },
    { minPct: 95.01, maxPct: 105, amount: 6000 },
    { minPct: 105.01, maxPct: 115, amount: 11000 },
    { minPct: 115.01, maxPct: 125, amount: 18000 },
    { minPct: 125.01, maxPct: null, amount: 27000 },
  ],
};

/**
 * Exact ASM program weights decoded from ASM Data row 18.
 */
export const DEFAULT_ASM_WEIGHTS = {
  abyb: 0.6,
  abybp: 0.6,
  'kotak nextgen': 1.0,
  'kotak next gen': 1.0,
  'kotak ops': 1.0,
  tmb: 1.0,
  abc: 1.4,
  'hdfc life': 1.4,
  mahindra: 1.4,
  grihum: 1.4,
  'tata aig': 1.4,
};

function cleanStr(v) {
  return String(v ?? '').trim().replace(/\s+/g, ' ');
}

function normKey(v) {
  return cleanStr(v).toLowerCase();
}

export function resolveExcelDsaCategory(programName) {
  const n = normKey(programName);
  if (n.includes('icici') || n.includes('rbl')) return 'merit_list';
  if (n.includes('dcb')) return 'dcb';
  if (n.includes('abyb') || n.includes('hdfc bank')) return 'abyb_hdfc';
  if (n.includes('kotak ops') || n.includes('kotak sky') || n.includes('idfc elevate') || n.includes('bandhan')) {
    return 'non_diploma_99k';
  }
  if (n.includes('mahindra') || n.includes('grihum') || n.includes('hdfc life') || n.includes('tata') || n === 'abc' || n.startsWith('abc ') || n.includes('abcl')) {
    return 'insurance_nbfc';
  }
  if (n.includes('axis retail') || n.includes('idfc emerging') || n.includes('tmb')) {
    return 'diploma_bank';
  }
  if (n.includes('kotak next')) return 'diploma_ai';
  return 'non_diploma_99k';
}

export function resolveExcelTlCategory(programName) {
  const n = normKey(programName);
  if (n.includes('abyb') || n.includes('kotak next')) return 'diploma_ai';
  if (n.includes('kotak ops') || n.includes('kotak sky') || n.includes('idfc elevate') || n.includes('bandhan')) {
    return 'non_diploma_99k';
  }
  if (n.includes('mahindra') || n.includes('grihum') || n.includes('hdfc life') || n.includes('tata') || n === 'abc' || n.startsWith('abc ') || n.includes('abcl')) {
    return 'insurance_nbfc';
  }
  if (n.includes('axis retail') || n.includes('idfc emerging') || n.includes('tmb')) {
    return 'diploma_bank';
  }
  return 'non_diploma_99k';
}

export function resolveAsmWeight(programName, customWeights = {}) {
  const n = normKey(programName);
  if (customWeights[n] !== undefined) return Number(customWeights[n]) || 1;
  if (DEFAULT_ASM_WEIGHTS[n] !== undefined) return DEFAULT_ASM_WEIGHTS[n];
  for (const [k, w] of Object.entries(DEFAULT_ASM_WEIGHTS)) {
    if (n.includes(k)) return w;
  }
  return 1.0;
}

export function calculateGrossSlabAmount(eligibleCount, slabs = []) {
  const count = Math.max(0, Number(eligibleCount) || 0);
  let gross = 0;
  const breakdown = [];
  for (const s of slabs) {
    let inSlab = 0;
    if (count >= s.min) {
      const upper = s.max !== null ? Math.min(count, s.max) : count;
      inSlab = Math.max(0, upper - s.min + 1);
    }
    const amt = inSlab * s.rate;
    gross += amt;
    breakdown.push({ label: s.label, count: inSlab, rate: s.rate, amount: amt });
  }
  return { gross, breakdown };
}

export function calculateTlSlabAmount(pctAchieved, programName) {
  const cat = resolveExcelTlCategory(programName);
  const slabs = EXCEL_TL_SLABS[cat] || EXCEL_TL_SLABS.non_diploma_99k;
  const pct = Number(pctAchieved) || 0;
  for (const s of slabs) {
    if (pct >= s.minPct && (s.maxPct === null || pct <= s.maxPct)) {
      return s.amount;
    }
  }
  return 0;
}

function findHeaderCol(headers, candidates) {
  const normHeaders = headers.map((h) => normKey(h));
  for (const c of candidates) {
    const idx = normHeaders.findIndex((h) => h === c || h.includes(c));
    if (idx !== -1) return idx;
  }
  return -1;
}

/**
 * Parse raw rows + optional TL Targets directly from an uploaded .xlsx or .csv Buffer.
 */
export function parseMonthlyWorkbook(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const sheetNames = wb.SheetNames || [];
  if (!sheetNames.length) throw new Error('Workbook contains no sheets.');

  // Pick the sheet that looks most like Raw Data
  let rawSheetName = sheetNames.find((s) => /raw/i.test(s)) || null;
  if (!rawSheetName) {
    for (const s of sheetNames) {
      const preview = XLSX.utils.sheet_to_json(wb.Sheets[s], { header: 1, range: 0 });
      const head = (preview[0] || []).map((x) => normKey(x)).join('|');
      if (head.includes('incentive status') || head.includes('application number') || (head.includes('dsa') && head.includes('program'))) {
        rawSheetName = s;
        break;
      }
    }
  }
  if (!rawSheetName) rawSheetName = sheetNames[0];

  const rawRows = XLSX.utils.sheet_to_json(wb.Sheets[rawSheetName], { header: 1, defval: '' });
  if (rawRows.length < 2) throw new Error(`Sheet "${rawSheetName}" has no data rows.`);

  const headers = rawRows[0].map((h) => cleanStr(h));
  const colIdx = {
    month: findHeaderCol(headers, ['month']),
    appNo: findHeaderCol(headers, ['application number', 'app no']),
    learner: findHeaderCol(headers, ['name', 'learner name']),
    dsa: findHeaderCol(headers, ['dsa', 'counselor', 'telecaller']),
    asm: findHeaderCol(headers, ['asm']),
    source: findHeaderCol(headers, ['source']),
    program: findHeaderCol(headers, ['program']),
    batch: findHeaderCol(headers, ['batch no', 'batch']),
    learnerStatus: findHeaderCol(headers, ['learner status']),
    t1Fee: findHeaderCol(headers, ['term 1 fee']),
    t1Received: findHeaderCol(headers, ['t1 fee received', 'fee received']),
    incentiveStatus: findHeaderCol(headers, ['incentive status']),
  };

  if (colIdx.program === -1 || colIdx.dsa === -1) {
    throw new Error('Could not find required "Program" and "DSA" columns in the uploaded sheet.');
  }

  let trimmedSpacesFixed = 0;
  let autoEligibilityCount = 0;
  const parsed = [];
  for (let i = 1; i < rawRows.length; i++) {
    const r = rawRows[i];
    if (!r || !r.some((x) => String(x ?? '').trim() !== '')) continue;

    const rawProg = String(r[colIdx.program] ?? '');
    const prog = cleanStr(rawProg);
    if (rawProg !== prog && rawProg.trim() !== '') trimmedSpacesFixed++;

    const rawDsa = String(r[colIdx.dsa] ?? '');
    const dsa = cleanStr(rawDsa);
    if (!prog && !dsa) continue;

    const sourceRaw = cleanStr(colIdx.source !== -1 ? r[colIdx.source] : 'Other Source');
    const isCpa = /cpa/i.test(sourceRaw);

    const statusRaw = cleanStr(colIdx.incentiveStatus !== -1 ? r[colIdx.incentiveStatus] : '');
    const learnerStatus = cleanStr(colIdx.learnerStatus !== -1 ? r[colIdx.learnerStatus] : 'Active');
    let eligibility = 'Eligible';
    if (statusRaw) {
      if (/quit/i.test(statusRaw) || /quit/i.test(learnerStatus)) {
        eligibility = 'Quit';
      } else if (/not\s*eligible/i.test(statusRaw)) {
        eligibility = 'Not Eligible';
      } else {
        eligibility = statusRaw;
      }
    } else {
      // Auto-compute eligibility from Learner Status & Term 1 fee columns when Incentive Status is blank
      autoEligibilityCount++;
      const t1Fee = Number(colIdx.t1Fee !== -1 ? r[colIdx.t1Fee] : 0) || 0;
      const t1Rec = Number(colIdx.t1Received !== -1 ? r[colIdx.t1Received] : 0) || 0;
      if (/quit/i.test(learnerStatus)) {
        eligibility = 'Quit';
      } else if (t1Fee > 0 && t1Rec + 1 < t1Fee) {
        eligibility = 'Not Eligible';
      } else {
        eligibility = 'Eligible';
      }
    }

    parsed.push({
      month: cleanStr(colIdx.month !== -1 ? r[colIdx.month] : ''),
      app_no: cleanStr(colIdx.appNo !== -1 ? r[colIdx.appNo] : ''),
      dsa: dsa || 'Unassigned',
      asm: cleanStr(colIdx.asm !== -1 ? r[colIdx.asm] : ''),
      source: isCpa ? 'CPA' : 'Direct',
      program: prog || 'Unknown',
      batch: cleanStr(colIdx.batch !== -1 ? r[colIdx.batch] : ''),
      learner_status: learnerStatus || 'Active',
      incentive_status: eligibility,
    });
  }

  // Optional: read "TL Targets" sheet if present in workbook
  const tlTargetsFromSheet = [];
  const tlSheetName = sheetNames.find((s) => /tl\s*target/i.test(s));
  if (tlSheetName) {
    const tRows = XLSX.utils.sheet_to_json(wb.Sheets[tlSheetName], { header: 1, defval: '' });
    if (tRows.length >= 2) {
      const th = tRows[0].map((h) => normKey(h));
      const iTl = th.findIndex((h) => h.includes('tl'));
      const iProg = th.findIndex((h) => h.includes('program'));
      const iTarget = th.findIndex((h) => h.includes('target'));
      for (let i = 1; i < tRows.length; i++) {
        const row = tRows[i];
        const pName = cleanStr(row[iProg]);
        if (!pName) continue;
        tlTargetsFromSheet.push({
          tl_name: cleanStr(row[iTl]) || 'Unassigned',
          program: pName,
          target: Number(row[iTarget]) || 0,
        });
      }
    }
  }

  // Optional: extract HR payroll Employee Codes from "Incentive Summary" & "ASM Data" sheets
  const employeeCodeMap = {};
  const addEmpCode = (nameOrEmail, code) => {
    const k = normKey(nameOrEmail);
    const c = cleanStr(code);
    if (k && c && c !== '0' && !/^employee code$/i.test(c) && !/^emp code$/i.test(c)) {
      employeeCodeMap[k] = c;
    }
  };
  const sumSheetName = sheetNames.find((s) => /incentive\s*summary/i.test(s));
  if (sumSheetName) {
    const sRows = XLSX.utils.sheet_to_json(wb.Sheets[sumSheetName], { header: 1, defval: '' });
    const hdrRowIdx = sRows.findIndex((row) => row.some((c) => /employee\s*code/i.test(String(c))));
    if (hdrRowIdx !== -1) {
      const sh = sRows[hdrRowIdx].map((x) => normKey(x));
      const iCode = sh.findIndex((h) => h.includes('employee code'));
      const iName = sh.findIndex((h) => h.includes('name') || h.includes('dsa'));
      for (let i = hdrRowIdx + 1; i < sRows.length; i++) {
        addEmpCode(sRows[i]?.[iName], sRows[i]?.[iCode]);
      }
    }
  }
  const asmSheetName = sheetNames.find((s) => /asm\s*data/i.test(s));
  if (asmSheetName) {
    const aRows = XLSX.utils.sheet_to_json(wb.Sheets[asmSheetName], { header: 1, defval: '' });
    const hdrRowIdx = aRows.findIndex((row) => row.some((c) => /emp\s*code/i.test(String(c))));
    if (hdrRowIdx !== -1) {
      const ah = aRows[hdrRowIdx].map((x) => normKey(x));
      const iCode = ah.findIndex((h) => h.includes('emp code'));
      const iName = ah.findIndex((h) => h === 'name');
      const iAsm = ah.findIndex((h) => h === 'asm');
      for (let i = hdrRowIdx + 1; i < aRows.length; i++) {
        const row = aRows[i];
        const code = row?.[iCode];
        if (!code) continue;
        if (iName !== -1) addEmpCode(row[iName], code);
        if (iAsm !== -1) addEmpCode(row[iAsm], code);
      }
    }
  }

  return {
    sheet_name: rawSheetName,
    rows: parsed,
    tl_targets: tlTargetsFromSheet,
    employee_codes: employeeCodeMap,
    anomalies: {
      trimmed_spaces_fixed: trimmedSpacesFixed,
      auto_eligibility_count: autoEligibilityCount,
      employee_codes_found: Object.keys(employeeCodeMap).length,
    },
  };
}

/**
 * Pure computation engine: returns Eligibility, DSA Incentive (exact Excel ratio formula),
 * TL/ATL Incentive (75/25 split), ASM Weighted Pool, and Final Incentive Summary.
 */
export function computeMonthlyPayoutReport(rows = [], options = {}) {
  const {
    tlTargets = [],
    tlSplitPct = 75,
    policyIneligibleTls = [],
    atlMap = {},
    asmWeights = {},
    employeeCodes = {},
  } = options;
  const getEmpCode = (name) => {
    const k = normKey(name);
    if (!k) return '';
    if (employeeCodes[k]) return employeeCodes[k];
    const partial = Object.entries(employeeCodes).find(([ek]) => ek.startsWith(k + ' ') || k.startsWith(ek + ' '));
    return partial ? partial[1] : '';
  };

  const ineligibleSet = new Set(policyIneligibleTls.map((x) => normKey(x)));

  const eligibilityCounts = { total: rows.length, eligible: 0, not_eligible: 0, quit: 0 };
  const dsaGroups = new Map();
  const progEligible = new Map();
  const progCpaPool = new Map();
  const progCpaEligible = new Map();
  const asmCountsByProg = new Map(); // asm -> { total, byProg: Map }
  const unknownPrograms = new Set();

  for (const r of rows) {
    if (r.incentive_status === 'Eligible') eligibilityCounts.eligible++;
    else if (r.incentive_status === 'Quit') eligibilityCounts.quit++;
    else eligibilityCounts.not_eligible++;

    const cat = resolveExcelDsaCategory(r.program);
    if (cat === 'merit_list') continue; // ICICI PO handled separately via conversion %

    const dsaKey = `${normKey(r.program)}::${normKey(r.dsa)}`;
    if (!dsaGroups.has(dsaKey)) {
      dsaGroups.set(dsaKey, {
        program: r.program,
        dsa: r.dsa,
        category: cat,
        eligible: 0,
        not_eligible: 0,
        quit: 0,
        cpa_eligible: 0,
        direct_eligible: 0,
      });
    }
    const g = dsaGroups.get(dsaKey);
    if (r.incentive_status === 'Eligible') {
      g.eligible++;
      progEligible.set(r.program, (progEligible.get(r.program) || 0) + 1);
      if (r.source === 'CPA') {
        g.cpa_eligible++;
        progCpaEligible.set(r.program, (progCpaEligible.get(r.program) || 0) + 1);

        const asmKey = cleanStr(r.asm);
        if (asmKey && asmKey !== '0' && !/^organic$/i.test(asmKey)) {
          if (!asmCountsByProg.has(asmKey)) {
            asmCountsByProg.set(asmKey, { asm: asmKey, total: 0, by_program: {} });
          }
          const aObj = asmCountsByProg.get(asmKey);
          aObj.total++;
          aObj.by_program[r.program] = (aObj.by_program[r.program] || 0) + 1;
        }
      } else {
        g.direct_eligible++;
      }
    } else if (r.incentive_status === 'Quit') {
      g.quit++;
    } else {
      g.not_eligible++;
    }
  }

  // ── 1. DSA Incentive (Exact Excel CPA% Ratio Formula) ──
  const dsaRows = [];
  for (const g of dsaGroups.values()) {
    const slabDef = EXCEL_DSA_SLABS[g.category] || EXCEL_DSA_SLABS.non_diploma_99k;
    const { gross, breakdown } = calculateGrossSlabAmount(g.eligible, slabDef.slabs);
    const cpaPct = g.eligible > 0 ? g.cpa_eligible / g.eligible : 0;
    const dsaCpa60 = Math.round(gross * cpaPct * 0.6);
    const dsaDirect100 = Math.round(gross * (1 - cpaPct));
    const dsaTotal = dsaCpa60 + dsaDirect100;
    const asmPool = Math.round(gross * cpaPct * 0.4);

    progCpaPool.set(g.program, (progCpaPool.get(g.program) || 0) + asmPool);

    dsaRows.push({
      program: g.program,
      dsa: g.dsa,
      slab_label: slabDef.label,
      eligible: g.eligible,
      not_eligible: g.not_eligible,
      quit: g.quit,
      grand_total: g.eligible + g.not_eligible + g.quit,
      cpa_eligible: g.cpa_eligible,
      direct_eligible: g.direct_eligible,
      cpa_pct: Math.round(cpaPct * 1000) / 10,
      gross_amount: gross,
      dsa_cpa_60: dsaCpa60,
      dsa_direct_100: dsaDirect100,
      dsa_total: dsaTotal,
      asm_pool_contribution: asmPool,
      breakdown,
    });
  }
  dsaRows.sort((a, b) => a.program.localeCompare(b.program) || b.dsa_total - a.dsa_total);

  // ── 2. TL / ATL Incentive (75% / 25% Split + Policy Exclusion) ──
  const tlRows = [];
  const tlFraction = Math.min(1, Math.max(0, Number(tlSplitPct) / 100));
  for (const t of tlTargets) {
    const matchedProg = [...progEligible.keys()].find((pk) => normKey(pk) === normKey(t.program)) || t.program;
    const achieved = progEligible.get(matchedProg) || 0;
    const target = Number(t.target) || 0;
    const pctAchieved = target > 0 ? Math.round((achieved / target) * 1000) / 10 : 0;
    const rawIncentive = calculateTlSlabAmount(pctAchieved, matchedProg);
    const isExcluded = ineligibleSet.has(normKey(t.tl_name));
    const atlName = atlMap[normKey(matchedProg)] || '';
    const hasAtl = Boolean(atlName);

    const tlAmount = isExcluded ? 0 : (hasAtl ? Math.round(rawIncentive * tlFraction) : rawIncentive);
    const atlAmount = isExcluded ? 0 : (hasAtl ? rawIncentive - tlAmount : 0);

    tlRows.push({
      tl_name: t.tl_name,
      atl_name: atlName || null,
      program: matchedProg,
      target,
      eligible: achieved,
      pct_achieved: pctAchieved,
      slab_amount: rawIncentive,
      tl_amount: tlAmount,
      atl_amount: atlAmount,
      policy_excluded: isExcluded,
      remarks: isExcluded ? 'Policy ineligible (excluded)' : '',
    });
  }

  // ── 3. ASM Weighted Pool Allocation ──
  const programNames = [...new Set([...progCpaPool.keys(), ...progCpaEligible.keys()])];
  const progWeights = {};
  let totalWeightedCpa = 0;
  for (const pName of programNames) {
    const w = resolveAsmWeight(pName, asmWeights);
    const cpaCnt = progCpaEligible.get(pName) || 0;
    progWeights[pName] = { weight: w, cpa_eligible: cpaCnt, weighted: cpaCnt * w, pool: progCpaPool.get(pName) || 0 };
    totalWeightedCpa += cpaCnt * w;
  }

  const totalAsmPool = [...progCpaPool.values()].reduce((s, v) => s + v, 0);
  const asmRows = [];
  for (const a of asmCountsByProg.values()) {
    let weightedSum = 0;
    for (const [pName, cnt] of Object.entries(a.by_program)) {
      const pw = progWeights[pName];
      if (pw) weightedSum += cnt * pw.weight;
    }
    const asmAmount = totalWeightedCpa > 0 ? (weightedSum / totalWeightedCpa) * totalAsmPool : 0;
    asmRows.push({
      employee_code: getEmpCode(a.asm),
      asm: a.asm,
      cpa_eligible: a.total,
      by_program: a.by_program,
      asm_amount: Math.round(asmAmount),
    });
  }
  asmRows.sort((a, b) => b.asm_amount - a.asm_amount);

  // ── 4. Combined Final Incentive Summary ──
  const summaryRows = [];
  for (const t of tlRows) {
    if (t.tl_amount > 0 || t.policy_excluded) {
      summaryRows.push({
        employee_code: getEmpCode(t.tl_name),
        role: 'TL',
        name: t.tl_name,
        program: t.program,
        dsa: 0,
        tl_atl: t.tl_amount,
        asm: 0,
        total: t.tl_amount,
        remarks: t.remarks,
      });
    }
    if (t.atl_name && t.atl_amount > 0) {
      summaryRows.push({
        employee_code: getEmpCode(t.atl_name),
        role: 'ATL',
        name: t.atl_name,
        program: t.program,
        dsa: 0,
        tl_atl: t.atl_amount,
        asm: 0,
        total: t.atl_amount,
        remarks: 'ATL share',
      });
    }
  }
  for (const d of dsaRows) {
    if (d.dsa_total > 0) {
      summaryRows.push({
        employee_code: getEmpCode(d.dsa),
        role: 'DSA',
        name: d.dsa,
        program: d.program,
        dsa: d.dsa_total,
        tl_atl: 0,
        asm: 0,
        total: d.dsa_total,
        remarks: '',
      });
    }
  }
  for (const a of asmRows) {
    if (a.asm_amount > 0) {
      summaryRows.push({
        employee_code: a.employee_code || getEmpCode(a.asm),
        role: 'ASM',
        name: a.asm,
        program: 'Across Program',
        dsa: 0,
        tl_atl: 0,
        asm: a.asm_amount,
        total: a.asm_amount,
        remarks: '',
      });
    }
  }

  const totalDsa = dsaRows.reduce((s, r) => s + r.dsa_total, 0);
  const totalTlAtl = tlRows.reduce((s, r) => s + r.tl_amount + r.atl_amount, 0);
  const totalAsmPaid = asmRows.reduce((s, r) => s + r.asm_amount, 0);

  return {
    eligibility: eligibilityCounts,
    totals: {
      dsa_total: totalDsa,
      tl_atl_total: totalTlAtl,
      asm_pool: totalAsmPool,
      asm_total: totalAsmPaid,
      grand_total: totalDsa + totalTlAtl + totalAsmPaid,
    },
    dsa_rows: dsaRows,
    tl_rows: tlRows,
    asm_rows: asmRows,
    summary_rows: summaryRows,
    unknown_programs: [...unknownPrograms],
  };
}

/**
 * Build a multi-sheet payroll-ready .xlsx Buffer matching the user's monthly format.
 */
export function buildMonthlyExportWorkbook(report) {
  const wb = XLSX.utils.book_new();

  const summarySheet = XLSX.utils.json_to_sheet(
    (report.summary_rows || []).map((r) => ({
      'Employee Code': r.employee_code || '',
      Role: r.role,
      Name: r.name,
      Program: r.program,
      DSA: r.dsa,
      'TL/ATL': r.tl_atl,
      ASM: r.asm,
      Total: r.total,
      Remarks: r.remarks || '',
    }))
  );
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Incentive Summary');

  const dsaSheet = XLSX.utils.json_to_sheet(
    (report.dsa_rows || []).map((r) => ({
      Program: r.program,
      DSA: r.dsa,
      Eligible: r.eligible,
      'Not Eligible': r.not_eligible,
      Quit: r.quit,
      'Grand Total': r.grand_total,
      'CPA %': `${r.cpa_pct}%`,
      'Gross Amount': r.gross_amount,
      'DSA (CPA 60%)': r.dsa_cpa_60,
      'DSA (Direct 100%)': r.dsa_direct_100,
      'DSA Total': r.dsa_total,
      'ASM Pool (40% CPA)': r.asm_pool_contribution,
    }))
  );
  XLSX.utils.book_append_sheet(wb, dsaSheet, 'DSA Incentive');

  const tlSheet = XLSX.utils.json_to_sheet(
    (report.tl_rows || []).map((r) => ({
      'TL Name': r.tl_name,
      'ATL Name': r.atl_name || '',
      Program: r.program,
      Target: r.target,
      Eligible: r.eligible,
      '% Achieved': `${r.pct_achieved}%`,
      'Slab Amount': r.slab_amount,
      'TL Payout': r.tl_amount,
      'ATL Payout': r.atl_amount,
      Remarks: r.remarks || '',
    }))
  );
  XLSX.utils.book_append_sheet(wb, tlSheet, 'TL Incentive');

  const asmSheet = XLSX.utils.json_to_sheet(
    (report.asm_rows || []).map((r) => ({
      'Emp Code': r.employee_code || '',
      ASM: r.asm,
      'CPA Eligible': r.cpa_eligible,
      'ASM Allocation': r.asm_amount,
    }))
  );
  XLSX.utils.book_append_sheet(wb, asmSheet, 'ASM Data');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}
