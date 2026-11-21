import type { Ref } from 'vue'
import type { PickedRange, RangePage, SavedRanges } from '~/utils/range'
import { RANGE_PAGES } from '~~/shared/ranges'
import { initialRange, rangeDates, rangeKey, rangeLabel, rangePhrase, sameRange, withRange } from '~/utils/range'

/**
 * A data page's date range. The address wins (?range=7d or ?from&to), then the page's saved range, then its
 * default. Opening a link is not a choice: only `set` (the picker) saves. A saved range is written into the
 * address once, so a reload or a copied link keeps it. `allFrom` is the first day "All" covers (Places: the
 * trail's first day; Coding: the first saved WakaTime day).
 */
export function usePageRange(page: RangePage, opts: { allFrom?: Ref<string | null> } = {}) {
  const route = useRoute()
  const router = useRouter()
  const saved = useState<SavedRanges | null>('pageRanges', () => null)
  const today = computed(() => todayLocal())

  const initial = computed(() => initialRange(route.query, saved.value ?? {}, page, today.value))
  const range = computed(() => initial.value.range)
  const allFrom = computed(() => opts.allFrom?.value ?? null)
  const dates = computed(() => rangeDates(range.value, today.value, allFrom.value))
  const phrase = computed(() => rangePhrase(range.value, allFrom.value))
  const label = computed(() => rangeLabel(range.value))
  const key = computed(() => rangeKey(range.value, today.value))

  if (import.meta.client) {
    onMounted(() => {
      watch(initial, (i) => {
        if (i.from === 'saved' && !sameRange(i.range, { preset: RANGE_PAGES[page].default })) {
          void router.replace({ path: route.path, query: withRange(route.query, i.range, page), hash: route.hash })
        }
      }, { immediate: true })
    })
  }

  function set(r: PickedRange) {
    void router.push({ path: route.path, query: withRange(route.query, r, page) })
    saved.value = { ...(saved.value ?? {}), [page]: r }
    $fetch('/api/settings/page-ranges', { method: 'PUT', body: { page, range: r } })
      .catch(() => notify('error', 'Couldn\'t save this range for next time'))
  }

  return { range, dates, phrase, label, key, presets: RANGE_PAGES[page].presets, set }
}
