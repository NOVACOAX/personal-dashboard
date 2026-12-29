import { sql } from 'drizzle-orm'
import {
  bigserial, boolean, date, doublePrecision, index, integer, jsonb, pgTable, primaryKey, real, serial, smallint, text, timestamp, uniqueIndex,
} from 'drizzle-orm/pg-core'

const tsz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' })

export const event = pgTable('event', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  source: text('source').notNull(),
  kind: text('kind').notNull(),
  startAt: tsz('start_at').notNull(),
  endAt: tsz('end_at'),
  utcOffsetMin: smallint('utc_offset_min'),
  device: text('device'),
  externalId: text('external_id').notNull(),
  provisional: boolean('provisional').notNull().default(false),
  data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: tsz('created_at').notNull().defaultNow(),
  updatedAt: tsz('updated_at').notNull().defaultNow(),
}, t => [
  uniqueIndex('event_source_external_id').on(t.source, t.externalId),
  index('event_start_at').on(t.startAt),
  index('event_source_start_at').on(t.source, t.startAt),
])

export const setting = pgTable('setting', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedAt: tsz('updated_at').notNull().defaultNow(),
})

export const snapshot = pgTable('snapshot', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  source: text('source').notNull(),
  kind: text('kind').notNull(),
  takenOn: date('taken_on', { mode: 'string' }).notNull(),
  data: jsonb('data').notNull(),
  fetchedAt: tsz('fetched_at').notNull().defaultNow(),
}, t => [uniqueIndex('snapshot_source_kind_taken_on').on(t.source, t.kind, t.takenOn)])

export const deviceToken = pgTable('device_token', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: tsz('created_at').notNull().defaultNow(),
  lastUsedAt: tsz('last_used_at'),
  revokedAt: tsz('revoked_at'),
})

export const jobRun = pgTable('job_run', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  job: text('job').notNull(),
  startedAt: tsz('started_at').notNull().defaultNow(),
  finishedAt: tsz('finished_at'),
  ok: boolean('ok'),
  error: text('error'),
  stats: jsonb('stats').$type<Record<string, unknown>>(),
}, t => [index('job_run_job_started_at').on(t.job, sql`${t.startedAt} desc`)])

export const importFile = pgTable('import_file', {
  id: serial('id').primaryKey(),
  source: text('source').notNull(),
  filename: text('filename').notNull(),
  sha256: text('sha256').notNull().unique(),
  sizeBytes: integer('size_bytes').notNull(),
  storedPath: text('stored_path').notNull(),
  receivedAt: tsz('received_at').notNull().defaultNow(),
  result: jsonb('result'),
})

export const place = pgTable('place', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  lat: doublePrecision('lat').notNull(),
  lon: doublePrecision('lon').notNull(),
  radiusM: integer('radius_m').notNull().default(150),
  category: text('category'),
  /** 'user' (made or claimed by the user), 'poi' (imported) or 'auto' (inferred home). */
  source: text('source').notNull(),
  isHome: boolean('is_home').notNull().default(false),
  /** True only when the user chose this home (Settings or POST); an inferred home leaves it false so inference can still move it. */
  homeManual: boolean('home_manual').notNull().default(false),
  createdAt: tsz('created_at').notNull().defaultNow(),
  updatedAt: tsz('updated_at').notNull().defaultNow(),
})

/** YouTube videos looked up for their length (YouTube Music plays). `missing`: deleted or private when last asked. */
export const youtubeVideo = pgTable('youtube_video', {
  id: text('id').primaryKey(),
  title: text('title'),
  channel: text('channel'),
  durationSec: integer('duration_sec'),
  /** YouTube's category ('10' is Music), from videos.list's snippet. */
  categoryId: text('category_id'),
  checkedAt: tsz('checked_at').notNull(),
  missing: boolean('missing').notNull().default(false),
})

