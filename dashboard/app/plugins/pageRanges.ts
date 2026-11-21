import type { SavedRanges } from '~/utils/range'
import { loadSavedRanges } from '~/utils/range'

// Each data page's last range (setting ui.pageRanges), loaded once before the first page renders. On a full load
// that happens while the server renders the page (the session cookie is passed along), so the page comes out on
// its saved range and the browser hydrates the same thing: no flash of the default, no second call. When the user
// signs in on /login (nothing loaded: the call would be refused), it loads before the first page after.
// A slow or failing call gives up after 2 s and pages open on their defaults.
export default defineNuxtPlugin(async () => {
  const saved = useState<SavedRanges | null>('pageRanges', () => null)
  const { loggedIn } = useUserSession()
  const fetcher = useRequestFetch()
  const load = async () => {
    if (saved.value !== null || !loggedIn.value) return
    saved.value = await loadSavedRanges(() => fetcher('/api/settings/page-ranges'))
  }
  await load()
  addRouteMiddleware('page-ranges', async (to) => {
    if (to.path !== '/login') await load()
  }, { global: true })
})
