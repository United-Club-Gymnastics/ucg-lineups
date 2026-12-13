// Ported from ucg-platform@e62f98a5 src/components/session-assignments/sa-shared.tsx — keep in sync by hand
// Small pieces shared by the Session assignments panels.
import type { LostEdit, SaDoc } from '../../lib/session-assignments/plan-state';
import type { SaModel } from '../../lib/session-assignments/types';

export interface SaPanelProps {
  doc: SaDoc;
  /** Null until an upload exists (or when the settings can't build a model: see `modelError`). */
  model: SaModel | null;
  modelError: string | null;
  update: (fn: (d: SaDoc) => SaDoc) => void;
}

export interface ImportReport { at: string; files: string[]; lost: LostEdit[] }

export function GymTag({ colour, name, sub }: { colour: string; name: string; sub?: string | null }) {
  return <span className="sa-gym"><i className={`sa-dot ${colour}`} aria-hidden="true" />{name}{sub ? ` · ${sub}` : ''}</span>;
}

/** Shown by Assignments / Synchro / Gym load / Review before a ScoreFlippers upload has built any lines (lineups addition; the platform uses its EmptyState). */
export function SaEmpty({ title, error }: { title: string; error: string | null }) {
  return (
    <section className="sa-card">
      <h3 className="sa-title">{title}</h3>
      <p className="sa-muted">{error ?? 'Upload the ScoreFlippers files on the Data tab first.'}</p>
    </section>
  );
}
