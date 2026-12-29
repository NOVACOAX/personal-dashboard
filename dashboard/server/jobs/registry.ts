import { placesHome } from '../places/home'
import { calendarBackfill, calendarRecheck, calendarSync } from '../sources/google/jobs'
import { contactsSync } from '../sources/google/contactsJob'
import { immichPeople, immichPhotos, immichPrune, immichResync } from '../sources/immich/jobs'
import { jellyfinLibraries, jellyfinNow, jellyfinPlayedBackfill, jellyfinPlays } from '../sources/jellyfin/jobs'
import { kavitaBackfill, kavitaReading } from '../sources/kavita/jobs'
import { kavitaLibrary } from '../sources/kavita/library'
import { kavitaAnnotations } from '../sources/kavita/annotations'
import { notionBooks } from '../imports/notion/jobs'
import { opengymSync } from '../sources/opengym/jobs'
import { owntracksStays } from '../sources/owntracks/jobs'
import { screentimeAppNames } from '../sources/screentime/names'
import { spotifyArtwork } from '../sources/spotify/artwork'
import { tvApps } from '../sources/tv/jobs'
import { tvYoutube } from '../sources/tv/youtube'
import { spotifyLive, spotifyRecent, spotifySnapshot } from '../sources/spotify/jobs'
import { wakatimeExtras } from '../sources/wakatime/extras'
import { wakatimeBackfill, wakatimeRecent } from '../sources/wakatime/jobs'
import { youtubeLengths } from '../sources/youtube/lengths'
import { youtubeDerive, youtubeReread } from '../sources/youtube/derive'
import { musicbrainzGenres } from '../sources/musicbrainz/genres'
import { remindersJob } from '../reminders/job'
import { chirpEntries } from '../sources/chirp/read'
import { chirpPush } from '../sources/chirp/push'
import { imageCachePrune } from './imageCachePrune'
import { jobRunPrune } from './prune'
import type { JobDef } from './runner'

export const jobs: JobDef[] = [
  wakatimeRecent, wakatimeBackfill, wakatimeExtras,
  spotifyLive, spotifyRecent, spotifySnapshot, spotifyArtwork,
  jellyfinNow, jellyfinPlays, jellyfinPlayedBackfill, jellyfinLibraries,
  immichPhotos, immichPeople, immichResync, immichPrune,
  kavitaReading, kavitaBackfill, kavitaLibrary, kavitaAnnotations, notionBooks,
  chirpEntries, chirpPush,
  calendarSync, calendarBackfill, calendarRecheck, contactsSync,
  opengymSync,
  owntracksStays,
  placesHome,
  screentimeAppNames,
  tvApps, tvYoutube,
  youtubeLengths, youtubeDerive, youtubeReread,
  musicbrainzGenres,
  jobRunPrune,
  imageCachePrune,
  remindersJob,
]