/** Every entry of the user's Google Takeout YouTube history, kept whole; `youtube-derive` turns them into plays or watches. */
export const youtubeHistory = pgTable('youtube_history', {
  id: serial('id').primaryKey(),
  videoId: text('video_id').notNull(),
  at: tsz('at').notNull(),
  title: text('title'),
  channel: text('channel'),
  /** 'YouTube' | 'YouTube Music' */
  header: text('header'),
}, t => [uniqueIndex('youtube_history_video_at').on(t.videoId, t.at)])

/** Every book: the Kavita library (synced nightly) and physical books the user adds. `edited` names fields the user changed. */
/** A Kavita series that holds separate books (e.g. Goosebumps): each volume is its own `book`. */
export const bookSeries = pgTable('book_series', {
  id: serial('id').primaryKey(),
  kavitaSeriesId: integer('kavita_series_id').notNull().unique(),
  kavitaLibraryId: integer('kavita_library_id'),
  title: text('title').notNull(),
  authors: text('authors').array().notNull().default(sql`'{}'::text[]`),
  description: text('description'),
  coverRef: text('cover_ref'),
  createdAt: tsz('created_at').notNull().defaultNow(),
  updatedAt: tsz('updated_at').notNull().defaultNow(),
})

export const book = pgTable('book', {
  id: serial('id').primaryKey(),
  /** 'kavita' | 'physical' */
  source: text('source').notNull(),
  /** Not unique: every volume book of a split series carries its series id. */
  kavitaSeriesId: integer('kavita_series_id'),
  /** The Kavita volume this book is, for a split series; null for a whole series. */
  kavitaVolumeId: integer('kavita_volume_id').unique(),
  /** That volume's chapter ids: Kavita's reading history names chapters, not volumes. */
  kavitaChapterIds: integer('kavita_chapter_ids').array().notNull().default(sql`'{}'::int[]`),
  seriesId: integer('series_id').references(() => bookSeries.id, { onDelete: 'set null' }),
  seriesIndex: real('series_index'),
  kavitaLibraryId: integer('kavita_library_id'),
  openLibraryKey: text('open_library_key'),
  title: text('title').notNull(),
  authors: text('authors').array().notNull().default(sql`'{}'::text[]`),
  year: integer('year'),
  pages: integer('pages'),
  genres: text('genres').array().notNull().default(sql`'{}'::text[]`),
  description: text('description'),
  /** `kavita:<seriesId>` | `kavita-volume:<volumeId>` | `openlibrary:<cover id>` | null */
  coverRef: text('cover_ref'),
  /** 'not-started' | 'reading' | 'finished' | 'want' | 'stopped' */
  status: text('status').notNull().default('not-started'),
  rating: smallint('rating'),
  progressPage: integer('progress_page'),
  /** The Notion Book Tracker page this book came from, so a re-import finds it. */
  notionPageId: text('notion_page_id').unique(),
  startedOn: date('started_on', { mode: 'string' }),
  finishedOn: date('finished_on', { mode: 'string' }),
  edited: jsonb('edited').$type<Record<string, true>>().notNull().default({}),
  /** Send every note and highlight of this book to Chirp Journal (each can override it with its own `journal`). */
  journalAuto: boolean('journal_auto').notNull().default(false),
  createdAt: tsz('created_at').notNull().defaultNow(),
  updatedAt: tsz('updated_at').notNull().defaultNow(),
}, t => [index('book_kavita_series_id').on(t.kavitaSeriesId)])

export const bookNote = pgTable('book_note', {
  id: serial('id').primaryKey(),
  bookId: integer('book_id').notNull().references(() => book.id, { onDelete: 'cascade' }),
  text: text('text').notNull(),
  createdAt: tsz('created_at').notNull().defaultNow(),
  /** Soft delete, so Undo works and an importer never brings a deleted note back. */
  deletedAt: tsz('deleted_at'),
  /** Where an imported note came from (e.g. `notion:<block id>`), so a re-import skips it. */
  sourceId: text('source_id'),
  /** In Chirp Journal: true, false, or null to follow the book's `journalAuto`. */
  journal: boolean('journal'),
}, t => [
  index('book_note_book_id').on(t.bookId),
  uniqueIndex('book_note_book_source').on(t.bookId, t.sourceId).where(sql`source_id is not null`),
])

