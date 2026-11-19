export type Named = { name: string; seconds: number }

export type AiModel = { name: string; lines: number; inTokens: number; outTokens: number; cost: number }

export type AiTotals = {
  aiAdd: number; aiDel: number; humanAdd: number; humanDel: number
  inTokens: number; outTokens: number; cachedTokens: number; cost: number
  sessions: number; prompts: number
  models: AiModel[]
}

export type DaySummary = {
  date: string; seconds: number
  languages: Named[]; editors: Named[]; os: Named[]; machines: Named[]; categories: Named[]; projects: Named[]
  ai: AiTotals
}

export type CodingRangeKey = 'today' | '7d' | '30d' | 'year' | 'all'

export type CodingAi = {
  drivenPct: number; aiLines: number; humanLines: number
  inTokens: number; outTokens: number; cachedTokens: number; cost: number
  review: { pct: number; sessions: number } | null
  followUp: { pct: number; edits: number } | null
}

export type CodingProjectCard = {
  name: string; seconds: number; aiPct: number; aiChanges: number; humanChanges: number
  prompts: number; sessions: number; tokens: number; cost: number
}

export type CodingOverview = {
  totalSec: number; prevTotalSec: number; todaySec: number; dailyAvgSec: number
  mostActive: { date: string; seconds: number } | null
  ai: CodingAi
  projectsByDay: { date: string; seconds: Record<string, number> }[]
  categories: Named[]; editors: Named[]; languages: Named[]; os: Named[]; machines: Named[]; models: AiModel[]
  aiByDay: { date: string; aiAdd: number; aiDel: number; humanAdd: number; humanDel: number }[]
  /** Mon..Sun, average seconds. */
  weekdays: number[]
  projects: CodingProjectCard[]
  colors: { projects: Record<string, number | null>; languages: Record<string, number | null> }
}

export type CodingRow = { name: string; seconds: number; spans: [number, number][]; slot: number | null }

export type CodingDay = { totalSec: number; avg7Sec: number; projects: CodingRow[]; languages: CodingRow[] | null }

export type CodingProject = {
  name: string; totalSec: number; ai: CodingAi
  perDay: { date: string; seconds: number }[]
  categories: Named[]; languages: Named[]; editors: Named[]
  files: { path: string; seconds: number }[]
  branches: { name: string; seconds: number }[]
  filesSaved: boolean
  slot: number | null
}

export type CodingInsightsDay = {
  date: string; saved: boolean; seconds: number; aiShare: number | null
  handSec: number; handLines: number; aiSec: number; aiLines: number; aiCost: number
}

export type CodingInsights = {
  days: CodingInsightsDay[]
  /** Mon..Sun average seconds. */
  weekdays: { ai: number; other: number; hand: number }[]
  aiVsYou: { time: { ai: number; hand: number }; lines: { aiAdd: number; aiDel: number; humanAdd: number; humanDel: number } }
  models: AiModel[]
  facts: {
    totalSec: number; dailyAvgSec: number; mostActive: { date: string; seconds: number } | null
    topLanguages: string[]; topProjects: string[]; topOs: string | null
    longestStreak: { days: number; from: string; to: string } | null
  }
}
