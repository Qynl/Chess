import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { Badge, Button, Empty, Panel, Stat, Toggle } from '../components/ui';
import { FEATURES, Weights, modelStage, seedWeights } from '../engine/model';
import { formatDuration, formatNumber, relativeTime } from '../lib/format';
import { buildModelFile } from '../lib/modelFile';
import { downloadText } from '../lib/download';
import { weightsL1Distance } from '../engine/model';

function slugify(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'unit';
}

export function MyAI() {
  const {
    profiles,
    activeProfile,
    selectProfile,
    createNewProfile,
    renameProfile,
    deleteProfile,
    updateWeights,
    resetTraining,
    restoreCheckpoint,
    importModel,
    checkpoints,
    notify,
    refreshCheckpoints,
  } = useApp();
  const [draft, setDraft] = useState<Weights>(activeProfile?.weights ?? seedWeights());
  const [renameValue, setRenameValue] = useState(activeProfile?.name ?? '');
  const [dirty, setDirty] = useState(false);
  const [importing, setImporting] = useState(false);
  const saveTimer = useRef<number | undefined>(undefined);
  const fileInput = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!activeProfile) return;
    setDraft(activeProfile.weights);
    setRenameValue(activeProfile.name);
    setDirty(false);
    void refreshCheckpoints();
  }, [activeProfile?.id]);

  const grouped = useMemo(() => {
    const groups = new Map<string, typeof FEATURES>();
    for (const feature of FEATURES) {
      const list = groups.get(feature.group) ?? [];
      list.push(feature);
      groups.set(feature.group, list);
    }
    return [...groups.entries()];
  }, []);

  const dirtyDistance = activeProfile ? weightsL1Distance(draft, activeProfile.weights) : 0;

  useEffect(() => {
    if (!dirty || !activeProfile) return;
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      updateWeights(activeProfile.id, draft);
      setDirty(false);
    }, 1200);
    return () => window.clearTimeout(saveTimer.current);
  }, [draft, dirty, activeProfile, updateWeights]);

  if (!activeProfile) {
    return (
      <div className="page">
        <Empty title="No unit" action={<Button onClick={() => createNewProfile()}>Create a unit</Button>}>
          Every unit is stored only on this device.
        </Empty>
      </div>
    );
  }

  const model = buildModelFile(activeProfile);
  const modelJson = JSON.stringify(model, null, 2);
  const modelBytes = new Blob([modelJson]).size;

  const downloadModel = () => {
    downloadText(`${slugify(activeProfile.name)}.noughtmate.json`, modelJson, 'application/json');
    notify('Model downloaded with weights, lineage and training metadata.');
  };

  const downloadEngine = async () => {
    try {
      const response = await fetch(`${import.meta.env.BASE_URL}engine/noughtmate-engine.js`);
      if (!response.ok) throw new Error('The standalone engine bundle was not built.');
      const source = await response.text();
      downloadText('noughtmate-engine.js', source, 'text/javascript');
      const readme = [
        'NOUGHTMATE · PROJECT ZERO',
        '========================',
        '',
        `Model: ${activeProfile.name} (generation ${activeProfile.generation})`,
        `Downloaded: ${new Date().toISOString()}`,
        '',
        'Files',
        '  1. noughtmate-engine.js  — dependency-free engine, no Stockfish, no network.',
        '  2. this README.',
        '',
        'Use in a browser page or Node:',
        '',
        '  <script src="noughtmate-engine.js"></script>',
        '  <script>',
        '    const engine = NoughtmateEngine.create(MODEL.weights);',
        '    const reply = engine.bestMove(FEN, { depth: 2 });',
        '    console.log(reply.uci, reply.san, reply.scoreCp);',
        '  </script>',
        '',
        'The model JSON is the complete trained brain. The engine reads only these',
        'weights, so it works offline and has no external dependencies.',
        '',
        'Licence: app MIT, model CC0-1.0. Stockfish is not included and is not required.',
      ].join('\n');
      window.setTimeout(() => downloadText(`${slugify(activeProfile.name)}-README.txt`, readme), 350);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not fetch the standalone engine.');
    }
  };

  const importFile = async (file: File) => {
    setImporting(true);
    try {
      const text = await file.text();
      await importModel(text);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not import that model.');
    } finally {
      setImporting(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  return (
    <div className="page myai-page">
      <div className="myai-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            PERSONAL INTELLIGENCE · {profiles.length} UNIT{profiles.length === 1 ? '' : 'S'}
          </div>
          <h1 className="page-title">My AI</h1>
          <p className="page-lede">
            Each unit is an independent brain: its own weights, lineage and checkpoints. Everything is stored
            in IndexedDB on this device, and the model can leave with you.
          </p>
        </div>
        <div className="myai-actions">
          <Button onClick={() => createNewProfile()}>New unit</Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void importFile(file);
            }}
          />
          <Button variant="ghost" onClick={() => fileInput.current?.click()} disabled={importing}>
            {importing ? 'Importing…' : 'Import model'}
          </Button>
        </div>
      </div>

      <div className="unit-tabs">
        {profiles.map((profile) => (
          <button
            key={profile.id}
            className={`unit-tab ${profile.id === activeProfile.id ? 'active' : ''}`}
            onClick={() => selectProfile(profile.id)}
          >
            <span className="unit-tab-name">{profile.name}</span>
            <span className="unit-tab-meta">
              gen {profile.generation} · {profile.elo ? `${profile.elo.rating} Elo` : 'unmeasured'}
            </span>
          </button>
        ))}
      </div>

      <div className="stat-row">
        <Stat label="Generation" value={String(activeProfile.generation).padStart(2, '0')} note={modelStage(activeProfile.generation)} tone="accent" />
        <Stat
          label="Lab Elo"
          value={activeProfile.elo ? activeProfile.elo.rating : '—'}
          note={activeProfile.elo ? `±${activeProfile.elo.ci95} · ${activeProfile.elo.games} games` : 'No benchmark yet'}
        />
        <Stat
          label="Training games"
          value={formatNumber(activeProfile.stats.trainingGames)}
          note={`${formatDuration(activeProfile.stats.trainingMs)} of local compute`}
        />
        <Stat
          label="Model size"
          value={`${(modelBytes / 1024).toFixed(1)} kb`}
          note={`${FEATURES.length} learned parameters`}
        />
      </div>

      <div className="grid-main">
        <Panel
          title="Identity"
          meta="Local only"
          actions={<Badge tone="neutral">IndexedDB</Badge>}
        >
          <div className="identity-row">
            <div className="unit-sigil" aria-hidden="true">
              <span>{activeProfile.generation.toString().padStart(2, '0')}</span>
            </div>
            <div className="identity-fields">
              <label className="inline-field">
                <span className="field-label">Name</span>
                <input
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  onBlur={() => {
                    if (renameValue.trim() && renameValue !== activeProfile.name) {
                      void renameProfile(activeProfile.id, renameValue);
                    }
                  }}
                />
              </label>
              <dl className="identity-meta">
                <div>
                  <dt>Created</dt>
                  <dd>{new Date(activeProfile.createdAt).toLocaleDateString()}</dd>
                </div>
                <div>
                  <dt>Last trained</dt>
                  <dd>{relativeTime(activeProfile.stats.lastTrainedAt)}</dd>
                </div>
                <div>
                  <dt>Promotions</dt>
                  <dd>
                    {activeProfile.history.filter((record) => record.promoted).length} /{' '}
                    {activeProfile.history.length} cycles
                  </dd>
                </div>
                <div>
                  <dt>Search</dt>
                  <dd>
                    {activeProfile.depth} ply · {activeProfile.noiseCp} cp noise
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </Panel>

        <Panel title="Export" meta="Offline by construction">
          <div className="export-stack">
            <Button variant="primary" onClick={downloadModel}>
              Download trained model
            </Button>
            <p>
              The JSON contains every learned weight, the feature map, lineage, gate results and benchmark
              estimates. It is the complete brain.
            </p>
            <Button onClick={downloadEngine}>Download standalone engine</Button>
            <p>
              A dependency-free JavaScript engine plus a short guide. No Stockfish, no network, no account.
              The model file never changes.
            </p>
            <div className="export-note">
              Import the model into another browser to keep playing, or press Start training to continue its
              training from generation {activeProfile.generation}.
            </div>
          </div>
        </Panel>
      </div>

      <Panel
        title="Learned parameters"
        meta={dirty ? `Unsaved drift ${dirtyDistance}` : 'Synced to this device'}
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={() => { setDraft(seedWeights()); setDirty(true); }}>
              Level-zero weights
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setDraft(activeProfile.weights); setDirty(false); }}>
              Revert
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                updateWeights(activeProfile.id, draft);
                setDirty(false);
              }}
              disabled={!dirty}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="weight-editor">
          {grouped.map(([group, features]) => (
            <div className="weight-group" key={group}>
              <div className="weight-group-head">
                <h3>{group}</h3>
                <span>{features.length} terms</span>
              </div>
              {features.map((feature) => (
                <div className="weight-slider" key={feature.key}>
                  <div className="weight-slider-head">
                    <span>{feature.label}</span>
                    <strong>{Number(draft[feature.key] ?? feature.seed).toFixed(0)}</strong>
                  </div>
                  <input
                    type="range"
                    min={feature.min}
                    max={feature.max}
                    step={1}
                    value={Number(draft[feature.key] ?? feature.seed)}
                    onChange={(event) => {
                      setDraft((previous) => ({ ...previous, [feature.key]: Number(event.target.value) }));
                      setDirty(true);
                    }}
                    aria-label={`${feature.label} weight`}
                  />
                  <p>{feature.description}</p>
                </div>
              ))}
            </div>
          ))}
        </div>
        <p className="panel-note">
          These are the model’s actual weights. Editing them is allowed and saved locally, but a hand-edited
          unit is no longer the exact generation the ledger describes until you train again.
        </p>
      </Panel>

      <div className="grid-main">
        <Panel
          title="Checkpoints"
          meta="Full weight snapshots"
          actions={<Button size="sm" variant="ghost" onClick={() => void refreshCheckpoints()}>Refresh</Button>}
        >
          {checkpoints.length ? (
            <div className="checkpoint-list">
              {checkpoints.slice(0, 10).map((checkpoint) => (
                <div className="checkpoint" key={checkpoint.id}>
                  <div>
                    <strong>Generation {checkpoint.generation}</strong>
                    <span>
                      {checkpoint.promoted ? 'promoted' : 'held'} · gate {(checkpoint.gateScore * 100).toFixed(0)}% ·{' '}
                      {relativeTime(checkpoint.createdAt)}
                    </span>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => {
                      void restoreCheckpoint(activeProfile.id, checkpoint).then(() => {
                        setDraft(checkpoint.weights);
                        setDirty(false);
                      });
                    }}
                  >
                    Restore
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <Empty title="No checkpoints yet">Training stores one after each cycle.</Empty>
          )}
        </Panel>

        <Panel title="Danger zone" meta="Irreversible on this device">
          <div className="danger-stack">
            <div>
              <strong>Reset training</strong>
              <p>Return to level zero and erase every checkpoint. Finished games stay in the library.</p>
              <Button
                variant="danger"
                onClick={() => {
                  if (window.confirm(`Reset ${activeProfile.name} to generation 0? Checkpoints will be deleted.`)) {
                    void resetTraining(activeProfile.id).then(() => {
                      setDraft(seedWeights());
                      setDirty(false);
                    });
                  }
                }}
              >
                Reset training
              </Button>
            </div>
            <div>
              <strong>Delete unit</strong>
              <p>The weights, checkpoints and games for this unit are removed from IndexedDB.</p>
              <Button
                variant="danger"
                onClick={() => {
                  if (window.confirm(`Delete ${activeProfile.name}? This removes its local model and games.`)) {
                    void deleteProfile(activeProfile.id);
                  }
                }}
              >
                Delete unit
              </Button>
            </div>
          </div>
        </Panel>
      </div>

      <Panel title="Lineage" meta="Every recorded cycle">
        {activeProfile.history.length ? (
          <ol className="lineage">
            {[...activeProfile.history].reverse().slice(0, 12).map((record) => (
              <li key={`${record.generation}-${record.at}`}>
                <span className={`lineage-dot ${record.promoted ? 'good' : 'bad'}`} />
                <div>
                  <strong>
                    Generation {record.generation} · {record.promoted ? 'promoted' : 'held'}
                  </strong>
                  <p>{record.note}</p>
                </div>
                <span className="lineage-meta">
                  {(record.gateScore * 100).toFixed(0)}% gate
                  <em>{relativeTime(record.at)}</em>
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <Empty title="No lineage yet">The training lab writes the first chapter.</Empty>
        )}
      </Panel>
    </div>
  );
}
