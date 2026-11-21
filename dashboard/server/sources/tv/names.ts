/** Names for common TV apps (package ids aren't in any App Store). A name set by hand in Settings wins. */
export const TV_APP_NAMES = {
  'com.google.android.youtube.tv': 'YouTube',
  'com.google.android.youtube.tvmusic': 'YouTube Music',
  'org.jellyfin.androidtv': 'Jellyfin',
  'com.netflix.ninja': 'Netflix',
  'com.amazon.amazonvideo.livingroom': 'Prime Video',
  'com.spotify.tv.android': 'Spotify',
  'com.google.android.tv': 'Live Channels',
  'com.android.tv.settings': 'Settings',
  'com.google.android.videos': 'Google TV',
  'com.disney.disneyplus': 'Disney+',
  'com.google.android.apps.tv.launcherx': 'Home',
} satisfies Record<string, string>
