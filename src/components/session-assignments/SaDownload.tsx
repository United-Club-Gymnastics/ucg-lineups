// Written for lineups (no platform source). The draft "Download assignments (.xlsx)" button with its session filter ("All sessions" or one
// session's sheet). Used on Assignments and on Review & export. "DRAFT" is in the file name until Publish exists.
import { useState } from 'react';
import Select from '../Select';
import { draftDownload, type DownloadSession } from '../../lib/session-assignments/draft-download';
import { sessionOption } from '../../lib/session-assignments/format';
import type { SaModel, SaPlan } from '../../lib/session-assignments/types';
import { runDownload } from './download-helpers';

async function download(model: SaModel, plan: SaPlan, session: DownloadSession): Promise<void> {
  const { downloadWorkbook } = await import('../../lib/xlsx-download');
  const { sheets, filename } = draftDownload(model, plan, session, new Date().toISOString().slice(0, 10));
  await downloadWorkbook(sheets, filename);
}

export function SaDownload({ model, plan, onError, disabled = false }: { model: SaModel; plan: SaPlan; onError: (m: string) => void; disabled?: boolean }) {
  const [session, setSession] = useState<DownloadSession>('all');
  return (
    <span className="sa-row">
      <Select size="sm" aria-label="Sessions to download" value={String(session)} onChange={(v) => setSession(v === 'all' ? 'all' : Number(v))}
        options={[{ value: 'all', label: 'All sessions' }, ...model.settings.sessions.map((s) => ({ value: String(s.number), label: sessionOption(s) }))]} />
      <button type="button" className="btn ghost" disabled={disabled} onClick={() => void runDownload(() => download(model, plan, session), onError)}>Download assignments (.xlsx)</button>
    </span>
  );
}
