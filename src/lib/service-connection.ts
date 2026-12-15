import { RustClient } from '../sdk/rust';

export type InstalledWorkspace = {
  version: 1;
  endpoint: string;
  scene_id: string;
  workspace_id: string;
};

/** Installed OI gets its connection from the launcher serving this very page. */
export async function installedWorkspace(): Promise<InstalledWorkspace | undefined> {
  const response = await fetch('/.well-known/forma-workspace', {
    cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(8000),
  });
  // Standalone/static OI retains its explicit connection workflow.
  if (response.status === 404) return;
  if (!response.ok) throw Error('The workspace launcher is unavailable. Restart the workspace.');
  if (!response.headers.get('content-type')?.includes('application/json')) return;
  const value = await response.json();
  if (value?.version !== 1 || typeof value.endpoint !== 'string' ||
      typeof value.scene_id !== 'string' || !value.scene_id ||
      typeof value.workspace_id !== 'string' || !value.workspace_id ||
      !validServiceEndpoint(value.endpoint))
    throw Error('The workspace launcher returned an invalid connection.');
  return value;
}

export function validServiceEndpoint(endpoint: string): boolean {
  try {
    new RustClient(endpoint);
    return true;
  } catch {
    return false;
  }
}

/** Explicit connections in standalone OI remain reloadable without a browser cache. */
export function rememberServiceConnection(endpoint: string, scene: string): void {
  const url = new URL(location.href);
  url.searchParams.set('endpoint', new RustClient(endpoint).endpoint);
  url.searchParams.set('scene', scene);
  url.searchParams.set('connect', '1');
  history.replaceState(history.state, '', url);
}

export function storageURL(storage: 'rooms' | 'browser' | 'service'): string {
  const url = new URL('/', location.origin);
  if (storage === 'service') url.searchParams.set('runtime', 'rust');
  else url.searchParams.set('storage', storage);
  const query = new URLSearchParams(location.search);
  if (query.get('agent') === 'so101') url.searchParams.set('agent', 'so101');
  const endpoint = query.get('endpoint') ?? '';
  if (validServiceEndpoint(endpoint)) {
    url.searchParams.set('endpoint', endpoint);
    url.searchParams.set('scene', query.get('scene') ?? 'room-table');
    if (storage === 'service') url.searchParams.set('connect', '1');
  }
  return url.pathname + url.search;
}
