/** One calendar event on a day ahead. `end` is null for all-day events and events with no end. */
export interface UpcomingEvent { start: string; end: string | null; allDay: boolean; title: string; location: string | null }
/** A day ahead: its calendar events (all-day first, then by start) and the workout the openGym weekday plan puts on it. */
export interface UpcomingDay { date: string; events: UpcomingEvent[]; workout: { names: string[] } | null }
/** Coming up: the seven days after a date. `perWeek` is set when the openGym plan is N a week rather than by weekday. */
export interface UpcomingView { from: string; to: string; days: UpcomingDay[]; perWeek: number | null }
