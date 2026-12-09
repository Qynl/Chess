import React, { useEffect, useState } from 'react';
import { AppProvider, useApp } from './state/AppContext';
import { Overview } from './pages/Overview';
import { Play } from './pages/Play';
import { Watch } from './pages/Watch';
import { Learn } from './pages/Learn';
import { Training } from './pages/Training';
import { Thinking } from './pages/Thinking';
import { MyAI } from './pages/MyAI';
import { Settings } from './pages/Settings';
import { PHASE_LABELS } from './lib/labels';

type Route = 'overview' | 'play' | 'watch' | 'learn' | 'training' | 'thinking' | 'myai' | 'settings';

const ROUTES: {
  key: Route;
  label: string;
  short: string;
  index: string;
  title: string;
  subtitle: string;
}[] = [
  { key: 'overview', label: 'Overview', short: 'Home', index: '01', title: 'Overview', subtitle: 'Unit telemetry and the learning loop' },
  { key: 'play', label: 'Play', short: 'Play', index: '02', title: 'Play', subtitle: 'The arena' },
  { key: 'watch', label: 'Watch', short: 'Watch', index: '03', title: 'Watch', subtitle: 'Live from the lab' },
  { key: 'learn', label: 'Learn', short: 'Learn', index: '04', title: 'Learn', subtitle: 'Lessons and coaching' },
  { key: 'training', label: 'Training Lab', short: 'Lab', index: '05', title: 'Training Lab', subtitle: 'Generation loop' },
  { key: 'thinking', label: 'Thinking', short: 'Think', index: '06', title: 'Thinking', subtitle: 'Inside one search' },
  { key: 'myai', label: 'My AI', short: 'AI', index: '07', title: 'My AI', subtitle: 'Model, weights and lineage' },
  { key: 'settings', label: 'Settings', short: 'Set', index: '08', title: 'Settings', subtitle: 'Local configuration' },
];

function parseRoute(): Route {
  const hash = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  const found = ROUTES.find((route) => route.key === hash);
  return found?.key ?? 'overview';
}

function NavIcon({ route }: { route: Route }) {
  const common = { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': true } as const;
  switch (route) {
    case 'overview':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.2">
          <rect x="2" y="2" width="5" height="5" />
          <rect x="9" y="2" width="5" height="3" />
          <rect x="2" y="9" width="5" height="5" />
          <rect x="9" y="7" width="5" height="7" />
        </svg>
      );
    case 'play':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.2">
          <rect x="2" y="2" width="12" height="12" />
          <path d="M2 6h12M6 2v12M10 6v8M6 10h8" />
        </svg>
      );
    case 'watch':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.2">
          <path d="M1.6 8c1.8-3.1 4-4.7 6.4-4.7S12.6 4.9 14.4 8c-1.8 3.1-4 4.7-6.4 4.7S3.4 11.1 1.6 8z" />
          <circle cx="8" cy="8" r="2.1" />
          <path d="M8 3.3V1.6M8 14.4v-1.7" opacity=".45" />
        </svg>
      );
    case 'learn':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round">
          <path d="M2 6.4 8 3l6 3.4-6 3.4z" />
          <path d="M4.4 8.2v3.3c0 .8 1.6 1.9 3.6 1.9s3.6-1.1 3.6-1.9V8.2" />
          <path d="M13 7.2v3.6" />
        </svg>
      );
    case 'training':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
          <path d="M2 11l3-5 3 3 3-6 3 8" />
          <path d="M2 14h12" opacity=".4" />
        </svg>
      );
    case 'thinking':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.2">
          <circle cx="8" cy="3" r="1.6" />
          <circle cx="3" cy="12" r="1.6" />
          <circle cx="13" cy="12" r="1.6" />
          <path d="M8 4.6v3.2M4.4 11l3-3M11.6 11l-3-3" />
        </svg>
      );
    case 'myai':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.2">
          <path d="M8 1.8l5.4 3.1v6.2L8 14.2l-5.4-3.1V4.9z" />
          <circle cx="8" cy="8" r="2" />
        </svg>
      );
    case 'settings':
      return (
        <svg {...common} fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round">
          <path d="M2 5h12M2 11h12" />
          <circle cx="6" cy="5" r="1.6" fill="var(--ink)" />
          <circle cx="11" cy="11" r="1.6" fill="var(--ink)" />
        </svg>
      );
  }
}

function Brand() {
  return (
    <a className="brand" href="#/overview" aria-label="NOUGHTMATE overview">
      <span className="brand-mark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span className="brand-word">
        NOUGHT<span>MATE</span>
      </span>
    </a>
  );
}