export const bookHighlight = pgTable('book_highlight', {
  id: serial('id').primaryKey(),
  bookId: integer('book_id').notNull().references(() => book.id, { onDelete: 'cascade' }),
  quote: text('quote').notNull(),
  page: integer('page'),
  chapter: text('chapter'),
  /** 'amber' | 'green' | 'pink' | 'blue' */
  color: text('color'),
  note: text('note'),
  createdAt: tsz('created_at').notNull().defaultNow(),
  deletedAt: tsz('deleted_at'),
  sourceId: text('source_id'),
  /** In Chirp Journal: true, false, or null to follow the book's `journalAuto`. */
  journal: boolean('journal'),
}, t => [
  index('book_highlight_book_id').on(t.bookId),
  uniqueIndex('book_highlight_book_source').on(t.bookId, t.sourceId).where(sql`source_id is not null`),
])

/**
 * A book note or highlight sent to Chirp Journal as an entry. The entry id (microseconds since the epoch, Chirp's
 * id format) is chosen once and never changes. `pushed_at` is the `updatedAt` sent with the last put, so a record
 * in Chirp with another `updatedAt` was changed there. `signature` covers what was sent, but not `updatedAt`.
 * `state`: 'pending' (to send, or failed: see `error`) | 'sent' | 'removed' (a tombstone was put) |
 * 'edited-in-chirp' (changed in Chirp: never written again).
 * No foreign key: the row outlives a deleted note, highlight or book until its tombstone is sent.
 */
export const journalLink = pgTable('journal_link', {
  id: serial('id').primaryKey(),
  /** 'note' | 'highlight' */
  itemKind: text('item_kind').notNull(),
  itemId: integer('item_id').notNull(),
  entryId: text('entry_id').notNull().unique(),
  coverHash: text('cover_hash'),
  signature: text('signature'),
  pushedAt: tsz('pushed_at'),
  /** The `updatedAt` of a put sent but not yet answered: if Chirp stored it, its listing shows this time, not an edit. */
  attemptAt: tsz('attempt_at'),
  state: text('state').notNull(),
  error: text('error'),
}, t => [uniqueIndex('journal_link_item').on(t.itemKind, t.itemId)])

/** Genres per artist from MusicBrainz (Spotify stopped sharing them). `key` is the lower-cased artist name. */
export const artistGenre = pgTable('artist_genre', {
  key: text('key').primaryKey(),
  name: text('name').notNull(),
  spotifyId: text('spotify_id'),
  mbid: text('mbid'),
  genres: text('genres').array().notNull().default(sql`'{}'::text[]`),
  checkedAt: tsz('checked_at').notNull(),
})

/**
 * A visit the user hid from the Places map, the list and the totals. Stays are recomputed from the trail, so the hide is
 * kept apart and matched by time and place (`server/places/hidden.ts`); the trail itself is untouched.
 */
export const hiddenStay = pgTable('hidden_stay', {
  id: serial('id').primaryKey(),
  startAt: tsz('start_at').notNull(),
  endAt: tsz('end_at').notNull(),
  lat: doublePrecision('lat').notNull(),
  lon: doublePrecision('lon').notNull(),
  createdAt: tsz('created_at').notNull().defaultNow(),
})

/**
 * Health totals per time bucket, per device, as the phone's health store already combined them across its own
 * sources (watch + phone): steps and heart rate per minute, distance and active energy per hour (stage 2 spec §7.3,
 * §7.6). A re-sent bucket overwrites. Steps across phones are combined by taking the higher per minute
 * (`server/health/steps.ts`), never by adding.
 */
export const healthBucket = pgTable('health_bucket', {
  deviceId: text('device_id').notNull(),
  /** 'steps' | 'heart_rate' | 'distance_m' | 'active_kcal' */
  metric: text('metric').notNull(),
  startAt: tsz('start_at').notNull(),
  bucketSec: integer('bucket_sec').notNull(),
  value: real('value').notNull(),
  min: real('min'),
  max: real('max'),
  updatedAt: tsz('updated_at').notNull().defaultNow(),
}, t => [primaryKey({ columns: [t.deviceId, t.metric, t.startAt] }), index('health_bucket_metric_start').on(t.metric, t.startAt)])

