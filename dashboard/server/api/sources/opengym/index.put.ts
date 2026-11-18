import { saveSourceConfig } from '../../../sources/saveSourceConfig'

// The `opengym/` folder hides `[provider].put.ts` for this name, so the save route lives here too.
export default defineEventHandler(event => saveSourceConfig(event, 'opengym'))
