/** Load the opt-in cloud adapter only when a cloud operation is requested.
 * @returns {Promise<typeof import('@supabase/supabase-js')>}
 */
export async function loadSupabase() {
  try {
    return await import('@supabase/supabase-js');
  } catch (cause) {
    throw new Error('Supabase integration is unavailable. Install @supabase/supabase-js to enable cloud features; local features do not require it.', { cause });
  }
}
