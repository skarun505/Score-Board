import { useEffect, useState } from 'react';
import { api } from '../api.js';

const fmt = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;

export default function MonthlyPayoutImport({ token }) {
  const [fileInfo, setFileInfo] = useState(null); // { name, base64 }
  const [report, setReport] = useState(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [err, setErr] = useState('');
  const [savedMsg, setSavedMsg] = useState('');
  const [dragging, setDragging] = useState(false);
  const [subTab, setSubTab] = useState('summary'); // summary | dsa | tl | asm
  const [tlSplitPct, setTlSplitPct] = useState(75);
  const [excludedTls, setExcludedTls] = useState([]);
  const [atlMap, setAtlMap] = useState({ abyb: 'Pawan Maddeshiya' });

  useEffect(() => {
    api('/api/finance/monthly-settings', { token })
      .then((s) => {
        if (typeof s.tl_split_pct === 'number') setTlSplitPct(s.tl_split_pct);
        if (Array.isArray(s.policy_ineligible_tls)) setExcludedTls(s.policy_ineligible_tls);
        if (s.atl_map && typeof s.atl_map === 'object') setAtlMap(s.atl_map);
      })
      .catch(() => {});
  }, [token]);

  async function saveSettings(next) {
    try {
      await api('/api/finance/monthly-settings', {
        method: 'PUT',
        token,
        body: {
          tl_split_pct: next.tlSplitPct ?? tlSplitPct,
          policy_ineligible_tls: next.excludedTls ?? excludedTls,
          atl_map: next.atlMap ?? atlMap,
        },
      });
      setSavedMsg('Saved');
      setTimeout(() => setSavedMsg(''), 2000);
    } catch {}
  }

  async function runImport(info, overrides = {}) {
    if (!info?.base64) return;
    setBusy(true);
    setErr('');
    try {
      const data = await api('/api/finance/monthly-import', {
        method: 'POST',
        token,
        body: {
          filename: info.name,
          file_base64: info.base64,
          tl_split_pct: overrides.tlSplitPct ?? tlSplitPct,
          policy_ineligible_tls: overrides.excludedTls ?? excludedTls,
          atl_map: overrides.atlMap ?? atlMap,
        },
      });
      setReport(data);
    } catch (e) {
      setErr(e.message || 'Failed to calculate workbook.');
    }
    setBusy(false);
  }

  function processFile(file) {
    if (!file) return;
    if (!/\.(xlsx|xls|csv)$/i.test(file.name || '')) {
      setErr('Please drop a valid .xlsx, .xls, or .csv file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const info = { name: file.name, base64: String(reader.result || '') };
      setFileInfo(info);
      runImport(info);
    };
    reader.readAsDataURL(file);
  }

  function handleFileChange(e) {
    processFile(e.target.files?.[0]);
    e.target.value = '';
  }

  function handleDragOver(e) {
    e.preventDefault();
    e.stopPropagation();
    if (!dragging) setDragging(true);
  }

  function handleDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget.contains(e.relatedTarget)) return;
    setDragging(false);
  }

  function handleDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) processFile(file);
  }

  async function handleExportXlsx() {
    if (!report) return;
    setExporting(true);
    setErr('');
    try {
      const res = await fetch('/api/finance/monthly-export-xlsx', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ report }),
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Incentive-Summary-${new Date().toISOString().slice(0, 10)}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErr(e.message || 'Failed to export Excel workbook.');
    }
    setExporting(false);
  }

  function toggleTlExcluded(tlName) {
    const next = excludedTls.includes(tlName)
      ? excludedTls.filter((x) => x !== tlName)
      : [...excludedTls, tlName];
    setExcludedTls(next);
    saveSettings({ excludedTls: next });
    if (fileInfo) runImport(fileInfo, { excludedTls: next });
  }

  return (
    <section
      className="admin-card"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={{
        padding: '1.15rem',
        border: dragging ? '2px dashed #059669' : undefined,
        background: dragging ? '#ecfdf5' : undefined,
        transition: 'background 0.15s ease, border-color 0.15s ease',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.8rem', marginBottom: '1rem' }}>
        <div>
          <h3 style={{ margin: 0, fontWeight: 900 }}>
            <i className="fas fa-file-excel" style={{ color: '#059669' }} /> Monthly Payout Auto-Calculator
          </h3>
          <p className="muted" style={{ margin: '0.2rem 0 0', fontSize: '0.84rem' }}>
            Upload your monthly raw <b>.xlsx</b> or <b>.csv</b> once — automatically computes Eligibility, DSA (CPA% 60/40 ratio), TL/ATL (75/25 split), ASM Weighted Pool, and Final Summary. <b>Zero extra storage used.</b>
          </p>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <label
            className="btn-primary small"
            style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.45rem', background: '#059669', borderColor: '#059669' }}
          >
            <i className={`fas ${busy ? 'fa-spinner fa-spin' : 'fa-upload'}`} />
            <span>{busy ? 'Calculating…' : fileInfo ? 'Replace File' : 'Upload .xlsx / .csv'}</span>
            <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileChange} style={{ display: 'none' }} disabled={busy} />
          </label>
          {report && (
            <button
              type="button"
              className="btn-primary small"
              onClick={handleExportXlsx}
              disabled={exporting}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
            >
              <i className={`fas ${exporting ? 'fa-spinner fa-spin' : 'fa-download'}`} />
              {exporting ? 'Exporting…' : 'Download Final Excel'}
            </button>
          )}
        </div>
      </div>

      {err && (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', padding: '0.65rem 0.9rem', borderRadius: '0.6rem', marginBottom: '0.9rem', fontSize: '0.86rem' }}>
          <i className="fas fa-circle-exclamation" /> {err}
        </div>
      )}

      {!report && !busy && (
        <label
          style={{
            display: 'block',
            cursor: 'pointer',
            border: dragging ? '2.5px dashed #059669' : '2px dashed #cbd5e1',
            borderRadius: '0.85rem',
            padding: '2.4rem 1rem',
            textAlign: 'center',
            background: dragging ? '#d1fae5' : '#f8fafc',
            transition: 'all 0.15s ease',
          }}
        >
          <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileChange} style={{ display: 'none' }} disabled={busy} />
          <i className="fas fa-cloud-arrow-up" style={{ fontSize: '2.4rem', color: '#059669', marginBottom: '0.6rem' }} />
          <div style={{ fontWeight: 800, fontSize: '1.02rem', color: '#0f172a' }}>
            {dragging ? 'Release to upload & auto-calculate!' : 'Drag & drop your monthly Incentive Excel file here'}
          </div>
          <p className="muted" style={{ fontSize: '0.84rem', margin: '0.35rem 0 0' }}>
            or click anywhere here to browse · supports <b>.xlsx</b>, <b>.xls</b>, and <b>.csv</b>
          </p>
        </label>
      )}

      {report && (
        <>
          {/* File & Cleanup Badge */}
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.9rem', fontSize: '0.8rem' }}>
            <span className="pill blue"><i className="fas fa-file" /> {report.filename} ({report.sheet_name})</span>
            {report.anomalies?.employee_codes_found > 0 && (
              <span className="pill green">
                <i className="fas fa-id-badge" /> {report.anomalies.employee_codes_found} HR codes matched
              </span>
            )}
            {report.anomalies?.auto_eligibility_count > 0 && (
              <span className="pill blue">
                <i className="fas fa-robot" /> Auto-classified {report.anomalies.auto_eligibility_count} fee eligibilities
              </span>
            )}
            {report.anomalies?.trimmed_spaces_fixed > 0 && (
              <span className="pill amber">
                <i className="fas fa-wand-magic-sparkles" /> Auto-cleaned {report.anomalies.trimmed_spaces_fixed} trailing-space rows
              </span>
            )}
            {savedMsg && <span className="pill green"><i className="fas fa-check" /> Settings {savedMsg}</span>}
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', marginLeft: 'auto', fontWeight: 700, color: '#334155' }}>
              TL Split %:
              <input
                type="number"
                min="0"
                max="100"
                value={tlSplitPct}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setTlSplitPct(v);
                  saveSettings({ tlSplitPct: v });
                  if (fileInfo) runImport(fileInfo, { tlSplitPct: v });
                }}
                style={{ width: '58px', padding: '0.2rem 0.4rem', borderRadius: '0.4rem', border: '1px solid #cbd5e1' }}
              />
            </label>
          </div>

          {/* KPI Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))', gap: '0.6rem', marginBottom: '1rem' }}>
            {[
              { label: 'Total Rows', val: report.eligibility.total, color: '#0f172a' },
              { label: 'Eligible', val: report.eligibility.eligible, color: '#059669' },
              { label: 'Not Eligible', val: report.eligibility.not_eligible, color: '#d97706' },
              { label: 'Quit', val: report.eligibility.quit, color: '#dc2626' },
              { label: 'DSA Payout', val: fmt(report.totals.dsa_total), color: '#0284c7' },
              { label: 'TL / ATL Payout', val: fmt(report.totals.tl_atl_total), color: '#7c3aed' },
              { label: 'ASM Pool (40%)', val: fmt(report.totals.asm_total), color: '#0d9488' },
              { label: 'Grand Total', val: fmt(report.totals.grand_total), color: '#0f172a' },
            ].map((k) => (
              <div key={k.label} style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '0.65rem', padding: '0.6rem 0.75rem' }}>
                <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{k.label}</div>
                <div style={{ fontSize: '1.15rem', fontWeight: 900, color: k.color, marginTop: '0.15rem' }}>{k.val}</div>
              </div>
            ))}
          </div>

          {/* Sub-Tabs */}
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '0.8rem' }}>
            {[
              { id: 'summary', label: `Final Summary (${report.summary_rows.length})` },
              { id: 'dsa', label: `DSA Incentive (${report.dsa_rows.length})` },
              { id: 'tl', label: `TL / ATL (${report.tl_rows.length})` },
              { id: 'asm', label: `ASM Data (${report.asm_rows.length})` },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                className={subTab === st.id ? 'btn-primary small' : 'btn-secondary small'}
                onClick={() => setSubTab(st.id)}
              >
                {st.label}
              </button>
            ))}
          </div>

          {/* Table Views */}
          <div style={{ overflowX: 'auto' }}>
            {subTab === 'summary' && (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Emp Code</th><th>Role</th><th>Name</th><th>Program</th><th>DSA</th><th>TL/ATL</th><th>ASM</th><th>Total</th><th>Remarks</th>
                  </tr>
                </thead>
                <tbody>
                  {report.summary_rows.map((r, i) => (
                    <tr key={i}>
                      <td className="muted" style={{ fontFamily: 'monospace' }}>{r.employee_code || '-'}</td>
                      <td><span className={`pill ${r.role === 'TL' || r.role === 'ATL' ? 'amber' : r.role === 'ASM' ? 'blue' : 'green'}`}>{r.role}</span></td>
                      <td><b>{r.name}</b></td>
                      <td>{r.program}</td>
                      <td>{r.dsa ? fmt(r.dsa) : '-'}</td>
                      <td>{r.tl_atl ? fmt(r.tl_atl) : '-'}</td>
                      <td>{r.asm ? fmt(r.asm) : '-'}</td>
                      <td><b>{fmt(r.total)}</b></td>
                      <td className="muted">{r.remarks || ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {subTab === 'dsa' && (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Program</th><th>DSA</th><th>Eligible</th><th>Not Elig.</th><th>Quit</th><th>CPA %</th><th>Gross</th><th>CPA 60%</th><th>Direct 100%</th><th>DSA Total</th><th>ASM Pool</th>
                  </tr>
                </thead>
                <tbody>
                  {report.dsa_rows.map((r, i) => (
                    <tr key={i}>
                      <td>{r.program}</td>
                      <td><b>{r.dsa}</b></td>
                      <td><b>{r.eligible}</b></td>
                      <td>{r.not_eligible}</td>
                      <td>{r.quit}</td>
                      <td>{r.cpa_pct}%</td>
                      <td>{fmt(r.gross_amount)}</td>
                      <td>{fmt(r.dsa_cpa_60)}</td>
                      <td>{fmt(r.dsa_direct_100)}</td>
                      <td><b style={{ color: '#059669' }}>{fmt(r.dsa_total)}</b></td>
                      <td>{fmt(r.asm_pool_contribution)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {subTab === 'tl' && (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>TL Name</th><th>ATL Name</th><th>Program</th><th>Eligible / Target</th><th>%</th><th>Slab</th><th>TL Payout</th><th>ATL Payout</th><th>Band Excluded?</th>
                  </tr>
                </thead>
                <tbody>
                  {report.tl_rows.map((r, i) => (
                    <tr key={i}>
                      <td><b>{r.tl_name}</b></td>
                      <td>{r.atl_name || '-'}</td>
                      <td>{r.program}</td>
                      <td><b>{r.eligible}</b> / {r.target}</td>
                      <td><b>{r.pct_achieved}%</b></td>
                      <td>{fmt(r.slab_amount)}</td>
                      <td><b>{fmt(r.tl_amount)}</b></td>
                      <td>{r.atl_amount ? fmt(r.atl_amount) : '-'}</td>
                      <td>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer', fontSize: '0.8rem' }}>
                          <input
                            type="checkbox"
                            checked={excludedTls.includes(r.tl_name)}
                            onChange={() => toggleTlExcluded(r.tl_name)}
                          />
                          {excludedTls.includes(r.tl_name) ? 'Excluded' : 'Eligible'}
                        </label>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {subTab === 'asm' && (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Emp Code</th><th>ASM</th><th>CPA Eligible</th><th>Breakdown by Program</th><th>Weighted Payout</th>
                  </tr>
                </thead>
                <tbody>
                  {report.asm_rows.map((r, i) => (
                    <tr key={i}>
                      <td className="muted" style={{ fontFamily: 'monospace' }}>{r.employee_code || '-'}</td>
                      <td><b>{r.asm}</b></td>
                      <td><b>{r.cpa_eligible}</b></td>
                      <td style={{ fontSize: '0.8rem' }}>
                        {Object.entries(r.by_program).map(([p, c]) => `${p}: ${c}`).join(' · ')}
                      </td>
                      <td><b style={{ color: '#0d9488' }}>{fmt(r.asm_amount)}</b></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </section>
  );
}
