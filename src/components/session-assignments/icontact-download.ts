// Written for ucg-lineups. Zips an `IcontactExport` (JSZip, loaded on demand like the other iContact zip) and downloads it.
import type { IcontactExport } from '../../lib/session-assignments/icontact';

export async function downloadIcontactZip(exp: IcontactExport): Promise<void> {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  for (const f of exp.files) zip.file(f.name, f.content);
  const url = URL.createObjectURL(await zip.generateAsync({ type: 'blob' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = exp.zipName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
