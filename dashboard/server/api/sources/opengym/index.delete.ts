import { disconnectSource } from '../../../sources/disconnect'

// The `opengym/` folder hides `[provider].delete.ts` for this name, so Disconnect lives here too.
export default defineEventHandler(() => disconnectSource('opengym'))