/**
 * Habits (stage 2 build 2). Built-ins carry a `key` ('water' | 'plants' | 'steps' | 'reading' | 'doom' | 'workouts' | 'journal');
 * The user's own habits have none. The dashboard keeps the score: values, statuses and streaks are worked out on the
 * server (`server/habits/`), the phone only shows them.
 */
export const habit = pgTable('habit', {
  id: serial('id').primaryKey(),
  key: text('key').unique(),
  /** The built-in key, or 'custom'. */
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  /** A Material Symbols name. */
  icon: text('icon').notNull(),
  schedule: jsonb('schedule').$type<import('../../shared/types/habits').HabitSchedule>().notNull(),
  position: integer('position').notNull().default(0),
  /** The phone's id for the "new habit" tap, so a replayed create finds this row. */
  clientId: text('client_id').unique(),
  createdAt: tsz('created_at').notNull().defaultNow(),
  archivedAt: tsz('archived_at'),
})

/** Goal history: a day uses the row with the latest `from_date` on or before it, so past days keep their goal. */
export const habitGoal = pgTable('habit_goal', {
  habitId: integer('habit_id').notNull().references(() => habit.id, { onDelete: 'cascade' }),
  fromDate: date('from_date', { mode: 'string' }).notNull(),
  /** water ml, steps count, reading min, doom min, custom times (per day, or per week for N-a-week) */
  target: real('target').notNull(),
}, t => [primaryKey({ columns: [t.habitId, t.fromDate] })])

export const plant = pgTable('plant', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  everyDays: integer('every_days').notNull(),
  clientId: text('client_id').unique(),
  createdAt: tsz('created_at').notNull().defaultNow(),
  archivedAt: tsz('archived_at'),
})

/**
 * One tap: a glass, a plant watered, an own habit ticked. `client_id` is made on the phone when tapped, so a replay
 * inserts nothing; one "Water all" tap makes one row per plant with the same `client_id`. The day is the local day
 * of `at` (the client's time), never of when it reached the server.
 */
export const habitLog = pgTable('habit_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  clientId: text('client_id').notNull(),
  habitId: integer('habit_id').notNull().references(() => habit.id, { onDelete: 'cascade' }),
  plantId: integer('plant_id').references(() => plant.id, { onDelete: 'cascade' }),
  at: tsz('at').notNull(),
  utcOffsetMin: smallint('utc_offset_min'),
  amount: real('amount').notNull().default(1),
  undoneAt: tsz('undone_at'),
  createdAt: tsz('created_at').notNull().defaultNow(),
}, t => [
  uniqueIndex('habit_log_client_plant').on(t.clientId, sql`coalesce(${t.plantId}, 0)`),
  index('habit_log_habit_at').on(t.habitId, t.at),
])

/** Replay guard for phone actions that aren't logs (timer, goals, edits): the first answer is stored and repeated. */
export const clientAction = pgTable('client_action', {
  clientId: text('client_id').primaryKey(),
  kind: text('kind').notNull(),
  result: jsonb('result'),
  at: tsz('at').notNull().defaultNow(),
})

/**
 * One reminder sent through ntfy (stage 3). `outcome` stays null until a button is tapped (or build 2 decides it
 * was ignored or cleared); `failed` when ntfy refused it. Buttons carry a signed, one-time reminder id.
 */
export const reminder = pgTable('reminder', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  kind: text('kind').notNull(),
  deviceTokenId: integer('device_token_id').references(() => deviceToken.id),
  topic: text('topic').notNull(),
  title: text('title').notNull(),
  message: text('message').notNull(),
  data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
  sentAt: tsz('sent_at').notNull().defaultNow(),
  ntfyId: text('ntfy_id'),
  outcome: text('outcome').$type<'acted' | 'snoozed' | 'ignored' | 'cleared' | 'failed'>(),
  outcomeAt: tsz('outcome_at'),
}, t => [index('reminder_sent_at').on(t.sentAt)])

