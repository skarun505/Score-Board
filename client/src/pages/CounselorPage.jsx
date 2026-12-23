import { useEffect, useRef, useState, useCallback } from 'react';
import { api } from '../api.js';
import { connectSocket } from '../socket.js';
import { play } from '../sound.js';
import DirectoryModal from '../DirectoryModal.jsx';

/* ─── Confetti burst ─── */
function spawnConfetti(container) {
  const colors = ['#f59e0b', '#10b981', '#3b82f6', '#ec4899', '#8b5cf6', '#ef4444'];
  for (let i = 0; i < 60; i++) {
    const el = document.createElement('div');
    el.style.cssText = `
      position:fixed;pointer-events:none;z-index:9999;
      width:${6 + Math.random() * 8}px;height:${6 + Math.random() * 8}px;
      background:${colors[Math.floor(Math.random() * colors.length)]};
      border-radius:${Math.random() > 0.5 ? '50%' : '2px'};
      left:${20 + Math.random() * 60}vw;top:${10 + Math.random() * 30}vh;
      animation:confettiFall ${0.9 + Math.random() * 1.4}s ease-out forwards;
      transform:rotate(${Math.random() * 360}deg);
    `;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2500);
  }
}

/* ─── Avatar ─── */
function Avatar({ p, size = '3rem', onClick }) {
  const initials = p?.name ? p.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() : '??';
  const style = { width: size, height: size, cursor: onClick ? 'pointer' : 'default', position: 'relative' };
  if (p?.photo_url) {
    return (
      <div style={style} onClick={onClick} title={onClick ? 'Click to change photo' : ''}>
        <img className="counselor-av" style={{ width: size, height: size }} src={p.photo_url} alt="" />
        {onClick && <span className="av-edit-badge"><i className="fas fa-camera" /></span>}
      </div>
    );
  }
  return (
    <div className="counselor-av" style={style} onClick={onClick} title={onClick ? 'Click to upload photo' : ''}>
      {initials}
      {onClick && <span className="av-edit-badge"><i className="fas fa-camera" /></span>}
    </div>
  );
}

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
    } catch {
      setErr('Camera not accessible. Please upload a file instead.');
    }
  }

  function captureCamera() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    setPreview(canvas.toDataURL('image/jpeg', 0.85));
    stopCamera();
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOpen(false);
  }

  async function upload() {
    if (!preview) return;
    setBusy(true);
    setErr('');
    try {
      const r = await api('/api/profile/photo', { method: 'POST', token, body: { photo: preview } });
      onDone(r.photo_url);
    } catch (e) {
      setErr(e.message || 'Upload failed');
    }
    setBusy(false);
  }

  async function removePhoto() {
    setBusy(true);
    try {
      await api('/api/profile/photo', { method: 'DELETE', token });
      onDone(null);
    } catch (e) { setErr(e.message || 'Failed'); }
    setBusy(false);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="photo-modal" onClick={(e) => e.stopPropagation()}>
        <div className="photo-modal-header">
          <span><i className="fas fa-camera" /> Update Profile Photo</span>
          <button className="modal-close-btn" onClick={() => { stopCamera(); onClose(); }}><i className="fas fa-times" /></button>
        </div>

        {cameraOpen ? (
          <div className="camera-view">
            <video ref={videoRef} autoPlay playsInline style={{ width: '100%', borderRadius: '0.75rem' }} />
            <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.75rem' }}>
              <button className="btn-primary" onClick={captureCamera}><i className="fas fa-circle" /> Capture</button>
              <button className="btn-secondary" onClick={stopCamera}><i className="fas fa-times" /> Cancel</button>
            </div>
          </div>
        ) : (
          <>
            {preview ? (
              <div className="photo-preview-box">
                <img src={preview} alt="preview" style={{ width: 140, height: 140, borderRadius: '50%', objectFit: 'cover', border: '3px solid var(--accent)' }} />
                <button className="btn-secondary small" onClick={() => setPreview(null)}>Choose different</button>
              </div>
            ) : (
              <div className="photo-upload-zone" onClick={() => fileRef.current?.click()}>
                <i className="fas fa-cloud-upload-alt" style={{ fontSize: '2.5rem', color: 'var(--accent)' }} />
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

/* ─── Rank Badge ─── */
function RankBadge({ rank, total }) {
  if (!rank || !total) return null;
  const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : null;
  return (
    <span className={`rank-badge rank-${Math.min(rank, 4)}`}>
      {medal && <span>{medal}</span>} #{rank} of {total} today
    </span>
  );
}

/* ─── Active Batch / Weekly Progress Bar ─── */
function WeeklyProgress({ salesWeek, programTarget, activeBatch, salesBatch }) {
  const isBatchMode = !!activeBatch;
  const currentSales = isBatchMode ? (salesBatch ?? activeBatch.my_sales ?? 0) : (salesWeek || 0);
  const goalTarget = isBatchMode ? (activeBatch.target || programTarget || 0) : ((programTarget || 0) * 6);
  const pct = goalTarget > 0 ? Math.min(100, Math.round((currentSales / goalTarget) * 100)) : 0;
  const remaining = Math.max(0, goalTarget - currentSales);
  return (
    <div className="weekly-progress-card">
      <div className="weekly-progress-header">
        <span>
          <i className={`fas ${isBatchMode ? 'fa-layer-group' : 'fa-calendar-week'}`} />{' '}
          {isBatchMode ? `Active Batch · ${activeBatch.batch_name}` : 'This Week'}
        </span>
        <span className="weekly-sales-num">{currentSales} <small>/ {goalTarget} target</small></span>
      </div>
      <div className="weekly-bar-track">
        <div className="weekly-bar-fill" style={{ width: `${pct}%` }} />
      </div>
      <div className="weekly-progress-meta">
        <span className="weekly-pct">{pct}% achieved</span>
        {remaining > 0
          ? <span className="weekly-rem">{remaining} more to {isBatchMode ? 'batch' : 'weekly'} goal 🎯</span>
          : <span className="weekly-done">{isBatchMode ? 'Batch' : 'Weekly'} goal reached! 🏆</span>
        }
      </div>
    </div>
  );
}

/* ─── Login ─── */
function CounselorLogin({ onLogin }) {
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
      <div className="modern-auth-backdrop-glow" />
      {showDirectory && (
        <DirectoryModal
          roleFilter="telecaller"
          onSelectCode={handleSelectCode}
          onClose={() => setShowDirectory(false)}
        />
      )}
      <div className="modern-auth-card">
        <div className="auth-brand-badge">
          <i className="fas fa-headset" />
          <span>COUNSELOR WORKSTATION</span>
        </div>
        <h1 className="auth-title">Sign In to Log Calls</h1>
        <p className="auth-subtitle">Record customer interactions directly to the live floor dashboard</p>

        <form className="modern-form" onSubmit={submit}>
          <div className="modern-field">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label><i className="fas fa-id-card" /> Employee Code</label>
              <button
                type="button"
                className="directory-toggle-btn"
                onClick={() => setShowDirectory(true)}
              >
                <i className="fas fa-search" /> Find My Code
              </button>
            </div>
            <input
              placeholder="e.g. TC001, TC002..."
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              autoCapitalize="characters"
              autoFocus
              required
            />
          </div>

          <div className="modern-field">
            <label><i className="fas fa-key" /> PIN (Default: 111111)</label>
            <input
              placeholder="6-digit PIN"
              type="password"
              inputMode="numeric"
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

          <button type="submit" className="modern-submit-btn" disabled={busy || !code || !pin}>
            {busy ? (
              <span><i className="fas fa-spinner fa-spin" /> Authenticating…</span>
            ) : (
              <span><i className="fas fa-right-to-bracket" /> Enter Workstation</span>
            )}
          </button>
        </form>

        <div style={{ marginTop: '0.9rem', textAlign: 'center' }}>
          <button
            type="button"
            className="directory-toggle-btn"
            style={{ margin: '0 auto', display: 'inline-flex' }}
            onClick={() => setShowDirectory(true)}
          >
            <i className="fas fa-users-viewfinder" /> View Complete Counselor Directory
          </button>
        </div>

        <div className="modern-auth-footer">
          <a href="/tl"><i className="fas fa-user-tie" /> TL Portal</a>
          <span className="dot-sep">•</span>
          <a href="/tv"><i className="fas fa-tv" /> TV Screen</a>
        </div>
      </div>
    </div>
  );
}

/* ─── Counselor Wheel of Fortune / Mystery Bonus Modal (120+ Perks) ─── */
const WHEEL_RARITY_STYLES = {
  Common:    { bg: 'linear-gradient(135deg, #f1f5f9, #e2e8f0)', border: '#94a3b8', badge: '#475569', text: '#1e293b' },
  Rare:      { bg: 'linear-gradient(135deg, #e0f2fe, #bae6fd)', border: '#0284c7', badge: '#0369a1', text: '#0c4a6e' },
  Epic:      { bg: 'linear-gradient(135deg, #f3e8ff, #e9d5ff)', border: '#9333ea', badge: '#7e22ce', text: '#581c87' },
  Legendary: { bg: 'linear-gradient(135deg, #fef3c7, #fde68a)', border: '#f59e0b', badge: '#b45309', text: '#78350f' },
  Mythic:    { bg: 'linear-gradient(135deg, #ffe4e6, #fecdd3 50%, #fef08a)', border: '#e11d48', badge: '#be123c', text: '#881337' },
};

function CounselorWheelModal({ token, spinsRemaining, onSpinsChange, onClose, onWon }) {
  const [spinning, setSpinning] = useState(false);
  const [wonPerk, setWonPerk] = useState(null);
  const [err, setErr] = useState('');
  const [rotation, setRotation] = useState(0);
  const [wheelInfo, setWheelInfo] = useState(null);
  const [teaserText, setTeaserText] = useState('');
  const [history, setHistory] = useState([]);
  const teaserTimerRef = useRef(null);

  useEffect(() => {
    api('/api/counselor/wheel-info', { token })
      .then((d) => setWheelInfo(d))
      .catch(() => {});
    return () => {
      if (teaserTimerRef.current) clearInterval(teaserTimerRef.current);
    };
  }, [token]);

  async function spin() {
    if (spinning) return;
    setSpinning(true);
    setErr('');
    setWonPerk(null);

    const previewPool = wheelInfo?.preview?.length
      ? wheelInfo.preview
      : ['☕ Free Coffee', '🚀 Early Logout', '⭐ 108" TV Star', '💎 Floor Jackpot', '🍕 Pizza Treat', '🎧 Floor DJ'];
    let idx = 0;
    setTeaserText(previewPool[0]);
    if (teaserTimerRef.current) clearInterval(teaserTimerRef.current);
    teaserTimerRef.current = setInterval(() => {
      idx = (idx + 1) % previewPool.length;
      setTeaserText(previewPool[idx]);
    }, 110);

    const extraRot = 1800 + Math.floor(Math.random() * 360);
    setRotation((r) => r + extraRot);

    try {
      const res = await api('/api/counselor/spin-wheel', { method: 'POST', token });
      setTimeout(() => {
        if (teaserTimerRef.current) clearInterval(teaserTimerRef.current);
        setTeaserText('');
        setWonPerk(res.perk);
        setHistory((h) => [res.perk, ...h].slice(0, 4));
        setSpinning(false);
        spawnConfetti(document.body);
        if (onSpinsChange && typeof res.spins_remaining === 'number') onSpinsChange(res.spins_remaining);
        if (onWon) onWon(res.perk);
      }, 3000);
    } catch (e) {
      if (teaserTimerRef.current) clearInterval(teaserTimerRef.current);
      setTeaserText('');
      setErr(e.message || 'Failed to spin');
      setSpinning(false);
    }
  }

  const rarityStyle = wonPerk ? (WHEEL_RARITY_STYLES[wonPerk.rarity] || WHEEL_RARITY_STYLES.Common) : null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modern-modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '470px', textAlign: 'center' }}>
        <div className="modal-header-row">
          <div className="modal-title">
            <i className="fas fa-dharmachakra text-amber fa-spin-pulse"></i>
            <h3>Wheel of Fortune</h3>
          </div>
          <button className="modal-close-btn" onClick={onClose}>×</button>
        </div>

        <div style={{ display: 'flex', justifyContent: 'center', gap: '0.4rem', flexWrap: 'wrap', margin: '0.35rem 0 0.85rem' }}>
          <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.18rem 0.55rem', borderRadius: '99px', background: '#fef3c7', color: '#92400e', border: '1px solid #f59e0b' }}>
            🎰 {wheelInfo?.total_perks || 120}+ Rewards Inside
          </span>
          <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.18rem 0.55rem', borderRadius: '99px', background: (spinsRemaining ?? 0) > 0 ? '#d1fae5' : '#fee2e2', color: (spinsRemaining ?? 0) > 0 ? '#065f46' : '#991b1b', border: `1px solid ${(spinsRemaining ?? 0) > 0 ? '#10b981' : '#f87171'}` }}>
            {(spinsRemaining ?? 0) > 0 ? `${spinsRemaining} spin${spinsRemaining === 1 ? '' : 's'} left today` : '0 spins left · close 1 sale'}
          </span>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.18rem 0.55rem', borderRadius: '99px', background: '#f1f5f9', color: '#475569' }}>Common</span>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.18rem 0.55rem', borderRadius: '99px', background: '#e0f2fe', color: '#0369a1' }}>Rare</span>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.18rem 0.55rem', borderRadius: '99px', background: '#f3e8ff', color: '#7e22ce' }}>Epic</span>
          <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.18rem 0.55rem', borderRadius: '99px', background: '#fef3c7', color: '#b45309' }}>Legendary</span>
          <span style={{ fontSize: '0.72rem', fontWeight: 800, padding: '0.18rem 0.55rem', borderRadius: '99px', background: '#ffe4e6', color: '#be123c' }}>Mythic</span>
        </div>

        {/* Visual 12-Slice Glowing Wheel */}
        <div style={{ position: 'relative', width: '216px', height: '216px', margin: '0 auto 0.9rem' }}>
          <div style={{
            position: 'absolute',
            top: '-13px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 10,
            fontSize: '1.6rem',
            color: '#dc2626',
            filter: 'drop-shadow(0 2px 4px rgba(0,0,0,0.35))'
          }}>
            ▼
          </div>

          <div style={{
            width: '100%',
            height: '100%',
            borderRadius: '50%',
            border: '6px solid #0f172a',
            boxShadow: spinning
              ? '0 0 36px rgba(245, 158, 11, 0.75), 0 0 14px rgba(225, 29, 72, 0.45)'
              : '0 0 24px rgba(245, 158, 11, 0.4)',
            transition: 'transform 3s cubic-bezier(0.15, 0.9, 0.25, 1), box-shadow 0.3s ease',
            transform: `rotate(${rotation}deg)`,
            background: 'conic-gradient(#d97706 0deg 30deg, #8b5cf6 30deg 60deg, #10b981 60deg 90deg, #f59e0b 90deg 120deg, #3b82f6 120deg 150deg, #ec4899 150deg 180deg, #e11d48 180deg 210deg, #06b6d4 210deg 240deg, #eab308 240deg 270deg, #7c3aed 270deg 300deg, #16a34a 300deg 330deg, #f97316 330deg 360deg)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <div style={{
              width: '54px',
              height: '54px',
              background: '#0f172a',
              borderRadius: '50%',
              border: '3px solid #f8fafc',
              color: '#f59e0b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '1.35rem',
              fontWeight: 900,
              boxShadow: '0 0 12px rgba(245, 158, 11, 0.6)',
            }}>
              {spinning ? '🎰' : '★'}
            </div>
          </div>
        </div>

        {/* Live Rolling Teaser while Spinning */}
        {spinning && teaserText && (
          <div style={{
            background: '#0f172a',
            color: '#fde047',
            borderRadius: '0.65rem',
            padding: '0.5rem 0.9rem',
            marginBottom: '0.85rem',
            fontWeight: 800,
            fontSize: '0.92rem',
            letterSpacing: '0.02em',
          }}>
            {teaserText}
          </div>
        )}

        {/* Rarity-Themed Reward Card */}
        {wonPerk && rarityStyle && (
          <div style={{
            background: rarityStyle.bg,
            border: `2.5px solid ${rarityStyle.border}`,
            borderRadius: '0.85rem',
            padding: '0.95rem 1rem',
            marginBottom: '0.9rem',
            boxShadow: `0 6px 18px ${rarityStyle.border}33`,
          }}>
            <div style={{ fontSize: '0.72rem', fontWeight: 900, textTransform: 'uppercase', letterSpacing: '0.06em', color: rarityStyle.badge }}>
              ✨ {wonPerk.rarity} REWARD UNLOCKED!
            </div>
            <div style={{ fontSize: '1.18rem', fontWeight: 900, color: rarityStyle.text, marginTop: '0.25rem' }}>
              {wonPerk.label}
            </div>
          </div>
        )}

        {/* Session Recent Wins */}
        {history.length > 0 && !spinning && (
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', justifyContent: 'center', marginBottom: '0.85rem' }}>
            {history.map((item, i) => (
              <span key={`${item.id}-${i}`} style={{
                fontSize: '0.68rem',
                fontWeight: 700,
                padding: '0.16rem 0.5rem',
                borderRadius: '99px',
                background: '#f8fafc',
                border: '1px solid #cbd5e1',
                color: '#334155',
              }}>
                {item.label}
              </span>
            ))}
          </div>
        )}

        {err && <div className="modal-err-box" style={{ marginBottom: '0.9rem' }}><i className="fas fa-circle-exclamation" /> {err}</div>}

        <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center' }}>
          <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
          <button
            type="button"
            className="btn-primary"
            disabled={spinning || (spinsRemaining ?? 0) < 1}
            onClick={spin}
            style={{ background: (spinsRemaining ?? 0) > 0 ? 'linear-gradient(135deg, #f59e0b, #d97706)' : '#94a3b8', borderColor: (spinsRemaining ?? 0) > 0 ? '#d97706' : '#94a3b8', fontWeight: 800 }}
          >
            {spinning
              ? <><i className="fas fa-spinner fa-spin" /> Rolling…</>
              : (spinsRemaining ?? 0) < 1
                ? <><i className="fas fa-lock" /> Close 1 Sale to Spin</>
                : wonPerk
                  ? <><i className="fas fa-rotate" /> Spin Again!</>
                  : <><i className="fas fa-play" /> Spin the Wheel!</>}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── Counselor Custom Count & 1-Time Daily Rechange Modal ─── */
function CounselorCustomCountModal({ token, initialStatus, currentCount, stats, onDone, onClose }) {
  const [statusCode, setStatusCode] = useState(initialStatus || 'sale_closed');
  const [count, setCount] = useState(currentCount || 0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [success, setSuccess] = useState('');

  const statusOptions = [
    { code: 'sale_closed', label: 'Sales Closed', icon: 'fa-trophy', color: '#059669' },
    { code: 'l1_selected', label: 'L1 Selected', icon: 'fa-clipboard-check', color: '#7c3aed' },
    { code: 'l2_selected', label: 'L2 Selected', icon: 'fa-award', color: '#c026d3' },
    { code: 'interested', label: 'Interested', icon: 'fa-comment-dots', color: '#2563eb' },
    { code: 'follow_up', label: 'Follow-ups', icon: 'fa-calendar-alt', color: '#d97706' },
  ];

  const currentOpt = statusOptions.find((s) => s.code === statusCode);

  function selectStatus(code) {
    setStatusCode(code);
    setErr('');
    setSuccess('');
    if (stats) {
      const current = code === 'sale_closed' ? (stats.sales_today || 0) :
                      code === 'l1_selected' ? (stats.l1_today || 0) :
                      code === 'l2_selected' ? (stats.l2_today || 0) :
                      code === 'interested' ? (stats.interested_today || 0) :
                      code === 'follow_up' ? (stats.followup_today || 0) : 0;
      setCount(current);
    }
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setErr('');
    setSuccess('');
    try {
      const res = await api('/api/counselor/custom-count', {
        method: 'POST',
        token,
        body: { status_code: statusCode, count: Number(count) },
      });
      setSuccess(res.message);
      setTimeout(() => onDone(), 1200);
    } catch (ex) {
      setErr(ex.message || 'Failed to update custom count');
    }
    setBusy(false);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modern-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-title">
            <i className="fas fa-calculator text-primary"></i>
            <h3>Set Daily Custom Count</h3>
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
              onClick={() => selectStatus(opt.code)}
            >
              <i className={`fas ${opt.icon}`}></i>
              <span>{opt.label}</span>
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="modern-modal-form" style={{ marginTop: '1rem' }}>
          <div className="count-stepper-box">
            <div className="stepper-label">
              <span>Today's Total Count for <b>{currentOpt?.label}</b>:</span>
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
              <b>1-Time Daily Rechange Safeguard</b>
              <p>
                If a count is entered incorrectly, you can rechange/correct it once per day. Verify your count before saving.
              </p>
            </div>
          </div>

          {err && <div className="modal-err-box"><i className="fas fa-circle-exclamation" /> {err}</div>}
          {success && <div className="modal-success-box"><i className="fas fa-circle-check" /> {success}</div>}

          <div className="modal-btn-row">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? <><i className="fas fa-spinner fa-spin" /> Saving…</> : <><i className="fas fa-save" /> Apply Count</>}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─── Counselor Profile & PIN Edit Modal ─── */
function CounselorProfileModal({ user, token, onPhotoClick, onClose }) {
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [success, setSuccess] = useState('');

  async function handlePinChange(e) {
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
      setSuccess('Security PIN updated successfully!');
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setTimeout(onClose, 1500);
    } catch (ex) {
      setErr(ex.message || 'Failed to update PIN');
    }
    setBusy(false);
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modern-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header-row">
          <div className="modal-title">
            <i className="fas fa-id-card text-primary"></i>
            <h3>Counselor Profile & Security</h3>
          </div>
          <button className="modal-close-btn" onClick={onClose}>×</button>
        </div>

        <div className="profile-details-preview">
          <div style={{ position: 'relative' }}>
            <Avatar p={user} size="4rem" />
            <button className="btn-profile-cam" onClick={onPhotoClick} title="Update photo">
              <i className="fas fa-camera" />
            </button>
          </div>
          <div>
            <div style={{ fontSize: '1.2rem', fontWeight: 800 }}>{user?.name}</div>
            <div style={{ color: '#64748b', fontSize: '0.9rem', marginTop: '0.2rem' }}>
              Employee ID: <b>{user?.employee_code}</b>
            </div>
            <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '0.2rem' }}>
              Program: <b>{user?.program_name || 'Assigned'}</b> · TL: <b>{user?.tl_name || 'Team Leader'}</b>
            </div>
          </div>
        </div>

        <form onSubmit={handlePinChange} className="modern-modal-form" style={{ marginTop: '1.2rem' }}>
          <h4 style={{ margin: '0 0 0.5rem', fontSize: '1rem', fontWeight: 800 }}>Change Security PIN</h4>
          <div className="form-group">
            <label>Current PIN (Default: 111111)</label>
            <input
              type="password"
              inputMode="numeric"
              placeholder="Current PIN"
              value={currentPin}
              onChange={(e) => setCurrentPin(e.target.value)}
              required
            />
          </div>
          <div className="form-group">
            <label>New Secret PIN (4-10 digits)</label>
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
              placeholder="Confirm New PIN"
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value)}
              required
            />
          </div>
          {err && <div className="modal-err-box"><i className="fas fa-circle-exclamation" /> {err}</div>}
          {success && <div className="modal-success-box"><i className="fas fa-circle-check" /> {success}</div>}
          <div className="modal-btn-row">
            <button type="button" className="btn-secondary" onClick={onClose}>Close</button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? <><i className="fas fa-spinner fa-spin" /> Updating…</> : <><i className="fas fa-key" /> Update PIN</>}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ─── Main Page ─── */
export default function CounselorPage() {
  const [session, setSession] = useState(() => JSON.parse(localStorage.getItem('counselor_session') || 'null'));
  const [profile, setProfile] = useState(null);
  const [stats, setStats] = useState(null);
  const [recent, setRecent] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [leadRef, setLeadRef] = useState('');
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [customCountModal, setCustomCountModal] = useState(null);
  const [showWheelModal, setShowWheelModal] = useState(false);
  const [rankTier, setRankTier] = useState(null);
  const [isOnFire, setIsOnFire] = useState(false);
  const [canSpinWheel, setCanSpinWheel] = useState(false);
  const [spinsRemaining, setSpinsRemaining] = useState(0);
  const [loginStreak, setLoginStreak] = useState(null);
  const [batchHistory, setBatchHistory] = useState([]);
  const [lifetimeStats, setLifetimeStats] = useState(null);
  const [historicalSales, setHistoricalSales] = useState([]);
  const [assignedPrograms, setAssignedPrograms] = useState([]);
  const [selectedProgramId, setSelectedProgramId] = useState(null);
  const [leadSource, setLeadSource] = useState('direct');
  const [incentives, setIncentives] = useState(null);
  const [showSlabDetails, setShowSlabDetails] = useState(false);
  const [historyTab, setHistoryTab] = useState('today'); // 'today' | 'history'
  const [darkMode, setDarkMode] = useState(() => localStorage.getItem('counselor_dark') === '1');
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [offlineCount, setOfflineCount] = useState(() => {
    try { return JSON.parse(localStorage.getItem('counselor_offline_queue') || '[]').length; } catch { return 0; }
  });
  const timer = useRef();
  const token = session?.token;

  function logout() {
    localStorage.removeItem('counselor_session');
    setSession(null);
    setProfile(null);
    setStats(null);
    setRankTier(null);
    setIsOnFire(false);
    setCanSpinWheel(false);
    setSpinsRemaining(0);
    setLoginStreak(null);
  }

  function onLogin(r) {
    localStorage.setItem('counselor_session', JSON.stringify(r));
    setSession(r);
  }

  const loadData = useCallback(async () => {
    if (!token) return;
    try {
      const data = await api('/api/counselor/me', { token });
      setProfile(data.user);
      setStats(data.stats);
      setRecent(data.recent || []);
      setRankTier(data.rank_tier);
      setIsOnFire(data.is_on_fire);
      setCanSpinWheel(data.can_spin_wheel);
      setSpinsRemaining(typeof data.spins_remaining === 'number' ? data.spins_remaining : (data.can_spin_wheel ? 1 : 0));
      setLoginStreak(data.login_streak);
      setBatchHistory(data.batch_history || []);
      setLifetimeStats(data.lifetime_stats || null);
      setHistoricalSales(data.historical_sales || []);
      const progs = data.assigned_programs || [];
      setAssignedPrograms(progs);
      if (progs.length > 0) {
        setSelectedProgramId((prev) => (prev && progs.some((p) => p.id === prev) ? prev : progs[0].id));
      }
      setIncentives(data.incentives || null);
    } catch (e) {
      if (e.status === 401) logout();
    }
  }, [token]);

  // Offline queue listener & auto-sync
  useEffect(() => {
    async function syncQueue() {
      setIsOnline(true);
      const queue = JSON.parse(localStorage.getItem('counselor_offline_queue') || '[]');
      if (!queue.length || !token) return;
      for (const item of queue) {
        try {
          await api('/api/events', { method: 'POST', token, body: item });
        } catch {}
      }
      localStorage.removeItem('counselor_offline_queue');
      setOfflineCount(0);
      loadData();
    }
    function handleOffline() { setIsOnline(false); }
    window.addEventListener('online', syncQueue);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', syncQueue);
      window.removeEventListener('offline', handleOffline);
    };
  }, [token, loadData]);

  useEffect(() => {
    document.body.classList.toggle('dark-mode', darkMode);
    localStorage.setItem('counselor_dark', darkMode ? '1' : '0');
  }, [darkMode]);

  useEffect(() => {
    if (!token) return;
    loadData();
    api('/api/statuses', { token })
      .then(setStatuses)
      .catch((e) => e.status === 401 && logout());
    const t = setInterval(() => {
      if (!document.hidden) loadData();
    }, 30_000);
    const onVisible = () => {
      if (!document.hidden) loadData();
    };
    document.addEventListener('visibilitychange', onVisible);

    // Real-time Socket.IO listener for instant celebration when TL logs a sale
    const s = connectSocket({ token });
    s.on('event:new', (ev) => {
      if (ev?.telecaller?.id === session?.user?.id) {
        loadData();
        if (ev?.status?.is_sale) {
          play(ev?.tl?.sale_sound || 'bell', { sound_enabled: '1' });
        }
      }
    });

    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      s.disconnect();
    };
  }, [token, loadData, session?.user?.id]);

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

  async function recordStatus(st, confirm = false) {
    if (busy) return;
    setBusy(true);

    const payload = {
      telecaller_id: profile?.id || session.user.id,
      status_code: st.code,
      lead_ref: leadRef.trim() || undefined,
      confirm_duplicate: confirm,
      program_id: selectedProgramId || undefined,
      lead_source: leadSource,
    };

    if (!navigator.onLine) {
      const q = JSON.parse(localStorage.getItem('counselor_offline_queue') || '[]');
      q.push(payload);
      localStorage.setItem('counselor_offline_queue', JSON.stringify(q));
      setOfflineCount(q.length);
      setLeadRef('');
      setToast({ id: Date.now(), label: `${st.label} (Queued Offline)`, is_sale: st.is_sale, seconds: 5 });
      setTimeout(() => setToast(null), 5000);
      setBusy(false);
      return;
    }

    try {
      const { event, undo_seconds } = await api('/api/events', {
        method: 'POST',
        token,
        body: payload,
      });

      clearTimeout(timer.current);
      setToast({ id: event.id, label: st.label, is_sale: st.is_sale, seconds: undo_seconds });
      timer.current = setTimeout(() => setToast(null), (undo_seconds + 1) * 1000);
      setLeadRef('');
      play(st.is_sale ? (event?.tl?.sale_sound || 'bell') : (st.sound || 'soft'), { sound_enabled: '1' });

      // Confetti burst on sale!
      if (st.is_sale) spawnConfetti();

      loadData();
    } catch (e) {
      if (e.code === 'DUPLICATE_CONFIRM') {
        setBusy(false);
        if (window.confirm(e.message)) return recordStatus(st, true);
        return;
      }
      if (e.status === 401) logout();
      else if (!navigator.onLine || e.message?.includes('Failed to fetch')) {
        const q = JSON.parse(localStorage.getItem('counselor_offline_queue') || '[]');
        q.push(payload);
        localStorage.setItem('counselor_offline_queue', JSON.stringify(q));
        setOfflineCount(q.length);
        setLeadRef('');
        setToast({ id: Date.now(), label: `${st.label} (Saved Offline)`, is_sale: st.is_sale, seconds: 5 });
        setTimeout(() => setToast(null), 5000);
      } else {
        alert(e.message || 'Failed to save entry');
      }
    }
    setBusy(false);
  }

  async function undo() {
    if (!toast) return;
    try {
      await api(`/api/events/${toast.id}/undo`, { method: 'POST', token });
      setToast(null);
      loadData();
    } catch (e) {
      alert(e.message || 'Undo failed');
    }
  }

  function onPhotoSaved(newUrl) {
    setProfile((p) => p ? { ...p, photo_url: newUrl } : p);
    setSession((s) => s ? { ...s, user: { ...s.user, photo_url: newUrl } } : s);
    setShowPhotoModal(false);
  }

  if (!token) return <CounselorLogin onLogin={onLogin} />;

  const user = profile || session?.user;
  const programName = user?.program_name || 'Assigned Program';
  const tlName = user?.tl_name || 'Team Leader';

  return (
    <div className={`counselor-container${darkMode ? ' dark' : ''}`}>
      {/* Confetti keyframes injected once */}
      <style>{`
        @keyframes confettiFall {
          0%   { opacity:1; transform: translateY(0) rotate(0deg) scale(1); }
          100% { opacity:0; transform: translateY(60vh) rotate(720deg) scale(0.3); }
        }
        .av-edit-badge {
          position:absolute;bottom:0;right:0;
          background:var(--accent,#3b82f6);color:#fff;
          border-radius:50%;width:1.4rem;height:1.4rem;
          display:flex;align-items:center;justify-content:center;
          font-size:0.65rem;border:2px solid #fff;
        }
        .rank-badge { display:inline-flex;align-items:center;gap:0.3em;
          padding:0.2em 0.7em;border-radius:999px;font-size:0.8rem;font-weight:700; }
        .rank-badge.rank-1 { background:#fef3c7;color:#92400e; }
        .rank-badge.rank-2 { background:#f1f5f9;color:#334155; }
        .rank-badge.rank-3 { background:#fdf4ff;color:#7e22ce; }
        .rank-badge.rank-4 { background:#f0fdf4;color:#166534; }
        .weekly-progress-card { background:var(--card-bg,#f8fafc);border:1px solid var(--border,#e2e8f0);
          border-radius:1rem;padding:1rem 1.25rem;margin-bottom:1rem; }
        .weekly-progress-header { display:flex;justify-content:space-between;align-items:center;
          font-weight:600;font-size:0.95rem;margin-bottom:0.6rem;color:var(--text,#1e293b); }
        .weekly-sales-num { font-size:1.2rem;color:var(--accent,#3b82f6); }
        .weekly-sales-num small { font-size:0.78rem;color:var(--muted,#64748b); }
        .weekly-bar-track { background:var(--border,#e2e8f0);border-radius:999px;height:10px;overflow:hidden;margin-bottom:0.5rem; }
        .weekly-bar-fill { background:linear-gradient(90deg,#3b82f6,#10b981);height:100%;border-radius:999px;transition:width 0.6s ease; }
        .weekly-progress-meta { display:flex;justify-content:space-between;font-size:0.82rem; }
        .weekly-pct { color:var(--accent,#3b82f6);font-weight:600; }
        .weekly-rem { color:var(--muted,#64748b); }
        .weekly-done { color:#10b981;font-weight:600; }
        .photo-upload-zone { border:2px dashed var(--accent,#3b82f6);border-radius:1rem;
          padding:2rem;text-align:center;cursor:pointer;display:flex;flex-direction:column;
          align-items:center;gap:0.5rem;color:var(--text,#1e293b); }
        .photo-preview-box { display:flex;flex-direction:column;align-items:center;gap:0.75rem; }
        .btn-secondary { padding:0.5rem 1rem;border-radius:0.5rem;border:1px solid var(--border,#e2e8f0);
          background:var(--card-bg,#f8fafc);cursor:pointer;font-weight:600;font-size:0.875rem; }
        .btn-danger { padding:0.4rem 0.9rem;border-radius:0.5rem;border:1px solid #fca5a5;
          background:#fef2f2;color:#dc2626;cursor:pointer;font-weight:600;font-size:0.82rem; }
        .btn-secondary.small,.btn-danger.small { font-size:0.78rem;padding:0.3rem 0.7rem; }
        .dark-mode .counselor-container, .counselor-container.dark {
          background:#0f172a;color:#e2e8f0;
          --card-bg:#1e293b;--border:#334155;--text:#e2e8f0;--muted:#94a3b8;
        }
        .dm-toggle { background:none;border:1px solid var(--border,#e2e8f0);border-radius:999px;
          padding:0.3rem 0.8rem;cursor:pointer;font-size:0.82rem;color:var(--text,#1e293b);
          display:flex;align-items:center;gap:0.4em; }
      `}</style>

      {/* Photo Modal */}
      {showPhotoModal && (
        <PhotoUploadModal token={token} onDone={onPhotoSaved} onClose={() => setShowPhotoModal(false)} />
      )}

      {/* Profile & PIN Edit Modal */}
      {showProfileModal && (
        <CounselorProfileModal
          user={user}
          token={token}
          onPhotoClick={() => { setShowProfileModal(false); setShowPhotoModal(true); }}
          onClose={() => setShowProfileModal(false)}
        />
      )}

      {/* Custom Count & Daily Rechange Modal */}
      {customCountModal && (
        <CounselorCustomCountModal
          token={token}
          initialStatus={customCountModal.status}
          currentCount={customCountModal.count}
          stats={stats}
          onDone={() => { setCustomCountModal(null); loadData(); }}
          onClose={() => setCustomCountModal(null)}
        />
      )}

      {/* Spin-the-Wheel / Milestone Bonus Modal */}
      {showWheelModal && (
        <CounselorWheelModal
          token={token}
          spinsRemaining={spinsRemaining}
          onSpinsChange={(n) => {
            setSpinsRemaining(n);
            setCanSpinWheel(n > 0);
          }}
          onWon={(perk) => {
            loadData();
            if (window.confetti) window.confetti();
          }}
          onClose={() => setShowWheelModal(false)}
        />
      )}

      {/* Offline Alert Banner */}
      {(!isOnline || offlineCount > 0) && (
        <div className="offline-sync-pill">
          <i className="fas fa-wifi-slash"></i>
          <span>
            {!isOnline ? 'Offline Mode' : 'Connected'} · {offlineCount} update{offlineCount === 1 ? '' : 's'} queued (will auto-sync)
          </span>
        </div>
      )}

      {/* Top Bar */}
      <header className="counselor-header">
        <div className="counselor-user-info">
          <div style={{ position: 'relative' }}>
            <Avatar p={user} size="3.2rem" onClick={() => setShowPhotoModal(true)} />
          </div>
          <div>
            <div className="counselor-name-row">
              <span className="counselor-name">{user?.name}</span>
              <span className="counselor-badge">{user?.employee_code}</span>
              {stats && <RankBadge rank={stats.rank_today} total={stats.active_callers_today} />}
            </div>
            <div className="counselor-meta">
              <span className="prog-pill"><i className="fas fa-building" /> {programName}</span>
              <span className="tl-pill"><i className="fas fa-user-tie" /> TL: {tlName}</span>
              {stats?.rank_today === 1 && (stats?.sales_today || 0) > 0 && (
                <span className="prog-pill" style={{ background: '#fef3c7', color: '#92400e', border: '1px solid #f59e0b', fontWeight: 800 }}>
                  👑 #1 Today — Hold the crown!
                </span>
              )}
              {stats?.rank_today > 1 && (
                <span className="prog-pill" style={{ background: '#e0f2fe', color: '#0369a1', fontWeight: 700 }}>
                  ⚡ Chase #{stats.rank_today - 1} today!
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="counselor-actions">
          <button className="btn-secondary small" onClick={() => setShowProfileModal(true)} title="Edit profile and change PIN">
            <i className="fas fa-user-pen" /> Edit Profile
          </button>
          <button className="dm-toggle" onClick={() => setDarkMode((d) => !d)} title="Toggle dark mode">
            <i className={`fas ${darkMode ? 'fa-sun' : 'fa-moon'}`} />
            {darkMode ? 'Light' : 'Dark'}
          </button>
          <button className="btn-refresh" onClick={loadData} title="Refresh stats">
            <i className="fas fa-sync-alt" />
          </button>
          <button className="btn-logout" onClick={logout}>
            <i className="fas fa-sign-out-alt" /> Sign out
          </button>
        </div>
      </header>

      {/* Daily Login Streak Status & Inactivity Alert Banner */}
      {loginStreak?.streak_warning && (
        <div className={`counselor-streak-alert-box ${loginStreak.status}`} style={{
          background: loginStreak.status === 'ended' ? '#fef2f2' : '#fffbeb',
          border: `1.5px solid ${loginStreak.status === 'ended' ? '#ef4444' : '#f59e0b'}`,
          borderRadius: '1rem',
          padding: '0.85rem 1.15rem',
          marginBottom: '1rem',
          display: 'flex',
          alignItems: 'center',
          gap: '0.9rem',
          boxShadow: '0 2px 10px rgba(0,0,0,0.04)',
        }}>
          <div style={{
            fontSize: '1.4rem',
            color: loginStreak.status === 'ended' ? '#ef4444' : '#d97706',
          }}>
            <i className={`fas ${loginStreak.status === 'ended' ? 'fa-triangle-exclamation' : 'fa-clock'}`} />
          </div>
          <div style={{ flex: 1 }}>
            <div style={{
              fontWeight: 800,
              fontSize: '0.92rem',
              color: loginStreak.status === 'ended' ? '#991b1b' : '#92400e',
              marginBottom: '0.2rem',
            }}>
              {loginStreak.status === 'ended' ? 'STREAK ENDED (>4 DAYS INACTIVE)' : 'DAILY LOGIN REMINDER'}
            </div>
            <div style={{
              fontSize: '0.84rem',
              color: loginStreak.status === 'ended' ? '#b91c1c' : '#78350f',
              lineHeight: 1.35,
            }}>
              {loginStreak.streak_warning}
            </div>
          </div>
        </div>
      )}

      {/* Gamification Level-Up & On-Fire Hub */}
      <div className="counselor-gamification-card" style={{
        background: 'var(--card-bg, #ffffff)',
        border: `1.5px solid ${isOnFire ? '#f59e0b' : 'var(--border, #e2e8f0)'}`,
        borderRadius: '1rem',
        padding: '0.9rem 1.15rem',
        marginBottom: '1rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: '0.8rem',
        boxShadow: isOnFire ? '0 4px 15px rgba(245, 158, 11, 0.2)' : '0 1px 3px rgba(0,0,0,0.05)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <div style={{
            width: '42px',
            height: '42px',
            borderRadius: '0.75rem',
            background: rankTier?.badge_bg || '#64748b',
            color: '#ffffff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '1.25rem',
            boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
          }}>
            <i className={rankTier?.icon || 'fas fa-shield'} />
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 800, fontSize: '1rem', color: rankTier?.color || 'var(--text, #1e293b)' }}>
                {rankTier?.tier || 'Cadet'}
              </span>
              <span style={{
                fontSize: '0.72rem',
                fontWeight: 700,
                background: 'var(--border, #e2e8f0)',
                color: 'var(--text, #334155)',
                padding: '0.15rem 0.5rem',
                borderRadius: '999px',
              }}>
                Level {rankTier?.level || 0}
              </span>
              <span style={{
                fontSize: '0.72rem',
                fontWeight: 800,
                background: loginStreak?.status === 'ended' ? '#fee2e2' : 'rgba(245, 158, 11, 0.12)',
                color: loginStreak?.status === 'ended' ? '#991b1b' : '#b45309',
                border: `1px solid ${loginStreak?.status === 'ended' ? '#f87171' : 'rgba(245, 158, 11, 0.4)'}`,
                padding: '0.15rem 0.55rem',
                borderRadius: '999px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.3rem',
              }} title={loginStreak?.status === 'ended' ? 'Streak ended (>4 days inactive)' : `${loginStreak?.current_streak || 1} day login streak`}>
                <i className="fas fa-fire-flame-curved" style={{ color: loginStreak?.status === 'ended' ? '#ef4444' : '#f59e0b' }} />
                <span>{loginStreak?.status === 'ended' ? 'Streak Reset' : `${loginStreak?.current_streak || 1}d Streak`}</span>
              </span>
              {isOnFire && (
                <span style={{
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  background: 'linear-gradient(135deg, #fef3c7, #fed7aa)',
                  color: '#c2410c',
                  border: '1px solid #f97316',
                  padding: '0.15rem 0.55rem',
                  borderRadius: '999px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                }}>
                  <i className="fas fa-fire fa-beat" /> ON FIRE
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginTop: '0.3rem' }}>
              <div style={{ width: '110px', height: '6px', background: 'var(--border, #e2e8f0)', borderRadius: '999px', overflow: 'hidden' }}>
                <div style={{ width: `${rankTier?.progress_pct || 0}%`, height: '100%', background: rankTier?.badge_bg || '#3b82f6', borderRadius: '999px', transition: 'width 0.4s' }} />
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--muted, #64748b)', fontWeight: 600 }}>
                {rankTier?.sales_needed > 0
                  ? `${rankTier.sales_needed} more sale to ${rankTier.next_tier}`
                  : 'Highest Rank Reached!'}
              </span>
            </div>
          </div>
        </div>

        <div>
          <button
            type="button"
            className="btn"
            disabled={!canSpinWheel}
            onClick={() => setShowWheelModal(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.45rem',
              padding: '0.55rem 0.95rem',
              borderRadius: '0.75rem',
              fontSize: '0.85rem',
              fontWeight: 800,
              cursor: canSpinWheel ? 'pointer' : 'not-allowed',
              background: canSpinWheel ? 'linear-gradient(135deg, #f59e0b, #d97706)' : 'var(--border, #e2e8f0)',
              color: canSpinWheel ? '#ffffff' : 'var(--muted, #94a3b8)',
              border: 'none',
              boxShadow: canSpinWheel ? '0 3px 10px rgba(245, 158, 11, 0.35)' : 'none',
            }}
            title={canSpinWheel ? 'Spin the Wheel of Fortune!' : 'Close at least 1 sale today to unlock the wheel'}
          >
            <i className="fas fa-dharmachakra" />
            <span>{canSpinWheel ? `Spin Wheel (${spinsRemaining})` : 'Spin Wheel'}</span>
          </button>
        </div>
      </div>

      {/* Active Batch Progress */}
      <WeeklyProgress
        salesWeek={stats?.sales_week || 0}
        programTarget={user?.program_target || 0}
        activeBatch={batchHistory.find((b) => b.active === 1)}
        salesBatch={stats?.sales_today || 0}
      />

      {/* Live Batch-Wise Incentive Estimator ("Up to ₹X") */}
      {incentives && (
        <section className="weekly-progress-card" style={{ borderLeft: '4px solid #10b981', background: 'linear-gradient(135deg, rgba(16,185,129,0.08), rgba(59,130,246,0.05))' }}>
          <div className="weekly-progress-header" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <i className="fas fa-indian-rupee-sign" style={{ color: '#059669' }} />
              <b>Batch Incentive Estimator</b>
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span className="weekly-sales-num" style={{ color: '#059669' }}>
                Est. Net: ₹{(incentives.total_estimated_net ?? incentives.total_estimated_max ?? 0).toLocaleString('en-IN')}
              </span>
              {(incentives.total_partner_share || 0) > 0 && (
                <span className="pill" style={{ background: '#eff6ff', color: '#1d4ed8', fontSize: '0.73rem' }}>
                  100% Max: ₹{(incentives.total_estimated_max || 0).toLocaleString('en-IN')}
                </span>
              )}
              {incentives.total_verified_final !== null && incentives.total_verified_final !== undefined && (
                <span className="pill green" style={{ fontSize: '0.75rem' }}>
                  Verified: ₹{Number(incentives.total_verified_final).toLocaleString('en-IN')}
                </span>
              )}
              <button
                type="button"
                className="btn-secondary small"
                onClick={() => setShowSlabDetails((v) => !v)}
                style={{ padding: '0.25rem 0.6rem', fontSize: '0.76rem' }}
              >
                {showSlabDetails ? 'Hide Slabs' : 'View Slabs'}
              </button>
            </div>
          </div>

          <p className="muted" style={{ margin: '0.35rem 0 0.6rem', fontSize: '0.78rem' }}>
            <i className="fas fa-circle-info" /> Direct leads earn 100%; Channel Partner leads earn 60% (40% to partner). Final payout is verified by Finance at batch end.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.6rem' }}>
            {(incentives.programs || []).map((ip) => (
              <div key={ip.program_id} style={{ background: 'rgba(255,255,255,0.75)', borderRadius: '0.65rem', padding: '0.65rem 0.8rem', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontWeight: 700, fontSize: '0.86rem', color: '#0f172a' }}>
                  <span>{ip.program_name} {ip.batch_name ? `· ${ip.batch_name}` : ''}</span>
                  <span style={{ color: '#059669' }}>₹{(ip.estimated_net_amount ?? ip.estimated_max_amount ?? 0).toLocaleString('en-IN')}</span>
                </div>
                <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: '0.25rem' }}>
                  Batch Sales: <b>{ip.sales_count}</b>
                  {(ip.channel_partner_sales || 0) > 0 ? ` (Direct: ${ip.direct_sales || 0} · Partner: ${ip.channel_partner_sales})` : ''}
                  {ip.current_rate > 0 ? ` · Slab: ₹${ip.current_rate.toLocaleString('en-IN')}` : ' · Starter slab'}
                </div>
                {ip.next_slab ? (
                  <div style={{ fontSize: '0.76rem', color: '#2563eb', fontWeight: 600, marginTop: '0.2rem' }}>
                    🔥 {ip.next_slab.sales_needed} more sale{ip.next_slab.sales_needed > 1 ? 's' : ''} to unlock ₹{ip.next_slab.rate_per_sale.toLocaleString('en-IN')}/sale!
                  </div>
                ) : ip.sales_count > 0 ? (
                  <div style={{ fontSize: '0.76rem', color: '#059669', fontWeight: 700, marginTop: '0.2rem' }}>
                    🏆 Top slab unlocked (₹{ip.current_rate.toLocaleString('en-IN')}/sale)!
                  </div>
                ) : null}
                {ip.payout_record?.final_actual_amount !== null && ip.payout_record?.final_actual_amount !== undefined && (
                  <div style={{ marginTop: '0.35rem', paddingTop: '0.35rem', borderTop: '1px dashed #cbd5e1', fontSize: '0.78rem', fontWeight: 700, color: '#0f766e' }}>
                    ✅ Finance Verified: ₹{Number(ip.payout_record.final_actual_amount).toLocaleString('en-IN')} ({ip.payout_record.status?.toUpperCase()})
                    {ip.payout_record.channel_deduction > 0 ? ` · Partner Deduction: ₹${ip.payout_record.channel_deduction}` : ''}
                  </div>
                )}

                {showSlabDetails && (ip.breakdown || []).length > 0 && (
                  <div style={{ marginTop: '0.5rem', fontSize: '0.75rem', borderTop: '1px solid #e2e8f0', paddingTop: '0.4rem' }}>
                    {ip.breakdown.map((b, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '0.12rem 0', color: b.unlocked ? '#0f172a' : '#94a3b8', fontWeight: b.count_in_slab > 0 ? 700 : 400 }}>
                        <span>{b.label} (₹{b.rate_per_sale})</span>
                        <span>{b.count_in_slab > 0 ? `${b.count_in_slab} × ₹${b.rate_per_sale} = ₹${b.amount.toLocaleString('en-IN')}` : '—'}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {(incentives.historical_payouts || []).length > 0 && (
            <div style={{ marginTop: '0.75rem', paddingTop: '0.65rem', borderTop: '1px solid #cbd5e1' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 800, color: '#0f172a', marginBottom: '0.4rem' }}>
                <i className="fas fa-receipt" style={{ color: '#059669' }} /> Verified Batch Payout History
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.45rem' }}>
                {incentives.historical_payouts.map((hp) => (
                  <div key={hp.id} style={{ background: 'rgba(255,255,255,0.85)', borderRadius: '0.55rem', padding: '0.45rem 0.65rem', border: '1px solid #e2e8f0', fontSize: '0.76rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                      <span>{hp.program_name} · {hp.batch_name}</span>
                      <span style={{ color: '#059669' }}>
                        {hp.final_actual_amount !== null && hp.final_actual_amount !== undefined ? `₹${Number(hp.final_actual_amount).toLocaleString('en-IN')}` : 'Pending'}
                      </span>
                    </div>
                    <div className="muted" style={{ fontSize: '0.72rem', marginTop: '0.15rem' }}>
                      Status: <b>{String(hp.status || 'estimated').toUpperCase()}</b>
                      {hp.channel_deduction > 0 ? ` · Partner Ded: ₹${hp.channel_deduction}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Today's Scoreboard Chips */}
      <section className="counselor-metrics">
        <div className="metric-card sales">
          <div className="metric-icon"><i className="fas fa-bell" /></div>
          <div className="metric-data">
            <span className="metric-num">{stats?.sales_today ?? 0}</span>
            <span className="metric-lbl" title="Sales Closed">Sales Closed</span>
          </div>
          <button
            className="tile-metric-edit-btn"
            title="Set custom count / 1-time daily rechange"
            onClick={() => setCustomCountModal({ status: 'sale_closed', count: stats?.sales_today ?? 0 })}
          >
            <i className="fas fa-pencil" />
          </button>
        </div>
        <div className="metric-card interested">
          <div className="metric-icon"><i className="fas fa-comment-dots" /></div>
          <div className="metric-data">
            <span className="metric-num">{stats?.interested_today ?? 0}</span>
            <span className="metric-lbl" title="Interested">Interested</span>
          </div>
        </div>
        <div className="metric-card followup">
          <div className="metric-icon"><i className="fas fa-calendar-alt" /></div>
          <div className="metric-data">
            <span className="metric-num">{stats?.followup_today ?? 0}</span>
            <span className="metric-lbl" title="Follow-ups">Follow-ups</span>
          </div>
        </div>
        <div className="metric-card l1">
          <div className="metric-icon"><i className="fas fa-clipboard-check" /></div>
          <div className="metric-data">
            <span className="metric-num">{stats?.l1_today ?? 0}</span>
            <span className="metric-lbl" title="L1 Selected">L1 Selected</span>
          </div>
          <button
            className="tile-metric-edit-btn"
            title="Set custom count / 1-time daily rechange"
            onClick={() => setCustomCountModal({ status: 'l1_selected', count: stats?.l1_today ?? 0 })}
          >
            <i className="fas fa-pencil" />
          </button>
        </div>
        <div className="metric-card l2">
          <div className="metric-icon"><i className="fas fa-award" /></div>
          <div className="metric-data">
            <span className="metric-num">{stats?.l2_today ?? 0}</span>
            <span className="metric-lbl" title="L2 Selected">L2 Selected</span>
          </div>
          <button
            className="tile-metric-edit-btn"
            title="Set custom count / 1-time daily rechange"
            onClick={() => setCustomCountModal({ status: 'l2_selected', count: stats?.l2_today ?? 0 })}
          >
            <i className="fas fa-pencil" />
          </button>
        </div>
        <div className="metric-card total">
          <div className="metric-icon"><i className="fas fa-chart-line" /></div>
          <div className="metric-data">
            <span className="metric-num">{stats?.total_today ?? 0}</span>
            <span className="metric-lbl" title="Total Updates">Total Updates</span>
          </div>
        </div>
      </section>

      {/* 1-Tap Fast Logger */}
      <section className="counselor-logger-panel">
        <div className="panel-title-row">
          <h3><i className="fas fa-bolt text-amber" /> Quick Action · 1-Tap Status Logger</h3>
          <span className="muted"><i className="fas fa-broadcast-tower" /> Updates reflect on 108" TV live</span>
        </div>

        {assignedPrograms.length > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '0.75rem', padding: '0.5rem 0.65rem', background: '#eff6ff', borderRadius: '0.7rem', border: '1px solid #bfdbfe' }}>
            <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#1e3a8a' }}>
              <i className="fas fa-layer-group" /> Log under Program:
            </span>
            {assignedPrograms.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedProgramId(p.id)}
                className={selectedProgramId === p.id ? 'btn-primary small' : 'btn-secondary small'}
                style={{ padding: '0.3rem 0.75rem', fontSize: '0.8rem' }}
              >
                {p.name}
              </button>
            ))}
          </div>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', marginBottom: '0.75rem', padding: '0.45rem 0.65rem', background: '#f8fafc', borderRadius: '0.7rem', border: '1px solid #e2e8f0' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155' }}>
            <i className="fas fa-handshake" /> Lead Source:
          </span>
          <button
            type="button"
            onClick={() => setLeadSource('direct')}
            className={leadSource === 'direct' ? 'btn-primary small' : 'btn-secondary small'}
            style={{ padding: '0.28rem 0.7rem', fontSize: '0.78rem' }}
          >
            Direct Lead (100%)
          </button>
          <button
            type="button"
            onClick={() => setLeadSource('channel_partner')}
            className={leadSource === 'channel_partner' ? 'btn-primary small' : 'btn-secondary small'}
            style={{ padding: '0.28rem 0.7rem', fontSize: '0.78rem', background: leadSource === 'channel_partner' ? '#7c3aed' : undefined }}
          >
            Channel Partner (60% / 40%)
          </button>
        </div>

        <div className="lead-ref-bar">
          <input
            type="text"
            className="counselor-input"
            placeholder="Lead ID / Phone number / Client name (optional)"
            value={leadRef}
            onChange={(e) => setLeadRef(e.target.value)}
            maxLength={40}
          />
        </div>

        <div className="counselor-status-grid">
          {statuses
            .filter((s) => !['callback', 'not_interested'].includes(s.code))
            .map((s) => {
              const isSale = s.code === 'sale_closed';
              return (
                <button
                  key={s.id}
                  disabled={busy}
                  className={`btn-status-tile ${isSale ? 'tile-sale' : ''}`}
                  style={{ '--accent-color': s.color || '#3b82f6' }}
                  onClick={() => recordStatus(s)}
                >
                  <span className="status-tile-icon">
                    {s.code === 'sale_closed' && <i className="fas fa-bell" />}
                    {s.code === 'interested' && <i className="fas fa-comment-dots" />}
                    {s.code === 'follow_up' && <i className="fas fa-calendar-alt" />}
                    {s.code === 'l1_selected' && <i className="fas fa-clipboard-check" />}
                    {s.code === 'l2_selected' && <i className="fas fa-award" />}
                    {!['sale_closed', 'interested', 'follow_up', 'l1_selected', 'l2_selected'].includes(s.code) && (
                      <i className="fas fa-check" />
                    )}
                  </span>
                  <span className="status-tile-label">{s.label}</span>
                  {isSale && <span className="status-tile-sparkle"><i className="fas fa-sparkles" /> CELEBRATE</span>}
                </button>
              );
            })}
        </div>
      </section>

      {/* Batch-Wise Sales & Lifetime Historical Breakdown */}
      {(batchHistory.length > 0 || lifetimeStats) && (
        <section className="counselor-history-panel" style={{ marginBottom: '1rem' }}>
          <div className="panel-title-row" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
            <h3><i className="fas fa-layer-group" style={{ color: '#2563eb' }} /> Batch-Wise &amp; Historical Sales</h3>
            <span style={{
              fontSize: '0.8rem',
              fontWeight: 800,
              background: '#ecfdf5',
              color: '#047857',
              padding: '0.2rem 0.65rem',
              borderRadius: '999px',
              border: '1px solid #a7f3d0',
            }}>
              🏆 Lifetime Sales: {lifetimeStats?.total_sales ?? 0}
            </span>
          </div>

          {batchHistory.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.6rem', marginTop: '0.5rem' }}>
              {batchHistory.map((b) => (
                <div
                  key={b.batch_id}
                  style={{
                    background: 'var(--card-bg, #f8fafc)',
                    border: `1.5px solid ${b.active ? '#3b82f6' : 'var(--border, #e2e8f0)'}`,
                    borderRadius: '0.75rem',
                    padding: '0.7rem 0.9rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.25rem' }}>
                    <strong style={{ fontSize: '0.9rem', color: 'var(--text, #1e293b)' }}>{b.batch_name}</strong>
                    <span style={{
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      padding: '0.1rem 0.45rem',
                      borderRadius: '999px',
                      background: b.active ? '#dbeafe' : '#e2e8f0',
                      color: b.active ? '#1d4ed8' : '#475569',
                    }}>
                      {b.active ? '● Active' : 'Completed'}
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: '0.74rem', marginBottom: '0.4rem' }}>
                    {b.start_date || 'N/A'}{b.end_date ? ` → ${b.end_date}` : ''}
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem', fontWeight: 700 }}>
                    <span style={{ color: '#059669' }}>Sales: {b.my_sales}</span>
                    <span style={{ color: '#7c3aed' }}>L1: {b.my_l1}</span>
                    <span style={{ color: '#c026d3' }}>L2: {b.my_l2}</span>
                    <span className="muted">Upd: {b.my_updates}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Today's Personal Log History & Historical Sales */}
      <section className="counselor-history-panel">
        <div className="panel-title-row" style={{ flexWrap: 'wrap', gap: '0.6rem' }}>
          <div className="modern-segmented-tabs" style={{ width: 'auto', marginBottom: 0, flex: '1 1 240px' }}>
            <button
              type="button"
              className={`modern-tab-btn ${historyTab === 'today' ? 'active' : ''}`}
              onClick={() => setHistoryTab('today')}
            >
              <i className="fas fa-history" /> Today ({recent.length})
            </button>
            <button
              type="button"
              className={`modern-tab-btn ${historyTab === 'history' ? 'active' : ''}`}
              onClick={() => setHistoryTab('history')}
            >
              <i className="fas fa-trophy" /> Historical Sales ({historicalSales.length})
            </button>
          </div>
          <span className="muted" style={{ fontSize: '0.82rem', fontWeight: 700 }}>
            {historyTab === 'today' ? `${recent.length} logged today` : `${lifetimeStats?.total_sales ?? historicalSales.length} all-time sales`}
          </span>
        </div>

        {historyTab === 'history' ? (
          historicalSales.length === 0 ? (
            <div className="empty-history">
              <i className="fas fa-trophy" style={{ fontSize: '2.2rem', color: '#94a3b8', marginBottom: '0.5rem', display: 'block' }} />
              <span>No historical sales recorded yet.</span>
            </div>
          ) : (
            <div className="history-list">
              {historicalSales.map((item) => (
                <div key={item.id} className="history-item sale-item">
                  <div className="history-status-tag" style={{ backgroundColor: item.color || '#10b981' }}>
                    <i className="fas fa-bell" style={{ marginRight: '0.4rem' }} />
                    {item.label}
                  </div>
                  <div className="history-ref">
                    {item.batch_name ? <span style={{ fontWeight: 700, color: '#2563eb', marginRight: '0.4rem' }}>[{item.batch_name}]</span> : null}
                    {item.lead_ref ? <span>Lead: <b>{item.lead_ref}</b></span> : <span className="muted">Sale closure</span>}
                  </div>
                  <div className="history-time">
                    <i className="fas fa-calendar-day" /> {item.business_date} · {new Date(item.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>
              ))}
            </div>
          )
        ) : recent.length === 0 ? (
          <div className="empty-history">
            <i className="fas fa-clipboard-list" style={{ fontSize: '2.5rem', color: '#94a3b8', marginBottom: '0.5rem', display: 'block' }} />
            <span>No calls logged yet today. Tap any button above to record your first call!</span>
          </div>
        ) : (
          <div className="history-list">
            {recent.map((item) => (
              <div key={item.id} className={`history-item ${item.is_sale ? 'sale-item' : ''}`}>
                <div className="history-status-tag" style={{ backgroundColor: item.color || '#3b82f6' }}>
                  {item.is_sale && <i className="fas fa-bell" style={{ marginRight: '0.4rem' }} />}
                  {item.label}
                </div>
                <div className="history-ref">
                  {item.lead_ref ? <span>Lead: <b>{item.lead_ref}</b></span> : <span className="muted">Direct update</span>}
                </div>
                <div className="history-time">
                  <i className="fas fa-clock" /> {new Date(item.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 10-Second Undo Toast */}
      {toast && (
        <div className="counselor-undo-toast">
          <div className="toast-content">
            <span className="toast-icon">
              {toast.is_sale ? <i className="fas fa-glass-cheers text-amber" /> : <i className="fas fa-check-circle text-green" />}
            </span>
            <div>
              <div className="toast-title">Recorded: <b>{toast.label}</b></div>
              <div className="toast-sub">Broadcasted to 108" TV live!</div>
            </div>
          </div>
          <button className="btn-undo-toast" onClick={undo}>
            <i className="fas fa-undo-alt" /> UNDO ({toast.seconds}s)
          </button>
        </div>
      )}
    </div>
  );
}
