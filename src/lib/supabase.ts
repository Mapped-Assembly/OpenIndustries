import type { SupabaseClient } from '@supabase/supabase-js';
import { loadSupabase } from './optional-supabase.mjs';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

// Public configuration is an explicit opt-in; the local workbench loads no cloud client.
export let supabase: SupabaseClient | null = null;
let initializationError: string | null = null;

/** Initialize configured cloud auth before mounting consumers of its live binding. */
export async function initializeSupabase(): Promise<void> {
  if (!url || !key || supabase) return;
  try {
    const { createClient } = await loadSupabase();
    supabase = createClient(url, key, {
      auth: { flowType: 'pkce', autoRefreshToken: true, persistSession: true, detectSessionInUrl: true },
    });
  } catch (error) {
    initializationError = `Cloud integration could not start: ${(error as Error).message}`;
  }
}

/** Read OAuth errors once and remove authentication parameters from the address bar. */
export function readAuthError(): string | null {
  if (initializationError) return initializationError;
  const url = new URL(window.location.href);
  const hash = new URLSearchParams(url.hash.slice(1));
  const error = url.searchParams.get('error_description') || hash.get('error_description') || url.searchParams.get('error') || hash.get('error');
  if (!error) return null;
  for (const name of ['error', 'error_code', 'error_description', 'code']) { url.searchParams.delete(name); hash.delete(name); }
  url.hash = hash.toString();
  history.replaceState(history.state, '', url);
  return `GitHub sign-in was not completed: ${error.replace(/\+/g, ' ').slice(0, 300)}`;
}
