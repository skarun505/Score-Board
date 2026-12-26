import { useEffect, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import { connectSocket } from '../socket.js';
import { play, unlockAudio, isUnlocked } from '../sound.js';
import { api } from '../api.js';

const STALE_MS = 75_000;
const WORK_START_HOUR_IST = 9;  // 9:00 AM IST
const WORK_END_HOUR_IST = 20;   // 8:00 PM IST
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function isWorkingHoursIST(ts = Date.now()) {
  try {
    const hourStr = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      hour12: false,
    }).format(new Date(ts));
    const hour = Number(hourStr) % 24;
    return hour >= WORK_START_HOUR_IST && hour < WORK_END_HOUR_IST;
  } catch {
    return true;
  }
}

function fireConfetti(big) {
  const end = Date.now() + (big ? 4000 : 2000);
  (function frame() {
    confetti({ particleCount: big ? 8 : 4, angle: 60, spread: 80, origin: { x: 0, y: 0.7 } });
    confetti({ particleCount: big ? 8 : 4, angle: 120, spread: 80, origin: { x: 1, y: 0.7 } });
    if (Date.now() < end) requestAnimationFrame(frame);
  })();
}

function Avatar({ p, big, size }) {
  const initials = p?.name
    ? p.name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase()
    : '??';
  const cls = 'tv-avatar' + (big ? ' big' : '');
  const style = size ? { width: size, height: size, fontSize: `calc(${size} * 0.4)` } : {};
  return p?.photo_url ? (
    <img className={cls} style={style} src={p.photo_url} alt="" />
  ) : (
    <div className={cls} style={style}>{initials}</div>
  );
}

export function getCleanProgramName(name) {
  return name || '';
}

function usePage(items, size, ms) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / size));
  useEffect(() => {
    const t = setInterval(() => setPage((p) => (p + 1) % pages), ms);
    return () => clearInterval(t);
  }, [pages, ms]);
  const p = page % pages;
  return { slice: items.slice(p * size, p * size + size), page: p, pages };
}

const HYPE_HEADLINES = [
  'BOOM! ANOTHER SALE CLOSED!',
  'UNSTOPPABLE! POINT SCORED!',
  'THAT’S HOW WE WIN!',
  'FLOOR ON FIRE! SALE CLOSED!',
  'BOOM! DEAL SEALED!',
  'CHAMPION MOVE! SALE CLOSED!',
];

