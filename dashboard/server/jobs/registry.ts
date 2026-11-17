import { spotifyRecent, spotifySnapshot } from '../sources/spotify/jobs'
import { wakatimeBackfill, wakatimeRecent } from '../sources/wakatime/jobs'
import type { JobDef } from './runner'

export const jobs: JobDef[] = [wakatimeRecent, wakatimeBackfill, spotifyRecent, spotifySnapshot]
