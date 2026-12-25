import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import MonthlyPayoutImport from '../components/MonthlyPayoutImport.jsx';

function FinanceLogin({ onLogin }) {
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await api('/api/auth/login', {
        method: 'POST',
        body: { employee_code: code.trim(), pin },
      });
      if (!['admin', 'finance'].includes(r.user?.role)) {
        setErr('Access denied: Strictly for Finance & Administrator accounts.');
        setBusy(false);
        return;
      }
      onLogin(r);
    } catch (ex) {
      setErr(ex.message || 'Invalid credentials');
    }
    setBusy(false);
  }

  return (
    <div className="modern-auth-wrap">
      <div className="modern-auth-backdrop-glow" />
      <div className="modern-auth-card">
        <div
          className="auth-brand-badge"
          style={{ background: 'linear-gradient(135deg, #059669, #10b981)', color: '#fff' }}
        >
          <i className="fas fa-vault" />
          <span>FINANCE &amp; PAYOUTS GATE</span>
        </div>
        <h1 className="auth-title">Incentive Command Center</h1>
        <p className="auth-subtitle">
          Batch-wise incentive reconciliation, channel partner deductions &amp; payout approvals
        </p>

        <form className="modern-form" onSubmit={submit}>
          <div className="modern-field">
            <label><i className="fas fa-id-badge" /> Employee / Admin Code</label>
            <input
              placeholder="e.g. FIN001 or ADMIN"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              autoCapitalize="characters"
              autoFocus
              required
            />
          </div>

          <div className="modern-field">
            <label><i className="fas fa-key" /> Security PIN</label>
            <input
              type="password"
              inputMode="numeric"
              placeholder="Enter PIN"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              required
            />
          </div>

          {err && (
            <div className="modern-auth-error">
              <i className="fas fa-circle-exclamation" />
              <span>{err}</span>
            </div>
          )}

          <button
            className="modern-submit-btn"
            style={{ background: 'linear-gradient(135deg, #059669, #0d9488)' }}
            disabled={busy || !code || !pin}
          >
            {busy ? (
              <span><i className="fas fa-spinner fa-spin" /> Authenticating…</span>
            ) : (
              <span><i className="fas fa-right-to-bracket" /> Enter Finance Portal</span>
            )}
          </button>
        </form>

        <div className="modern-auth-footer">
          <a href="/admin"><i className="fas fa-shield-halved" /> Admin Panel</a>
          <span className="dot-sep">•</span>
          <a href="/tl"><i className="fas fa-user-tie" /> TL Kiosk</a>
          <span className="dot-sep">•</span>
          <a href="/counselor"><i className="fas fa-headset" /> Counselor View</a>
        </div>
      </div>
    </div>
  );
}

function parseCsvText(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitRow = (line) => {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_'));
  return lines.slice(1).map((line) => {
    const cols = splitRow(line);
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = cols[i] ?? '';
    });
    return {
      employee_code: obj.employee_code || obj.code || '',
      program_name: obj.program_name || obj.program || '',
      batch_name: obj.batch_name || obj.batch || '',
      verified_sales: obj.verified_admissions ?? obj.verified_sales ?? '',
      channel_partner_sales: obj.channel_partner_sales || 0,
      channel_deduction: obj.channel_deduction_inr ?? obj.channel_deduction ?? 0,
      final_actual_amount: obj.final_actual_incentive_inr ?? obj.final_actual_amount ?? obj.final_incentive ?? '',
      status: (obj.payout_status || obj.status || 'verified').toLowerCase(),
      remarks: obj.remarks || '',
    };
  });
}

const STATUS_STYLE = {
  estimated: { bg: '#fef3c7', color: '#b45309', border: '#fde68a', label: 'Estimated' },
  verified: { bg: '#dbeafe', color: '#1d4ed8', border: '#bfdbfe', label: 'Verified' },
  paid: { bg: '#d1fae5', color: '#047857', border: '#a7f3d0', label: 'Paid' },
};

