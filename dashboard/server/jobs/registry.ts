import { wakatimeBackfill, wakatimeRecent } from '../sources/wakatime/jobs'
import type { JobDef } from './runner'

export const jobs: JobDef[] = [wakatimeRecent, wakatimeBackfill]
