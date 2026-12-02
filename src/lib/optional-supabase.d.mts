/** Load the explicitly installed cloud adapter; never required by local operations. */
export function loadSupabase(): Promise<typeof import('@supabase/supabase-js')>;
