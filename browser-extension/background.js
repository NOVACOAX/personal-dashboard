// Website time → Personal Dashboard. Chrome may stop this worker after ~30 s of quiet, so the
// tracker is saved to chrome.storage.local after every change (it survives browser restarts too),
// and finished visits wait in a chrome.storage.local queue until the dashboard has accepted them.
import { createTracker, domainOf } from './tracker.js'

const QUEUE_MAX = 10_000
const BATCH = 2_000
const VIDEO_QUEUE_MAX = 2_000
const VIDEO_BATCH = 500

// One change at a time: events can arrive while an earlier one is still being saved.
let chain = Promise.resolve()
function serial(fn) {
  const run = chain.then(fn)
  chain = run.catch(err => console.error('[website-time]', err))
  return run
}

async function withTracker(fn) {
  const { tracker } = await chrome.storage.local.get('tracker')
  const t = createTracker({ state: tracker })
  const result = await fn(t)
  await chrome.storage.local.set({ tracker: t.snapshot() })
  return result
}

async function activeDomain() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  if (!tab || tab.incognito) return null
  return domainOf(tab.url)
}

// Capture the time when the event happens, not when its turn in the queue comes.
function onActivity() {
  const at = Date.now()
  serial(async () => {
    const domain = await activeDomain()
    await withTracker(t => t.onActive(domain, at))
  })
}

chrome.tabs.onActivated.addListener(onActivity)
chrome.tabs.onUpdated.addListener((_id, change, tab) => { if (change.url && tab.active) onActivity() })
chrome.windows.onFocusChanged.addListener((windowId) => {
  const at = Date.now()
  serial(async () => {
    const focused = windowId !== chrome.windows.WINDOW_ID_NONE
    const domain = focused ? await activeDomain() : null
    await withTracker((t) => {
      t.onFocus(focused, at)
      if (focused) t.onActive(domain, at)
    })
  })
})

chrome.idle.setDetectionInterval(60)
chrome.idle.onStateChanged.addListener((state) => {
  const at = Date.now()
  serial(() => withTracker(t => t.onIdle(state, at)))
})

// The 1-minute alarm sends visits and lets the tracker notice sleep. Alarms can be cleared when the
// browser restarts, so make sure it exists every time this worker wakes.
chrome.alarms.get('flush').then((a) => { if (!a) chrome.alarms.create('flush', { periodInMinutes: 1 }) })
chrome.runtime.onStartup.addListener(onActivity)
chrome.runtime.onInstalled.addListener(onActivity)
// The toolbar icon opens settings in a full tab: Chrome's permission prompt would close a popup mid-save.
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage())
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'flush') flush() })
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === 'yt' && msg.video) {
    // A YouTube video from youtube.js: the same video and start is one entry, its latest seconds win.
    serial(async () => {
      const { ytQueue = [] } = await chrome.storage.local.get('ytQueue')
      const key = v => `${v.videoId}:${v.start}`
      const rest = ytQueue.filter(v => key(v) !== key(msg.video))
      await chrome.storage.local.set({ ytQueue: [...rest, msg.video].slice(-VIDEO_QUEUE_MAX) })
    })
    return false
  }
  if (msg?.type === 'send-now') {
    flush().then(reply)
    return true
  }
  return false
})

/** Move finished visits to the queue, then send the queue. Visits leave the queue only once accepted. */
function flush() {
  const at = Date.now()
  return serial(async () => {
    const visits = await withTracker(t => t.drain(at))
    let { queue = [] } = await chrome.storage.local.get('queue')
    if (visits.length) {
      queue = queue.concat(visits).slice(-QUEUE_MAX)
      await chrome.storage.local.set({ queue })
    }
    const { dashboardUrl, token, browserName, ytQueue = [] } = await chrome.storage.local.get(['dashboardUrl', 'token', 'browserName', 'ytQueue'])
    if (!dashboardUrl || !token) return { ok: false, queued: queue.length, error: 'Not set up yet: add the dashboard address and a device token.' }
    if (!queue.length && !ytQueue.length) return { ok: true, sent: 0, queued: 0 }

    const batch = queue.slice(0, BATCH)
    const videos = ytQueue.slice(0, VIDEO_BATCH)
    // Sent videos leave the queue unless a newer count for the same one arrived meanwhile.
    const dropSentVideos = async () => {
      const now = (await chrome.storage.local.get('ytQueue')).ytQueue ?? []
      const sent = new Set(videos.map(v => `${v.videoId}:${v.start}:${v.playedSec}`))
      await chrome.storage.local.set({ ytQueue: now.filter(v => !sent.has(`${v.videoId}:${v.start}:${v.playedSec}`)) })
    }
    let res
    try {
      res = await fetch(`${dashboardUrl.replace(/\/$/, '')}/api/ingest/web`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ browser: browserName || 'Chrome', visits: batch, videos }),
        signal: AbortSignal.timeout(20_000), // a hung upload must not hold up recording
      })
    } catch (err) {
      return { ok: false, queued: queue.length, error: `Dashboard unreachable (${err.message}); will retry.` }
    }
    if (res.status === 400) {
      // The dashboard refused this batch's contents; retrying the same batch would block the queue forever.
      const rest = (await chrome.storage.local.get('queue')).queue?.slice(batch.length) ?? []
      await chrome.storage.local.set({ queue: rest })
      await dropSentVideos()
      return { ok: false, queued: rest.length, error: `Dashboard rejected ${batch.length} visit(s) (HTTP 400); they were dropped.` }
    }
    if (!res.ok) return { ok: false, queued: queue.length, error: `Dashboard answered HTTP ${res.status}` }
    const remaining = (await chrome.storage.local.get('queue')).queue?.slice(batch.length) ?? []
    await chrome.storage.local.set({ queue: remaining, lastSentAt: Date.now() })
    await dropSentVideos()
    return { ok: true, sent: batch.length, queued: remaining.length }
  })
}