function Shell() {
  const { ready, profiles, activeProfile, settings, selectProfile, trainer, startTraining, error, toast } = useApp();
  const [route, setRoute] = useState<Route>(parseRoute);

  useEffect(() => {
    const onHash = () => {
      setRoute(parseRoute());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('hashchange', onHash);
    if (!window.location.hash) window.location.hash = '#/overview';
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (!ready) {
    return (
      <div className="splash">
        <span className="brand-mark large" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <p>Opening the local model…</p>
      </div>
    );
  }

  const current = ROUTES.find((entry) => entry.key === route) ?? ROUTES[0];
  const trainingState = trainer.running ? PHASE_LABELS[trainer.phase] ?? 'Running' : 'Idle';

  return (
    <div className={`app ${settings.animations ? '' : 'reduce-motion'}`}>
      <aside className="rail">
        <div className="rail-top">
          <Brand />
          <div className="rail-tag">
            PROJECT ZERO <span>v1.0</span>
          </div>
        </div>

        <nav className="rail-nav" aria-label="Primary">
          {ROUTES.map((entry) => (
            <a
              key={entry.key}
              href={`#/${entry.key}`}
              className={`nav-item ${route === entry.key ? 'active' : ''}`}
              aria-current={route === entry.key ? 'page' : undefined}
            >
              <span className="nav-icon">
                <NavIcon route={entry.key} />
              </span>
              <span className="nav-index">{entry.index}</span>
              <span className="nav-label">{entry.label}</span>
            </a>
          ))}
        </nav>

        <div className="rail-status">
          <span className={`status-dot ${trainer.running ? 'live' : 'idle'}`} />
          <span>{trainer.running ? `${trainingState} · G${trainer.generation}` : 'Lab idle'}</span>
        </div>

        <div className="rail-foot">
          {activeProfile && (
            <a className="rail-unit" href="#/myai">
              <span className="rail-unit-mark">{String(activeProfile.generation).padStart(2, '0')}</span>
              <span className="rail-unit-copy">
                <strong>{activeProfile.name}</strong>
                <em>
                  {activeProfile.elo ? `${activeProfile.elo.rating} Elo` : 'unmeasured'} · gen{' '}
                  {activeProfile.generation}
                </em>
              </span>
            </a>
          )}
          <p className="rail-note">
            Local-first research unit. The engine, training and storage never leave this device.
          </p>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-title">
            <span className="topbar-index">{current.index}</span>
            <div>
              <h1>{current.title}</h1>
              <p>{current.subtitle}</p>
            </div>
          </div>
          <div className="topbar-actions">
            <span className={`lab-chip ${trainer.running ? 'live' : ''}`}>
              <i />
              {trainer.running
                ? trainer.phase === 'benchmark'
                  ? `${trainingState} · gauntlet`
                  : `${trainingState} · ${trainer.gameIndex}/${trainer.totalGames || '—'}`
                : 'Lab idle'}
            </span>
            {activeProfile && profiles.length > 0 && (
              <label className="unit-select">
                <span className="sr-only">Active unit</span>
                <select value={activeProfile.id} onChange={(event) => selectProfile(event.target.value)}>
                  {profiles.map((profile) => (
                    <option key={profile.id} value={profile.id}>
                      {profile.name} · G{profile.generation}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!trainer.running && route !== 'training' && (
              <button className="btn btn-primary btn-sm train-shortcut" onClick={startTraining}>
                Train
              </button>
            )}
          </div>
        </header>

        {error && <div className="banner error">{error}</div>}

        <main>
          {route === 'overview' && <Overview />}
          {route === 'play' && <Play />}
          {route === 'watch' && <Watch />}
          {route === 'learn' && <Learn />}
          {route === 'training' && <Training />}
          {route === 'thinking' && <Thinking />}
          {route === 'myai' && <MyAI />}
          {route === 'settings' && <Settings />}
        </main>

        <footer className="app-foot">
          <span>NOUGHTMATE · PROJECT ZERO</span>
          <span>Every rating came from a match. Every weight is on this device.</span>
        </footer>
      </div>

      <nav className="mobile-nav" aria-label="Primary">
        {ROUTES.map((entry) => (
          <a key={entry.key} href={`#/${entry.key}`} className={route === entry.key ? 'active' : ''}>
            <NavIcon route={entry.key} />
            <span>{entry.short}</span>
          </a>
        ))}
      </nav>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
