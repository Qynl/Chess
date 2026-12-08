import React, { useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { Badge, Button, Panel, Segmented, Toggle } from '../components/ui';
import { BOARD_THEMES, TrainingConfig } from '../lib/types';
import { db } from '../lib/db';
import { formatNumber } from '../lib/format';

export function Settings() {
  const {
    settings,
    updateSettings,
    updateTrainingConfig,
    activeProfile,
    games,
    notify,
    refreshGames,
    profiles,
  } = useApp();
  const [confirmText, setConfirmText] = useState('');
  const [teacherBusy, setTeacherBusy] = useState(false);
  const teacherInput = useRef<HTMLInputElement | null>(null);

  const loadTeacher = async (file: File) => {
    setTeacherBusy(true);
    try {
      const text = await file.text();
      if (!/uci|Stockfish/i.test(text.slice(0, 4000))) {
        throw new Error('That file does not look like a Stockfish JavaScript build.');
      }
      await db.setAsset('teacher.js', text);
      updateSettings({ teacherFile: file.name, teacherEnabled: true });
      notify('Teacher source stored locally. It is used for analysis only.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not read that file.');
    } finally {
      setTeacherBusy(false);
      if (teacherInput.current) teacherInput.current.value = '';
    }
  };

  const removeTeacher = async () => {
    await db.deleteAsset('teacher.js');
    updateSettings({ teacherFile: null, teacherEnabled: false });
    notify('Teacher removed. The built-in engine never needed it.');
  };

  const exportBackup = async () => {
    const all = await db.allProfiles();
    const payload = {
      format: 'noughtmate.backup',
      version: 1,
      exportedAt: Date.now(),
      units: all,
    };
    const text = JSON.stringify(payload, null, 2);
    const { downloadText } = await import('../lib/download');
    downloadText('noughtmate-backup.json', text, 'application/json');
    notify('Backup downloaded: units, weights and lineage.');
  };

  const clearAll = async () => {
    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      notify('Type DELETE to confirm.');
      return;
    }
    await db.clearAll();
    try {
      localStorage.removeItem('noughtmate.settings.v1');
      sessionStorage.removeItem('noughtmate.pendingGame');
    } catch {
      // Ignore blocked storage.
    }
    window.location.hash = '#/overview';
    window.location.reload();
  };

  const config = settings.training;
  const updateConfig = (patch: Partial<TrainingConfig>) => updateTrainingConfig(patch);

  return (
    <div className="page settings-page">
      <div className="settings-head">
        <div className="eyebrow">
          <span className="eyebrow-line" />
          WORKBENCH · LOCAL CONFIGURATION
        </div>
        <h1 className="page-title">Settings</h1>
        <p className="page-lede">
          Nothing here leaves the device. Preferences live in Local Storage; models, checkpoints and games
          live in IndexedDB.
        </p>
      </div>

      <div className="grid-main">
        <Panel title="Arena appearance" meta="Board and motion">
          <div className="theme-grid">
            {BOARD_THEMES.map((theme) => (
              <button
                key={theme.id}
                className={`theme-card ${settings.boardTheme === theme.id ? 'active' : ''}`}
                onClick={() => updateSettings({ boardTheme: theme.id })}
              >
                <span className="theme-preview">
                  {Array.from({ length: 16 }).map((_, index) => (
                    <i
                      key={index}
                      style={{
                        background: (Math.floor(index / 4) + index) % 2 === 0 ? theme.light : theme.dark,
                      }}
                    />
                  ))}
                </span>
                <span className="theme-name">{theme.name}</span>
              </button>
            ))}
          </div>
          <div className="settings-list">
            <Toggle
              label="Piece and panel animations"
              description="Respects your operating system's reduced-motion preference."
              checked={settings.animations}
              onChange={(value) => updateSettings({ animations: value })}
            />
            <Toggle
              label="Board coordinates"
              description="Show files and ranks on the board edge."
              checked={settings.coordinates}
              onChange={(value) => updateSettings({ coordinates: value })}
            />
            <Toggle
              label="Automatically store finished games"
              description="Games are saved to IndexedDB so the unit can learn from them later."
              checked={settings.autoSave}
              onChange={(value) => updateSettings({ autoSave: value })}
            />
          </div>
        </Panel>

        <Panel title="Training defaults" meta="Used by new runs">
          <div className="settings-form">
            <label>
              <span>Games per cycle</span>
              <input
                type="number"
                min={2}
                max={12}
                value={config.games}
                onChange={(event) => updateConfig({ games: Number(event.target.value) })}
              />
            </label>
            <label>
              <span>Gate games</span>
              <input
                type="number"
                min={4}
                max={20}
                step={2}
                value={config.gateGames}
                onChange={(event) => updateConfig({ gateGames: Number(event.target.value) })}
              />
            </label>
            <label>
              <span>Learning rate</span>
              <input
                type="number"
                min={10}
                max={100}
                step={5}
                value={config.learningRate}
                onChange={(event) => updateConfig({ learningRate: Number(event.target.value) })}
              />
            </label>
            <label>
              <span>Benchmark every N cycles</span>
              <input
                type="number"
                min={0}
                max={10}
                value={config.benchmarkEvery}
                onChange={(event) => updateConfig({ benchmarkEvery: Number(event.target.value) })}
              />
            </label>
            <label>
              <span>Gauntlet games per anchor</span>
              <input
                type="number"
                min={2}
                max={8}
                value={config.benchmarkGames}
                onChange={(event) => updateConfig({ benchmarkGames: Number(event.target.value) })}
              />
            </label>
            <label className="settings-speed">
              <span>Compute profile</span>
              <Segmented
                options={[
                  { value: 'fast', label: 'Fast' },
                  { value: 'balanced', label: 'Balanced' },
                  { value: 'deep', label: 'Deep' },
                ]}
                value={config.speed}
                onChange={(value) => updateConfig({ speed: value })}
                ariaLabel="Compute profile"
              />
            </label>
          </div>
          <p className="panel-note">
            Changing these values does not rewrite past results. The generation ledger records the settings
            that were actually used.
          </p>
        </Panel>
      </div>

      <Panel
        title="Optional Stockfish teacher"
        meta="Analysis only · never used for moves"
        actions={<Badge tone={settings.teacherEnabled ? 'good' : 'neutral'}>{settings.teacherEnabled ? 'enabled' : 'disabled'}</Badge>}
      >
        <div className="teacher-grid">
          <div>
            <p>
              NOUGHTMATE does not ship Stockfish. If you want a second opinion on a position, load a
              single-file <strong>stockfish.js</strong> build from your device. The teacher can score a
              position; it cannot choose moves for your unit.
            </p>
            <div className="teacher-actions">
              <input
                ref={teacherInput}
                type="file"
                accept="text/javascript,application/javascript,.js"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void loadTeacher(file);
                }}
              />
              <Button onClick={() => teacherInput.current?.click()} disabled={teacherBusy}>
                {teacherBusy ? 'Reading…' : 'Load stockfish.js'}
              </Button>
              {settings.teacherFile && (
                <Button variant="ghost" onClick={() => void removeTeacher()}>
                  Remove {settings.teacherFile}
                </Button>
              )}
            </div>
            <div className="settings-list compact">
              <Toggle
                label="Use the teacher in the arena"
                description="Shows an optional analysis panel. The unit still calculates its own moves."
                checked={settings.teacherEnabled}
                onChange={(value) => updateSettings({ teacherEnabled: value })}
                disabled={!settings.teacherFile}
              />
            </div>
          </div>
          <div className="license-box">
            <span className="mono-label">LICENCE NOTICE</span>
            <p>
              Stockfish is free software under <strong>GPL-3.0</strong>. Any build you load remains a
              separate GPL-3.0 work; NOUGHTMATE does not distribute it, link it into the model or require it.
              Source for Stockfish is available from the official project. The full licence text ships at{' '}
              <code>/licenses/GPL-3.0.txt</code>.
            </p>
            <p className="muted-cell">
              If you redistribute a build together with this app, you must comply with GPL-3.0 for that build
              and provide its corresponding source.
            </p>
          </div>
        </div>
      </Panel>

      <div className="grid-main">
        <Panel title="Local data" meta={`${profiles.length} units · ${formatNumber(games.length)} games loaded`}>
          <div className="data-actions">
            <Button onClick={() => void exportBackup()}>Export all units</Button>
            <Button
              variant="ghost"
              onClick={async () => {
                if (!activeProfile) return;
                await db.clearGames(activeProfile.id);
                await refreshGames();
                notify('Game library cleared for this unit.');
              }}
              disabled={!activeProfile}
            >
              Clear game library
            </Button>
          </div>
          <p className="panel-note">
            The backup is a complete archive of every unit's weights, lineage and Elo estimate. Individual
            unit files exported from My AI can be imported back there; this archive is for safekeeping and
            manual recovery.
          </p>
          <div className="danger-inline">
            <div>
              <strong>Erase everything</strong>
              <p>Remove all units, weights, checkpoints, games and the stored teacher source.</p>
            </div>
            <div className="danger-confirm">
              <input
                value={confirmText}
                onChange={(event) => setConfirmText(event.target.value)}
                placeholder="Type DELETE"
                aria-label="Type DELETE to confirm"
              />
              <Button variant="danger" onClick={() => void clearAll()}>
                Erase
              </Button>
            </div>
          </div>
        </Panel>

        <Panel title="About & licences" meta="Version 1.0">
          <div className="about">
            <p>
              <strong>NOUGHTMATE</strong> is a static, local-first chess laboratory. The AI is an independent
              engine: its evaluation, search and learning code is in this repository and runs in your browser.
            </p>
            <ul className="license-list">
              <li>
                <span>Application code</span>
                <em>MIT</em>
              </li>
              <li>
                <span>Trained model weights</span>
                <em>CC0-1.0</em>
              </li>
              <li>
                <span>Space Grotesk & JetBrains Mono</span>
                <em>SIL Open Font License 1.1</em>
              </li>
              <li>
                <span>Stockfish (optional, not distributed)</span>
                <em>GPL-3.0</em>
              </li>
            </ul>
            <div className="about-links">
              <a href={`${import.meta.env.BASE_URL}licenses/GPL-3.0.txt`} target="_blank" rel="noreferrer">
                GPL-3.0 text
              </a>
              <a href="https://github.com/official-stockfish/Stockfish" target="_blank" rel="noreferrer">
                Stockfish source
              </a>
            </div>
            <p className="muted-cell">
              Chess.com integration is intentionally limited to importing finished games as PGN. NOUGHTMATE
              never automates moves, signs in to accounts or controls another service.
            </p>
          </div>
        </Panel>
      </div>
    </div>
  );
}
