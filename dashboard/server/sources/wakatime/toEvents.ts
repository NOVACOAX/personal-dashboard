import type { NewEvent } from '../../events/store'
import type { Duration } from './client'

export function durationsToEvents(date: string, durations: Duration[]): NewEvent[] {
  return durations.map(({ project, time, duration, ...rest }) => ({
    source: 'wakatime',
    kind: 'coding',
    startAt: new Date(Math.round(time * 1000)),
    endAt: new Date(Math.round((time + duration) * 1000)),
    externalId: `${date}:${project}:${time}`,
    data: { project, duration, ...rest },
  }))
}