function CelebrationModal({ batch, milestone, tlArena, programs, onFire, topToday, onClose }) {
  const one = batch.length === 1 ? batch[0] : null;
  const team = one ? (tlArena || []).find((t) => t.tl_id === one.tl?.id) : null;
  const prog = one ? (programs || []).find((p) => p.id === one.program?.id) : null;
  const accent = team?.color || '#f59e0b';
  const headline = HYPE_HEADLINES[(one?.id || batch.length) % HYPE_HEADLINES.length];
  const hotInfo = one ? (onFire || []).find((u) => u.id === one.telecaller?.id) : null;
  const callerToday = one ? (topToday || []).find((u) => u.id === one.telecaller?.id) : null;
  const progPct = prog && prog.daily_target > 0
    ? Math.min(100, Math.round(((prog.batch_sales ?? prog.sales ?? 0) / prog.daily_target) * 100))
    : 0;

  return (
    <div className="tv-celebrate-overlay" onClick={onClose} title="Click anywhere to dismiss">
      <div className="celebrate-backdrop-glow" style={{ background: `radial-gradient(circle, ${accent}33 0%, transparent 70%)` }} />
      <div
        className="celebrate-card war-celebrate-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          borderColor: accent,
          boxShadow: `0 24px 64px rgba(15, 23, 42, 0.35), 0 0 40px ${accent}55`,
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {milestone && (
          <div className="celebrate-milestone-pill" style={{ background: accent, color: '#ffffff' }}>
            <i className="fas fa-trophy"></i> {milestone.label}
          </div>
        )}
        {one ? (
          <>
            <div className="war-shockwave-wrap">
              <span className="war-shockwave-ring" style={{ borderColor: accent }} />
              <div className="celebrate-avatar-ring" style={{ borderColor: accent, boxShadow: `0 0 28px ${accent}66` }}>
                <Avatar p={one.telecaller} big />
              </div>
            </div>
            <div className="celebrate-kicker" style={{ color: accent }}>
              <i className="fas fa-bolt"></i> {headline} <i className="fas fa-bolt"></i>
            </div>
            <div className="celebrate-name">{one.telecaller.name}</div>
            <div className="celebrate-details">
              <span className="celebrate-prog" title={one.program.name}>
                <i className="fas fa-building" style={{ color: accent }}></i> {getCleanProgramName(one.program.name)}
              </span>
              <span className="celebrate-divider">•</span>
              <span className="celebrate-tl"><i className="fas fa-user-tie" style={{ color: accent }}></i> TL: {one.tl.name}</span>
            </div>

            {/* Streak / Today Sales Badge */}
            {(hotInfo || callerToday) && (
              <div className="war-caller-badges">
                {callerToday && (
                  <span className="war-caller-pill">
                    <i className="fas fa-star"></i> Sale #{callerToday.sales} Today
                  </span>
                )}
                {hotInfo && (
                  <span className="war-caller-pill is-fire">
                    <i className="fas fa-fire"></i> ON FIRE · {hotInfo.recent_sales} in 60m!
                  </span>
                )}
              </div>
            )}

            {/* Live Program Progress Bar Jump */}
            {prog && (
              <div className="war-prog-jump-box">
                <div className="war-prog-jump-meta">
                  <span>{prog.name}{prog.batch_name ? ` · ${prog.batch_name}` : ''}</span>
                  <b>{prog.batch_sales ?? prog.sales ?? 0} / {prog.daily_target} ({progPct}%)</b>
                </div>
                <div className="war-prog-jump-track">
                  <div className="war-prog-jump-fill" style={{ width: `${progPct}%`, background: accent }} />
                </div>
              </div>
            )}

            {team && (
              <div className="war-team-jump-pill" style={{ borderColor: accent }}>
                <span>Team {team.tl_name}</span>
                <strong style={{ color: accent }}>→ {team.batch_sales} / {team.batch_target} ({team.target_pct}%)</strong>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="celebrate-kicker" style={{ color: '#b45309' }}>
              <i className="fas fa-fire"></i> MASSIVE SALES BURST! <i className="fas fa-fire"></i>
            </div>
            <div className="celebrate-name">{batch.length} NEW SALES CLOSED!</div>
            <div className="celebrate-burst-grid">
              {batch.slice(0, 8).map((e) => (
                <div key={e.id} className="burst-chip">
                  <Avatar p={e.telecaller} size="2.4em" />
                  <span>{e.telecaller.name} ({getCleanProgramName(e.program.name)})</span>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="war-dismiss-hint">
          <i className="fas fa-info-circle"></i> Auto-closing · Click backdrop to dismiss
        </div>
        {/* 5-second shrinking countdown bar */}
        <div className="war-popup-timer-track">
          <div className="war-popup-timer-fill" style={{ background: accent }} />
        </div>
      </div>
    </div>
  );
}

export default function TVPage() {
  const params = new URLSearchParams(location.search);
  const key = params.get('key') || '';
  const autoSound = params.get('autosound') === '1';

  const [snap, setSnap] = useState(null);
  const [online, setOnline] = useState(false);
  const [lastUpdate, setLastUpdate] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [forceWake, setForceWake] = useState(false);
  const inWorkingHours = isWorkingHoursIST(now);
  const isSleeping = !inWorkingHours && !forceWake;

  // Reset manual override once regular working hours begin at 9:00 AM IST
  useEffect(() => {
    if (inWorkingHours && forceWake) setForceWake(false);
  }, [inWorkingHours, forceWake]);
  const [celebration, setCelebration] = useState(null);
  const [wheelCelebration, setWheelCelebration] = useState(null);
  const [slabCelebration, setSlabCelebration] = useState(null);
  const [overtakeBanner, setOvertakeBanner] = useState(null);
  const prevLeaderIdRef = useRef(null);
  const overtakeTimerRef = useRef(null);
  const [soundReady, setSoundReady] = useState(isUnlocked());
  const buildVersionRef = useRef(null);
  const [tvSlideMode, setTvSlideMode] = useState('champion'); // 'champion' | 'arena'
  const [shift, setShift] = useState({ x: 0, y: 0 });
  const [connError, setConnError] = useState(null);
  const [progChampIndex, setProgChampIndex] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, []);

  const toggleFullscreen = () => {
    try {
      if (!document.fullscreenElement && !document.webkitFullscreenElement) {
        if (document.documentElement.requestFullscreen) {
          document.documentElement.requestFullscreen().catch(() => {});
        } else if (document.documentElement.webkitRequestFullscreen) {
          document.documentElement.webkitRequestFullscreen();
        }
      } else {
        if (document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        } else if (document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        }
      }
    } catch {
      // ignore
    }
  };

  const settingsRef = useRef({});
  const queue = useRef([]);
  const busy = useRef(false);

  // Fast REST snapshot fallback on mount (skipped during off-hours sleep so Render can spin down)
  useEffect(() => {
    if (isSleeping) return;
    const qKey = key ? `?key=${encodeURIComponent(key)}` : '';
    api(`/api/dashboard${qKey}`)
      .then((d) => {
        if (d && !snap) {
          settingsRef.current = d.settings || {};
          setSnap(d);
          setLastUpdate(Date.now());
        }
      })
      .catch((e) => {
        if (e.status === 401) {
          setConnError('Authentication required. Invalid or missing TV Key.');
        }
      });
  }, [key, isSleeping]);

  async function pump() {
    if (busy.current) return;
    busy.current = true;
    while (queue.current.length) {
      await sleep(800);
      const batch = queue.current.splice(0);
      const milestone = batch.find((e) => e.milestone)?.milestone || null;
      setCelebration({ batch, milestone });
      const lastEvent = batch[batch.length - 1];
      const tlId = lastEvent?.tl?.id;
      const tlSound = tlId ? settingsRef.current[`tl_sale_sound_${tlId}`] : null;
      const winningSound = tlSound || lastEvent?.tl?.sale_sound || settingsRef.current.sale_sound || 'bell';
      play(milestone ? (milestone.type === 'target_hit' ? 'applause' : 'gong') : winningSound, settingsRef.current);
      fireConfetti(batch.length > 1 || !!milestone);
      await sleep(5000);
      setCelebration(null);
      await sleep(300);
    }
    busy.current = false;
  }

  useEffect(() => {
    if (autoSound) {
      unlockAudio();
      setSoundReady(true);
    }
    if (isSleeping) {
      setOnline(false);
      return;
    }
    const token = localStorage.getItem('token') || undefined;
    const s = connectSocket({ tvKey: key || undefined, token });
    s.on('connect', () => {
      setOnline(true);
      setConnError(null);
    });
    s.on('connect_error', (err) => {
      if (err?.message === 'unauthorized') {
        setConnError('TV Screen unauthorized. Please open with ?key=TV_KEY or log in as Admin/TL.');
      }
    });
    s.on('disconnect', () => setOnline(false));
    s.on('snapshot', (d) => {
      if (d.build_version && !buildVersionRef.current) {
        buildVersionRef.current = d.build_version;
      }
      settingsRef.current = d.settings || {};
      setSnap(d);
      setLastUpdate(Date.now());
      setConnError(null);
    });
    s.on('event:new', (ev) => {
      if (ev.status.is_sale) {
        queue.current.push(ev);
        pump();
      } else if (ev.status.sound) {
        play(ev.status.sound, settingsRef.current, 0.5);
      }
    });
    s.on('remote_action', (data) => {
      if (data?.action === 'test_sound' || data?.action === 'test_bell') {
        play(settingsRef.current.sale_sound || 'bell', settingsRef.current);
      } else if (data?.action === 'test_gong') {
        play('gong', settingsRef.current);
      } else if (data?.action === 'test_cheer') {
        play('cheer', settingsRef.current);
      } else if (data?.action === 'test_confetti') {
        fireConfetti(true);
      } else if (data?.action === 'force_reload') {
        window.location.reload();
      }
    });
    s.on('tv_broadcast', (data) => {
      setSnap((prev) => prev ? {
        ...prev,
        broadcast: data.active ? { message: data.message, style: data.style } : null
      } : prev);
    });
    s.on('celebration:wheel', (data) => {
      setWheelCelebration(data);
      play('applause', settingsRef.current);
      fireConfetti(true);
      setTimeout(() => {
        setWheelCelebration(null);
      }, 6500);
    });
    s.on('celebration:slab', (data) => {
      setSlabCelebration(data);
      play('chime', settingsRef.current);
      setTimeout(() => {
        setSlabCelebration(null);
      }, 6000);
    });
    return () => s.close();
  }, [key, isSleeping]);

  /* Live clock */
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  /* Global auto-unlock audio on any user interaction */
  useEffect(() => {
    function handleGesture() {
      unlockAudio();
      setSoundReady(true);
    }
    window.addEventListener('click', handleGesture);
    window.addEventListener('keydown', handleGesture);
    window.addEventListener('touchstart', handleGesture);
    return () => {
      window.removeEventListener('click', handleGesture);
      window.removeEventListener('keydown', handleGesture);
      window.removeEventListener('touchstart', handleGesture);
    };
  }, []);

  /* Rotate right panel every 25s between Program Champions and 4-Way TL Arena */
  useEffect(() => {
    const t = setInterval(() => {
      setTvSlideMode((m) => (m === 'champion' ? 'arena' : 'champion'));
      setProgChampIndex((idx) => idx + 1);
    }, 25_000);
    return () => clearInterval(t);
  }, []);

  /* Working hours guard: Render sleeps cleanly from 8:00 PM to 9:00 AM IST (no 3:30 AM wake-up reload) */

  /* Burn-in protection: subtle micro-jitter */
  useEffect(() => {
    const t = setInterval(() => {
      setShift({
        x: Math.round(Math.random() * 8 - 4),
        y: Math.round(Math.random() * 8 - 4),
      });
    }, 180_000);
    return () => clearInterval(t);
  }, []);

  // Detect when a new TL overtakes #1 in the TL Arena (client-side only, zero backend storage)
  useEffect(() => {
    const leader = snap?.tl_arena?.[0];
    if (!leader) return;
    if (prevLeaderIdRef.current !== null && prevLeaderIdRef.current !== leader.tl_id) {
      setOvertakeBanner({
        tl_name: leader.tl_name || leader.team_name,
        color: leader.color || '#f59e0b',
        pct: leader.target_pct,
        sales: leader.batch_sales,
        target: leader.batch_target,
      });
      if (overtakeTimerRef.current) clearTimeout(overtakeTimerRef.current);
      overtakeTimerRef.current = setTimeout(() => setOvertakeBanner(null), 4500);
    }
    prevLeaderIdRef.current = leader.tl_id;
  }, [snap?.tl_arena]);

  useEffect(() => () => {
    if (overtakeTimerRef.current) clearTimeout(overtakeTimerRef.current);
  }, []);

  // Fair battle sorting: rank programs by % of batch goal, tie-broken by sales count
  const sortedPrograms = [...(snap?.programs || [])].sort((a, b) => {
    const pctA = (a.daily_target || 0) > 0 ? (a.sales || 0) / a.daily_target : 0;
    const pctB = (b.daily_target || 0) > 0 ? (b.sales || 0) / b.daily_target : 0;
    if (pctB !== pctA) return pctB - pctA;
    return (b.sales || 0) - (a.sales || 0);
  });
  const programsPage = usePage(sortedPrograms, 7, 15000);

  if (!snap) {
    return (
      <div className="tv-root">
        <div className="tv-connecting-box">
          {isSleeping ? (
            <>
              <div style={{ fontSize: '3.2rem', color: '#3b82f6' }}><i className="fas fa-moon" /></div>
              <div className="tv-wait-title">Floor Resting · Off Hours</div>
              <p className="muted" style={{ maxWidth: '420px', margin: '0.4rem auto 0' }}>
                Live broadcast runs <b>9:00 AM – 8:00 PM IST</b> to conserve cloud hours. It will reconnect automatically at 9:00 AM IST.
              </p>
              <button
                type="button"
                onClick={() => setForceWake(true)}
                style={{ marginTop: '1rem', padding: '0.65rem 1.4rem', background: '#2563eb', color: '#fff', border: 'none', borderRadius: '0.7rem', fontWeight: 800, cursor: 'pointer' }}
              >
                <i className="fas fa-bolt" /> Wake Now
              </button>
            </>
          ) : connError ? (
            <>
              <div style={{ fontSize: '3rem', color: '#ef4444' }}><i className="fas fa-shield-halved" /></div>
              <div className="tv-wait-title" style={{ color: '#ef4444' }}>TV Screen Authorization</div>
              <p className="muted" style={{ maxWidth: '420px', margin: '0 auto' }}>{connError}</p>
              <form onSubmit={(e) => {
                e.preventDefault();
                const inputKey = e.target.elements.k?.value?.trim();
                if (inputKey) window.location.search = `?key=${encodeURIComponent(inputKey)}`;
              }} style={{ display: 'flex', gap: '0.5rem', marginTop: '1rem', width: '100%', maxWidth: '380px' }}>
                <input name="k" placeholder="Enter TV Key..." style={{ flex: 1, padding: '0.6rem 0.9rem', borderRadius: '0.6rem', border: '1.5px solid #cbd5e1', fontSize: '1rem' }} />
                <button type="submit" style={{ padding: '0.6rem 1.2rem', background: '#2563eb', color: '#fff', border: 'none', borderRadius: '0.6rem', fontWeight: 800 }}>Connect</button>
              </form>
            </>
          ) : (
            <>
              <div className="tv-spinner" />
              <div className="tv-wait-title">Connecting to 108" Live Sales Stream…</div>
              <p className="muted">Synchronizing programs, team leaders, and real-time audio channels</p>
            </>
          )}
        </div>
      </div>
    );
  }

  const stale = !online || !lastUpdate || now - lastUpdate > STALE_MS;
  const agoSec = Math.round((now - lastUpdate) / 1000);
  const target = snap.totals.batch_target || snap.totals.target || 1;
  const sales = snap.totals.batch_sales ?? snap.totals.sales ?? 0;
  const pct = target > 0 ? Math.min(100, Math.round((sales / target) * 100)) : 0;

  const programChampions = snap.program_champions || [];
  const currentProgChamp = programChampions.length > 0
    ? programChampions[progChampIndex % programChampions.length]
    : null;

  const tlArena = snap.tl_arena || [];
  const onFireUsers = snap.on_fire || [];
  const topClosers = (snap.top_today || []).slice(0, 3);

  return (
    <div
      className="tv-root tv-war-mode"
      onDoubleClick={toggleFullscreen}
      style={{ transform: `translate(${shift.x}px, ${shift.y}px)` }}
      title="Double-click anywhere to toggle 108&quot; TV Fullscreen"
    >
      {/* Overtake Flash Banner */}
      {overtakeBanner && (
        <div className="tv-overtake-banner" style={{ borderColor: overtakeBanner.color }}>
          <i className="fas fa-crown" style={{ color: '#f59e0b' }}></i>
          <span>NEW #1! <b>{overtakeBanner.tl_name}</b> JUST TOOK THE LEAD ({overtakeBanner.sales}/{overtakeBanner.target} · {overtakeBanner.pct}%)</span>
        </div>
      )}
      {/* Off-Hours Sleep Banner (keeps last 8 PM scoreboard visible while disconnecting Socket.IO) */}
      {isSleeping ? (
        <div
          style={{
            background: '#eff6ff',
            border: '1.5px solid #93c5fd',
            color: '#1e3a8a',
            padding: '0.45em 1em',
            borderRadius: '0.65em',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.8em',
            fontWeight: 700,
            fontSize: '0.85em',
            marginBottom: '0.45em',
          }}
        >
          <span><i className="fas fa-moon" /> Resting for the night (9:00 AM – 8:00 PM IST) · Auto-resumes at 9:00 AM</span>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); setForceWake(true); }}
            style={{ background: '#2563eb', color: '#fff', border: 'none', borderRadius: '99px', padding: '0.25em 0.8em', fontWeight: 800, cursor: 'pointer' }}
          >
            Wake Now
          </button>
        </div>
      ) : stale && (
        <div className="tv-stale-banner">
          <i className="fas fa-exclamation-triangle"></i> LIVE FEED DELAYED · Last synchronized {agoSec}s ago · Reconnecting…
        </div>
      )}

      {/* Single Top Ticker: Announcement takes priority over On-Fire Streak */}
      {snap?.broadcast?.message ? (
        <div className={`tv-broadcast-ticker ${snap.broadcast.style || 'info'}`}>
          <div className="ticker-badge">
            <span className="ticker-pulse-dot" />
            <i className="fas fa-bullhorn"></i> ANNOUNCEMENT
          </div>
          <div className="ticker-marquee-track">
            <div className="ticker-text">{snap.broadcast.message}</div>
          </div>
        </div>
      ) : onFireUsers.length > 0 ? (
        <div className="tv-onfire-ticker">
          <div className="tv-onfire-badge">
            <i className="fas fa-fire fa-beat" style={{ color: '#f59e0b' }}></i>
            <span>ON FIRE</span>
          </div>
          <div className="tv-onfire-track">
            {onFireUsers.map((u) => (
              <div key={u.id} className={`tv-onfire-chip ${u.level === 'inferno' ? 'is-inferno' : ''}`}>
                <Avatar p={u} size="1.8em" />
                <span className="onfire-name">{u.name}</span>
                <span className="onfire-sales">🔥 {u.recent_sales} in 60m</span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {/* Top Header */}
      <header className="tv-header">
        <div className="tv-header-left">
          <div className="tv-live-pill">
            <span className="tv-pulse-dot" />
            <span>LIVE</span>
          </div>
          <div className="tv-headline">BATTLE SCOREBOARD</div>
        </div>

        {/* Center Hero Score */}
        <div className="tv-header-center">
          <div className="tv-sales-score-row">
            <div className="tv-sales-big-group">
              <span key={sales} className="tv-sales-giant-num tv-num-pop">{sales}</span>
              <div className="tv-sales-labels">
                <span className="tv-sales-main-lbl">/ {target}</span>
                <span className="tv-sales-target-lbl">FLOOR GOAL</span>
              </div>
            </div>

            <div className="tv-progress-box">
              <div className="tv-progress-track">
                <div className="tv-progress-glow" style={{ width: `${pct}%` }} />
              </div>
              <div className="tv-progress-meta">
                <span className="tv-pct-badge">{pct}%</span>
                <span className="tv-milestone-pill">
                  Next milestone: <b>{Math.ceil((sales + 1) / 10) * 10}</b> ({Math.ceil((sales + 1) / 10) * 10 - sales} away)
                </span>
                <span className={`tv-rem-badge ${target <= sales ? 'is-crushed' : ''}`}>
                  {target > sales ? `${target - sales} left` : (
                    <span><i className="fas fa-trophy"></i> TARGET CRUSHED</span>
                  )}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Header Right: Clock, Month Total & Compact Controls */}
        <div className="tv-header-right">
          <div className="tv-clock-time">
            {new Date(now).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
          </div>
          <div className="tv-clock-date">
            {new Date(now).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45em', marginTop: '0.2em' }}>
            <div className="tv-month-chip">
              <i className="fas fa-calendar-check"></i> Month: <b>{snap.totals.month_sales}</b>
            </div>
            <button
              className={`tv-sound-badge-btn ${soundReady ? 'active' : 'unlocked-prompt'}`}
              onClick={(e) => {
                e.stopPropagation();
                unlockAudio();
                setSoundReady(true);
                play('bell', settingsRef.current);
              }}
              title={soundReady ? 'Audio On (click to test bell)' : 'Enable Audio Celebrations'}
              aria-label={soundReady ? 'Audio On' : 'Enable Audio'}
              style={{ padding: '0.32em 0.55em', opacity: soundReady ? 0.65 : 1 }}
            >
              <i className={`fas ${soundReady ? 'fa-volume-up' : 'fa-volume-mute'}`}></i>
              {!soundReady && <span>SOUND</span>}
            </button>
            <button
              className={`tv-fullscreen-btn ${isFullscreen ? 'active' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                toggleFullscreen();
              }}
              title={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              style={{ padding: '0.32em 0.55em', opacity: isFullscreen ? 0.45 : 0.75 }}
            >
              <i className={`fas ${isFullscreen ? 'fa-compress' : 'fa-expand'}`}></i>
            </button>
          </div>
        </div>
      </header>

      {/* Main 3-Column Display */}
      <main className="tv-main-grid">
        {/* COLUMN 1: Program Leaderboard */}
        <section className="tv-column tv-programs-col">
          <div className="tv-col-header">
            <div className="tv-col-title-wrap">
              <i className="fas fa-chart-line tv-col-icon"></i>
              <h2>PROGRAM LEADERBOARD</h2>
            </div>
            {programsPage.pages > 1 && (
              <span className="tv-page-indicator">{programsPage.page + 1}/{programsPage.pages}</span>
            )}
          </div>

          {/* Always-visible Top 3 Hot Corner when cycling pages 2+ */}
          {programsPage.page > 0 && sortedPrograms.length >= 3 && (
            <div className="tv-hot-corner-pin">
              {sortedPrograms.slice(0, 3).map((tp, idx) => (
                <div key={tp.id} className={`tv-hot-corner-chip rank-${idx + 1}`}>
                  <span>{idx === 0 ? '👑' : idx === 1 ? '🥈' : '🥉'}</span>
                  <span className="hot-corner-name">{tp.name}</span>
                  <b>{tp.sales || 0}/{tp.daily_target || 0}</b>
                </div>
              ))}
            </div>
          )}

          <div className="tv-program-list">
            {programsPage.slice.map((p, i) => {
              const rank = programsPage.page * 7 + i + 1;
              const pTarget = p.daily_target || 0;
              const pSales = p.sales || 0;
              const pPct = pTarget > 0 ? Math.min(100, Math.round((pSales / pTarget) * 100)) : 0;
              const isLead = rank === 1;
              const isTrailing = pTarget > 0 && pPct < 25;
              const remaining = Math.max(0, pTarget - pSales);

              return (
                <div key={p.id} className={`tv-program-card ${isLead ? 'rank-one' : ''} ${rank === 2 ? 'rank-two' : ''} ${isTrailing && !isLead ? 'is-trailing' : ''}`}>
                  <div className="tv-prog-rank">
                    {rank === 1 ? <i className="fas fa-crown medal-gold" title="1st Place"></i> :
                     rank === 2 ? <i className="fas fa-medal medal-silver" title="2nd Place"></i> :
                     rank === 3 ? <i className="fas fa-medal medal-bronze" title="3rd Place"></i> :
                     `#${rank}`}
                  </div>
                  <div className="tv-prog-info">
                    <div className="tv-prog-name-row">
                      <span className="tv-prog-name" title={p.name}>{p.name}</span>
                      {p.streak > 1 && <span className="tv-streak-badge"><i className="fas fa-fire"></i> {p.streak}d</span>}
                      <span className={`tv-gap-chip ${isLead || pPct >= 100 ? 'is-leading' : ''}`}>
                        {pPct >= 100
                          ? 'TARGET HIT'
                          : isLead
                            ? `#1 · ${remaining} left`
                            : `${remaining} left`}
                      </span>
                    </div>
                    <div className="tv-prog-bar-track">
                      <div className={`tv-prog-bar-fill ${pPct >= 100 ? 'is-done' : isLead ? 'is-gold' : isTrailing ? 'is-low' : ''}`} style={{ width: `${pPct}%` }} />
                    </div>
                    <div className="tv-prog-sub-meta">
                      <span><i className="fas fa-layer-group"></i> {p.batch_name || 'No Batch'}</span>
                      {p.tl_name && <span>· <i className="fas fa-user-tie"></i> TL {p.tl_name}</span>}
                      <span>· {pPct}%</span>
                    </div>
                  </div>
                  <div className="tv-prog-sales-num" style={{ display: 'flex', alignItems: 'baseline', gap: '0.18em' }}>
                    <span>{pSales}</span>
                    <span className="tv-prog-target-sub">/ {pTarget}</span>
                  </div>
                </div>
              );
            })}
            {!programsPage.slice.length && (
              <div className="tv-empty-card">No programs active today</div>
            )}
          </div>
        </section>

        {/* COLUMN 2: Live Activity Feed */}
        <section className="tv-column tv-feed-col">
          <div className="tv-col-header">
            <div className="tv-col-title-wrap">
              <i className="fas fa-bolt tv-col-icon"></i>
              <h2>REAL-TIME FLOOR PULSE</h2>
            </div>
            <span className="tv-feed-badge"><i className="fas fa-circle-notch fa-spin"></i> LIVE ACTIVITY</span>
          </div>

          <div className="tv-feed-list" style={{ justifyContent: 'flex-start', gap: '0.65em' }}>
            {snap.feed.length === 0 ? (
              <div className="tv-empty-card">
                <i className="fas fa-headset tv-pulse-icon"></i>
                <p>Waiting for the first battle point…</p>
                <span className="muted">Live updates appear here instantly</span>
              </div>
            ) : (
              snap.feed.slice(0, snap.feed.length <= 4 ? 4 : 6).map((f) => {
                return (
                  <div key={f.id} className={`tv-feed-card ${f.is_sale ? 'is-sale-card' : ''}`} style={{ flex: '0 0 auto', padding: '0.75em 0.9em' }}>
                    <div className="tv-feed-avatar-wrap">
                      <Avatar p={{ name: f.telecaller, photo_url: f.photo_url }} size="2.8em" />
                      {f.is_sale && <span className="tv-feed-star"><i className="fas fa-star"></i></span>}
                    </div>
                    <div className="tv-feed-details">
                      <div className="tv-feed-tc-row">
                        <span className="tv-feed-caller">{f.telecaller}</span>
                        <span className="tv-feed-prog-pill" title={f.program}>{getCleanProgramName(f.program)}</span>
                      </div>
                      <div className="tv-feed-sub">TL {f.tl}</div>
                    </div>
                    <div className={`tv-feed-tag ${f.is_sale ? 'sale-tag' : ''}`}>
                      {f.is_sale ? 'SALE CLOSED' : f.label}
                    </div>
                  </div>
                );
              })
            )}

            {/* Fill dead space with competitive momentum cards */}
            {topClosers.length > 0 && snap.feed.length < 5 && (
              <div className="tv-war-podium-box">
                <div className="war-podium-hdr">
                  <i className="fas fa-trophy" style={{ color: '#f59e0b' }}></i>
                  <span>FLOOR TOP CLOSERS</span>
                </div>
                <div className="war-podium-list">
                  {topClosers.map((c, idx) => (
                    <div key={c.id} className={`war-podium-row rank-${idx + 1}`}>
                      <span className="war-podium-rank">{idx === 0 ? '👑' : idx === 1 ? '🥈' : '🥉'}</span>
                      <Avatar p={c} size="2.3em" />
                      <div className="war-podium-info">
                        <div className="war-podium-name">{c.name}</div>
                        <div className="war-podium-prog">{getCleanProgramName(c.program)}</div>
                      </div>
                      <div className="war-podium-sales">{c.sales}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {onFireUsers.length > 0 && snap.feed.length < 5 && (
              <div className="tv-war-hot-box">
                <div className="war-podium-hdr">
                  <i className="fas fa-fire fa-beat" style={{ color: '#f97316' }}></i>
                  <span>ON FIRE RIGHT NOW</span>
                </div>
                <div className="war-hot-chips">
                  {onFireUsers.slice(0, 4).map((u) => (
                    <div key={u.id} className="war-hot-chip">
                      <Avatar p={u} size="1.7em" />
                      <span>{u.name}</span>
                      <b>{u.recent_sales} in 60m</b>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* COLUMN 3: Program Champions OR 4-Way Team Leader Arena & Drag Race */}
        <section className={`tv-column tv-performers-col ${tvSlideMode === 'arena' ? 'tv-arena-mode' : ''}`}>
          <div className="tv-col-header">
            <div className="tv-col-title-wrap">
              <i className={`fas ${tvSlideMode === 'arena' ? 'fa-flag-checkered' : 'fa-crown'} tv-col-icon`}
                 style={{ color: tvSlideMode === 'arena' ? '#38bdf8' : '#f59e0b' }}></i>
              <h2>{tvSlideMode === 'arena' ? '⚔️ TL ARENA & DRAG RACE' : `${currentProgChamp ? getCleanProgramName(currentProgChamp.program_name) : 'PROGRAM'} LEAD`}</h2>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45em' }}>
              <button
                className="tv-cycle-btn"
                onClick={() => setTvSlideMode((m) => (m === 'champion' ? 'arena' : 'champion'))}
                title="Switch between Defending Champion and TL Arena"
              >
                <span className="tv-cycle-label">{tvSlideMode === 'arena' ? '2/2' : '1/2'}</span>
                <span className="tv-cycle-track">
                  <span key={`${tvSlideMode}-${progChampIndex}`} className="tv-cycle-fill" />
                </span>
              </button>
            </div>
          </div>

          {tvSlideMode === 'arena' ? (
            /* Clean Team Race View */
            <div className="tv-arena-wrapper">
              <div className="tv-drag-strip-card" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
                <div className="drag-strip-header">
                  <div className="drag-strip-title">
                    <i className="fas fa-flag-checkered text-warning"></i>
                    <span>TEAM RACE (% OF BATCH GOAL)</span>
                  </div>
                  <span className="drag-finish-badge">🏁 100%</span>
                </div>
                <div className="drag-strip-lanes" style={{ gap: '0.85em', flex: 1, justifyContent: 'center' }}>
                  {tlArena.map((team) => {
                    const carLeft = Math.min(86, Math.max(4, team.target_pct));
                    const isFirst = team.rank === 1;
                    const rankIcon = team.rank === 1 ? '👑' : team.rank === 2 ? '🥈' : team.rank === 3 ? '🥉' : `#${team.rank}`;
                    const teamLeft = Math.max(0, (team.batch_target || 0) - (team.batch_sales || 0));
                    const statusBadge = teamLeft === 0
                      ? { text: 'FINISHED 🏆', cls: 'gimmick-done' }
                      : isFirst
                        ? { text: 'ON POLE', cls: 'gimmick-pole' }
                        : team.target_pct >= 50
                          ? { text: 'TURBO 🔥', cls: 'gimmick-turbo' }
                          : team.batch_sales > 0
                            ? { text: 'CHASING ⚡', cls: 'gimmick-chase' }
                            : { text: 'PIT LANE 💤', cls: 'gimmick-pit' };
                    const isBoosting = celebration?.batch?.some((e) => e.tl?.id === team.tl_id);

                    return (
                      <div key={team.tl_id} className={`drag-lane-row ${isFirst ? 'is-leader-lane' : ''}`} style={{ padding: '0.55em 0', gap: '0.75em', alignItems: 'center' }}>
                        <div className="drag-lane-meta" style={{ borderLeftColor: team.color, width: 'auto', minWidth: '11em', maxWidth: '13em' }}>
                          <span className="drag-lane-team" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: '0.92em' }} title={team.tl_name || team.team_name}>
                            {rankIcon} {team.tl_name || team.team_name.replace('Team ', '')}
                          </span>
                          <span className="drag-lane-pct" style={{ color: team.color, fontSize: '0.8em' }}>
                            {team.batch_sales} / {team.batch_target} · {team.target_pct}%
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35em', flexWrap: 'wrap', marginTop: '0.15em' }}>
                            <span className={`drag-gap-tag ${isFirst ? 'is-crowned' : ''}`}>
                              {teamLeft === 0 ? 'TARGET HIT' : `${teamLeft} left`}
                            </span>
                            <span className={`drag-gimmick-pill ${statusBadge.cls}`}>{statusBadge.text}</span>
                          </div>
                        </div>
                        <div className={`drag-lane-asphalt gimmick-road ${isBoosting ? 'is-boosting' : ''}`}>
                          <span className="road-marker" style={{ left: '25%' }}>25%</span>
                          <span className="road-marker" style={{ left: '50%' }}>50%</span>
                          <span className="road-marker" style={{ left: '75%' }}>75%</span>
                          <div className="road-center-dashes" />
                          <div className="drag-lane-finish-line">🏁</div>
                          <div
                            className={`drag-car-sprite gimmick-car ${isFirst ? 'leader-car' : ''} ${isBoosting ? 'nitro-boost' : ''}`}
                            style={{
                              left: `${carLeft}%`,
                              borderColor: team.color,
                            }}
                            title={`${team.team_name}: ${team.batch_sales}/${team.batch_target} (${team.target_pct}%)`}
                          >
                            {isFirst && <span className="drag-car-crown gimmick-crown">👑</span>}
                            <span className="drag-car-icon">🏎️</span>
                            <span className="drag-car-exhaust gimmick-exhaust" style={{ background: `linear-gradient(to left, ${team.color}, transparent)` }} />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Head-to-Head Showdowns: #1 vs #2 and #3 vs #4 */}
                {tlArena.length >= 2 && (() => {
                  const renderShowdown = (a, b, title, iconA, iconB, hypeText) => {
                    const totalPct = Math.max(1, (a.target_pct || 0) + (b.target_pct || 0));
                    const aShare = (a.target_pct || 0) === 0 && (b.target_pct || 0) === 0
                      ? 50
                      : Math.min(92, Math.max(8, Math.round(((a.target_pct || 0) / totalPct) * 100)));
                    return (
                      <div key={`${a.tl_id}-${b.tl_id}`} className="drag-h2h-card">
                        <div className="drag-h2h-hdr">
                          <span><i className="fas fa-bolt" style={{ color: '#f59e0b' }}></i> {title}</span>
                          <span className="drag-h2h-hype">{hypeText}</span>
                        </div>
                        <div className="drag-h2h-names">
                          <span style={{ color: a.color || '#f59e0b' }}>{iconA} {a.tl_name || a.team_name} <b>{a.target_pct}%</b></span>
                          <span className="drag-h2h-vs">VS</span>
                          <span style={{ color: b.color || '#0284c7' }}><b>{b.target_pct}%</b> {b.tl_name || b.team_name} {iconB}</span>
                        </div>
                        <div className="drag-h2h-bar">
                          <div className="drag-h2h-left" style={{ width: `${aShare}%`, background: a.color || '#f59e0b' }} />
                          <div className="drag-h2h-right" style={{ width: `${100 - aShare}%`, background: b.color || '#0284c7' }} />
                        </div>
                      </div>
                    );
                  };

                  const first = tlArena[0];
                  const second = tlArena[1];
                  const topGap = Math.max(0, (first.target_pct || 0) - (second.target_pct || 0));
                  const topHype = topGap <= 5
                    ? '🔥 NECK & NECK!'
                    : first.target_pct >= 75
                      ? '🏁 FINAL SPRINT!'
                      : '⚡ WHO HITS 50% FIRST?';

                  const third = tlArena[2];
                  const fourth = tlArena[3];
                  const lowGap = third && fourth ? Math.max(0, (third.target_pct || 0) - (fourth.target_pct || 0)) : 0;
                  const lowHype = third && fourth
                    ? (lowGap <= 5 ? '🔥 NECK & NECK!' : third.target_pct < 10 ? '🚀 FIRST TO 10%!' : '⚔️ BATTLE FOR #3!')
                    : '';

                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55em', marginTop: '0.4em' }}>
                      {renderShowdown(first, second, 'HEAD-TO-HEAD SHOWDOWN', '👑', '🥈', topHype)}
                      {third && fourth && renderShowdown(third, fourth, 'PODIUM BATTLE (#3 VS #4)', '🥉', '#4', lowHype)}
                    </div>
                  );
                })()}
              </div>
            </div>
          ) : (
            /* Defending Champion & Chasing the Crown */
            <>
              {currentProgChamp?.top_performer ? (
                <div className="tv-top-spotlight">
                  <div className="spotlight-crown">
                    <i className="fas fa-crown"></i> DEFENDING CHAMPION · {getCleanProgramName(currentProgChamp.program_name)}{currentProgChamp.batch_name ? ` · ${currentProgChamp.batch_name}` : ''}
                  </div>
                  <div className="spotlight-body">
                    <Avatar p={currentProgChamp.top_performer} size="4.4em" />
                    <div className="spotlight-info">
                      <div className="spotlight-name">{currentProgChamp.top_performer.name}</div>
                      <div className="spotlight-conversion">
                        <i className="fas fa-bullseye"></i> {currentProgChamp.top_performer.conversion}% conv
                      </div>
                    </div>
                    <div className="spotlight-sales">
                      <span className="spotlight-num">{currentProgChamp.top_performer.sales}</span>
                      <span className="spotlight-lbl">SALES</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="tv-empty-card" style={{ padding: '1.2em 0.8em', marginBottom: '0.45em' }}>
                  <i className="fas fa-medal" style={{ fontSize: '1.8em', color: '#f59e0b', marginBottom: '0.25em' }}></i>
                  <p style={{ fontWeight: 800, margin: 0 }}>Crown is open in {currentProgChamp?.program_name || 'this program'}!</p>
                </div>
              )}

              {/* Chasing the Crown List */}
              <div className="tv-champions-list">
                {currentProgChamp?.leaders?.length > 1 && (
                  <div className="war-chasing-hdr"><i className="fas fa-crosshairs"></i> CHASING THE CROWN</div>
                )}
                {!currentProgChamp?.leaders || currentProgChamp.leaders.length <= 1 ? (
                  <div className="tv-empty-card">
                    <p>First challenger wins the battle!</p>
                  </div>
                ) : (
                  currentProgChamp.leaders.slice(1, 6).map((l, idx) => {
                    const champSales = currentProgChamp.top_performer?.sales || 0;
                    const gap = Math.max(0, champSales - l.sales);
                    return (
                      <div key={l.id} className="tv-leader-row">
                        <div className="tv-leader-rank">#{idx + 2}</div>
                        <Avatar p={l} size="2.4em" />
                        <div className="tv-leader-info">
                          <div className="tv-leader-name">{l.name}</div>
                          <div className="tv-leader-prog">
                            {gap === 0 ? 'TIED #1' : `−${gap} to tie`} · {l.conversion}% conv
                          </div>
                        </div>
                        <div className="tv-leader-sales">{l.sales}</div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </section>
      </main>

      {/* Full-Screen Mind-Blowing Celebration Modal */}
      {celebration && (
        <CelebrationModal
          {...celebration}
          tlArena={tlArena}
          programs={snap.programs}
          onFire={onFireUsers}
          topToday={snap.top_today}
          onClose={() => setCelebration(null)}
        />
      )}

      {/* 🔥 Privacy-Safe Incentive Slab Tier Unlocked Banner */}
      {slabCelebration && (
        <div
          style={{
            position: 'fixed',
            bottom: '4.5rem',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 950,
            background: 'linear-gradient(135deg, #059669, #0d9488)',
            color: '#fff',
            padding: '0.85rem 1.6rem',
            borderRadius: '99px',
            boxShadow: '0 12px 32px rgba(5, 150, 105, 0.45)',
            display: 'flex',
            alignItems: 'center',
            gap: '0.85rem',
            fontWeight: 800,
            fontSize: '1.15rem',
            border: '2px solid rgba(255,255,255,0.45)',
          }}
        >
          <i className="fas fa-bolt fa-beat" style={{ color: '#fde047' }} />
          <span>
            {slabCelebration.counselor_name} unlocked {slabCelebration.slab_label} in {slabCelebration.program_name}!
          </span>
        </div>
      )}

      {/* 🎰 Rarity-Themed Wheel of Fortune Live TV Celebration Pop-up */}
      {wheelCelebration && (() => {
        const rarityMap = {
          Common:    { bg: 'linear-gradient(135deg, #f1f5f9, #e2e8f0)', border: '#64748b', badge: '#334155', glow: 'rgba(100,116,139,0.35)' },
          Rare:      { bg: 'linear-gradient(135deg, #e0f2fe, #bae6fd)', border: '#0284c7', badge: '#0369a1', glow: 'rgba(2,132,199,0.45)' },
          Epic:      { bg: 'linear-gradient(135deg, #f3e8ff, #e9d5ff)', border: '#9333ea', badge: '#6b21a8', glow: 'rgba(147,51,234,0.5)' },
          Legendary: { bg: 'linear-gradient(135deg, #fef3c7, #fde68a)', border: '#f59e0b', badge: '#92400e', glow: 'rgba(245,158,11,0.6)' },
          Mythic:    { bg: 'linear-gradient(135deg, #ffe4e6, #fecdd3 50%, #fef08a)', border: '#e11d48', badge: '#9f1239', glow: 'rgba(225,29,72,0.65)' },
        };
        const rTheme = rarityMap[wheelCelebration.rarity] || rarityMap.Legendary;
        return (
          <div className="tv-wheel-celebrate-overlay" onClick={() => setWheelCelebration(null)}>
            <div className="celebrate-backdrop-glow" />
            <div
              className="tv-wheel-popup-card"
              onClick={(e) => e.stopPropagation()}
              style={{
                background: rTheme.bg,
                border: `3px solid ${rTheme.border}`,
                boxShadow: `0 20px 60px ${rTheme.glow}`,
              }}
            >
              <div className="wheel-popup-badge" style={{ color: rTheme.badge }}>
                <i className="fas fa-dharmachakra fa-spin"></i> {wheelCelebration.rarity === 'Mythic' ? '💎 MYTHIC JACKPOT UNLOCKED! 💎' : 'WHEEL OF FORTUNE UNLOCKED!'}
              </div>
              <div className="wheel-popup-avatar-ring" style={{ borderColor: rTheme.border }}>
                <Avatar p={{ name: wheelCelebration.counselor_name, photo_url: wheelCelebration.photo_url }} big />
              </div>
              <div className="wheel-popup-winner-name">{wheelCelebration.counselor_name}</div>
              <div className="wheel-popup-subkicker">SPUN THE WHEEL AND UNLOCKED:</div>
              <div className="wheel-popup-perk-box" style={{ borderColor: rTheme.border }}>
                <i className={`fas ${wheelCelebration.icon || 'fa-gift'}`} style={{ color: rTheme.border }}></i>
                <span>{wheelCelebration.perk}</span>
              </div>
              <div className="wheel-popup-rarity-pill" style={{ background: rTheme.badge, color: '#fff' }}>
                ⭐ {wheelCelebration.rarity} Reward · Floor Celebration! 🎉
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
