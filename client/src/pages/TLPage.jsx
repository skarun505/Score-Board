import { useEffect, useRef, useState, useMemo } from 'react';
import { api } from '../api.js';
import { play } from '../sound.js';
import CounselorPage from './CounselorPage.jsx';
import DirectoryModal from '../DirectoryModal.jsx';

/* ─── Photo Upload Modal ─── */
function PhotoUploadModal({ token, onDone, onClose }) {
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef();
  const videoRef = useRef();
  const [cameraOpen, setCameraOpen] = useState(false);
  const streamRef = useRef(null);

  function readFile(file) {
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) { setErr('File must be under 3 MB'); return; }
    const reader = new FileReader();
    reader.onload = (e) => setPreview(e.target.result);
    reader.readAsDataURL(file);
    setErr('');
  }

  async function openCamera() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => { if (videoRef.current) videoRef.current.srcObject = stream; }, 100);
    } catch { setErr('Camera not accessible. Upload a file instead.'); }
  }

  function captureCamera() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    setPreview(canvas.toDataURL('image/jpeg', 0.85));
    stopCamera();
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null; setCameraOpen(false);
  }

  async function upload() {
    if (!preview) return;
    setBusy(true); setErr('');
    try {
      const r = await api('/api/profile/photo', { method: 'POST', token, body: { photo: preview } });
      onDone(r.photo_url);
    } catch (e) { setErr(e.message || 'Upload failed'); }
    setBusy(false);
  }

  async function removePhoto() {
    setBusy(true);
    try { await api('/api/profile/photo', { method: 'DELETE', token }); onDone(null); }
    catch (e) { setErr(e.message || 'Failed'); }
    setBusy(false);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="photo-modal" onClick={(e) => e.stopPropagation()}>
        <div className="photo-modal-header">
          <span><i className="fas fa-camera" /> Update Profile Photo</span>
          <button className="modal-close-btn" onClick={onClose}>×</button>
        </div>
        {cameraOpen ? (
          <div className="camera-box">
            <video ref={videoRef} autoPlay playsInline style={{ width: '100%', borderRadius: '0.75rem' }} />
            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
              <button className="btn-primary" onClick={captureCamera}><i className="fas fa-camera" /> Snap Photo</button>
              <button className="btn-secondary" onClick={stopCamera}>Cancel</button>
            </div>
          </div>
        ) : (
          <>
            {preview ? (
              <div className="photo-preview-box">
                <img src={preview} alt="preview" style={{ width: '130px', height: '130px', borderRadius: '50%', objectFit: 'cover' }} />
                <button className="btn-secondary small" onClick={() => setPreview(null)}>Choose different</button>
              </div>
            ) : (
              <div className="photo-upload-zone" onClick={() => fileRef.current?.click()}>
                <i className="fas fa-cloud-upload-alt" style={{ fontSize: '2.5rem', color: '#3b82f6' }} />
                <span>Click to pick a photo</span>
                <span className="muted small">JPEG, PNG or WebP · Max 3 MB</span>
                <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }}
                  onChange={(e) => readFile(e.target.files?.[0])} />
              </div>
            )}
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
              <button className="btn-secondary" onClick={openCamera}><i className="fas fa-video" /> Open Camera</button>
              {preview && (
                <button className="btn-primary" onClick={upload} disabled={busy}>
                  {busy ? <><i className="fas fa-spinner fa-spin" /> Uploading…</> : <><i className="fas fa-upload" /> Save Photo</>}
                </button>
              )}
              <button className="btn-danger small" onClick={removePhoto} disabled={busy}>
                <i className="fas fa-trash" /> Remove
              </button>
            </div>
          </>
        )}
        {err && <div className="err-banner"><i className="fas fa-exclamation-circle" /> {err}</div>}
      </div>
    </div>
  );
}

/* ─── Add Counselor Modal ─── */
function AddCounselorModal({ token, programs, onDone, onClose }) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [programId, setProgramId] = useState(programs[0]?.id || '');
  const [pin, setPin] = useState('111111');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function submit(e) {
    e.preventDefault();
    if (!name.trim() || !code.trim()) { setErr('Name and Employee Code are required'); return; }
    setBusy(true);
    setErr('');
    try {
      await api('/api/tl/counselors', {
        method: 'POST',
        token,
        body: {
          name: name.trim(),
          employee_code: code.trim().toUpperCase(),
          program_id: programId ? Number(programId) : null,
          pin: pin.trim() || '111111',
        },
      });
      onDone();
    } catch (ex) {
      setErr(ex.message || 'Failed to add counselor');
    }
    setBusy(false);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modern-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-title">
            <i className="fas fa-user-plus text-primary"></i>
            <h3>Add New Counselor</h3>
          </div>
          <button className="modal-close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={submit} className="modern-modal-form">
          <div className="form-group">
            <label>Full Name *</label>
            <input
              type="text"
              placeholder="e.g. Rahul Sharma"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="form-group">
            <label>Employee Code *</label>
            <input
              type="text"
              placeholder="e.g. TC048"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              required
            />
          </div>
          <div className="form-group">
            <label>Assigned Program</label>
            <select value={programId} onChange={(e) => setProgramId(e.target.value)}>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>{p.name} (Daily Target: {p.daily_target})</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label>Security PIN (Default: 111111)</label>
            <input
              type="password"
              placeholder="111111"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </div>
          {err && <div className="modal-err-box"><i className="fas fa-circle-exclamation" /> {err}</div>}
          <div className="modal-btn-row">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? <><i className="fas fa-spinner fa-spin" /> Saving…</> : <><i className="fas fa-check" /> Add to Team</>}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─── Edit Counselor Modal ─── */
