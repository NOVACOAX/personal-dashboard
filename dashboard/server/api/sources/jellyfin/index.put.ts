import { saveSourceConfig } from '../../../sources/saveSourceConfig'

// The `jellyfin/` folder hides `[provider].put.ts` for this name, so the save route lives here too.
export default defineEventHandler(event => saveSourceConfig(event, 'jellyfin'))