/** A device that gets reminders: its ntfy topic, what it is (routing needs the kind), and its own ntfy login. */
export const reminderDevice = pgTable('reminder_device', {
  deviceTokenId: integer('device_token_id').primaryKey().references(() => deviceToken.id),
  topic: text('topic').notNull().unique(),
  kind: text('kind').$type<'mac' | 'iphone' | 'android'>(),
  ntfyUser: text('ntfy_user'),
  ntfyToken: text('ntfy_token'),
  createdAt: tsz('created_at').notNull().defaultNow(),
})

/** Calendar events marked "Quiet during this": `event:<externalId>` or `series:<calendarId>:<seriesId>`. */
export const calendarQuiet = pgTable('calendar_quiet', {
  key: text('key').primaryKey(),
  createdAt: tsz('created_at').notNull().defaultNow(),
})

/**
 * "In use" pings from Hearth (stage 3 reminders): Mac Hearth about once a minute while awake, phone Hearth when it
 * runs. The device's kind comes from `reminder_device`. Kept two days.
 */
export const presence = pgTable('presence', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  deviceTokenId: integer('device_token_id').notNull().references(() => deviceToken.id),
  at: tsz('at').notNull(),
  idleSec: integer('idle_sec').notNull(),
  video: boolean('video').notNull(),
  /** Mac Hearth: its ntfy stream is open. Null when the client left it out (phones, older Hearth). */
  listening: boolean('listening'),
  receivedAt: tsz('received_at').notNull().defaultNow(),
}, t => [index('presence_device_at').on(t.deviceTokenId, sql`${t.at} desc`)])

/**
 * The dashboard's copy of Google Contacts (stage 3 people, spec §6.1), kept in step with the People API's sync tokens.
 * `data` is the contact as Google sent it (only the fields asked for); a contact deleted in Google keeps its row with
 * `deleted_at` set, so a profile can say so.
 */
export const contact = pgTable('contact', {
  resourceName: text('resource_name').primaryKey(),
  etag: text('etag').notNull(),
  displayName: text('display_name').notNull(),
  data: jsonb('data').$type<Record<string, unknown>>().notNull(),
  deletedAt: tsz('deleted_at'),
  updatedAt: tsz('updated_at').notNull().defaultNow(),
})

/**
 * A person on the People page (spec §5): at most one contact and one Immich person. `name` follows the contact (or
 * Immich) until edited here (`name_edited`). `local` holds field overrides (see server/people/fields.ts). `hidden_at`:
 * removed from People, remembered so a named Immich person doesn't come back.
 */
export const person = pgTable('person', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  nameEdited: boolean('name_edited').notNull().default(false),
  contactResource: text('contact_resource').unique(),
  immichPersonId: text('immich_person_id').unique(),
  relationToMe: text('relation_to_me'),
  photo: jsonb('photo').$type<{ kind: 'immich-person' | 'immich-asset' | 'google-contact'; id: string; crop?: { x: number; y: number; w: number } } | null>(),
  ageTyped: integer('age_typed'),
  ageTypedAt: tsz('age_typed_at'),
  local: jsonb('local').$type<Record<string, unknown>>().notNull().default({}),
  /** Contacts unlinked from this profile by hand: never linked again by itself, nor suggested. */
  notContacts: text('not_contacts').array().notNull().default(sql`'{}'::text[]`),
  hiddenAt: tsz('hidden_at'),
  createdAt: tsz('created_at').notNull().defaultNow(),
})

/** A relation between two people: `a_word` is what A is to B ("mother"), `b_word` what B is to A ("daughter"). */
export const personRelation = pgTable('person_relation', {
  id: serial('id').primaryKey(),
  aId: integer('a_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  bId: integer('b_id').notNull().references(() => person.id, { onDelete: 'cascade' }),
  aWord: text('a_word').notNull(),
  bWord: text('b_word').notNull(),
}, t => [uniqueIndex('person_relation_pair').on(t.aId, t.bId)])
