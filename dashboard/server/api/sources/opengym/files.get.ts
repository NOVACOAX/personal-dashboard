import { listStateFiles } from '../../../sources/opengym/read'

/** openGym profiles found (one state file per user), so Settings can pick the user's when there are several. */
export default defineEventHandler(async () => ({ files: await listStateFiles() }))
