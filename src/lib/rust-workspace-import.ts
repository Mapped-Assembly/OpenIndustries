import { ImportService } from './imports';
import { appendAssets, emptyWorkspace, hydrateManifest, makeManifest, readManifest, type Workspace } from './workspace';
import { readSceneLink } from './scene-links';

/** Never silently drop animation or commit placeholders during a transfer. */
export function staticDocument(workspace: Workspace) {
  if (workspace.animation.tracks.length) throw new Error('FormaRust cannot import animation tracks yet. Keep this project in the original workspace.');
  if (workspace.items.some(item => item.missing)) throw new Error('Restore missing geometry before copying this project.');
  if (workspace.items.length > 128) throw new Error('The Rust editor supports up to 128 instances.');
  const document = makeManifest(workspace, true);
  if (hydrateManifest(readManifest(document), []).items.some(item => item.missing))
    throw new Error('The portable copy could not resolve all geometry.');
  return document;
}

/** Reuse the same CAD conversion and initial placements as standalone import. */
export async function equipmentDocument(files: File[], upAxis: 'Y'|'Z', scale: number, progress: (message:string)=>void) {
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('Enter a positive STEP scale.');
  const assets = await new ImportService().files(files, {upAxis, scale}, progress);
  if (!assets.length) throw new Error('No equipment found.');
  return staticDocument(appendAssets(emptyWorkspace(), assets));
}

/** Resolve credentials only on explicit import. Send only the portable document to Rust. */
export async function storedDocument(linkText?: string) {
  const cloud = await import('./supabase');
  await cloud.initializeSupabase();
  const {supabase} = cloud;
  const auth = await supabase?.auth.getSession();
  if (auth?.error) throw auth.error;
  const owner = auth?.data.session?.user.id ?? null;
  if (linkText === undefined) {
    const {loadWorkspaceDraft} = await import('./workspace-draft');
    const draft = await loadWorkspaceDraft(owner);
    if (!draft) throw new Error('No active browser draft for this account.');
    return staticDocument(draft.workspace);
  }
  const link = readSceneLink(new URL(linkText, location.origin));
  if (!link) throw new Error('Enter an OI cloud scene link.');
  const {openSceneLink, publicSceneClient, downloadSharedGeometry} = await import('./scene-link-loader');
  const {connectUserClient} = await import('./cloud-session');
  const client = link.token || !owner ? await publicSceneClient() : await connectUserClient(owner);
  const result = await openSceneLink(client, link, version => downloadSharedGeometry(link, version));
  return staticDocument(result.workspace);
}
