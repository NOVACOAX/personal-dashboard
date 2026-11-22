import { disconnectSource } from '../../sources/disconnect'

// `youtube.put.ts` makes "youtube" a static route, which hides `[provider].delete.ts`; Disconnect lives here.
export default defineEventHandler(() => disconnectSource('youtube'))
