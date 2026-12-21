// Ported from ucg-platform@e62f98a5 src/components/session-assignments/SaDataPanel.tsx — substantially rewritten.
// Data sub-tab: the ScoreFlippers upload, the import report, and the level-code / question mapping picker when the adapter finds
// something it doesn't know, plus the optional previous-year file. Dropped from the platform: the "Use platform registrations" card
// (`usePlatformRead`, `eventId`, `savePending`), the host-moved warning, the busy fieldset (no assignment run exists here yet) and icons.
import { useRef, useState } from 'react';
import { Badge } from '../ui';
import Select from '../Select';
import { adaptScoreFlippers, SaImportError, type ScoreFlippersResult, type SurveyField, type SheetRows } from '../../lib/session-assignments';
import { buildModel } from '../../lib/session-assignments/lines';
import { pickSheets } from '../../lib/session-assignments/sheets';
import { carryOver } from '../../lib/session-assignments/plan-state';
import { parsePriorAssignments, pickPriorSheet, PriorFileError } from '../../lib/session-assignments/prior-file';
import type { SaWarningKind } from '../../lib/session-assignments/types';
import { GymTag, type ImportReport, type SaPanelProps } from './sa-shared';

type FileKey = 'athletes' | 'survey' | 'emails' | 'independents' | 'independentEmails' | 'synchro';
const FILES: { key: FileKey; title: string; hint: string }[] = [
  { key: 'athletes', title: 'Full athlete details export', hint: 'One row per athlete per apparatus, with the Status column. Required.' },
  { key: 'survey', title: 'Club survey response export', hint: 'The session questions per club and level: one row per answer.' },
  { key: 'emails', title: 'Club emails', hint: 'The League Communications export (or a Club / Email sheet). Needed for the publish email.' },
  { key: 'independents', title: 'Independent session requests', hint: 'One row per athlete for all disciplines, or one row per discipline.' },
  { key: 'independentEmails', title: 'Independent contact emails', hint: 'The "Ind Emails" sheet from the Registration Email Master workbook (or the first sheet of the file). Only needed if the independent requests file has no "Ind Emails" sheet.' },
  { key: 'synchro', title: 'Synchro partners', hint: 'The "Partners" sheet: pairs, so a partner never competes in two places at once.' },
];

const QUESTION_FIELDS: { id: SurveyField; label: string }[] = [
  { id: 'arrival', label: 'Arrival' }, { id: 'day', label: 'Preferred day' }, { id: 'time', label: 'Preferred time of day' },
  { id: 'grouping', label: 'Grouping (day first / keep teams apart)' }, { id: 'notes', label: 'Notes' },
];

const WARNING_TITLES: Record<SaWarningKind, string> = {
  'no-survey': 'Lines with no survey answers', 'no-email': 'No contact email', 'synchro-unmatched': 'Synchro partners not found among the athletes',
  'rotation-split': 'Over 14 on a MAG apparatus or 12 on a WAG apparatus (will need a rotation split)', 'independent-no-answers': 'Independents with no answers',
  'unmapped-level': 'Level codes not mapped', 'unmapped-question': 'Survey questions not mapped', 'unknown-event': 'Unknown apparatus names', 'no-gym': 'Levels with no gym',
  'host-moved': 'Placed by the host',
};

interface ReadFile { rows: SheetRows; independentEmails?: SheetRows }
async function readUpload(file: File, key: FileKey): Promise<ReadFile> {
  const { readWorkbookSheets } = await import('../../lib/session-assignments/workbook');
  const picked = pickSheets(key, await readWorkbookSheets(await file.arrayBuffer()));
  if (!picked.rows) throw new Error(`${file.name} has no sheets.`);
  return { rows: picked.rows, independentEmails: picked.independentEmails };
}

