import { replaceWindow } from '../../events/store'
import { readDataFile } from '../../lib/dataFiles'
import { getSourceConfig, setSourceConfig } from '../../lib/sourceConfig'
import { defineJob } from '../../jobs/runner'
import { getSetting, setSetting } from '../../settings/store'
import { type ExerciseCatalogue, weighInsToEvents, workoutsToEvents } from './map'
import { OPENGYM_DIR, listStateFiles, readState } from './read'

const ALL_TIME = { from: new Date('1970-01-01Z'), to: new Date('2100-01-01Z') }

let catalogueCache: ExerciseCatalogue | null = null
function loadCatalogue(): ExerciseCatalogue {
  catalogueCache ??= JSON.parse(readDataFile('opengym-exercises.json') ?? '{}') as ExerciseCatalogue
  return catalogueCache
}

/**
 * Mirror openGym's state file into events. openGym bumps `_rev` on every save, so an unchanged
 * file is skipped; a changed one replaces all workouts and weigh-ins, so deletions carry over.
 */
export function makeOpengymSync(opts: { dir?: string; catalogue?: ExerciseCatalogue } = {}) {
  return defineJob({
    name: 'opengym-sync',
    cron: '*/10 * * * *',
    runOnBoot: true,
    async run({ db }) {
      const dir = opts.dir ?? OPENGYM_DIR()
      const files = await listStateFiles(dir)
      if (!files.length) return { skipped: 'no-opengym-data' }
      const cfg = await getSourceConfig<{ file?: string; disabled?: boolean }>(db, 'opengym')
      if (cfg?.disabled) return { skipped: 'disconnected' }
      // Never guess between profiles: a wrong guess would replace the user's workouts with someone else's.
      let file = cfg?.file
      if (file && !files.includes(file)) return { skipped: 'profile-missing' }
      if (!file) {
        if (files.length > 1) return { skipped: 'choose-profile' }
        file = files[0]
        await setSourceConfig(db, 'opengym', { file })
      }
      const state = await readState(dir, file)
      const rev = `${file}:${state._rev ?? 0}`
      if ((await getSetting<string>(db, 'opengym.rev')) === rev) return { skipped: 'unchanged' }

      const catalogue = opts.catalogue ?? loadCatalogue()
      const workouts = workoutsToEvents(state.workouts ?? [], state, catalogue)
      const weighIns = weighInsToEvents(state.bodyweight ?? [], state.unit ?? 'kg')
      const w = await replaceWindow(db, 'opengym', ['workout'], ALL_TIME.from, ALL_TIME.to, workouts)
      const b = await replaceWindow(db, 'opengym', ['weigh-in'], ALL_TIME.from, ALL_TIME.to, weighIns)
      await setSetting(db, 'opengym.rev', rev)
      return { file, workouts: workouts.length, weighIns: weighIns.length, removed: w.removed + b.removed }
    },
  })
}

export const opengymSync = makeOpengymSync()
