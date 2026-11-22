// YouTube videos watched on youtube.com → Personal Dashboard (via background.js).
// A content script, so it can't be an ES module: the tracker is put on globalThis, where the tests find it too.
// It records the video id, title, channel and the seconds the video actually played (seeks and pauses don't count).
// Nothing but chrome.runtime.sendMessage is used.
(() => {
  const MIN_SEC = 5
  const MAX_STEP_SEC = 2

  /** One video at a time: `playedSec` grows by each timeupdate step of 0–2 s while playing. */
  function createVideoTracker() {
    let cur = null
    let lastTime = null
    const snapshot = (at) => (cur && cur.playedSec >= MIN_SEC ? { ...cur, end: Math.max(at, cur.start + 1), playedSec: Math.round(cur.playedSec) } : null)
    return {
      /** A (possibly) new video: returns the previous one, finished, when it played long enough. */
      onVideo(videoId, title, at) {
        if (cur?.videoId === videoId) {
          if (title) cur.title = title
          return null
        }
        const done = snapshot(at)
        cur = videoId ? { videoId, title: title || '', channel: null, start: at, playedSec: 0 } : null
        lastTime = null
        return done
      },
      onTime(currentTime, paused, _at) {
        if (!cur) return
        if (!paused && lastTime !== null) {
          const step = currentTime - lastTime
          if (step > 0 && step <= MAX_STEP_SEC) cur.playedSec += step
        }
        lastTime = currentTime
      },
      onChannel(name) { if (cur && name) cur.channel = name.trim().slice(0, 300) },
      /** The current video so far (it keeps counting); null under 5 s. */
      flush(at) { return snapshot(at) },
    }
  }

  function videoIdOf(href) {
    try {
      const u = new URL(href)
      const v = u.searchParams.get('v')
      if (u.pathname === '/watch' && v && /^[\w-]{11}$/.test(v)) return v
      const s = /^\/shorts\/([\w-]{11})/.exec(u.pathname)
      return s ? s[1] : null
    } catch { return null }
  }
  const titleOf = (t) => t.replace(/^\(\d+\)\s*/, '').replace(/\s*-\s*YouTube$/, '').trim().slice(0, 300)

  globalThis.createVideoTracker = createVideoTracker
  globalThis.youtubeTrackerParts = { videoIdOf, titleOf }

  // Only in the browser, on youtube.com.
  if (typeof document === 'undefined' || typeof chrome === 'undefined' || !chrome.runtime?.id) return
  const tracker = createVideoTracker()
  const send = (video) => { if (video) chrome.runtime.sendMessage({ type: 'yt', video }).catch(() => {}) }
  let el = null
  const onTime = () => tracker.onTime(el.currentTime, el.paused, Date.now())
  const onPlaying = () => tracker.onChannel(document.querySelector('#owner ytd-channel-name a')?.textContent ?? '')
  function check() {
    const id = videoIdOf(location.href)
    send(tracker.onVideo(id, titleOf(document.title), Date.now()))
    const v = document.querySelector('video.html5-main-video')
    if (v !== el) {
      el?.removeEventListener('timeupdate', onTime)
      el?.removeEventListener('playing', onPlaying)
      el = v
      el?.addEventListener('timeupdate', onTime)
      el?.addEventListener('playing', onPlaying)
    }
  }
  setInterval(check, 1000)
  setInterval(() => send(tracker.flush(Date.now())), 60_000)
  addEventListener('pagehide', () => send(tracker.flush(Date.now())))
  check()
})()