export function SaDataPanel({ doc, model, modelError, update, report, setReport, busy: running = false }: SaPanelProps & {
  report: ImportReport | null; setReport: (r: ImportReport | null) => void;
  /** An assignment run is in progress: the panel is read-only until it ends. */
  busy?: boolean;
}) {
  const [files, setFiles] = useState<Partial<Record<FileKey, File>>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<ScoreFlippersResult | null>(null); // an import waiting on the mapping picker
  const [levelPick, setLevelPick] = useState<Record<string, string>>({});
  const [questionPick, setQuestionPick] = useState<Record<string, SurveyField | ''>>({});
  const [priorMsg, setPriorMsg] = useState<string | null>(null);
  const cache = useRef(new Map<File, ReadFile>());

  const levelIds = [...new Set(doc.settings.gyms.flatMap((g) => g.levelIds))];

  const sheetsOf = async () => {
    const out: Partial<Record<FileKey, SheetRows>> = {};
    let embedded: SheetRows | undefined; // an "Ind Emails" sheet inside the independent requests workbook
    for (const f of FILES) {
      const file = files[f.key];
      if (!file) continue;
      let read = cache.current.get(file);
      if (!read) { read = await readUpload(file, f.key); cache.current.set(file, read); }
      out[f.key] = read.rows;
      if (read.independentEmails) embedded = read.independentEmails;
    }
    // the dedicated upload wins over a sheet embedded in the requests file
    return { ...out, independentEmails: out.independentEmails ?? embedded };
  };

  const commit = (res: ScoreFlippersResult, levelMap: Record<string, string>, questionMap: Record<string, SurveyField>) => {
    let carried: ReturnType<typeof carryOver> | null = null;
    try { carried = carryOver(buildModel(res.input, doc.settings), doc.plan); } catch { /* the settings can't build a model: keep the plan as is */ }
    update((d) => ({ ...d, source: 'scoreflippers', input: res.input, levelMap, questionMap, plan: carried?.plan ?? d.plan }));
    setReport({ at: new Date().toISOString(), files: FILES.flatMap((f) => (files[f.key] ? [files[f.key]!.name] : [])), lost: carried?.lost ?? [] });
    setPending(null);
  };

  const run = async (levelMap: Record<string, string>, questionMap: Record<string, SurveyField>, force = false) => {
    setBusy(true); setError(null);
    try {
      const sheets = await sheetsOf();
      if (!sheets.athletes) throw new Error('Choose the Full athlete details export first.');
      const res = adaptScoreFlippers({ athletes: sheets.athletes, survey: sheets.survey, emails: sheets.emails, independents: sheets.independents, independentEmails: sheets.independentEmails, synchro: sheets.synchro }, { levelMap, questionMap });
      if (res.unmapped.length && !force) { setPending(res); return; }
      commit(res, levelMap, questionMap);
    } catch (e) {
      setError(e instanceof SaImportError || e instanceof Error ? e.message : 'Could not read the files.');
    } finally { setBusy(false); }
  };

  const applyMapping = (force: boolean) => {
    const levelMap = { ...doc.levelMap };
    Object.entries(levelPick).forEach(([code, level]) => { if (level) levelMap[code] = level; });
    const questionMap = { ...doc.questionMap };
    Object.entries(questionPick).forEach(([q, f]) => { if (f) questionMap[q] = f; });
    void run(levelMap, questionMap, force);
  };

  const loadPrior = async (file: File | undefined) => {
    if (!file || !doc.input) return;
    setPriorMsg(null);
    try {
      const { readWorkbookSheets } = await import('../../lib/session-assignments/workbook');
      const sheets = await readWorkbookSheets(await file.arrayBuffer());
      const rows = pickPriorSheet(sheets);
      const res = parsePriorAssignments(rows, doc.input, doc.levelMap);
      update((d) => ({ ...d, prior: res.prior, priorName: file.name }));
      setPriorMsg(`${res.rows} rows read from ${file.name}.${res.unmatched.length ? ` Not found in this year's data: ${res.unmatched.slice(0, 8).join('; ')}${res.unmatched.length > 8 ? '…' : ''}.` : ''}`);
    } catch (e) {
      setPriorMsg(e instanceof PriorFileError || e instanceof Error ? e.message : 'Could not read that file.');
    }
  };

  const input = doc.input;
  const warnings = input?.warnings ?? [];
  const byKind = new Map<SaWarningKind, string[]>();
  warnings.forEach((w) => byKind.set(w.kind, [...(byKind.get(w.kind) ?? []), w.message]));

  return (
    <fieldset className="sa-fieldset" disabled={running}>
    <div className="sa-panel">
      {running && <p className="sa-note" role="status">An assignment run is in progress. Wait for it to finish or stop it on Assignments.</p>}
      <section className="sa-card" aria-labelledby="sa-up-title">
        <h3 className="sa-title" id="sa-up-title">Upload ScoreFlippers exports</h3>
        <p className="sa-muted">Choose the files (.xlsx); the tool rebuilds its lines from them. Hand edits stay on lines that still exist, and the report lists any that were lost. The files hold names and contact emails: they stay on this computer and in the admin-only plan.</p>
        <p className="sa-muted">Where to find each file, step by step: <a href="session-assignments-guide.pdf" target="_blank" rel="noopener">Guide: where to find each file (PDF)</a></p>
        {FILES.map((f) => (
          <div className="sa-file" key={f.key}>
            <label htmlFor={`sa-f-${f.key}`}><b>{f.title}</b><span className="sa-muted">{f.hint}</span></label>
            <div>
              <input id={`sa-f-${f.key}`} type="file" accept=".xlsx" aria-label={f.title}
                onChange={(e) => { const file = e.target.files?.[0]; setFiles((p) => ({ ...p, [f.key]: file })); }} />
            </div>
          </div>
        ))}
        <div className="sa-row" style={{ marginTop: 12 }}>
          <button type="button" className="btn primary" disabled={busy || !files.athletes} onClick={() => void run(doc.levelMap, doc.questionMap)}>
            {busy ? 'Reading…' : input ? 'Rebuild from these files' : 'Build lines from these files'}
          </button>
          {busy && <span className="sa-muted" role="status">Reading the files…</span>}
        </div>
        {error && <p className="sa-note" role="alert" style={{ marginTop: 10 }}>{error}</p>}
      </section>

      {pending && (
        <section className="sa-card" aria-labelledby="sa-map-title">
          <h3 className="sa-title" id="sa-map-title">Match these to this year&apos;s setup</h3>
          <p className="sa-muted">The upload found names it doesn&apos;t know. Say what each one is; the answer is saved with the plan for next time.</p>
          <div className="sa-scroll"><table className="sa-table">
            <thead><tr><th scope="col">Found in the files</th><th scope="col">Rows</th><th scope="col">It is</th></tr></thead>
            <tbody>
              {pending.unmapped.map((u) => (
                <tr key={`${u.kind}:${u.code}`}>
                  <td><Badge tone="info">{u.kind === 'level' ? 'Level code' : 'Survey question'}</Badge> <span style={{ overflowWrap: 'anywhere' }}>{u.code}</span></td>
                  <td className="num">{u.count}</td>
                  <td>
                    {u.kind === 'level' ? (
                      <Select size="sm" aria-label={`Level for code ${u.code}`} value={levelPick[u.code] ?? ''} placeholder="Choose a level"
                        onChange={(v) => setLevelPick((p) => ({ ...p, [u.code]: v }))}
                        options={levelIds.map((l) => ({ value: l, label: l }))} />
                    ) : (
                      <Select size="sm" aria-label={`Meaning of the question: ${u.code}`} value={questionPick[u.code] ?? ''} placeholder="Choose what it asks"
                        onChange={(v) => setQuestionPick((p) => ({ ...p, [u.code]: v as SurveyField | '' }))}
                        options={QUESTION_FIELDS.map((f) => ({ value: f.id, label: f.label }))} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <div className="sa-row" style={{ marginTop: 12 }}>
            <button type="button" className="btn primary" disabled={busy} onClick={() => applyMapping(false)}>Apply and build lines</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => applyMapping(true)}>Build without the unmatched ones</button>
            <button type="button" className="btn ghost" onClick={() => setPending(null)}>Cancel</button>
          </div>
        </section>
      )}

      {input && (
        <>
          <section className="sa-card" aria-labelledby="sa-found-title">
            <h3 className="sa-title" id="sa-found-title">What the upload found</h3>
            <p className="sa-muted">Loaded {new Date(input.loadedAt).toLocaleString()}{report?.files.length ? ` from ${report.files.join(', ')}` : ''}. Counts use each apparatus&apos;s Status: Included counts, the Scratch tick box is ignored.</p>
            <div className="sa-stats">
              <div className="sa-stat"><b>{new Set(input.athletes.map((a) => a.personKey)).size}</b><span>athletes</span></div>
              <div className="sa-stat"><b>{input.clubs.filter((c) => !c.independent).length}</b><span>{input.clubs.filter((c) => !c.independent).length === 1 ? 'club' : 'clubs'}</span></div>
              <div className="sa-stat"><b>{input.clubs.filter((c) => c.independent).length}</b><span>independent athletes (each their own line)</span></div>
              <div className="sa-stat"><b>{model ? model.lines.length : '-'}</b><span>lines to place</span></div>
              <div className="sa-stat"><b>{input.pairs.length}</b><span>{input.pairs.length === 1 ? 'synchro pair' : 'synchro pairs'}</span></div>
            </div>
            {modelError && <p className="sa-note" role="alert">{modelError}</p>}
            {report && report.lost.length > 0 && (
              <div className="sa-note" role="status" style={{ marginBottom: 10 }}>
                <b>{report.lost.length} line{report.lost.length === 1 ? '' : 's'} no longer in the data lost their hand edits:</b>
                <ul className="sa-list">{report.lost.map((l) => <li key={l.id}>{l.label}: {l.what.join(', ')}</li>)}</ul>
              </div>
            )}
            {report && !report.lost.length && <p className="sa-muted">Every hand edit was kept.</p>}
            <h4 className="sa-subtitle">Check before assigning</h4>
            {byKind.size === 0 && <p>Nothing to flag.</p>}
            <ul className="sa-list" style={{ listStyle: 'none', paddingLeft: 0 }}>
              {[...byKind.entries()].map(([kind, msgs]) => (
                <li key={kind}>
                  <details>
                    <summary><Badge tone={kind === 'rotation-split' ? 'info' : 'warn'}>{msgs.length}</Badge> {WARNING_TITLES[kind]}</summary>
                    <ul className="sa-list">{msgs.map((m, i) => <li key={i}>{m}</li>)}</ul>
                  </details>
                </li>
              ))}
            </ul>
            <p className="sa-muted">Rotation splits are warnings only: the tool never plans the split.</p>
          </section>

          <section className="sa-card" aria-labelledby="sa-prior-title">
            <h3 className="sa-title" id="sa-prior-title">Previous-year assignments (optional)</h3>
            <p className="sa-muted">Adds a comparison column to Assignments and a comparison card to Review. One row per club, discipline and level with these columns: Club, Discipline (or Type), Level, Session.</p>
            <div className="sa-row">
              <input type="file" accept=".xlsx" aria-label="Previous-year assignments file" onChange={(e) => void loadPrior(e.target.files?.[0])} />
              {doc.prior && <>
                <Badge tone="ok">Loaded{doc.priorName ? `: ${doc.priorName}` : ''}</Badge>
                <button type="button" className="btn ghost small" onClick={() => update((d) => ({ ...d, prior: null, priorName: null }))}>Remove</button>
              </>}
            </div>
            {priorMsg && <p className="sa-muted" role="status">{priorMsg}</p>}
          </section>

          {model && (
            <p className="sa-muted">Gyms in use: {model.settings.gyms.map((g) => <span key={g.id} style={{ marginRight: 12 }}><GymTag colour={g.colour} name={g.name} /></span>)}</p>
          )}
        </>
      )}
    </div>
    </fieldset>
  );
}
