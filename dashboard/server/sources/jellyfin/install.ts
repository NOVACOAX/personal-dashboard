import type { JellyfinClient } from './client'

export const PLAYBACK_REPORTING = 'Playback Reporting'

/**
 * Install the Playback Reporting plugin if it's missing, then restart Jellyfin (needed to load it).
 * Only ever called from the Settings button: the restart interrupts anything playing for ~30 s.
 */
export async function ensurePlaybackReporting(client: JellyfinClient): Promise<'present' | 'installed-restarting'> {
  const plugins = await client.plugins()
  if (plugins.some(p => p.Name === PLAYBACK_REPORTING)) return 'present'
  await client.installPlugin(PLAYBACK_REPORTING)
  await client.restart()
  return 'installed-restarting'
}
