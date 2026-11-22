import { disconnectSource } from '../../sources/disconnect'

// `wakatime.put.ts` makes "wakatime" a static route, which hides `[provider].delete.ts`; Disconnect lives here.
export default defineEventHandler(() => disconnectSource('wakatime'))
