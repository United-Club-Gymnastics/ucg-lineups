// Copied from ucg-platform@e62f98a5 src/components/session-assignments/download-helpers.ts — keep in sync by hand
// Pure helper for the Assignments panel's download button (kept out of the component file for fast refresh).
/** Says so when the download fails (a stale dev server, a blocked script, a bad row) instead of doing nothing. */
export async function runDownload(go: () => Promise<void>, onError: (message: string) => void): Promise<void> {
  try { await go(); } catch (e) {
    console.error('Session assignments download failed', e);
    onError(`Couldn't make the download${e instanceof Error && e.message ? `: ${e.message}` : ''}. Reload the page and try again.`);
  }
}
