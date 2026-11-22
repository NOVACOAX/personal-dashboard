import { disconnectSource } from '../../../sources/disconnect'

// The `jellyfin/` folder hides `[provider].delete.ts` for this name, so Disconnect lives here too.
export default defineEventHandler(() => disconnectSource('jellyfin'))