export default function FinancePage() {
  const [session, setSession] = useState(() => {
    try {
      const fin = JSON.parse(localStorage.getItem('finance_session') || 'null');
      if (fin && ['admin', 'finance'].includes(fin.user?.role)) return fin;
      const adm = JSON.parse(localStorage.getItem('admin_session') || 'null');
      if (adm && ['admin', 'finance'].includes(adm.user?.role)) return adm;
      return null;
    } catch {
      return null;
    }
  });

  const [tab, setTab] = useState('ledger');
  const [overview, setOverview] = useState({ summary: {}, rows: [], batches: [], programs: [], tls: [] });
  const [historyData, setHistoryData] = useState({ sales_events: [], batch_summary: [] });
  const [auditLogs, setAuditLogs] = useState([]);
  const [histFrom, setHistFrom] = useState('');
  const [histTo, setHistTo] = useState('');
  const [slabsList, setSlabsList] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  // Filters
  const [progFilter, setProgFilter] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [tlFilter, setTlFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [batchStateFilter, setBatchStateFilter] = useState('');
  const [quickFilter, setQuickFilter] = useState('all');
  const [search, setSearch] = useState('');

  // Multi-select & Bulk Update state
  const [selectedKeys, setSelectedKeys] = useState([]);
  const [bulkDeduction, setBulkDeduction] = useState('');
  const [bulkStatus, setBulkStatus] = useState('verified');
  const [bulkAutoFinal, setBulkAutoFinal] = useState(true);
  const [bulkFixedFinal, setBulkFixedFinal] = useState('');
  const [bulkRemarks, setBulkRemarks] = useState('');

  // Inline edits map keyed by `${batch_id}_${telecaller_id}_${program_id}`
  const [edits, setEdits] = useState({});
  const [editingProgSlabs, setEditingProgSlabs] = useState(null);

  const token = session?.token;

  function onLogin(r) {
    localStorage.setItem('finance_session', JSON.stringify(r));
    setSession(r);
  }

  function logout() {
    localStorage.removeItem('finance_session');
    setSession(null);
  }

  async function loadOverview() {
    if (!token) return;
    setLoading(true);
    setErr('');
    try {
      const qs = new URLSearchParams();
      if (progFilter) qs.set('program_id', progFilter);
      if (batchFilter) qs.set('batch_id', batchFilter);
      if (tlFilter) qs.set('tl_id', tlFilter);
      if (statusFilter) qs.set('status', statusFilter);
      const data = await api(`/api/finance/overview?${qs.toString()}`, { token });
      setOverview(data);
      setEdits({});
    } catch (e) {
      if (e.status === 401 || e.status === 403) logout();
      else setErr(e.message || 'Failed to load finance data');
    }
    setLoading(false);
  }

  async function loadSlabs() {
    if (!token) return;
    try {
      const data = await api('/api/finance/slabs', { token });
      setSlabsList(data || []);
    } catch (e) {
      setErr(e.message || 'Failed to load slab rules');
    }
  }

  async function loadHistory() {
    if (!token) return;
    try {
      const qs = new URLSearchParams();
      if (progFilter) qs.set('program_id', progFilter);
      if (batchFilter) qs.set('batch_id', batchFilter);
      if (histFrom) qs.set('from', histFrom);
      if (histTo) qs.set('to', histTo);
      if (search.trim()) qs.set('search', search.trim());
      const data = await api(`/api/finance/history?${qs.toString()}`, { token });
      setHistoryData(data || { sales_events: [], batch_summary: [] });
    } catch (e) {
      setErr(e.message || 'Failed to load historical data');
    }
  }

  useEffect(() => {
    if (!token) return;
    loadOverview();
    loadSlabs();
  }, [token, progFilter, batchFilter, tlFilter, statusFilter]);

  useEffect(() => {
    if (!token || tab !== 'history') return;
    loadHistory();
  }, [token, tab, progFilter, batchFilter, histFrom, histTo, search]);

  async function loadAudit() {
    if (!token) return;
    try {
      const data = await api('/api/finance/audit', { token });
      setAuditLogs(data || []);
    } catch (e) {
      setErr(e.message || 'Failed to load audit log');
    }
  }

  useEffect(() => {
    if (!token || tab !== 'audit') return;
    loadAudit();
  }, [token, tab]);

  async function toggleBatchLock(batchId, lock) {
    if (saving) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const res = await api(`/api/finance/batches/${batchId}/lock`, {
        method: 'POST',
        token,
        body: { locked: lock },
      });
      setMsg(res.message);
      await loadOverview();
      if (tab === 'history') await loadHistory();
    } catch (ex) {
      setErr(ex.message || 'Failed to update batch lock');
    }
    setSaving(false);
  }

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (overview.rows || []).filter((r) => {
      if (batchStateFilter === 'active' && !r.batch_active) return false;
      if (batchStateFilter === 'closed' && r.batch_active) return false;
      if (quickFilter === 'has_sales' && (r.system_sales || 0) <= 0) return false;
      if (quickFilter === 'pending' && r.status !== 'estimated') return false;
      if (quickFilter === 'finalized' && !['verified', 'paid'].includes(r.status)) return false;
      if (!q) return true;
      return (
        r.telecaller_name?.toLowerCase().includes(q) ||
        r.employee_code?.toLowerCase().includes(q) ||
        r.program_name?.toLowerCase().includes(q) ||
        r.tl_name?.toLowerCase().includes(q)
      );
    });
  }, [overview.rows, search, batchStateFilter, quickFilter]);

  const filteredSummary = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => {
        acc.count += 1;
        acc.sales += r.system_sales || 0;
        acc.estimated += r.estimated_max_amount || 0;
        if (r.final_actual_amount !== null && r.final_actual_amount !== undefined) {
          acc.final += Number(r.final_actual_amount) || 0;
          acc.verifiedCount += 1;
        }
        return acc;
      },
      { count: 0, sales: 0, estimated: 0, final: 0, verifiedCount: 0 }
    );
  }, [filteredRows]);

  // Analytics aggregations
  const analytics = useMemo(() => {
    const rows = overview.rows || [];
    const byProgram = new Map();
    const byTl = new Map();

    for (const r of rows) {
      const pKey = r.program_name || 'Other';
      if (!byProgram.has(pKey)) {
        byProgram.set(pKey, { name: pKey, sales: 0, estimated: 0, final: 0, verifiedCount: 0, totalCount: 0 });
      }
      const p = byProgram.get(pKey);
      p.sales += r.system_sales || 0;
      p.estimated += r.estimated_max_amount || 0;
      p.totalCount += 1;
      if (r.final_actual_amount !== null && r.final_actual_amount !== undefined) {
        p.final += Number(r.final_actual_amount) || 0;
        p.verifiedCount += 1;
      }

      const tKey = r.tl_name || 'Unassigned';
      if (!byTl.has(tKey)) {
        byTl.set(tKey, { name: tKey, sales: 0, estimated: 0, final: 0, counselors: 0 });
      }
      const t = byTl.get(tKey);
      t.sales += r.system_sales || 0;
      t.estimated += r.estimated_max_amount || 0;
      t.counselors += 1;
      if (r.final_actual_amount !== null && r.final_actual_amount !== undefined) {
        t.final += Number(r.final_actual_amount) || 0;
      }
    }

    const programStats = Array.from(byProgram.values()).sort((a, b) => (b.estimated + b.sales * 10) - (a.estimated + a.sales * 10));
    const tlStats = Array.from(byTl.values()).sort((a, b) => b.sales - a.sales);
    const maxProgVal = Math.max(1, ...programStats.map((p) => Math.max(p.estimated, p.final, p.sales * 100)));
    const maxTlSales = Math.max(1, ...tlStats.map((t) => t.sales));
    return { programStats, tlStats, maxProgVal, maxTlSales };
  }, [overview.rows]);

  function rowKey(r) {
    return `${r.batch_id}_${r.telecaller_id}_${r.program_id}`;
  }

  function getField(r, field, fallback = '') {
    const k = rowKey(r);
    if (edits[k] && field in edits[k]) return edits[k][field];
    return r[field] ?? fallback;
  }

  function updateField(r, field, value) {
    const k = rowKey(r);
    setEdits((prev) => ({
      ...prev,
      [k]: {
        batch_id: r.batch_id,
        telecaller_id: r.telecaller_id,
        program_id: r.program_id,
        verified_sales: r.verified_sales ?? '',
        channel_partner_sales: r.channel_partner_sales ?? 0,
        channel_deduction: r.channel_deduction ?? 0,
        final_actual_amount: r.final_actual_amount ?? '',
        status: r.status || 'estimated',
        remarks: r.remarks || '',
        ...prev[k],
        [field]: value,
      },
    }));
  }

  function quickVerifyRow(r) {
    const ded = Number(getField(r, 'channel_deduction', 0)) || 0;
    const est = Number(r.estimated_max_amount || 0);
    const suggestedFinal = Math.max(0, est - ded);
    const k = rowKey(r);
    setEdits((prev) => ({
      ...prev,
      [k]: {
        batch_id: r.batch_id,
        telecaller_id: r.telecaller_id,
        program_id: r.program_id,
        verified_sales: getField(r, 'verified_sales', '') || r.system_sales,
        channel_partner_sales: getField(r, 'channel_partner_sales', 0),
        channel_deduction: ded,
        final_actual_amount: suggestedFinal,
        status: 'verified',
        remarks: getField(r, 'remarks', ''),
      },
    }));
  }

  const dirtyCount = Object.keys(edits).length;

  function toggleSelectRow(k) {
    setSelectedKeys((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  }

  const allFilteredSelected =
    filteredRows.length > 0 && filteredRows.every((r) => selectedKeys.includes(rowKey(r)));

  function toggleSelectAllFiltered() {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredRows.map(rowKey));
      setSelectedKeys((prev) => prev.filter((k) => !filteredSet.has(k)));
    } else {
      const next = new Set(selectedKeys);
      filteredRows.forEach((r) => next.add(rowKey(r)));
      setSelectedKeys(Array.from(next));
    }
  }

  async function applyBulkUpdateSelected(saveNow = true) {
    if (saving || selectedKeys.length === 0) return;
    const keySet = new Set(selectedKeys);
    const targetRows = (overview.rows || []).filter((r) => keySet.has(rowKey(r)));
    if (targetRows.length === 0) return;

    const dedVal = bulkDeduction !== '' ? Math.max(0, Number(bulkDeduction) || 0) : null;
    const fixedVal = bulkFixedFinal !== '' ? Math.max(0, Number(bulkFixedFinal) || 0) : null;

    const nextItems = targetRows.map((r) => {
      const currentDed = dedVal !== null ? dedVal : (Number(getField(r, 'channel_deduction', 0)) || 0);
      const est = Number(r.estimated_max_amount || 0);
      const finalAmt = bulkAutoFinal
        ? Math.max(0, est - currentDed)
        : (fixedVal !== null ? fixedVal : getField(r, 'final_actual_amount', ''));
      return {
        batch_id: r.batch_id,
        telecaller_id: r.telecaller_id,
        program_id: r.program_id,
        verified_sales: getField(r, 'verified_sales', '') || r.system_sales,
        channel_partner_sales: getField(r, 'channel_partner_sales', 0),
        channel_deduction: currentDed,
        final_actual_amount: finalAmt,
        status: bulkStatus || getField(r, 'status', 'verified'),
        remarks: bulkRemarks.trim() ? bulkRemarks.trim() : getField(r, 'remarks', ''),
      };
    });

    if (!saveNow) {
      setEdits((prev) => {
        const merged = { ...prev };
        nextItems.forEach((item) => {
          merged[`${item.batch_id}_${item.telecaller_id}_${item.program_id}`] = item;
        });
        return merged;
      });
      setMsg(`Staged bulk changes for ${nextItems.length} row(s). Click "Save All Changes" to commit.`);
      return;
    }

    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const res = await api('/api/finance/payouts/bulk', {
        method: 'POST',
        token,
        body: { items: nextItems },
      });
      setMsg(res.message);
      setSelectedKeys([]);
      await loadOverview();
    } catch (e) {
      setErr(e.message || 'Bulk update failed');
    }
    setSaving(false);
  }

  async function saveAllEdits() {
    if (saving || dirtyCount === 0) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const items = Object.values(edits);
      const res = await api('/api/finance/payouts/bulk', {
        method: 'POST',
        token,
        body: { items },
      });
      setMsg(res.message);
      await loadOverview();
    } catch (e) {
      setErr(e.message || 'Failed to save changes');
    }
    setSaving(false);
  }

  async function handleCsvUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setErr('');
    setMsg('');
    try {
      const text = await file.text();
      const items = parseCsvText(text);
      if (items.length === 0) {
        setErr('CSV file has no valid data rows.');
        return;
      }
      setSaving(true);
      const res = await api('/api/finance/payouts/bulk', {
        method: 'POST',
        token,
        body: { items },
      });
      setMsg(res.message);
      await loadOverview();
    } catch (ex) {
      setErr(ex.message || 'Bulk CSV upload failed');
    }
    setSaving(false);
    e.target.value = '';
  }

  async function downloadCsv() {
    setErr('');
    try {
      const qs = new URLSearchParams();
      if (progFilter) qs.set('program_id', progFilter);
      if (batchFilter) qs.set('batch_id', batchFilter);
      if (tlFilter) qs.set('tl_id', tlFilter);
      if (statusFilter) qs.set('status', statusFilter);
      const res = await fetch(`/api/finance/export.csv?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `incentive-payouts-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (ex) {
      setErr(ex.message || 'Failed to export CSV');
    }
  }

  async function saveProgramSlabs(e) {
    e.preventDefault();
    if (!editingProgSlabs || saving) return;
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const res = await api(`/api/finance/slabs/${editingProgSlabs.id}`, {
        method: 'PUT',
        token,
        body: {
          calc_type: editingProgSlabs.slabs[0]?.calc_type || 'per_admission',
          slabs: editingProgSlabs.slabs,
        },
      });
      setMsg(res.message);
      setEditingProgSlabs(null);
      await loadSlabs();
      await loadOverview();
    } catch (ex) {
      setErr(ex.message || 'Failed to update slabs');
    }
    setSaving(false);
  }

  if (!session) return <FinanceLogin onLogin={onLogin} />;

  const sum = overview.summary || {};
  const verifiedPct = sum.total_counselor_batches > 0
    ? Math.round(((sum.verified_count || 0) / sum.total_counselor_batches) * 100)
    : 0;

  return (
    <div className="admin-page">
      {/* Header matching Command Center design */}
      <header className="admin-header">
        <div className="admin-brand">
          <div className="admin-logo" style={{ background: 'linear-gradient(135deg, #059669, #10b981)' }}>
            <i className="fas fa-vault" />
          </div>
          <div>
            <h1>Finance &amp; Incentive Command</h1>
            <p className="muted">Batch-Wise Payout Reconciliation · Admin &amp; Finance Only</p>
          </div>
        </div>

        <div className="admin-user-info">
          <div className="admin-user-chip" style={{ background: '#ecfdf5', color: '#047857', borderColor: '#a7f3d0' }}>
            <i className="fas fa-user-check" />
            <span>{session.user?.name} ({session.user?.role?.toUpperCase()})</span>
          </div>
          {session.user?.role === 'admin' && (
            <a href="/admin" className="admin-link-btn">
              <i className="fas fa-shield-halved" /> Admin Panel
            </a>
          )}
          <button type="button" className="admin-link-btn" onClick={loadOverview} disabled={loading}>
            <i className={`fas fa-arrows-rotate ${loading ? 'fa-spin' : ''}`} /> Refresh
          </button>
          <button type="button" className="admin-link-btn logout" onClick={logout}>
            <i className="fas fa-power-off" /> Sign Out
          </button>
        </div>
      </header>

      {/* Navigation Tabs */}
      <nav className="admin-nav">
        <button className={`admin-tab ${tab === 'ledger' ? 'active' : ''}`} onClick={() => setTab('ledger')}>
          <i className="fas fa-table-list" /> Batch Reconciliation Ledger
        </button>
        <button className={`admin-tab ${tab === 'analytics' ? 'active' : ''}`} onClick={() => setTab('analytics')}>
          <i className="fas fa-chart-pie" /> Payout &amp; Team Analytics
        </button>
        <button className={`admin-tab ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
          <i className="fas fa-clock-rotate-left" /> Historical Data
        </button>
        <button className={`admin-tab ${tab === 'slabs' ? 'active' : ''}`} onClick={() => setTab('slabs')}>
          <i className="fas fa-sliders" /> Program Slab Rules ({slabsList.length})
        </button>
        <button className={`admin-tab ${tab === 'audit' ? 'active' : ''}`} onClick={() => setTab('audit')}>
          <i className="fas fa-shield-check" /> Payout Audit Log
        </button>
        <button className={`admin-tab ${tab === 'import' ? 'active' : ''}`} onClick={() => setTab('import')}>
          <i className="fas fa-file-excel" /> Monthly Excel Import
        </button>
      </nav>

      <main className="admin-main" style={{ maxWidth: '1440px', margin: '0 auto', padding: '1.2rem' }}>
        {/* Top KPI Cards */}
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.9rem', marginBottom: '1.1rem' }}>
          <div className="admin-card" style={{ padding: '1rem 1.15rem', borderLeft: '4px solid #0f172a' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="muted" style={{ fontSize: '0.76rem', fontWeight: 700, letterSpacing: '0.04em' }}>SYSTEM BATCH SALES</span>
              <i className="fas fa-trophy" style={{ color: '#0f172a', opacity: 0.7 }} />
            </div>
            <div style={{ fontSize: '1.85rem', fontWeight: 800, color: '#0f172a', marginTop: '0.3rem' }}>{sum.total_system_sales || 0}</div>
            <div className="muted" style={{ fontSize: '0.75rem', marginTop: '0.15rem' }}>Across {sum.total_counselor_batches || 0} counselor-batch rows</div>
          </div>

          <div className="admin-card" style={{ padding: '1rem 1.15rem', borderLeft: '4px solid #2563eb' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="muted" style={{ fontSize: '0.76rem', fontWeight: 700, letterSpacing: '0.04em' }}>MAX LIABILITY ("UP TO")</span>
              <i className="fas fa-calculator" style={{ color: '#2563eb', opacity: 0.8 }} />
            </div>
            <div style={{ fontSize: '1.85rem', fontWeight: 800, color: '#2563eb', marginTop: '0.3rem' }}>
              ₹{(sum.total_estimated_max || 0).toLocaleString('en-IN')}
            </div>
            <div className="muted" style={{ fontSize: '0.75rem', marginTop: '0.15rem' }}>Before Channel Partner split</div>
          </div>

          <div className="admin-card" style={{ padding: '1rem 1.15rem', borderLeft: '4px solid #059669' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="muted" style={{ fontSize: '0.76rem', fontWeight: 700, letterSpacing: '0.04em' }}>VERIFIED FINAL PAYOUT</span>
              <i className="fas fa-indian-rupee-sign" style={{ color: '#059669', opacity: 0.85 }} />
            </div>
            <div style={{ fontSize: '1.85rem', fontWeight: 800, color: '#059669', marginTop: '0.3rem' }}>
              ₹{(sum.total_final_actual || 0).toLocaleString('en-IN')}
            </div>
            <div className="muted" style={{ fontSize: '0.75rem', marginTop: '0.15rem' }}>{sum.paid_count || 0} marked as Paid</div>
          </div>

          <div className="admin-card" style={{ padding: '1rem 1.15rem', borderLeft: '4px solid #7c3aed' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="muted" style={{ fontSize: '0.76rem', fontWeight: 700, letterSpacing: '0.04em' }}>RECONCILIATION PROGRESS</span>
              <i className="fas fa-clipboard-check" style={{ color: '#7c3aed', opacity: 0.85 }} />
            </div>
            <div style={{ fontSize: '1.85rem', fontWeight: 800, color: '#7c3aed', marginTop: '0.3rem' }}>
              {verifiedPct}% <span className="muted" style={{ fontSize: '0.9rem', fontWeight: 600 }}>({sum.verified_count || 0}/{sum.total_counselor_batches || 0})</span>
            </div>
            <div style={{ height: '6px', background: '#ede9fe', borderRadius: '99px', marginTop: '0.45rem', overflow: 'hidden' }}>
              <div style={{ width: `${verifiedPct}%`, height: '100%', background: 'linear-gradient(90deg, #7c3aed, #a855f7)' }} />
            </div>
          </div>
        </section>

        {err && <div className="modal-err-box" style={{ marginBottom: '0.9rem' }}><i className="fas fa-circle-exclamation" /> {err}</div>}
        {msg && <div className="modal-success-box" style={{ marginBottom: '0.9rem' }}><i className="fas fa-circle-check" /> {msg}</div>}

        {tab === 'ledger' && (
          <section className="admin-card" style={{ padding: '1.1rem' }}>
            {/* Action & Filter Toolbar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem', paddingBottom: '0.9rem', borderBottom: '1px solid #e2e8f0' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>Batch Incentive Data Entry &amp; Verification</h2>
                <p className="muted" style={{ margin: '0.15rem 0 0', fontSize: '0.8rem' }}>
                  Edit verified admissions, partner deductions &amp; final payouts inline, or upload a bulk CSV sheet.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <button type="button" className="btn-secondary small" onClick={downloadCsv} title="Download current filtered rows as CSV template for Excel">
                  <i className="fas fa-file-csv" /> Download / Template CSV
                </button>
                <label className="btn-secondary small" style={{ cursor: 'pointer', margin: 0 }}>
                  <i className="fas fa-file-upload" /> Bulk CSV Upload
                  <input type="file" accept=".csv,text/csv" onChange={handleCsvUpload} style={{ display: 'none' }} />
                </label>
                {dirtyCount > 0 && (
                  <button type="button" className="btn-secondary small" onClick={() => setEdits({})}>
                    <i className="fas fa-rotate-left" /> Discard ({dirtyCount})
                  </button>
                )}
                <button
                  type="button"
                  className="btn-primary small"
                  disabled={saving || dirtyCount === 0}
                  onClick={saveAllEdits}
                  style={{ background: dirtyCount > 0 ? 'linear-gradient(135deg,#059669,#10b981)' : undefined }}
                >
                  <i className="fas fa-save" /> {saving ? 'Saving…' : `Save All Changes (${dirtyCount})`}
                </button>
              </div>
            </div>

            {/* Filters */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.65rem', marginBottom: '1rem' }}>
              <input
                className="modern-filter-input"
                style={{ padding: '0.6rem 0.85rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0', background: '#f8fafc', fontWeight: 600 }}
                placeholder="🔍 Search counselor, code, TL…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select
                style={{ padding: '0.6rem 0.85rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0', background: '#f8fafc', fontWeight: 600 }}
                value={progFilter}
                onChange={(e) => { setProgFilter(e.target.value); setBatchFilter(''); }}
              >
                <option value="">All Programs</option>
                {(overview.programs || []).map((p) => (
                  <option key={p.id} value={p.id}>{p.name}{p.active ? '' : ' (Inactive)'}</option>
                ))}
              </select>
              <select
                style={{ padding: '0.6rem 0.85rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0', background: '#f8fafc', fontWeight: 600 }}
                value={batchFilter}
                onChange={(e) => setBatchFilter(e.target.value)}
              >
                <option value="">All Batches (Active &amp; Completed)</option>
                {(overview.batches || [])
                  .filter((b) => !progFilter || String(b.program_id) === String(progFilter))
                  .map((b) => (
                    <option key={b.id} value={b.id}>{b.program_name} · {b.name} {b.active ? '● Active' : '(Completed)'}</option>
                  ))}
              </select>
              <select
                style={{ padding: '0.6rem 0.85rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0', background: '#f8fafc', fontWeight: 600 }}
                value={tlFilter}
                onChange={(e) => setTlFilter(e.target.value)}
              >
                <option value="">All Team Leaders</option>
                {(overview.tls || []).map((tl) => (
                  <option key={tl.id} value={tl.id}>{tl.name}</option>
                ))}
              </select>
              <select
                style={{ padding: '0.6rem 0.85rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0', background: '#f8fafc', fontWeight: 600 }}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">All Statuses</option>
                <option value="estimated">Estimated</option>
                <option value="verified">Verified</option>
                <option value="paid">Paid</option>
              </select>
              <select
                style={{ padding: '0.6rem 0.85rem', borderRadius: '0.75rem', border: '1px solid #e2e8f0', background: '#f8fafc', fontWeight: 600 }}
                value={batchStateFilter}
                onChange={(e) => setBatchStateFilter(e.target.value)}
              >
                <option value="">Active + Closed Batches</option>
                <option value="active">Active Batches Only</option>
                <option value="closed">Closed Batches Only</option>
              </select>
            </div>

            {/* Filter-Wise Checking Quick Chips & Live Totals */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.65rem', marginBottom: '0.9rem', padding: '0.65rem 0.85rem', background: '#f8fafc', borderRadius: '0.75rem', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
                {[
                  { id: 'all', label: 'All Rows' },
                  { id: 'has_sales', label: 'Has Sales (> 0)' },
                  { id: 'pending', label: 'Needs Verification' },
                  { id: 'finalized', label: 'Verified / Paid' },
                ].map((qf) => (
                  <button
                    key={qf.id}
                    type="button"
                    onClick={() => setQuickFilter(qf.id)}
                    className={quickFilter === qf.id ? 'btn-primary small' : 'btn-secondary small'}
                    style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem' }}
                  >
                    {qf.label}
                  </button>
                ))}
                {(progFilter || batchFilter || tlFilter || statusFilter || batchStateFilter || quickFilter !== 'all' || search) && (
                  <button
                    type="button"
                    className="btn-secondary small"
                    style={{ padding: '0.3rem 0.65rem', fontSize: '0.76rem', color: '#dc2626' }}
                    onClick={() => {
                      setProgFilter('');
                      setBatchFilter('');
                      setTlFilter('');
                      setStatusFilter('');
                      setBatchStateFilter('');
                      setQuickFilter('all');
                      setSearch('');
                    }}
                  >
                    <i className="fas fa-xmark" /> Clear Filters
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', gap: '0.9rem', flexWrap: 'wrap', fontSize: '0.8rem', fontWeight: 700 }}>
                <span>Filtered: <b>{filteredSummary.count}</b> rows</span>
                <span>Sales: <b>{filteredSummary.sales}</b></span>
                <span style={{ color: '#2563eb' }}>Up-to: ₹{filteredSummary.estimated.toLocaleString('en-IN')}</span>
                <span style={{ color: '#059669' }}>Verified: ₹{filteredSummary.final.toLocaleString('en-IN')} ({filteredSummary.verifiedCount})</span>
              </div>
            </div>

            {/* Interactive Multi-Select Bulk Update Bar */}
            {selectedKeys.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.95rem', padding: '0.75rem 0.9rem', background: '#ecfdf5', borderRadius: '0.8rem', border: '1.5px solid #6ee7b7' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 800, color: '#065f46', fontSize: '0.86rem' }}>
                  <i className="fas fa-check-square" />
                  <span>{selectedKeys.length} row(s) selected for Bulk Update</span>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                  <input
                    type="number"
                    min="0"
                    placeholder="Partner Ded. (₹)"
                    value={bulkDeduction}
                    onChange={(e) => setBulkDeduction(e.target.value)}
                    style={{ width: '8.5rem', padding: '0.35rem 0.5rem', borderRadius: '0.45rem', border: '1.5px solid #a7f3d0' }}
                  />
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', fontWeight: 700, color: '#065f46', cursor: 'pointer' }}>
                    <input type="checkbox" checked={bulkAutoFinal} onChange={(e) => setBulkAutoFinal(e.target.checked)} />
                    <span>Auto Final (Est − Ded)</span>
                  </label>
                  {!bulkAutoFinal && (
                    <input
                      type="number"
                      min="0"
                      placeholder="Fixed Final (₹)"
                      value={bulkFixedFinal}
                      onChange={(e) => setBulkFixedFinal(e.target.value)}
                      style={{ width: '8rem', padding: '0.35rem 0.5rem', borderRadius: '0.45rem', border: '1.5px solid #a7f3d0' }}
                    />
                  )}
                  <select
                    value={bulkStatus}
                    onChange={(e) => setBulkStatus(e.target.value)}
                    style={{ padding: '0.35rem 0.5rem', borderRadius: '0.45rem', border: '1.5px solid #a7f3d0', fontWeight: 700 }}
                  >
                    <option value="verified">Mark Verified</option>
                    <option value="paid">Mark Paid</option>
                    <option value="estimated">Mark Estimated</option>
                  </select>
                  <input
                    type="text"
                    placeholder="Bulk remark (optional)"
                    value={bulkRemarks}
                    onChange={(e) => setBulkRemarks(e.target.value)}
                    style={{ width: '9.5rem', padding: '0.35rem 0.5rem', borderRadius: '0.45rem', border: '1.5px solid #a7f3d0' }}
                  />
                  <button
                    type="button"
                    className="btn-primary small"
                    style={{ background: 'linear-gradient(135deg,#059669,#10b981)' }}
                    disabled={saving}
                    onClick={() => applyBulkUpdateSelected(true)}
                  >
                    <i className="fas fa-bolt" /> {saving ? 'Updating…' : `Bulk Save (${selectedKeys.length})`}
                  </button>
                  <button type="button" className="btn-secondary small" onClick={() => setSelectedKeys([])}>
                    Clear
                  </button>
                </div>
              </div>
            )}

            {loading ? (
              <div style={{ textAlign: 'center', padding: '2rem' }} className="muted">
                <i className="fas fa-spinner fa-spin" /> Loading batch reconciliation ledger…
              </div>
            ) : (
              <div className="table-wrap" style={{ overflowX: 'auto', borderRadius: '0.75rem', border: '1px solid #e2e8f0' }}>
                <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                      <th style={{ padding: '0.65rem 0.55rem', textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={allFilteredSelected}
                          onChange={toggleSelectAllFiltered}
                          title="Select / Deselect all filtered rows"
                        />
                      </th>
                      <th style={{ padding: '0.65rem 0.75rem' }}>Counselor</th>
                      <th style={{ padding: '0.65rem 0.75rem' }}>Program &amp; Batch</th>
                      <th style={{ padding: '0.65rem 0.6rem', textAlign: 'center' }}>Sys Sales</th>
                      <th style={{ padding: '0.65rem 0.6rem' }}>Up-to Est.</th>
                      <th style={{ padding: '0.65rem 0.6rem' }}>Verified Adm.</th>
                      <th style={{ padding: '0.65rem 0.6rem' }}>Partner Ded. (₹)</th>
                      <th style={{ padding: '0.65rem 0.6rem' }}>Final Actual (₹)</th>
                      <th style={{ padding: '0.65rem 0.6rem' }}>Status</th>
                      <th style={{ padding: '0.65rem 0.6rem' }}>Remarks</th>
                      <th style={{ padding: '0.65rem 0.6rem', textAlign: 'center' }}>Quick</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((r) => {
                      const k = rowKey(r);
                      const isDirty = !!edits[k];
                      const isSelected = selectedKeys.includes(k);
                      const st = getField(r, 'status', 'estimated');
                      const stMeta = STATUS_STYLE[st] || STATUS_STYLE.estimated;
                      return (
                        <tr key={k} style={{ borderBottom: '1px solid #f1f5f9', background: isSelected ? '#ecfdf5' : (isDirty ? '#fefce8' : '#fff') }}>
                          <td style={{ padding: '0.55rem', textAlign: 'center' }}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectRow(k)}
                            />
                          </td>
                          <td style={{ padding: '0.55rem 0.75rem' }}>
                            <div style={{ fontWeight: 700, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                              <span>{r.telecaller_name}</span>
                              {r.is_multi_program && (
                                <span className="pill blue" style={{ fontSize: '0.66rem', padding: '0.1rem 0.4rem' }} title="Working on multiple programs (split per program)">
                                  Multi-Prog
                                </span>
                              )}
                            </div>
                            <div className="muted" style={{ fontSize: '0.74rem' }}>{r.employee_code} · TL: {r.tl_name}</div>
                          </td>
                          <td style={{ padding: '0.55rem 0.75rem' }}>
                            <div style={{ fontWeight: 700, color: '#1e293b' }}>{r.program_name}</div>
                            <div className="muted" style={{ fontSize: '0.74rem' }}>
                              {r.batch_name}{' '}
                              {r.batch_active ? <span style={{ color: '#059669', fontWeight: 700 }}>● Active</span> : '(Closed)'}
                              {r.batch_locked && <span style={{ color: '#b45309', fontWeight: 700, marginLeft: '0.35rem' }}>🔒 Locked</span>}
                            </div>
                          </td>
                          <td style={{ padding: '0.55rem 0.6rem', textAlign: 'center' }}>
                            <div style={{ fontWeight: 800, fontSize: '0.95rem' }}>{r.system_sales}</div>
                            {(r.channel_partner_sales || 0) > 0 && (
                              <div className="muted" style={{ fontSize: '0.68rem' }}>
                                D:{r.direct_sales || 0} · P:{r.channel_partner_sales}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '0.55rem 0.6rem' }}>
                            <div style={{ fontWeight: 700, color: '#2563eb' }}>
                              ₹{(r.estimated_net_amount ?? r.estimated_max_amount ?? 0).toLocaleString('en-IN')}
                            </div>
                            {(r.partner_share_amount || 0) > 0 && (
                              <div className="muted" style={{ fontSize: '0.68rem' }}>
                                Max ₹{(r.estimated_max_amount || 0).toLocaleString('en-IN')} · P40% ₹{r.partner_share_amount}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '0.55rem 0.6rem' }}>
                            <input
                              type="number"
                              min="0"
                              max={r.calc_type === 'conversion_pct' ? 100 : undefined}
                              disabled={r.batch_locked}
                              style={{ width: '4.8rem', padding: '0.35rem 0.45rem', borderRadius: '0.45rem', border: '1.5px solid #cbd5e1' }}
                              placeholder={r.calc_type === 'conversion_pct' ? 'Conv %' : String(r.system_sales)}
                              value={getField(r, 'verified_sales', '')}
                              onChange={(e) => {
                                const val = e.target.value;
                                updateField(r, 'verified_sales', val);
                                if (r.calc_type === 'conversion_pct' && val !== '') {
                                  const pct = Number(val);
                                  const amt = pct >= 76 ? 3000 : (pct >= 71 ? 2000 : (pct >= 66 ? 1000 : 0));
                                  updateField(r, 'final_actual_amount', amt);
                                }
                              }}
                            />
                          </td>
                          <td style={{ padding: '0.55rem 0.6rem' }}>
                            <input
                              type="number"
                              min="0"
                              disabled={r.batch_locked}
                              style={{ width: '5.5rem', padding: '0.35rem 0.45rem', borderRadius: '0.45rem', border: '1.5px solid #cbd5e1' }}
                              value={getField(r, 'channel_deduction', 0)}
                              onChange={(e) => updateField(r, 'channel_deduction', e.target.value)}
                            />
                          </td>
                          <td style={{ padding: '0.55rem 0.6rem' }}>
                            <input
                              type="number"
                              min="0"
                              disabled={r.batch_locked}
                              style={{ width: '6.2rem', padding: '0.35rem 0.45rem', borderRadius: '0.45rem', border: '1.5px solid #93c5fd', fontWeight: 700, color: '#047857' }}
                              placeholder={String(r.estimated_net_amount ?? r.estimated_max_amount ?? 0)}
                              value={getField(r, 'final_actual_amount', '')}
                              onChange={(e) => updateField(r, 'final_actual_amount', e.target.value)}
                            />
                          </td>
                          <td style={{ padding: '0.55rem 0.6rem' }}>
                            <select
                              disabled={r.batch_locked}
                              value={st}
                              onChange={(e) => updateField(r, 'status', e.target.value)}
                              style={{
                                padding: '0.35rem 0.5rem',
                                borderRadius: '99px',
                                border: `1.5px solid ${stMeta.border}`,
                                background: stMeta.bg,
                                color: stMeta.color,
                                fontWeight: 700,
                                fontSize: '0.76rem',
                              }}
                            >
                              <option value="estimated">Estimated</option>
                              <option value="verified">Verified</option>
                              <option value="paid">Paid</option>
                            </select>
                          </td>
                          <td style={{ padding: '0.55rem 0.6rem' }}>
                            <input
                              type="text"
                              disabled={r.batch_locked}
                              style={{ width: '8.5rem', padding: '0.35rem 0.45rem', borderRadius: '0.45rem', border: '1.5px solid #cbd5e1' }}
                              placeholder="Partner / note"
                              value={getField(r, 'remarks', '')}
                              onChange={(e) => updateField(r, 'remarks', e.target.value)}
                            />
                          </td>
                          <td style={{ padding: '0.55rem 0.6rem', textAlign: 'center' }}>
                            <button
                              type="button"
                              className="btn-secondary small"
                              disabled={r.batch_locked}
                              style={{ padding: '0.28rem 0.5rem', fontSize: '0.74rem' }}
                              title={r.batch_locked ? 'Batch is locked' : 'Auto-fill Final = Net Est minus Partner Deduction and mark Verified'}
                              onClick={() => quickVerifyRow(r)}
                            >
                              <i className="fas fa-check-double" style={{ color: '#059669' }} /> Verify
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredRows.length === 0 && (
                      <tr>
                        <td colSpan="11" style={{ textAlign: 'center', padding: '2rem' }} className="muted">
                          No matching batch incentive records found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {tab === 'analytics' && (
          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '1rem' }}>
            {/* Program-wise Analytics */}
            <div className="admin-card" style={{ padding: '1.15rem' }}>
              <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.05rem', fontWeight: 800 }}>
                <i className="fas fa-chart-bar text-primary" /> Program-Wise Incentive Liability
              </h3>
              <p className="muted" style={{ margin: '0 0 1rem', fontSize: '0.8rem' }}>
                Estimated max vs. Finance verified payouts per program
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}>
                {analytics.programStats.map((p) => {
                  const estPct = Math.round((p.estimated / analytics.maxProgVal) * 100);
                  const finPct = Math.round((p.final / analytics.maxProgVal) * 100);
                  return (
                    <div key={p.name} style={{ padding: '0.6rem 0.75rem', background: '#f8fafc', borderRadius: '0.7rem', border: '1px solid #e2e8f0' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem', fontWeight: 700, marginBottom: '0.35rem' }}>
                        <span>{p.name} <span className="muted" style={{ fontWeight: 500 }}>({p.sales} sales)</span></span>
                        <span>
                          <span style={{ color: '#2563eb' }}>Est ₹{p.estimated.toLocaleString('en-IN')}</span>
                          {p.final > 0 && <span style={{ color: '#059669', marginLeft: '0.5rem' }}>· Ver ₹{p.final.toLocaleString('en-IN')}</span>}
                        </span>
                      </div>
                      <div style={{ height: '7px', background: '#e2e8f0', borderRadius: '99px', overflow: 'hidden', position: 'relative' }}>
                        <div style={{ width: `${estPct}%`, height: '100%', background: '#93c5fd', borderRadius: '99px' }} />
                        {finPct > 0 && (
                          <div style={{ position: 'absolute', top: 0, left: 0, width: `${finPct}%`, height: '100%', background: '#10b981', borderRadius: '99px' }} />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Team Leader Analytics */}
            <div className="admin-card" style={{ padding: '1.15rem' }}>
              <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.05rem', fontWeight: 800 }}>
                <i className="fas fa-users" style={{ color: '#7c3aed' }} /> Team-Wise Sales &amp; Incentive Summary
              </h3>
              <p className="muted" style={{ margin: '0 0 1rem', fontSize: '0.8rem' }}>
                Comparison across Team Leaders
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {analytics.tlStats.map((t) => {
                  const pct = Math.round((t.sales / analytics.maxTlSales) * 100);
                  return (
                    <div key={t.name} style={{ padding: '0.75rem', background: '#f8fafc', borderRadius: '0.75rem', border: '1px solid #e2e8f0' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                        <div>
                          <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>{t.name}</div>
                          <div className="muted" style={{ fontSize: '0.76rem' }}>{t.counselors} counselor-batch entries</div>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontWeight: 800, color: '#0f172a' }}>{t.sales} Sales</div>
                          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#059669' }}>
                            Est: ₹{t.estimated.toLocaleString('en-IN')} {t.final > 0 ? `· Ver: ₹${t.final.toLocaleString('en-IN')}` : ''}
                          </div>
                        </div>
                      </div>
                      <div style={{ height: '8px', background: '#e2e8f0', borderRadius: '99px', overflow: 'hidden' }}>
                        <div style={{ width: `${pct}%`, height: '100%', background: 'linear-gradient(90deg, #7c3aed, #2563eb)', borderRadius: '99px' }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        {tab === 'history' && (
          <section style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {/* Batch Archive Summary */}
            <div className="admin-card" style={{ padding: '1.15rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.9rem' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
                    <i className="fas fa-archive text-primary" /> All Batches Archive (Active &amp; Closed)
                  </h3>
                  <p className="muted" style={{ margin: '0.15rem 0 0', fontSize: '0.8rem' }}>
                    Complete batch-by-batch historical performance and verified payouts
                  </p>
                </div>
                <button type="button" className="btn-secondary small" onClick={downloadCsv}>
                  <i className="fas fa-download" /> Export Payouts CSV
                </button>
              </div>
              <div className="table-wrap" style={{ overflowX: 'auto', borderRadius: '0.75rem', border: '1px solid #e2e8f0' }}>
                <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Program</th>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Batch</th>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Status</th>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Period</th>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Total Sales</th>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Verified Counselors</th>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Verified Payout (₹)</th>
                      <th style={{ padding: '0.6rem 0.75rem' }}>Lock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(historyData.batch_summary || []).map((b) => {
                      const batchMeta = (overview.batches || []).find((ob) => ob.id === b.batch_id);
                      const isLocked = !!batchMeta?.locked;
                      return (
                        <tr key={b.batch_id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '0.55rem 0.75rem', fontWeight: 700 }}>{b.program_name}</td>
                          <td style={{ padding: '0.55rem 0.75rem' }}>{b.batch_name}</td>
                          <td style={{ padding: '0.55rem 0.75rem' }}>
                            <span className={`pill ${b.active ? 'green' : ''}`} style={!b.active ? { background: '#f1f5f9', color: '#475569' } : undefined}>
                              {b.active ? '● Active' : 'Closed'}
                            </span>
                          </td>
                          <td style={{ padding: '0.55rem 0.75rem', fontSize: '0.78rem' }} className="muted">
                            {b.start_date || 'N/A'}{b.end_date ? ` → ${b.end_date}` : ''}
                          </td>
                          <td style={{ padding: '0.55rem 0.75rem', fontWeight: 800 }}>{b.total_sales} / {b.target}</td>
                          <td style={{ padding: '0.55rem 0.75rem' }}>{b.verified_counselors}</td>
                          <td style={{ padding: '0.55rem 0.75rem', fontWeight: 800, color: '#059669' }}>
                            ₹{Number(b.total_verified_payout || 0).toLocaleString('en-IN')}
                          </td>
                          <td style={{ padding: '0.55rem 0.75rem' }}>
                            {isLocked ? (
                              <button
                                type="button"
                                className="btn-secondary small"
                                disabled={saving || session.user?.role !== 'admin'}
                                onClick={() => toggleBatchLock(b.batch_id, false)}
                                title={session.user?.role === 'admin' ? 'Unlock batch' : 'Admin only to unlock'}
                                style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem', color: '#b45309' }}
                              >
                                🔒 Locked
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn-secondary small"
                                disabled={saving}
                                onClick={() => toggleBatchLock(b.batch_id, true)}
                                title="Lock batch payouts"
                                style={{ padding: '0.25rem 0.55rem', fontSize: '0.74rem' }}
                              >
                                🔓 Lock
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Historical Sales Event Log */}
            <div className="admin-card" style={{ padding: '1.15rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.9rem' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
                    <i className="fas fa-receipt" style={{ color: '#059669' }} /> Historical Sales Closure Log ({(historyData.sales_events || []).length})
                  </h3>
                  <p className="muted" style={{ margin: '0.15rem 0 0', fontSize: '0.8rem' }}>
                    Individual sales closures across all dates, programs, and batches
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <input
                    type="date"
                    value={histFrom}
                    onChange={(e) => setHistFrom(e.target.value)}
                    style={{ padding: '0.45rem 0.65rem', borderRadius: '0.65rem', border: '1px solid #e2e8f0', background: '#f8fafc' }}
                    title="From Date"
                  />
                  <input
                    type="date"
                    value={histTo}
                    onChange={(e) => setHistTo(e.target.value)}
                    style={{ padding: '0.45rem 0.65rem', borderRadius: '0.65rem', border: '1px solid #e2e8f0', background: '#f8fafc' }}
                    title="To Date"
                  />
                  <input
                    type="text"
                    placeholder="Search counselor / lead…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    style={{ padding: '0.45rem 0.75rem', borderRadius: '0.65rem', border: '1px solid #e2e8f0', background: '#f8fafc' }}
                  />
                </div>
              </div>
              <div className="table-wrap" style={{ overflowX: 'auto', maxHeight: '460px', overflowY: 'auto', borderRadius: '0.75rem', border: '1px solid #e2e8f0' }}>
                <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                      <th style={{ padding: '0.55rem 0.75rem' }}>Date</th>
                      <th style={{ padding: '0.55rem 0.75rem' }}>Counselor</th>
                      <th style={{ padding: '0.55rem 0.75rem' }}>Team Leader</th>
                      <th style={{ padding: '0.55rem 0.75rem' }}>Program</th>
                      <th style={{ padding: '0.55rem 0.75rem' }}>Batch</th>
                      <th style={{ padding: '0.55rem 0.75rem' }}>Lead Ref</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(historyData.sales_events || []).map((ev) => (
                      <tr key={ev.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                        <td style={{ padding: '0.5rem 0.75rem', fontWeight: 600 }}>{ev.business_date}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontWeight: 700 }}>
                          {ev.telecaller_name} <span className="muted" style={{ fontSize: '0.74rem' }}>({ev.employee_code})</span>
                        </td>
                        <td style={{ padding: '0.5rem 0.75rem' }}>{ev.tl_name || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem', fontWeight: 600 }}>{ev.program_name}</td>
                        <td style={{ padding: '0.5rem 0.75rem' }}>{ev.batch_name || '—'}</td>
                        <td style={{ padding: '0.5rem 0.75rem' }} className="muted">{ev.lead_ref || '—'}</td>
                      </tr>
                    ))}
                    {(historyData.sales_events || []).length === 0 && (
                      <tr>
                        <td colSpan="6" style={{ textAlign: 'center', padding: '1.5rem' }} className="muted">
                          No historical sales closures match the selected filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        )}

        {tab === 'audit' && (
          <section className="admin-card" style={{ padding: '1.15rem' }}>
            <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.05rem', fontWeight: 800 }}>
              <i className="fas fa-shield-check text-primary" /> Finance Payout &amp; Slab Audit Log ({auditLogs.length})
            </h3>
            <p className="muted" style={{ margin: '0 0 0.9rem', fontSize: '0.8rem' }}>
              Every Finance payout update, bulk reconciliation, slab change, and batch lock/unlock action
            </p>
            <div className="table-wrap" style={{ overflowX: 'auto', maxHeight: '520px', overflowY: 'auto', borderRadius: '0.75rem', border: '1px solid #e2e8f0' }}>
              <table className="admin-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#475569' }}>
                    <th style={{ padding: '0.55rem 0.75rem' }}>Time</th>
                    <th style={{ padding: '0.55rem 0.75rem' }}>Actor</th>
                    <th style={{ padding: '0.55rem 0.75rem' }}>Action</th>
                    <th style={{ padding: '0.55rem 0.75rem' }}>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((a) => (
                    <tr key={a.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '0.5rem 0.75rem', fontSize: '0.76rem' }} className="muted">
                        {new Date(a.created_at).toLocaleString()}
                      </td>
                      <td style={{ padding: '0.5rem 0.75rem', fontWeight: 700 }}>
                        {a.actor_name || 'System'} <span className="muted" style={{ fontSize: '0.72rem' }}>({a.actor_code || a.actor_role})</span>
                      </td>
                      <td style={{ padding: '0.5rem 0.75rem' }}>
                        <span className="pill blue" style={{ fontSize: '0.72rem' }}>{a.action}</span>
                      </td>
                      <td style={{ padding: '0.5rem 0.75rem', fontSize: '0.76rem' }} className="muted">
                        {JSON.stringify(a.details_parsed)}
                      </td>
                    </tr>
                  ))}
                  {auditLogs.length === 0 && (
                    <tr>
                      <td colSpan="4" style={{ textAlign: 'center', padding: '1.5rem' }} className="muted">
                        No Finance audit events recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {tab === 'import' && (
          <MonthlyPayoutImport token={token} />
        )}

        {tab === 'slabs' && (
          <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '0.9rem' }}>
            {slabsList.map((p) => (
              <div key={p.id} className="admin-card" style={{ padding: '1rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
                  <h4 style={{ margin: 0, fontWeight: 800 }}>{p.name} {!p.active && <span className="muted small">(Inactive)</span>}</h4>
                  <button
                    type="button"
                    className="btn-secondary small"
                    onClick={() => setEditingProgSlabs({ id: p.id, name: p.name, slabs: p.slabs.map((s) => ({ ...s })) })}
                  >
                    <i className="fas fa-pen" /> Edit Slabs
                  </button>
                </div>
                <div style={{ fontSize: '0.82rem' }}>
                  {(p.slabs || []).map((s, idx) => (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.3rem 0', borderBottom: '1px solid #f1f5f9' }}>
                      <span>{s.label || (s.max_count ? `${s.min_count}–${s.max_count}` : `${s.min_count}+`)}</span>
                      <b style={{ color: s.rate_per_sale > 0 ? '#059669' : '#64748b' }}>
                        {s.rate_per_sale > 0 ? `₹${s.rate_per_sale.toLocaleString('en-IN')}` : 'NIL'}
                      </b>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}
      </main>

      {/* Edit Program Slabs Modal */}
      {editingProgSlabs && (
        <div className="modal-backdrop" onClick={() => setEditingProgSlabs(null)}>
          <div className="modern-modal-card" style={{ maxWidth: '40rem' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header-row">
              <div className="modal-title">
                <i className="fas fa-sliders text-primary" />
                <h3>Edit Slabs: {editingProgSlabs.name}</h3>
              </div>
              <button className="modal-close-btn" onClick={() => setEditingProgSlabs(null)}>×</button>
            </div>
            <form onSubmit={saveProgramSlabs} style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem', marginTop: '0.8rem' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1.3fr', gap: '0.5rem', fontSize: '0.75rem', fontWeight: 700, color: '#64748b' }}>
                <span>Min Sales</span>
                <span>Max Sales (blank = ∞)</span>
                <span>Rate (₹)</span>
                <span>Label</span>
              </div>
              {editingProgSlabs.slabs.map((s, idx) => (
                <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr 1.3fr', gap: '0.5rem', alignItems: 'center' }}>
                  <input
                    type="number"
                    value={s.min_count}
                    onChange={(e) => {
                      const next = [...editingProgSlabs.slabs];
                      next[idx] = { ...next[idx], min_count: e.target.value };
                      setEditingProgSlabs({ ...editingProgSlabs, slabs: next });
                    }}
                    required
                  />
                  <input
                    type="number"
                    placeholder="∞"
                    value={s.max_count ?? ''}
                    onChange={(e) => {
                      const next = [...editingProgSlabs.slabs];
                      next[idx] = { ...next[idx], max_count: e.target.value === '' ? null : e.target.value };
                      setEditingProgSlabs({ ...editingProgSlabs, slabs: next });
                    }}
                  />
                  <input
                    type="number"
                    value={s.rate_per_sale}
                    onChange={(e) => {
                      const next = [...editingProgSlabs.slabs];
                      next[idx] = { ...next[idx], rate_per_sale: e.target.value };
                      setEditingProgSlabs({ ...editingProgSlabs, slabs: next });
                    }}
                    required
                  />
                  <input
                    type="text"
                    value={s.label || ''}
                    onChange={(e) => {
                      const next = [...editingProgSlabs.slabs];
                      next[idx] = { ...next[idx], label: e.target.value };
                      setEditingProgSlabs({ ...editingProgSlabs, slabs: next });
                    }}
                  />
                </div>
              ))}
              <div className="modal-btn-row" style={{ marginTop: '0.6rem' }}>
                <button type="button" className="btn-secondary" onClick={() => setEditingProgSlabs(null)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving ? 'Saving…' : 'Save Slabs'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