function EditCounselorModal({ counselor, programs, token, onDone, onClose }) {
  const [name, setName] = useState(counselor?.name || '');
  const [code, setCode] = useState(counselor?.employee_code || '');
  const [programId, setProgramId] = useState(counselor?.program_id || programs[0]?.id || '');
  const [programIds, setProgramIds] = useState(() => {
    const existing = (counselor?.assigned_programs || []).map((p) => p.id);
    if (existing.length > 0) return existing;
    return counselor?.program_id ? [counselor.program_id] : [];
  });
  const [newPin, setNewPin] = useState('');
  const [active, setActive] = useState(counselor?.active !== 0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  function toggleMultiProg(pid) {
    const numId = Number(pid);
    setProgramIds((prev) => {
      const next = prev.includes(numId) ? prev.filter((x) => x !== numId) : [...prev, numId];
      if (next.length > 0 && !next.includes(Number(programId))) {
        setProgramId(next[0]);
      }
      return next;
    });
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const finalProgramIds = programIds.length > 0 ? programIds : (programId ? [Number(programId)] : []);
      await api(`/api/tl/counselors/${counselor.id}`, {
        method: 'PATCH',
        token,
        body: {
          name: name.trim(),
          employee_code: code.trim().toUpperCase(),
          program_id: programId ? Number(programId) : (finalProgramIds[0] || null),
          program_ids: finalProgramIds,
          pin: newPin.trim() || undefined,
          active: active ? 1 : 0,
        },
      });
      onDone();
    } catch (ex) {
      setErr(ex.message || 'Failed to update counselor');
    }
    setBusy(false);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modern-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-title">
            <i className="fas fa-user-pen text-primary"></i>
            <h3>Edit Counselor: {counselor.name}</h3>
          </div>
          <button className="modal-close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={submit} className="modern-modal-form">
          <div className="form-group">
            <label>Full Name</label>
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div className="form-group">
            <label>Employee Code</label>
            <input type="text" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} required />
          </div>
          <div className="form-group">
            <label>Primary Program</label>
            <select value={programId} onChange={(e) => {
              const pid = Number(e.target.value);
              setProgramId(pid);
              if (pid && !programIds.includes(pid)) setProgramIds((prev) => [...prev, pid]);
            }}>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label>Assigned Programs (Multi-Program Support)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', padding: '0.5rem', background: '#f8fafc', borderRadius: '0.65rem', border: '1px solid #e2e8f0' }}>
              {programs.map((p) => {
                const checked = programIds.includes(p.id);
                return (
                  <label key={p.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.25rem 0.55rem', borderRadius: '99px', background: checked ? '#dbeafe' : '#fff', border: `1px solid ${checked ? '#93c5fd' : '#e2e8f0'}`, fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer' }}>
                    <input type="checkbox" checked={checked} onChange={() => toggleMultiProg(p.id)} />
                    <span>{p.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <div className="form-group">
            <label>Reset Security PIN (Leave blank to keep unchanged)</label>
            <input
              type="password"
              placeholder="e.g. 111111 or new 6 digits"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
            />
          </div>
          <div className="form-group" style={{ flexDirection: 'row', alignItems: 'center', gap: '0.6rem' }}>
            <input
              type="checkbox"
              id="counselor_active_cb"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              style={{ width: '1.2rem', height: '1.2rem' }}
            />
            <label htmlFor="counselor_active_cb" style={{ margin: 0, cursor: 'pointer', fontWeight: 700 }}>
              Active on Roster & TV
            </label>
          </div>
          {err && <div className="modal-err-box"><i className="fas fa-circle-exclamation" /> {err}</div>}
          <div className="modal-btn-row">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? <><i className="fas fa-spinner fa-spin" /> Saving…</> : <><i className="fas fa-check" /> Update Counselor</>}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─── Custom Count & 1-Time Daily Rechange Modal ─── */
function CustomCountModal({ counselor, token, onDone, onClose }) {
  const [statusCode, setStatusCode] = useState('sale_closed');
  const [count, setCount] = useState(counselor?.sales_today || 0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [success, setSuccess] = useState('');

  const statusOptions = [
    { code: 'sale_closed', label: 'Sales Closed', icon: 'fa-trophy', color: '#059669', current: counselor.sales_today || 0 },
    { code: 'l1_selected', label: 'L1 Selected', icon: 'fa-clipboard-check', color: '#7c3aed', current: counselor.l1_today || 0 },
    { code: 'l2_selected', label: 'L2 Selected', icon: 'fa-award', color: '#c026d3', current: counselor.l2_today || 0 },
    { code: 'interested', label: 'Interested', icon: 'fa-thumbs-up', color: '#2563eb', current: counselor.interested_today || 0 },
    { code: 'follow_up', label: 'Follow-ups', icon: 'fa-calendar-day', color: '#d97706', current: counselor.followup_today || 0 },
  ];

  const currentOpt = statusOptions.find((s) => s.code === statusCode);
  const isAdjustmentUsed = counselor?.adjustment_used?.[statusCode];

  function handleStatusSelect(stCode) {
    setStatusCode(stCode);
    const selectedOpt = statusOptions.find((s) => s.code === stCode);
    setCount(selectedOpt ? selectedOpt.current : 0);
    setErr('');
    setSuccess('');
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setSuccess('');
    try {
      const res = await api(`/api/tl/counselors/${counselor.id}/custom-count`, {
        method: 'POST',
        token,
        body: {
          status_code: statusCode,
          count: Number(count),
        },
      });
      setSuccess(res.message);
      setTimeout(() => {
        onDone();
      }, 1200);
    } catch (ex) {
      setErr(ex.message || 'Failed to adjust count');
    }
    setBusy(false);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modern-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-title">
            <i className="fas fa-calculator text-primary"></i>
            <h3>Set Batch Count: {counselor.name}</h3>
          </div>
          <button className="modal-close-btn" onClick={onClose}>×</button>
        </div>

        <div className="custom-count-status-selector">
          {statusOptions.map((opt) => (
            <button
              key={opt.code}
              type="button"
              className={`status-chip-btn ${statusCode === opt.code ? 'active' : ''}`}
              style={{ '--chip-color': opt.color }}
              onClick={() => handleStatusSelect(opt.code)}
            >
              <i className={`fas ${opt.icon}`}></i>
              <span>{opt.label}</span>
              <span className="chip-cur-badge">{opt.current}</span>
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="modern-modal-form" style={{ marginTop: '1rem' }}>
          <div className="count-stepper-box">
            <div className="stepper-label">
              <span>Active Batch Total Count for <b>{currentOpt?.label}</b>:</span>
              <span className="current-sub">Current: <b>{currentOpt?.current}</b></span>
            </div>
            <div className="stepper-input-row">
              <button
                type="button"
                className="btn-stepper minus"
                onClick={() => setCount((c) => Math.max(0, Number(c) - 1))}
              >
                <i className="fas fa-minus"></i>
              </button>
              <input
                type="number"
                min="0"
                max="500"
                className="stepper-field"
                value={count}
                onChange={(e) => setCount(Math.max(0, parseInt(e.target.value) || 0))}
                required
              />
              <button
                type="button"
                className="btn-stepper plus"
                onClick={() => setCount((c) => Number(c) + 1)}
              >
                <i className="fas fa-plus"></i>
              </button>
            </div>
          </div>

          <div className="rechange-guard-banner info">
            <i className="fas fa-shield-halved"></i>
            <div>
              <b>Team Leader Multi-Edit Enabled</b>
              <p>
                Team Leaders can update active batch counts multiple times as needed. Counselors remain limited to 1 adjustment per day.
              </p>
            </div>
          </div>

          {err && <div className="modal-err-box"><i className="fas fa-circle-exclamation" /> {err}</div>}
          {success && <div className="modal-success-box"><i className="fas fa-circle-check" /> {success}</div>}

          <div className="modal-btn-row">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? <><i className="fas fa-spinner fa-spin" /> Saving…</> : <><i className="fas fa-save" /> Apply Batch Count</>}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─── Team Reports & EOD Analytics Modal ─── */
function TeamReportsModal({ token, onClose }) {
  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [fromDate, setFromDate] = useState(todayStr);
  const [toDate, setToDate] = useState(todayStr);
  const [counselorHistory, setCounselorHistory] = useState(null);
  const [loadingCounselor, setLoadingCounselor] = useState(false);

  useEffect(() => {
    setLoading(true);
    api(`/api/tl/reports/summary?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`, { token })
      .then(setData)
      .catch((e) => alert(e.message))
      .finally(() => setLoading(false));
  }, [token, fromDate, toDate]);

  async function openCounselorHistory(tcId) {
    setLoadingCounselor(true);
    try {
      const res = await api(`/api/tl/counselors/${tcId}/history`, { token });
      setCounselorHistory(res);
    } catch (e) {
      alert(e.message || 'Failed to load counselor history');
    }
    setLoadingCounselor(false);
  }

  async function downloadCsv() {
    setDownloading(true);
    try {
      const res = await fetch(`/api/tl/reports/export.csv?from=${encodeURIComponent(fromDate)}&to=${encodeURIComponent(toDate)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'CSV export failed');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `team_sales_${fromDate}_to_${toDate}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      alert(e.message || 'Failed to download CSV');
    }
    setDownloading(false);
  }

  function setQuickRange(type) {
    if (type === 'today') {
      setFromDate(todayStr);
      setToDate(todayStr);
    } else if (type === '7d') {
      const d = new Date(Date.now() - 6 * 86400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      setFromDate(d);
      setToDate(todayStr);
    } else if (type === 'month') {
      setFromDate(todayStr.slice(0, 8) + '01');
      setToDate(todayStr);
    } else if (type === 'all') {
      setFromDate('2026-01-01');
      setToDate(todayStr);
    }
  }

  function copyWhatsApp() {
    if (!data?.whatsapp_text) return;
    navigator.clipboard.writeText(data.whatsapp_text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    });
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="reports-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-title">
            <i className="fas fa-chart-line text-primary"></i>
            <h3>Floor Leadership Report Center</h3>
          </div>
          <button className="modal-close-btn" onClick={onClose}>×</button>
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: '3rem' }}>
            <i className="fas fa-spinner fa-spin" style={{ fontSize: '2rem', color: '#2563eb' }} />
            <p>Compiling team intelligence…</p>
          </div>
        ) : counselorHistory ? (
          <div className="reports-modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <h4 style={{ margin: 0, color: '#0f172a' }}>
                  {counselorHistory.counselor.name} ({counselorHistory.counselor.employee_code})
                </h4>
                <span className="muted small">
                  Program: {counselorHistory.counselor.program_name || 'N/A'} · Lifetime Sales: <b>{counselorHistory.lifetime.total_sales}</b>
                </span>
              </div>
              <button type="button" className="btn-secondary small" onClick={() => setCounselorHistory(null)}>
                <i className="fas fa-arrow-left" /> Back to Team Report
              </button>
            </div>

            <div className="reports-kpi-grid">
              <div className="rep-kpi-card sales">
                <span className="lbl">Lifetime Sales</span>
                <span className="num">{counselorHistory.lifetime.total_sales}</span>
              </div>
              <div className="rep-kpi-card l1">
                <span className="lbl">Lifetime L1</span>
                <span className="num">{counselorHistory.lifetime.total_l1}</span>
              </div>
              <div className="rep-kpi-card l2">
                <span className="lbl">Lifetime L2</span>
                <span className="num">{counselorHistory.lifetime.total_l2}</span>
              </div>
              <div className="rep-kpi-card callers">
                <span className="lbl">Total Updates</span>
                <span className="num">{counselorHistory.lifetime.total_updates}</span>
              </div>
            </div>

            <div>
              <h5 style={{ margin: '0.2rem 0 0.5rem', color: '#334155' }}>Batch-Wise Sales Breakdown</h5>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.5rem' }}>
                {counselorHistory.batches.map((b) => (
                  <div key={b.batch_id} style={{ background: '#f8fafc', border: `1.5px solid ${b.active ? '#3b82f6' : '#e2e8f0'}`, borderRadius: '0.65rem', padding: '0.65rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{b.batch_name}</strong>
                      <span className="muted small">{b.active ? '● Active' : 'Completed'}</span>
                    </div>
                    <div className="muted small">{b.start_date || 'N/A'}{b.end_date ? ` → ${b.end_date}` : ''}</div>
                    <div style={{ marginTop: '0.35rem', fontSize: '0.82rem', fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#059669' }}>Sales: {b.sales}</span>
                      <span>L1: {b.l1}</span>
                      <span>L2: {b.l2}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <h5 style={{ margin: '0.2rem 0 0.5rem', color: '#334155' }}>Historical Activity Log ({counselorHistory.events.length})</h5>
              <div style={{ maxHeight: '210px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '0.6rem', padding: '0.4rem' }}>
                {counselorHistory.events.map((ev) => (
                  <div key={ev.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.35rem 0.5rem', borderBottom: '1px solid #f1f5f9', fontSize: '0.82rem' }}>
                    <span>
                      <span style={{ color: ev.status_color, fontWeight: 700 }}>{ev.status_label}</span>
                      {ev.batch_name ? <span className="muted"> · [{ev.batch_name}]</span> : null}
                      {ev.lead_ref ? <span className="muted"> ({ev.lead_ref})</span> : null}
                    </span>
                    <span className="muted">{ev.business_date}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="reports-modal-body">
            {/* Quick Date Range Filter */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.75rem', padding: '0.55rem 0.75rem', background: '#f8fafc', borderRadius: '0.7rem', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                <button type="button" className="btn-secondary small" onClick={() => setQuickRange('today')}>Today</button>
                <button type="button" className="btn-secondary small" onClick={() => setQuickRange('7d')}>Last 7 Days</button>
                <button type="button" className="btn-secondary small" onClick={() => setQuickRange('month')}>This Month</button>
                <button type="button" className="btn-secondary small" onClick={() => setQuickRange('all')}>All Time History</button>
              </div>
              <span className="muted small" style={{ fontWeight: 700 }}>
                Showing: {data?.date || `${fromDate} → ${toDate}`}
              </span>
            </div>
            {/* KPI Cards */}
            <div className="reports-kpi-grid">
              <div className="rep-kpi-card sales">
                <span className="lbl">Team Sales Closed</span>
                <span className="num">{data?.totals?.sales ?? 0}</span>
                <span className="sub">Pushed live to 108" TV</span>
              </div>
              <div className="rep-kpi-card l1">
                <span className="lbl">L1 Selected</span>
                <span className="num">{data?.totals?.l1 ?? 0}</span>
                <span className="sub">Candidates cleared L1</span>
              </div>
              <div className="rep-kpi-card l2">
                <span className="lbl">L2 Selected</span>
                <span className="num">{data?.totals?.l2 ?? 0}</span>
                <span className="sub">Final selections</span>
              </div>
              <div className="rep-kpi-card callers">
                <span className="lbl">Active Calling Roster</span>
                <span className="num">{data?.totals?.active_callers ?? 0} / {data?.totals?.total_callers ?? 0}</span>
                <span className="sub">Logged calls today</span>
              </div>
            </div>

            {/* Daily Sales Trend Graph */}
            <div className="hourly-velocity-box">
              <div className="sec-header">
                <i className="fas fa-calendar-days text-primary"></i>
                <b>Daily Sales Trend</b>
              </div>
              <div className="velocity-bars-row">
                {(data?.daily_sales || []).map((d) => {
                  const maxSales = Math.max(1, ...(data?.daily_sales || []).map((x) => x.count));
                  const pct = Math.round((d.count / maxSales) * 100);
                  return (
                    <div key={d.date} className="v-bar-col" title={`${d.date}: ${d.count} sales`}>
                      <span className="v-bar-num">{d.count > 0 ? d.count : ''}</span>
                      <div className="v-bar-track">
                        <div className="v-bar-fill" style={{ height: `${pct}%`, background: d.count > 0 ? '#10b981' : '#e2e8f0' }} />
                      </div>
                      <span className="v-bar-label">{d.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Counselor Table */}
            <div className="rep-table-wrap">
              <div className="sec-header">
                <i className="fas fa-users text-primary"></i>
                <b>Counselor Performance Breakdown</b>
              </div>
              <table className="rep-table">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Counselor</th>
                    <th>Program</th>
                    <th>Sales</th>
                    <th>L1</th>
                    <th>L2</th>
                    <th>Interested</th>
                    <th>Follow-ups</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.members?.map((m, idx) => (
                    <tr key={m.id} className={m.sales > 0 ? 'row-has-sale' : ''}>
                      <td>
                        <span className={`rank-pill ${idx === 0 && m.sales > 0 ? 'first' : ''}`}>#{idx + 1}</span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          <Avatar p={m} size="2.2rem" />
                          <div>
                            <div style={{ fontWeight: 800 }}>{m.name}</div>
                            <div className="muted small">{m.employee_code}</div>
                          </div>
                        </div>
                      </td>
                      <td><span className="prog-tag">{m.program_name || 'General'}</span></td>
                      <td><span className="badge-sales">{m.sales}</span></td>
                      <td><b>{m.l1}</b></td>
                      <td><b>{m.l2}</b></td>
                      <td>{m.interested}</td>
                      <td>{m.followup}</td>
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          <b>{m.total_updates}</b>
                          <button
                            type="button"
                            className="btn-secondary small"
                            style={{ padding: '0.15rem 0.45rem', fontSize: '0.72rem' }}
                            disabled={loadingCounselor}
                            onClick={() => openCounselorHistory(m.id)}
                            title="View counselor's batch-wise & historical sales"
                          >
                            History
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Actions: WhatsApp + CSV Export */}
            <div className="rep-actions-bar">
              <button className="btn-whatsapp" onClick={copyWhatsApp}>
                <i className={`fas ${copied ? 'fa-check' : 'fa-share-nodes'}`}></i>
                <span>{copied ? 'Copied WhatsApp EOD Summary!' : '1-Click Copy WhatsApp EOD Summary'}</span>
              </button>

              <div className="csv-export-group">
                <div className="date-input-wrap">
                  <label>From:</label>
                  <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
                </div>
                <div className="date-input-wrap">
                  <label>To:</label>
                  <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
                </div>
                <button
                  type="button"
                  onClick={downloadCsv}
                  disabled={downloading}
                  className="btn-export-csv"
                >
                  <i className={`fas ${downloading ? 'fa-spinner fa-spin' : 'fa-file-csv'}`}></i> {downloading ? 'Downloading…' : 'Download CSV'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ─── Live Floor Broadcast Modal ─── */
function FloorBroadcastModal({ token, onClose }) {
  const [message, setMessage] = useState('');
  const [style, setStyle] = useState('fire');
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/api/tl/broadcast', {
        method: 'POST',
        token,
        body: { message: message.trim(), style, active: !!message.trim() },
      });
      setSuccess('Broadcasted live to 108" TV!');
      setTimeout(onClose, 1200);
    } catch (ex) {
      alert(ex.message || 'Broadcast failed');
    }
    setBusy(false);
  }

  async function clearBroadcast() {
    setBusy(true);
    try {
      await api('/api/tl/broadcast', {
        method: 'POST',
        token,
        body: { message: '', style: 'fire', active: false },
      });
      setSuccess('Broadcast cleared from TV.');
      setTimeout(onClose, 1000);
    } catch (ex) {
      alert(ex.message);
    }
    setBusy(false);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modern-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-title">
            <i className="fas fa-bullhorn text-amber"></i>
            <h3>Floor Broadcast to 108" TV</h3>
          </div>
          <button className="modal-close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={submit} className="modern-modal-form">
          <p className="muted small">
            Display a live marquee announcement across the 108" TV screen to motivate callers or announce floor targets.
          </p>
          <div className="form-group">
            <label>Announcement Text</label>
            <input
              type="text"
              placeholder="e.g. ⚡ Final 45 mins! 3 sales needed for team cash bonus!"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="form-group">
            <label>Banner Theme</label>
            <div style={{ display: 'flex', gap: '0.6rem' }}>
              <button
                type="button"
                className={`style-pill ${style === 'fire' ? 'active' : ''}`}
                onClick={() => setStyle('fire')}
              >
                🔥 Fire Gold
              </button>
              <button
                type="button"
                className={`style-pill ${style === 'info' ? 'active' : ''}`}
                onClick={() => setStyle('info')}
              >
                ℹ️ Corporate Blue
              </button>
              <button
                type="button"
                className={`style-pill ${style === 'success' ? 'active' : ''}`}
                onClick={() => setStyle('success')}
              >
                🎉 Victory Green
              </button>
            </div>
          </div>
          {success && <div className="modal-success-box"><i className="fas fa-check" /> {success}</div>}
          <div className="modal-btn-row">
            <button type="button" className="btn-danger small" onClick={clearBroadcast} disabled={busy}>
              Clear Ticker
            </button>
            <button type="submit" className="btn-primary" disabled={busy || !message.trim()}>
              {busy ? <><i className="fas fa-spinner fa-spin" /> Pushing…</> : <><i className="fas fa-broadcast-tower" /> Push to TV</>}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─── Self-Service Change PIN Modal ─── */
function ChangePinModal({ token, onClose }) {
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [success, setSuccess] = useState('');

  async function submit(e) {
    e.preventDefault();
    if (newPin !== confirmPin) { setErr('New PIN and Confirm PIN do not match'); return; }
    if (newPin.length < 4 || newPin.length > 10) { setErr('PIN must be 4 to 10 digits'); return; }
    setBusy(true);
    setErr('');
    try {
      await api('/api/auth/change-pin', {
        method: 'POST',
        token,
        body: { current_pin: currentPin, new_pin: newPin },
      });
      setSuccess('PIN changed successfully! Use your new PIN on your next sign-in.');
      setTimeout(onClose, 1500);
    } catch (ex) {
      setErr(ex.message || 'Failed to change PIN');
    }
    setBusy(false);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modern-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-title">
            <i className="fas fa-key text-primary"></i>
            <h3>Change Security PIN</h3>
          </div>
          <button className="modal-close-btn" onClick={onClose}>×</button>
        </div>
        <form onSubmit={submit} className="modern-modal-form">
          <div className="form-group">
            <label>Current PIN (Default: 111111)</label>
            <input
              type="password"
              inputMode="numeric"
              placeholder="Current PIN"
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div className="form-group">
            <label>New Secret PIN (4–10 digits)</label>
            <input
              type="password"
              inputMode="numeric"
              placeholder="New PIN"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              required
            />
          </div>
          <div className="form-group">
            <label>Confirm New PIN</label>
            <input
              type="password"
              inputMode="numeric"
              placeholder="Repeat New PIN"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value)}
              required
            />
          </div>
          {err && <div className="modal-err-box"><i className="fas fa-circle-exclamation" /> {err}</div>}
          {success && <div className="modal-success-box"><i className="fas fa-check" /> {success}</div>}
          <div className="modal-btn-row">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? <><i className="fas fa-spinner fa-spin" /> Saving…</> : <><i className="fas fa-check" /> Update PIN</>}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─── Batch Management & Program Target Modal ─── */
function BatchManagementModal({ token, programs, onDone, onClose }) {
  const [batches, setBatches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [success, setSuccess] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [showCreateProg, setShowCreateProg] = useState(false);
  const [editingProgId, setEditingProgId] = useState(null);
  const [editTargetValue, setEditTargetValue] = useState('');
  const [editBatchName, setEditBatchName] = useState('');
  const [batchView, setBatchView] = useState('active'); // 'active' | 'history'
  const [historyDetail, setHistoryDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  // Create program form
  const [newProgName, setNewProgName] = useState('');
  const [newProgBatchName, setNewProgBatchName] = useState('Batch 1');
  const [newProgTarget, setNewProgTarget] = useState(50);

  async function openBatchHistory(batchId) {
    setLoadingDetail(true);
    setErr('');
    try {
      const data = await api(`/api/tl/batches/${batchId}/history`, { token });
      setHistoryDetail(data);
    } catch (ex) {
      setErr(ex.message || 'Failed to load batch historical data');
    }
    setLoadingDetail(false);
  }

  // Create batch form
  const [selectedProgId, setSelectedProgId] = useState('');
  const [batchName, setBatchName] = useState('');
  const [batchTarget, setBatchTarget] = useState(50);
  const [setActive, setSetActive] = useState(true);
  const [saving, setSaving] = useState(false);

  function suggestNextBatchName(progId, batchList = batches) {
    const active = batchList.find((b) => String(b.program_id) === String(progId) && b.active === 1);
    const baseName = active?.name || '';
    const match = baseName.match(/^(.*?)(\d+)\s*$/);
    if (match) {
      const nextNum = String(Number(match[2]) + 1).padStart(match[2].length, '0');
      return `${match[1]}${nextNum}`;
    }
    return 'Batch 2';
  }

  async function loadBatches() {
    setLoading(true);
    try {
      const data = await api('/api/tl/batches', { token });
      setBatches(data || []);
    } catch (e) {
      setErr(e.message || 'Failed to load batches');
    }
    setLoading(false);
  }

  useEffect(() => {
    loadBatches();
  }, []);

  useEffect(() => {
    if (!selectedProgId && programs.length > 0) {
      setSelectedProgId(programs[0].id);
    }
  }, [programs, selectedProgId]);

  async function handleCreate(e) {
    e.preventDefault();
    if (saving) return;
    if (!selectedProgId || !batchName.trim()) {
      setErr('Please select a program and enter a batch name');
      return;
    }
    setSaving(true);
    setErr('');
    setSuccess('');
    try {
      const res = await api('/api/tl/batches', {
        method: 'POST',
        token,
        body: {
          program_id: Number(selectedProgId),
          name: batchName.trim(),
          target: Number(batchTarget) || 0,
          set_active: setActive,
        },
      });
      setSuccess(res.message);
      setBatchName('');
      setShowCreate(false);
      await loadBatches();
      onDone();
    } catch (ex) {
      setErr(ex.message || 'Failed to create batch');
    }
    setSaving(false);
  }

  async function handleCreateProgram(e) {
    e.preventDefault();
    if (saving) return;
    if (!newProgName.trim()) {
      setErr('Please enter a program name');
      return;
    }
    setSaving(true);
    setErr('');
    setSuccess('');
    try {
      const res = await api('/api/tl/programs', {
        method: 'POST',
        token,
        body: {
          name: newProgName.trim(),
          batch_name: newProgBatchName.trim() || 'Batch 1',
          target: Number(newProgTarget) || 0,
        },
      });
      setSuccess(res.message);
      setNewProgName('');
      setNewProgBatchName('Batch 1');
      setShowCreateProg(false);
      await loadBatches();
      onDone();
    } catch (ex) {
      setErr(ex.message || 'Failed to create program');
    }
    setSaving(false);
  }

  async function handleQuickTargetSave(progId) {
    if (saving) return;
    if (!editTargetValue || isNaN(Number(editTargetValue))) return;
    setSaving(true);
    setErr('');
    try {
      const res = await api(`/api/tl/programs/${progId}/batch-target`, {
        method: 'POST',
        token,
        body: {
          target: Number(editTargetValue),
          batch_name: editBatchName.trim() || undefined,
        },
      });
      setSuccess(res.message);
      setEditingProgId(null);
      await loadBatches();
      onDone();
    } catch (ex) {
      setErr(ex.message || 'Failed to update target');
    }
    setSaving(false);
  }

  async function handleDeleteBatch(b) {
    if (saving || !b?.id) return;
    if (!window.confirm(`Delete batch "${b.name}" for ${b.program_name || 'this program'}? This cannot be undone.`)) return;
    setSaving(true);
    setErr('');
    setSuccess('');
    try {
      const res = await api(`/api/tl/batches/${b.id}`, {
        method: 'DELETE',
        token,
      });
      setSuccess(res.message);
      setHistoryDetail(null);
      await loadBatches();
      onDone();
    } catch (ex) {
      setErr(ex.message || 'Failed to delete batch');
    }
    setSaving(false);
  }

  async function handleTogglePauseProgram(p) {
    if (saving || !p?.id) return;
    const nextPaused = !p.paused;
    const confirmMsg = nextPaused
      ? `Pause "${p.name}" on the TV dashboard? Backend sales will continue normally, and you can resume it when it goes live.`
      : `Resume "${p.name}" on the TV dashboard? It will immediately reappear in TV totals and rankings.`;
    if (!window.confirm(confirmMsg)) return;
    setSaving(true);
    setErr('');
    setSuccess('');
    try {
      const res = await api(`/api/tl/programs/${p.id}/pause`, {
        method: 'PATCH',
        token,
        body: { paused: nextPaused },
      });
      setSuccess(res.message);
      await loadBatches();
      onDone();
    } catch (ex) {
      setErr(ex.message || 'Failed to update program pause status');
    }
    setSaving(false);
  }

  async function handleDeleteProgram(p) {
    if (saving || !p?.id) return;
    if (!window.confirm(`Remove program "${p.name}" from your active team? Historical sales data will be preserved.`)) return;
    setSaving(true);
    setErr('');
    setSuccess('');
    try {
      const res = await api(`/api/tl/programs/${p.id}`, {
        method: 'DELETE',
        token,
      });
      setSuccess(res.message);
      setEditingProgId(null);
      await loadBatches();
      onDone();
    } catch (ex) {
      setErr(ex.message || 'Failed to remove program');
    }
    setSaving(false);
  }

  // Deduplicated active programs & active batches
  const uniquePrograms = Array.from(new Map(programs.map((p) => [p.id, p])).values());
  const activeBatches = batches.filter((b) => b.active === 1);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modern-modal-card" style={{ maxWidth: '48rem', maxHeight: '90vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-title">
            <i className="fas fa-layer-group text-primary"></i>
            <h3>Batch Targets & Cohort Management</h3>
          </div>
          <button className="modal-close-btn" onClick={onClose}>×</button>
        </div>

        <div className="tl-batch-modal-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '0.8rem 0', gap: '0.6rem', flexWrap: 'wrap' }}>
          <p className="muted" style={{ margin: 0, fontSize: '0.9rem', flex: '1 1 220px' }}>
            Manage programs, batch numbers &amp; targets for your team. Creating a new active batch resets live team counters to 0.
          </p>
          <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-secondary small"
              onClick={() => { setShowCreateProg(!showCreateProg); setShowCreate(false); setErr(''); setSuccess(''); }}
            >
              <i className={`fas ${showCreateProg ? 'fa-minus' : 'fa-folder-plus'}`}></i> {showCreateProg ? 'Close' : 'New Program'}
            </button>
            <button
              type="button"
              className="btn-primary small"
              onClick={() => {
                const nextOpen = !showCreate;
                setShowCreate(nextOpen);
                setShowCreateProg(false);
                setErr('');
                setSuccess('');
                if (nextOpen && selectedProgId) setBatchName(suggestNextBatchName(selectedProgId));
              }}
            >
              <i className={`fas ${showCreate ? 'fa-minus' : 'fa-plus'}`}></i> {showCreate ? 'Close' : 'New Batch'}
            </button>
          </div>
        </div>

        {err && <div className="modal-err-box"><i className="fas fa-circle-exclamation" /> {err}</div>}
        {success && <div className="modal-success-box"><i className="fas fa-circle-check" /> {success}</div>}

        {/* Create New Program Form */}
        {showCreateProg && (
          <form onSubmit={handleCreateProgram} className="modern-modal-form" style={{ background: '#eff6ff', padding: '1rem', borderRadius: '0.9rem', border: '1.5px solid #bfdbfe', marginBottom: '1rem' }}>
            <h4 style={{ margin: '0 0 0.8rem', color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <i className="fas fa-folder-plus text-primary"></i> Add New Team Program
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.8rem' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label>Program Name *</label>
                <input
                  type="text"
                  placeholder="e.g. Axis Ops"
                  value={newProgName}
                  onChange={(e) => setNewProgName(e.target.value)}
                  required
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label>Initial Batch Number / Name</label>
                <input
                  type="text"
                  placeholder="e.g. Batch 1"
                  value={newProgBatchName}
                  onChange={(e) => setNewProgBatchName(e.target.value)}
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label>Batch Sales Target</label>
                <input
                  type="number"
                  min="1"
                  max="5000"
                  value={newProgTarget}
                  onChange={(e) => setNewProgTarget(e.target.value)}
                  required
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.8rem' }}>
              <button type="button" className="btn-secondary" onClick={() => setShowCreateProg(false)}>Cancel</button>
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? <><i className="fas fa-spinner fa-spin" /> Creating…</> : <><i className="fas fa-check" /> Create Program</>}
              </button>
            </div>
          </form>
        )}

        {/* Create Batch Collapsible Form */}
        {showCreate && (
          <form onSubmit={handleCreate} className="modern-modal-form" style={{ background: '#f8fafc', padding: '1rem', borderRadius: '0.9rem', border: '1.5px solid #e2e8f0', marginBottom: '1rem' }}>
            <h4 style={{ margin: '0 0 0.8rem', color: '#0f172a', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <i className="fas fa-sparkles text-primary"></i> Create New Program Batch
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.8rem' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label>Program</label>
                <select
                  value={selectedProgId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setSelectedProgId(pid);
                    setBatchName(suggestNextBatchName(pid));
                  }}
                  required
                >
                  {uniquePrograms.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label>Batch Name / Code</label>
                <input
                  type="text"
                  placeholder="e.g. Batch 102, Nov Cohort"
                  value={batchName}
                  onChange={(e) => setBatchName(e.target.value)}
                  required
                />
              </div>
              <div className="form-group" style={{ margin: 0 }}>
                <label>Batch Sales Target</label>
                <input
                  type="number"
                  min="1"
                  max="5000"
                  value={batchTarget}
                  onChange={(e) => setBatchTarget(e.target.value)}
                  required
                />
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '0.8rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.9rem', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={setActive}
                  onChange={(e) => setSetActive(e.target.checked)}
                />
                <span>Set as current active batch (resets live team data for fresh leads)</span>
              </label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button type="button" className="btn-secondary" onClick={() => setShowCreate(false)}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={saving}>
                  {saving ? <><i className="fas fa-spinner fa-spin" /> Saving…</> : <><i className="fas fa-check" /> Create & Activate Batch</>}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* View Tabs: Active Programs vs All Batches Historical Data */}
        <div className="modern-segmented-tabs">
          <button
            type="button"
            className={`modern-tab-btn ${batchView === 'active' ? 'active' : ''}`}
            onClick={() => { setBatchView('active'); setHistoryDetail(null); }}
          >
            <i className="fas fa-bolt" /> Active Batches ({activeBatches.length})
          </button>
          <button
            type="button"
            className={`modern-tab-btn ${batchView === 'history' ? 'active' : ''}`}
            onClick={() => { setBatchView('history'); setHistoryDetail(null); }}
          >
            <i className="fas fa-clock-rotate-left" /> All Batches Historical Data ({batches.length})
          </button>
        </div>

        {/* Batches Table / Program Target List */}
        {loading ? (
          <div style={{ textAlign: 'center', padding: '2rem' }}>
            <i className="fas fa-spinner fa-spin" style={{ fontSize: '1.8rem', color: '#2563eb' }} />
            <p>Loading batches…</p>
          </div>
        ) : batchView === 'history' ? (
          historyDetail ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div>
                  <h4 style={{ margin: 0, color: '#0f172a' }}>
                    {historyDetail.batch.program_name} — {historyDetail.batch.name}
                  </h4>
                  <span className="muted small">
                    {historyDetail.batch.start_date || 'N/A'} → {historyDetail.batch.active ? 'Present (Active)' : (historyDetail.batch.end_date || 'Completed')}
                  </span>
                </div>
                <button type="button" className="btn-secondary small" onClick={() => setHistoryDetail(null)}>
                  <i className="fas fa-arrow-left" /> Back to All Batches
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(105px, 1fr))', gap: '0.5rem' }}>
                <div style={{ background: '#ecfdf5', padding: '0.6rem', borderRadius: '0.6rem', textAlign: 'center' }}>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#059669' }}>{historyDetail.summary.sales} / {historyDetail.batch.target}</div>
                  <div className="muted small">Sales / Target</div>
                </div>
                <div style={{ background: '#f5f3ff', padding: '0.6rem', borderRadius: '0.6rem', textAlign: 'center' }}>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#7c3aed' }}>{historyDetail.summary.l1}</div>
                  <div className="muted small">L1 Selected</div>
                </div>
                <div style={{ background: '#fdf4ff', padding: '0.6rem', borderRadius: '0.6rem', textAlign: 'center' }}>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#c026d3' }}>{historyDetail.summary.l2}</div>
                  <div className="muted small">L2 Selected</div>
                </div>
                <div style={{ background: '#eff6ff', padding: '0.6rem', borderRadius: '0.6rem', textAlign: 'center' }}>
                  <div style={{ fontSize: '1.25rem', fontWeight: 800, color: '#2563eb' }}>{historyDetail.summary.total_updates}</div>
                  <div className="muted small">Total Updates</div>
                </div>
              </div>

              <div>
                <h5 style={{ margin: '0.2rem 0 0.5rem', color: '#334155' }}>Counselor Performance in This Batch</h5>
                {historyDetail.counselors.length === 0 ? (
                  <p className="muted small">No activity recorded in this batch yet.</p>
                ) : (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
                      <thead>
                        <tr style={{ borderBottom: '2px solid #e2e8f0', textAlign: 'left', color: '#64748b' }}>
                          <th style={{ padding: '0.4rem' }}>Counselor</th>
                          <th style={{ padding: '0.4rem' }}>Sales</th>
                          <th style={{ padding: '0.4rem' }}>L1</th>
                          <th style={{ padding: '0.4rem' }}>L2</th>
                          <th style={{ padding: '0.4rem' }}>Updates</th>
                        </tr>
                      </thead>
                      <tbody>
                        {historyDetail.counselors.map((c) => (
                          <tr key={c.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '0.45rem', fontWeight: 700 }}>{c.name} <span className="muted small">({c.employee_code})</span></td>
                            <td style={{ padding: '0.45rem', fontWeight: 800, color: '#059669' }}>{c.sales}</td>
                            <td style={{ padding: '0.45rem' }}>{c.l1}</td>
                            <td style={{ padding: '0.45rem' }}>{c.l2}</td>
                            <td style={{ padding: '0.45rem' }}>{c.total_updates}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {historyDetail.events.length > 0 && (
                <div>
                  <h5 style={{ margin: '0.2rem 0 0.5rem', color: '#334155' }}>Batch Event Log ({historyDetail.events.length})</h5>
                  <div style={{ maxHeight: '180px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '0.6rem', padding: '0.4rem' }}>
                    {historyDetail.events.map((ev) => (
                      <div key={ev.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.35rem 0.5rem', borderBottom: '1px solid #f1f5f9', fontSize: '0.8rem' }}>
                        <span>
                          <b>{ev.telecaller_name}</b> · <span style={{ color: ev.status_color, fontWeight: 700 }}>{ev.status_label}</span>
                          {ev.lead_ref ? <span className="muted"> ({ev.lead_ref})</span> : null}
                        </span>
                        <span className="muted">{ev.business_date}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {batches.length === 0 ? (
                <p className="muted" style={{ textAlign: 'center', padding: '1.5rem' }}>No batches found for your team programs.</p>
              ) : (
                batches.map((b) => {
                  const pct = Math.min(100, Math.round(((b.sales || 0) / (b.target || 1)) * 100));
                  return (
                    <div key={b.id} className="tl-batch-prog-card" style={{ alignItems: 'center' }}>
                      <div className="tl-batch-prog-info">
                        <div className="tl-batch-prog-title">
                          {b.program_name} — <span style={{ color: '#2563eb' }}>{b.name}</span>
                        </div>
                        <div className="tl-batch-prog-meta">
                          <span className={`pill ${b.active ? 'green' : ''}`} style={!b.active ? { background: '#f1f5f9', color: '#475569' } : undefined}>
                            {b.active ? '● Active' : 'Completed'}
                          </span>
                          <span> · {b.start_date || 'N/A'}{b.end_date ? ` → ${b.end_date}` : ''}</span>
                        </div>
                      </div>
                      <div className="tl-batch-prog-progress">
                        <div className="tl-batch-prog-progress-labels">
                          <span>Sales: <b>{b.sales || 0}</b> / {b.target} · L1: {b.l1_count || 0} · L2: {b.l2_count || 0}</span>
                          <span className="tl-batch-prog-pct">{pct}%</span>
                        </div>
                        <div className="tl-batch-progress-track">
                          <div className="tl-batch-progress-fill" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                      <div className="tl-batch-prog-actions">
                        <button
                          type="button"
                          className="btn-secondary small"
                          disabled={loadingDetail}
                          onClick={() => openBatchHistory(b.id)}
                        >
                          <i className="fas fa-chart-bar" /> Details
                        </button>
                        <button
                          type="button"
                          className="btn-danger small"
                          disabled={saving}
                          onClick={() => handleDeleteBatch(b)}
                          title="Delete this batch"
                        >
                          <i className="fas fa-trash" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #f1f5f9', paddingBottom: '0.5rem' }}>
              <span style={{ fontWeight: 800, fontSize: '0.95rem', color: '#475569' }}>Active Program Batches ({activeBatches.length})</span>
              <span style={{ fontSize: '0.8rem', color: '#64748b' }}>Click target to quickly edit</span>
            </div>

            {uniquePrograms.map((p) => {
              const activeB = batches.find((b) => b.program_id === p.id && b.active === 1);
              const bSales = activeB ? activeB.sales : 0;
              const bTarget = activeB ? activeB.target : (p.daily_target || 50);
              const pct = Math.min(100, Math.round((bSales / (bTarget || 1)) * 100));
              const isEditing = editingProgId === p.id;

              return (
                <div key={p.id} className="tl-batch-prog-card" style={p.paused ? { background: '#fffbeb', borderColor: '#fcd34d' } : undefined}>
                  <div className="tl-batch-prog-info">
                    <div className="tl-batch-prog-title" style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                      <span>{p.name}</span>
                      {p.paused ? (
                        <span className="pill amber" style={{ fontSize: '0.7rem', padding: '0.15rem 0.5rem' }}>
                          <i className="fas fa-pause"></i> Paused on TV
                        </span>
                      ) : null}
                    </div>
                    <div className="tl-batch-prog-meta">
                      <span className="pill blue">
                        <i className="fas fa-layer-group"></i> {activeB?.name || 'Batch 1'}
                      </span>
                      <span>· Started {activeB?.start_date || 'Today'}</span>
                    </div>
                  </div>

                  {/* Target & Sales progress */}
                  <div className="tl-batch-prog-progress">
                    <div className="tl-batch-prog-progress-labels">
                      <span>Batch Sales: <b>{bSales}</b> / {bTarget}</span>
                      <span className="tl-batch-prog-pct">{pct}%</span>
                    </div>
                    <div className="tl-batch-progress-track">
                      <div className="tl-batch-progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>

                  {/* Target Edit & Actions */}
                  <div className="tl-batch-prog-actions">
                    {isEditing ? (
                      <div className="tl-batch-edit-row" style={{ flexWrap: 'wrap', gap: '0.4rem' }}>
                        <input
                          type="text"
                          className="tl-batch-target-input"
                          style={{ width: '7.5rem', textAlign: 'left' }}
                          placeholder="Batch name"
                          value={editBatchName}
                          onChange={(e) => setEditBatchName(e.target.value)}
                          title="Batch Number / Name"
                        />
                        <input
                          type="number"
                          className="tl-batch-target-input"
                          value={editTargetValue}
                          onChange={(e) => setEditTargetValue(e.target.value)}
                          title="Batch Target"
                          autoFocus
                        />
                        <button
                          type="button"
                          className="btn-primary"
                          onClick={() => handleQuickTargetSave(p.id)}
                          disabled={saving}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn-secondary"
                          onClick={() => setEditingProgId(null)}
                        >
                          ✕
                        </button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn-secondary small tl-btn-edit-target"
                          onClick={() => {
                            setEditingProgId(p.id);
                            setEditTargetValue(String(bTarget));
                            setEditBatchName(activeB?.name || 'Batch 1');
                            setErr('');
                            setSuccess('');
                          }}
                          title="Edit batch number/name and target"
                        >
                          <i className="fas fa-pen-to-square" style={{ color: '#2563eb' }}></i>
                          <span>Edit ({activeB?.name || 'Batch 1'} · {bTarget})</span>
                        </button>
                        {activeB?.id && (
                          <button
                            type="button"
                            className="btn-danger small"
                            disabled={saving}
                            onClick={() => handleDeleteBatch({ ...activeB, program_name: p.name })}
                            title="Delete this batch"
                          >
                            <i className="fas fa-trash" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-secondary small"
                          style={p.paused
                            ? { background: '#dcfce7', color: '#166534', border: '1px solid #86efac', fontWeight: 700 }
                            : { background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d', fontWeight: 700 }}
                          disabled={saving}
                          onClick={() => handleTogglePauseProgram(p)}
                          title={p.paused ? `Resume ${p.name} on TV dashboard` : `Pause ${p.name} on TV dashboard`}
                        >
                          <i className={`fas ${p.paused ? 'fa-play' : 'fa-pause'}`} /> {p.paused ? 'Resume TV' : 'Pause TV'}
                        </button>
                        <button
                          type="button"
                          className="btn-danger small"
                          style={{ background: '#fff1f2', color: '#be123c', border: '1px solid #fecdd3' }}
                          disabled={saving}
                          onClick={() => handleDeleteProgram(p)}
                          title={`Remove program ${p.name}`}
                        >
                          <i className="fas fa-folder-minus" /> Remove Program
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="modal-btn-row" style={{ marginTop: '1.2rem' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function Avatar({ p, size = '4.2rem' }) {
  const initials = p.name ? p.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() : '??';
  return p.photo_url ? (
    <img className="tl-avatar-img" style={{ width: size, height: size }} src={p.photo_url} alt={p.name} />
  ) : (
    <div className="tl-avatar-fallback" style={{ width: size, height: size }}>{initials}</div>
  );
}

function Login({ onLogin }) {
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [showDirectory, setShowDirectory] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await api('/api/auth/login', {
        method: 'POST',
        body: { employee_code: code.trim(), pin: pin.trim() },
      });
      onLogin(r);
    } catch (ex) {
      setErr(ex.message || 'Login failed');
    }
    setBusy(false);
  }

  function handleSelectCode(selectedCode) {
    setCode(selectedCode);
    setPin('111111');
  }

  return (
    <div className="modern-auth-wrap">
      {showDirectory && (
        <DirectoryModal
          onSelectCode={handleSelectCode}
          onClose={() => setShowDirectory(false)}
        />
      )}
      <div className="modern-auth-backdrop-glow" />
      <div className="modern-auth-card">
        <div className="auth-brand-badge">
          <i className="fas fa-shield-halved"></i>
          <span>LEADERSHIP ACCESS</span>
        </div>
        <h1 className="auth-title">Team Leader Kiosk</h1>
        <p className="auth-subtitle">Floor dispatch & real-time telecaller performance logging</p>

        <form className="modern-form" onSubmit={submit}>
          <div className="modern-field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label><i className="fas fa-id-badge"></i> Employee Code</label>
              <button
                type="button"
                className="directory-toggle-btn"
                style={{ fontSize: '0.8rem', padding: 0 }}
                onClick={() => setShowDirectory(true)}
              >
                <i className="fas fa-search" /> Look up ID
              </button>
            </div>
            <input
              placeholder="e.g. TL001"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              autoCapitalize="characters"
              autoFocus
              required
            />
          </div>

          <div className="modern-field">
            <label><i className="fas fa-lock"></i> Security PIN (Default: 111111)</label>
            <input
              placeholder="Enter PIN"
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              required
            />
          </div>

          {err && (
            <div className="modern-auth-error">
              <i className="fas fa-circle-exclamation"></i>
              <span>{err}</span>
            </div>
          )}

          <button className="modern-submit-btn" disabled={busy || !code || !pin}>
            {busy ? (
              <span><i className="fas fa-spinner fa-spin"></i> Authenticating…</span>
            ) : (
              <span><i className="fas fa-arrow-right-to-bracket"></i> Sign In to Floor Kiosk</span>
            )}
          </button>
        </form>

        <div style={{ textAlign: 'center', marginTop: '1rem' }}>
          <button
            type="button"
            className="directory-toggle-btn"
            onClick={() => setShowDirectory(true)}
          >
            <i className="fas fa-users-viewfinder"></i> Browse Floor Leadership & Team Directory
          </button>
        </div>

        <div className="modern-auth-footer">
          <a href="/admin"><i className="fas fa-user-gear"></i> Admin Portal</a>
          <span className="dot-sep">•</span>
          <a href="/counselor"><i className="fas fa-headset"></i> Counselor View</a>
          <span className="dot-sep">•</span>
          <a href="/tv" target="_blank" rel="noreferrer"><i className="fas fa-tv"></i> Live TV</a>
        </div>
      </div>
    </div>
  );
}

const STATUS_ICONS = {
  sale_closed: 'fa-trophy',
  interested: 'fa-thumbs-up',
  follow_up: 'fa-calendar-day',
  callback: 'fa-phone-volume',
  l1_selected: 'fa-circle-check',
  l2_selected: 'fa-medal',
};

/* ─── Team Winning Sound Modal ─── */
function TeamSoundModal({ token, onClose }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [tlId, setTlId] = useState(null);
  const [tlName, setTlName] = useState('');
  const [tls, setTls] = useState([]);
  const [saleSound, setSaleSound] = useState('');
  const [customUrl, setCustomUrl] = useState('');
  const [customName, setCustomName] = useState('');
  const [globalSound, setGlobalSound] = useState('bell');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const fileRef = useRef();

  async function loadSound(targetTlId) {
    setLoading(true);
    setErr('');
    try {
      const url = targetTlId ? `/api/tl/sound?tl_id=${targetTlId}` : '/api/tl/sound';
      const data = await api(url, { token });
      setTlId(data.tl_id);
      setTlName(data.tl_name || '');
      if (Array.isArray(data.tls)) setTls(data.tls);
      setSaleSound(data.sale_sound || '');
      setCustomUrl(data.sale_sound_url || '');
      setCustomName(data.sale_sound_name || '');
      setGlobalSound(data.global_sale_sound || 'bell');
    } catch (ex) {
      setErr(ex.message || 'Failed to load team sound settings');
    }
    setLoading(false);
  }

  useEffect(() => {
    loadSound();
  }, [token]);

  async function saveSound(e) {
    e.preventDefault();
    setSaving(true);
    setErr('');
    setMsg('');
    try {
      const r = await api('/api/tl/sound', {
        method: 'PUT',
        token,
        body: { sale_sound: saleSound, tl_id: tlId },
      });
      setSaleSound(r.sale_sound || '');
      setMsg(`✅ Saved team winning sound for ${r.tl_name || 'your team'}!`);
    } catch (ex) {
      setErr(ex.message || 'Failed to save sound');
    }
    setSaving(false);
  }

  function handleUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setErr('Audio file size must be under 8 MB.');
      return;
    }
    setUploading(true);
    setErr('');
    setMsg('');
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const r = await api('/api/tl/sound/upload', {
          method: 'POST',
          token,
          body: { audio: ev.target.result, filename: file.name, tl_id: tlId },
        });
        setSaleSound(r.sound_url);
        setCustomUrl(r.sound_url);
        setCustomName(r.sound_name);
        setMsg(`✅ Custom sound "${r.sound_name}" uploaded & activated!`);
        play(r.sound_url, { sound_enabled: '1' });
      } catch (ex) {
        setErr(ex.message || 'Failed to upload audio file');
      } finally {
        setUploading(false);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleResetCustom() {
    if (!window.confirm('Remove custom team audio and revert to the floor default?')) return;
    setErr('');
    setMsg('');
    try {
      const r = await api(`/api/tl/sound/custom${tlId ? `?tl_id=${tlId}` : ''}`, {
        method: 'DELETE',
        token,
      });
      setSaleSound('');
      setCustomUrl('');
      setCustomName('');
      setMsg(`🔄 ${r.message || 'Reverted to floor default.'}`);
    } catch (ex) {
      setErr(ex.message || 'Failed to reset custom sound');
    }
  }

  const effectivePreviewSound = saleSound || globalSound || 'bell';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modern-modal-card" style={{ maxWidth: '34rem' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-title">
            <i className="fas fa-music text-primary"></i>
            <h3>Team Sales Closure Sound</h3>
          </div>
          <button className="modal-close-btn" onClick={onClose}>×</button>
        </div>

        <p className="muted" style={{ margin: '0.4rem 0 1rem', fontSize: '0.88rem', lineHeight: 1.45 }}>
          Choose the victory sound played on the <strong>108" TV</strong> and counselor phones whenever someone on{' '}
          <strong>{tlName ? `${tlName}'s team` : 'your team'}</strong> closes a sale.
        </p>

        {loading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>
            <i className="fas fa-spinner fa-spin" /> Loading sound settings…
          </div>
        ) : (
          <form onSubmit={saveSound} className="modern-modal-form">
            {tls.length > 0 && (
              <div className="form-group">
                <label>Select Team Leader</label>
                <select
                  value={tlId || ''}
                  onChange={(e) => {
                    const nextId = Number(e.target.value);
                    setMsg('');
                    loadSound(nextId);
                  }}
                >
                  {tls.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.employee_code})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="form-group">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                <label style={{ margin: 0 }}>Team Winning Sound</label>
                <button
                  type="button"
                  className="btn-secondary small"
                  onClick={() => play(effectivePreviewSound, { sound_enabled: '1' })}
                  style={{ padding: '0.25rem 0.65rem', fontSize: '0.8rem' }}
                >
                  <i className="fas fa-volume-high" /> Test Sound
                </button>
              </div>
              <select value={saleSound} onChange={(e) => setSaleSound(e.target.value)}>
                <option value="">🌐 Use Floor Default ({globalSound === 'bell' ? 'Classic Bell' : globalSound})</option>
                <option value="bell">🔔 Classic Floor Bell Chime</option>
                <option value="cash_register">💰 Cash Register ("Cha-Ching!")</option>
                <option value="airhorn">📣 Stadium Airhorn Blast</option>
                <option value="boxing_bell">🥊 Triple Boxing Bell Ring</option>
                <option value="victory_trumpet">🎺 Royal Victory Trumpet</option>
                <option value="applause">🎉 Triumphant Rising Victory Fanfare</option>
                <option value="gong">🏮 Deep Resonant Floor Gong</option>
                <option value="chime">✨ Crystal Two-Tone Chime</option>
                <option value="soft">🎵 Soft Affirmative Melodic Chime</option>
                {customUrl && (
                  <option value={customUrl}>📁 Custom Team Audio: {customName || 'Uploaded File'}</option>
                )}
              </select>
            </div>

            <div
              style={{
                background: '#f8fafc',
                border: '1.5px dashed #94a3b8',
                borderRadius: '0.7rem',
                padding: '0.8rem 1rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '0.6rem',
                marginBottom: '0.75rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <i className="fas fa-file-audio" style={{ fontSize: '1.35rem', color: '#3b82f6' }} />
                <div>
                  <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#1e293b' }}>
                    {customUrl ? `Active Custom File: ${customName || 'Custom Audio'}` : 'Upload Custom Team Sound'}
                  </div>
                  <div className="muted small">MP3, WAV, OGG, M4A, AAC · Max 8 MB</div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <input
                  ref={fileRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.ogg,.m4a,.aac"
                  style={{ display: 'none' }}
                  onChange={handleUpload}
                />
                <button
                  type="button"
                  className="btn-secondary small"
                  disabled={uploading}
                  onClick={() => fileRef.current?.click()}
                >
                  {uploading ? <><i className="fas fa-spinner fa-spin" /> Uploading…</> : <><i className="fas fa-cloud-arrow-up" /> Upload Audio</>}
                </button>
                {customUrl && (
                  <button type="button" className="btn-danger small" onClick={handleResetCustom} title="Remove custom audio">
                    <i className="fas fa-trash" />
                  </button>
                )}
              </div>
            </div>

            {msg && (
              <div style={{ marginBottom: '0.75rem', padding: '0.6rem 0.85rem', background: '#ecfdf5', color: '#065f46', borderRadius: '0.5rem', fontSize: '0.85rem', fontWeight: 700 }}>
                {msg}
              </div>
            )}
            {err && (
              <div className="modal-err-box"><i className="fas fa-circle-exclamation" /> {err}</div>
            )}

            <div className="modal-btn-row">
              <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? <><i className="fas fa-spinner fa-spin" /> Saving…</> : <><i className="fas fa-check" /> Save Team Sound</>}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

export default function TLPage() {
  const [session, setSession] = useState(() => JSON.parse(localStorage.getItem('session') || 'null'));
  const [team, setTeam] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [selected, setSelected] = useState(null);
  const [selectedActionProgId, setSelectedActionProgId] = useState(null);
  const [selectedLeadSource, setSelectedLeadSource] = useState('direct');
  const [leadRef, setLeadRef] = useState('');
  const [search, setSearch] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState(() => {
    try { return JSON.parse(localStorage.getItem('tl_favorites') || '[]'); } catch { return []; }
  });
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);

  // Modals
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [showAddCounselor, setShowAddCounselor] = useState(false);
  const [editCounselor, setEditCounselor] = useState(null);
  const [customCountCounselor, setCustomCountCounselor] = useState(null);
  const [showReports, setShowReports] = useState(false);
  const [showBroadcast, setShowBroadcast] = useState(false);
  const [showChangePin, setShowChangePin] = useState(false);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [showSoundModal, setShowSoundModal] = useState(false);

  const timer = useRef();
  const token = session?.token;

  function logout() {
    localStorage.removeItem('session');
    setSession(null);
  }

  function onLogin(r) {
    localStorage.setItem('session', JSON.stringify(r));
    setSession(r);
  }

  function toggleFavorite(id, e) {
    e.stopPropagation();
    setFavorites((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      localStorage.setItem('tl_favorites', JSON.stringify(next));
      return next;
    });
  }

  async function loadTeam() {
    try {
      const [teamData, progs] = await Promise.all([
        api('/api/tl/counselors', { token }),
        api('/api/tl/programs', { token }),
      ]);
      setTeam(teamData);
      setPrograms(progs);
    } catch (e) {
      if (e.status === 401) logout();
    }
  }

  useEffect(() => {
    if (!token) return;
    loadTeam();
    api('/api/statuses', { token })
      .then(setStatuses)
      .catch((e) => e.status === 401 && logout());
    const t = setInterval(() => {
      if (!document.hidden) loadTeam();
    }, 30_000);
    const onVisible = () => {
      if (!document.hidden) loadTeam();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [token]);

  // Active running undo countdown timer
  useEffect(() => {
    if (!toast) return;
    const interval = setInterval(() => {
      setToast((prev) => {
        if (!prev) return null;
        if (prev.seconds <= 1) return null;
        return { ...prev, seconds: prev.seconds - 1 };
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [toast?.id]);

  async function record(tc, status, confirm = false) {
    if (busy) return;
    setBusy(true);
    try {
      const { event, undo_seconds } = await api('/api/events', {
        method: 'POST',
        token,
        body: {
          telecaller_id: tc.id,
          status_code: status.code,
          lead_ref: leadRef.trim() || undefined,
          confirm_duplicate: confirm,
          program_id: selectedActionProgId || undefined,
          lead_source: selectedLeadSource,
        },
      });
      clearTimeout(timer.current);
      setToast({ id: event.id, text: `${tc.name} → ${status.label}`, isSale: status.is_sale, seconds: undo_seconds });
      timer.current = setTimeout(() => setToast(null), (undo_seconds + 1) * 1000);
      setSelected(null);
      setLeadRef('');
      loadTeam();
    } catch (e) {
      if (e.code === 'DUPLICATE_CONFIRM') {
        setBusy(false);
        if (window.confirm(e.message)) {
          return record(tc, status, true);
        }
        return;
      }
      if (e.status === 401) {
        logout();
      } else {
        alert(e.message || 'Error saving entry');
      }
    }
    setBusy(false);
  }

  async function undo() {
    if (!toast) return;
    try {
      await api(`/api/events/${toast.id}/undo`, { method: 'POST', token });
      setToast(null);
      loadTeam();
    } catch (e) {
      alert(e.message);
    }
  }

  if (!token) return <Login onLogin={onLogin} />;

  if (session?.user?.role === 'telecaller') {
    return <CounselorPage />;
  }

  const totalTeamSales = team.reduce((sum, t) => sum + (t.sales_today || 0), 0);
  const totalL1 = team.reduce((sum, t) => sum + (t.l1_today || 0), 0);
  const totalL2 = team.reduce((sum, t) => sum + (t.l2_today || 0), 0);
  const activeToday = team.filter((t) => (t.sales_today || 0) > 0 || (t.updates_today || 0) > 0).length;
  const inactiveCounselors = team.filter((t) => t.is_inactive_alert);
  const atRiskCounselors = team.filter((t) => t.is_at_risk);

  const filteredTeam = team.filter((t) => {
    const matchesSearch = t.name.toLowerCase().includes(search.toLowerCase()) ||
                          t.employee_code?.toLowerCase().includes(search.toLowerCase()) ||
                          t.program_name?.toLowerCase().includes(search.toLowerCase());
    if (favoritesOnly) return matchesSearch && favorites.includes(t.id);
    return matchesSearch;
  });

  return (
    <div className="tl-dashboard-root">
      {/* Modals */}
      {showPhotoModal && (
        <PhotoUploadModal
          token={token}
          onDone={() => { setShowPhotoModal(false); loadTeam(); }}
          onClose={() => setShowPhotoModal(false)}
        />
      )}
      {showAddCounselor && (
        <AddCounselorModal
          token={token}
          programs={programs}
          onDone={() => { setShowAddCounselor(false); loadTeam(); }}
          onClose={() => setShowAddCounselor(false)}
        />
      )}
      {editCounselor && (
        <EditCounselorModal
          counselor={editCounselor}
          programs={programs}
          token={token}
          onDone={() => { setEditCounselor(null); loadTeam(); }}
          onClose={() => setEditCounselor(null)}
        />
      )}
      {customCountCounselor && (
        <CustomCountModal
          counselor={customCountCounselor}
          token={token}
          onDone={() => { setCustomCountCounselor(null); loadTeam(); }}
          onClose={() => setCustomCountCounselor(null)}
        />
      )}
      {showReports && (
        <TeamReportsModal
          token={token}
          onClose={() => setShowReports(false)}
        />
      )}
      {showBroadcast && (
        <FloorBroadcastModal
          token={token}
          onClose={() => setShowBroadcast(false)}
        />
      )}
      {showChangePin && (
        <ChangePinModal
          token={token}
          onClose={() => setShowChangePin(false)}
        />
      )}
      {showBatchModal && (
        <BatchManagementModal
          token={token}
          programs={programs}
          onDone={loadTeam}
          onClose={() => setShowBatchModal(false)}
        />
      )}
      {showSoundModal && (
        <TeamSoundModal
          token={token}
          onClose={() => setShowSoundModal(false)}
        />
      )}

      {/* Top Header */}
      <header className="tl-topbar">
        <div className="tl-topbar-brand">
          <div className="tl-brand-icon">
            <i className="fas fa-layer-group"></i>
          </div>
          <div>
            <div className="tl-brand-title">Team Leader Command Center</div>
            <div className="tl-shift-badge">
              <span className="tl-pulse-dot" />
              <span>LIVE FLOOR SHIFT</span>
            </div>
          </div>
        </div>

        <div className="tl-topbar-user">
          <button className="tl-btn-action-pill batch" onClick={() => setShowBatchModal(true)} title="Manage batches and set program-wise targets">
            <i className="fas fa-bullseye"></i> 🎯 Batches & Targets
          </button>
          <button className="tl-btn-action-pill add" onClick={() => setShowAddCounselor(true)} title="Add a new counselor to your team">
            <i className="fas fa-user-plus"></i> + Add Counselor
          </button>
          <button className="tl-btn-action-pill report" onClick={() => setShowReports(true)} title="View reports and WhatsApp EOD summary">
            <i className="fas fa-chart-column"></i> 📊 Reports
          </button>
          <button className="tl-btn-action-pill broadcast" onClick={() => setShowBroadcast(true)} title="Broadcast marquee message to TV">
            <i className="fas fa-bullhorn"></i> TV Ticker
          </button>
          <button className="tl-btn-action-pill" onClick={() => setShowSoundModal(true)} title="Customize sales closure sound for your team" style={{ background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d' }}>
            <i className="fas fa-music"></i> 🔔 Team Sound
          </button>

          <div className="tl-user-pill" onClick={() => setShowChangePin(true)} title="Click to Change PIN" style={{ cursor: 'pointer' }}>
            <i className="fas fa-user-tie"></i>
            <span className="tl-user-name">{session.user.name}</span>
            <i className="fas fa-key small" style={{ fontSize: '0.75rem', opacity: 0.7 }} />
          </div>

          <a href="/tv" target="_blank" rel="noreferrer" className="tl-btn-nav" title="View 108 inch screen">
            <i className="fas fa-tv"></i> TV Screen
          </a>
          <a href="/counselor" className="tl-btn-nav" title="Switch to Counselor view">
            <i className="fas fa-headset"></i> Counselor View
          </a>
          <button className="tl-btn-logout" onClick={logout} title="Sign out">
            <i className="fas fa-arrow-right-from-bracket"></i>
          </button>
        </div>
      </header>

      {/* Main Floor Kiosk Area */}
      <main className="tl-main-body">
        {/* Metric Bar & Search */}
        <div className="tl-controls-bar">
          <div className="tl-quick-kpis">
            <div className="tl-kpi-chip sales">
              <i className="fas fa-trophy"></i>
              <div>
                <span className="num">{totalTeamSales}</span>
                <span className="lbl">Team Sales</span>
              </div>
            </div>
            <div className="tl-kpi-chip l1" style={{ borderColor: '#ddd6fe', background: '#faf5ff' }}>
              <i className="fas fa-clipboard-check" style={{ color: '#7c3aed' }}></i>
              <div>
                <span className="num" style={{ color: '#7c3aed' }}>{totalL1}</span>
                <span className="lbl">L1 Selected</span>
              </div>
            </div>
            <div className="tl-kpi-chip l2" style={{ borderColor: '#fbcfe8', background: '#fdf2f8' }}>
              <i className="fas fa-award" style={{ color: '#c026d3' }}></i>
              <div>
                <span className="num" style={{ color: '#c026d3' }}>{totalL2}</span>
                <span className="lbl">L2 Selected</span>
              </div>
            </div>
            <div className="tl-kpi-chip callers">
              <i className="fas fa-users-viewfinder"></i>
              <div>
                <span className="num">{activeToday} / {team.length}</span>
                <span className="lbl">Active Counselors</span>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
            <button
              className={`tl-fav-filter-btn ${favoritesOnly ? 'active' : ''}`}
              onClick={() => setFavoritesOnly(!favoritesOnly)}
              title="Show only starred favorite counselors"
            >
              <i className={`fas fa-star ${favoritesOnly ? 'text-amber' : ''}`}></i>
              <span>Favorites ({favorites.length})</span>
            </button>

            <div className="tl-search-box">
              <i className="fas fa-magnifying-glass"></i>
              <input
                type="text"
                placeholder="Search counselor, ID or program..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button className="tl-search-clear" onClick={() => setSearch('')}>
                  <i className="fas fa-xmark"></i>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Attendance Alert Banner (>4 Days Inactive) */}
        {inactiveCounselors.length > 0 && (
          <div className="tl-attendance-alert-banner" style={{
            background: 'linear-gradient(135deg, #fef2f2, #fff1f2)',
            border: '1.5px solid #ef4444',
            borderRadius: '1rem',
            padding: '1rem 1.25rem',
            marginBottom: '1.25rem',
            boxShadow: '0 4px 15px rgba(239, 68, 68, 0.1)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.45rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', color: '#991b1b', fontWeight: 900, fontSize: '0.98rem' }}>
                <i className="fas fa-triangle-exclamation text-red" style={{ fontSize: '1.25rem' }} />
                <span>ATTENDANCE ALERT: {inactiveCounselors.length} Counselor{inactiveCounselors.length > 1 ? 's' : ''} Inactive for &gt;4 Days</span>
              </div>
              <span style={{ fontSize: '0.78rem', fontWeight: 800, background: '#ef4444', color: '#fff', padding: '0.2rem 0.65rem', borderRadius: '999px' }}>
                Action Required
              </span>
            </div>
            <div style={{ fontSize: '0.85rem', color: '#7f1d1d', marginBottom: '0.8rem', lineHeight: 1.4 }}>
              The following counselors have missed more than 4 consecutive days of daily logins. Their login streaks have officially ended. Please follow up on floor attendance:
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
              {inactiveCounselors.map((c) => (
                <div
                  key={c.id}
                  onClick={() => { setSelected(c); setSelectedActionProgId(c.assigned_programs?.[0]?.id || c.program_id || null); setLeadRef(''); }}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #f87171',
                    borderRadius: '0.75rem',
                    padding: '0.45rem 0.85rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.04)',
                  }}
                  title="Click to select counselor"
                >
                  <Avatar p={c} size="1.8rem" />
                  <span style={{ fontWeight: 800, color: '#0f172a' }}>{c.name}</span>
                  <span style={{ color: '#64748b' }}>({c.program_name})</span>
                  <span style={{ fontWeight: 800, color: '#dc2626', background: '#fee2e2', padding: '0.1rem 0.45rem', borderRadius: '999px', fontSize: '0.72rem' }}>
                    {c.days_inactive === 999 ? 'Never logged in' : `${c.days_inactive}d missed`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Telecaller Grid */}
        <div className="tl-counselor-grid">
          {filteredTeam.map((t) => {
            const hasSales = (t.sales_today || 0) > 0;
            const isFav = favorites.includes(t.id);
            return (
              <div
                key={t.id}
                className={`tl-card-tile ${hasSales ? 'has-sales' : ''}`}
                onClick={() => {
                  setSelected(t);
                  setSelectedActionProgId(t.assigned_programs?.[0]?.id || t.program_id || null);
                  setLeadRef('');
                }}
              >
                {/* Top Action Buttons on Tile */}
                <div className="tile-top-actions" onClick={(e) => e.stopPropagation()}>
                  <button
                    className={`tile-btn-fav ${isFav ? 'starred' : ''}`}
                    onClick={(e) => toggleFavorite(t.id, e)}
                    title={isFav ? 'Remove from favorites' : 'Star as favorite'}
                  >
                    <i className={`${isFav ? 'fas' : 'far'} fa-star`}></i>
                  </button>
                  <div style={{ display: 'flex', gap: '0.35rem' }}>
                    <button
                      className="tile-btn-edit"
                      onClick={(e) => { e.stopPropagation(); setEditCounselor(t); }}
                      title="Edit Counselor Details"
                    >
                      <i className="fas fa-pencil"></i>
                    </button>
                    <button
                      className="tile-btn-count"
                      onClick={(e) => { e.stopPropagation(); setCustomCountCounselor(t); }}
                      title="Set Custom Daily Count / 1-Time Rechange"
                    >
                      <i className="fas fa-calculator"></i>
                    </button>
                  </div>
                </div>

                <div className="tl-tile-avatar-wrap">
                  <Avatar p={t} />
                  {hasSales && (
                    <div className="tl-sale-star">
                      <i className="fas fa-star"></i>
                    </div>
                  )}
                </div>

                <div className="tl-tile-name">{t.name}</div>
                <div className="tl-tile-code-prog">
                  <code>{t.employee_code}</code> · <span>{t.program_name || 'Program'}</span>
                </div>

                {/* Login Streak & Inactivity Status Pill */}
                {t.is_inactive_alert ? (
                  <div style={{
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    color: '#dc2626',
                    background: '#fee2e2',
                    border: '1px solid #fca5a5',
                    borderRadius: '999px',
                    padding: '0.15rem 0.5rem',
                    margin: '0.25rem 0',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                  }}>
                    <i className="fas fa-triangle-exclamation" /> Inactive &gt;4d · Streak Ended
                  </div>
                ) : t.is_at_risk ? (
                  <div style={{
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    color: '#b45309',
                    background: '#fef3c7',
                    border: '1px solid #fde68a',
                    borderRadius: '999px',
                    padding: '0.15rem 0.5rem',
                    margin: '0.25rem 0',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                  }}>
                    <i className="fas fa-clock" /> Inactive {t.days_inactive}d · Streak At Risk
                  </div>
                ) : (
                  <div style={{
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    color: '#15803d',
                    background: '#f0fdf4',
                    border: '1px solid #bbf7d0',
                    borderRadius: '999px',
                    padding: '0.15rem 0.5rem',
                    margin: '0.25rem 0',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.3rem',
                  }}>
                    <i className="fas fa-fire-flame-curved" style={{ color: '#f59e0b' }} /> {t.login_streak || 1}d Streak
                  </div>
                )}

                <div className={`tl-sale-badge ${hasSales ? 'positive' : 'zero'}`}>
                  {hasSales ? (
                    <>
                      <i className="fas fa-fire"></i>
                      <span><b>{t.sales_today}</b> {t.sales_today === 1 ? 'Sale' : 'Sales'}</span>
                    </>
                  ) : (
                    <span>0 Batch Sales</span>
                  )}
                </div>

                <div className="tl-tile-sub-counts">
                  <span title="L1 Selected"><i className="fas fa-clipboard-check text-purple" /> {t.l1_today || 0}</span>
                  <span title="L2 Selected"><i className="fas fa-award text-magenta" /> {t.l2_today || 0}</span>
                  <span title="Interested"><i className="fas fa-thumbs-up text-blue" /> {t.interested_today || 0}</span>
                </div>

                <div className="tl-tile-tap-hint">
                  <span>Tap to record 1-click status</span>
                  <i className="fas fa-chevron-right"></i>
                </div>
              </div>
            );
          })}

          {!team.length && (
            <div className="tl-empty-state">
              <i className="fas fa-user-slash"></i>
              <h3>No Counselors in Team Yet</h3>
              <p>Click "+ Add Counselor" above to add telecallers directly to your floor roster.</p>
              <button className="btn-primary" onClick={() => setShowAddCounselor(true)} style={{ marginTop: '0.8rem' }}>
                <i className="fas fa-user-plus"></i> Add First Counselor
              </button>
            </div>
          )}

          {team.length > 0 && !filteredTeam.length && (
            <div className="tl-empty-state">
              <i className="fas fa-filter"></i>
              <h3>No Matches Found</h3>
              <p>No telecallers match "{search}". Clear search or toggle favorites to view all team members.</p>
            </div>
          )}
        </div>
      </main>

      {/* Modern Action Drawer Modal */}
      {selected && (
        <div className="tl-sheet-overlay" onClick={() => { setSelected(null); setLeadRef(''); }}>
          <div className="tl-sheet-modal" onClick={(e) => e.stopPropagation()}>
            <div className="tl-sheet-header">
              <div className="tl-sheet-agent-info">
                <Avatar p={selected} size="3.6rem" />
                <div>
                  <div className="tl-sheet-title">{selected.name} ({selected.employee_code})</div>
                  <div className="tl-sheet-subtitle">
                    <span className="sales-highlight"><i className="fas fa-trophy"></i> {selected.sales_today || 0} batch sales</span>
                    <span className="dot-sep">•</span>
                    <span>L1: <b>{selected.l1_today || 0}</b></span>
                    <span className="dot-sep">•</span>
                    <span>L2: <b>{selected.l2_today || 0}</b></span>
                  </div>
                </div>
              </div>
              <button className="tl-sheet-close-btn" onClick={() => { setSelected(null); setLeadRef(''); }}>
                <i className="fas fa-xmark"></i>
              </button>
            </div>

            <div className="tl-sheet-actions-bar" style={{ flexWrap: 'wrap' }}>
              <button
                className="tl-btn-action-pill count"
                onClick={() => { const s = selected; setSelected(null); setCustomCountCounselor(s); }}
                title="Set bulk/custom count"
              >
                <i className="fas fa-calculator" /> Custom Count
              </button>
              <button
                className="tl-btn-action-pill edit"
                onClick={() => { const s = selected; setSelected(null); setEditCounselor(s); }}
                title="Edit details & program"
              >
                <i className="fas fa-pencil" /> Edit Details
              </button>
              <div
                style={{
                  flex: '1 1 100%',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.35rem',
                  padding: '0.5rem 0.65rem',
                  borderRadius: '0.7rem',
                  border: '1.5px solid #cbd5e1',
                  background: '#f8fafc',
                }}
              >
                <span style={{ fontSize: '0.74rem', fontWeight: 800, color: '#334155' }}>
                  <i className="fas fa-layer-group" /> Assigned Programs (tap to toggle 1 or more):
                </span>
                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                  {programs.map((p) => {
                    const currentIds = (selected.assigned_programs?.length
                      ? selected.assigned_programs.map((ap) => ap.id)
                      : (selected.program_id ? [selected.program_id] : []));
                    const isAssigned = currentIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          let nextIds;
                          if (isAssigned) {
                            if (currentIds.length <= 1) return; // keep at least 1 program
                            nextIds = currentIds.filter((id) => id !== p.id);
                          } else {
                            nextIds = [...currentIds, p.id];
                          }
                          setBusy(true);
                          try {
                            await api(`/api/tl/counselors/${selected.id}`, {
                              method: 'PATCH',
                              token,
                              body: { program_id: nextIds[0], program_ids: nextIds },
                            });
                            const nextAssigned = programs
                              .filter((pr) => nextIds.includes(pr.id))
                              .map((pr) => ({ id: pr.id, name: pr.name }));
                            setSelected((prev) => prev ? {
                              ...prev,
                              program_id: nextIds[0],
                              program_name: nextAssigned[0]?.name || prev.program_name,
                              assigned_programs: nextAssigned,
                            } : prev);
                            if (!nextIds.includes(selectedActionProgId)) {
                              setSelectedActionProgId(nextIds[0]);
                            }
                            loadTeam();
                          } catch (ex) {
                            alert(ex.message || 'Failed to update assigned programs');
                          }
                          setBusy(false);
                        }}
                        style={{
                          padding: '0.25rem 0.65rem',
                          borderRadius: '99px',
                          fontSize: '0.76rem',
                          fontWeight: 700,
                          cursor: isAssigned && currentIds.length <= 1 ? 'default' : 'pointer',
                          border: isAssigned ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                          background: isAssigned ? '#2563eb' : '#ffffff',
                          color: isAssigned ? '#ffffff' : '#334155',
                        }}
                        title={isAssigned ? (currentIds.length <= 1 ? 'At least 1 program required' : `Remove ${p.name}`) : `Also assign ${p.name}`}
                      >
                        {isAssigned ? '✓ ' : '+ '}{p.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="tl-sheet-input-wrap">
              {selected.assigned_programs?.length > 1 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.65rem', padding: '0.45rem 0.6rem', background: '#eff6ff', borderRadius: '0.65rem', border: '1px solid #bfdbfe' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#1e3a8a' }}>
                    <i className="fas fa-layer-group" /> Program:
                  </span>
                  {selected.assigned_programs.map((ap) => (
                    <button
                      key={ap.id}
                      type="button"
                      onClick={() => setSelectedActionProgId(ap.id)}
                      className={selectedActionProgId === ap.id ? 'btn-primary small' : 'btn-secondary small'}
                      style={{ padding: '0.25rem 0.65rem', fontSize: '0.78rem' }}
                    >
                      {ap.name}
                    </button>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.65rem', padding: '0.4rem 0.6rem', background: '#f8fafc', borderRadius: '0.65rem', border: '1px solid #e2e8f0' }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#334155' }}>
                  <i className="fas fa-handshake" /> Source:
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedLeadSource('direct')}
                  className={selectedLeadSource === 'direct' ? 'btn-primary small' : 'btn-secondary small'}
                  style={{ padding: '0.22rem 0.6rem', fontSize: '0.75rem' }}
                >
                  Direct (100%)
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedLeadSource('channel_partner')}
                  className={selectedLeadSource === 'channel_partner' ? 'btn-primary small' : 'btn-secondary small'}
                  style={{ padding: '0.22rem 0.6rem', fontSize: '0.75rem', background: selectedLeadSource === 'channel_partner' ? '#7c3aed' : undefined }}
                >
                  Partner (60% / 40%)
                </button>
              </div>
              <label><i className="fas fa-tag"></i> Lead Reference / Client Phone (Optional):</label>
              <div className="tl-input-with-icon">
                <input
                  type="text"
                  placeholder="e.g. Lead #8492 or customer phone"
                  value={leadRef}
                  onChange={(e) => setLeadRef(e.target.value)}
                  maxLength={40}
                  autoFocus
                />
                {leadRef && (
                  <button className="tl-input-clear" onClick={() => setLeadRef('')}>
                    <i className="fas fa-times-circle"></i>
                  </button>
                )}
              </div>
            </div>

            <div className="tl-sheet-status-heading">
              <span>1-TAP STATUS DISPATCH TO 108" TV:</span>
            </div>

            <div className="tl-sheet-status-grid">
              {statuses.map((s) => {
                const iconCls = STATUS_ICONS[s.code] || 'fa-circle-dot';
                return (
                  <button
                    key={s.id}
                    disabled={busy}
                    className={`tl-status-btn ${s.is_sale ? 'btn-sale' : ''}`}
                    style={{ '--status-accent': s.color || '#2563eb' }}
                    onClick={() => record(selected, s)}
                  >
                    <div className="status-btn-icon">
                      <i className={`fas ${iconCls}`}></i>
                    </div>
                    <div className="status-btn-info">
                      <span className="status-btn-label">{s.label}</span>
                      {s.is_sale && <span className="status-btn-tag">⭐ SALE CLOSED</span>}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Floating Undo Notification */}
      {toast && (
        <div className={`tl-floating-toast ${toast.isSale ? 'toast-sale' : ''}`}>
          <div className="toast-left">
            <div className="toast-icon-circle">
              <i className={`fas ${toast.isSale ? 'fa-trophy' : 'fa-check'}`}></i>
            </div>
            <div className="toast-text-wrap">
              <span className="toast-main-text">{toast.text}</span>
              <span className="toast-sub-text">Pushed live to 108" TV Screen</span>
            </div>
          </div>
          <button className="toast-undo-btn" onClick={undo}>
            <i className="fas fa-rotate-left"></i>
            <span>UNDO ({toast.seconds}s)</span>
          </button>
        </div>
      )}
    </div>
  );
}
