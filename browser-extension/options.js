const $ = id => document.getElementById(id)
const status = (text, cls = '') => { $('status').textContent = text; $('status').className = cls }

async function show() {
  const s = await chrome.storage.local.get(['dashboardUrl', 'token', 'browserName', 'queue', 'lastSentAt'])
  $('url').value = s.dashboardUrl ?? ''
  $('browser').value = s.browserName ?? ''
  if (s.token) $('token').placeholder = 'Saved (paste a new one to replace)'
  $('token').required = !s.token
  const queued = s.queue?.length ?? 0
  status(s.dashboardUrl && s.token
    ? `${s.lastSentAt ? `Last sent ${new Date(s.lastSentAt).toLocaleString()}.` : 'Nothing sent yet.'} ${queued} visit(s) waiting.`
    : 'Not set up yet.')
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault()
  let origin
  try {
    origin = new URL($('url').value).origin
  } catch {
    return status('That address doesn\'t look right.', 'bad')
  }
  // Save first, then ask for access to the dashboard's address only (the extension can't read any other site).
  const update = { dashboardUrl: origin, browserName: $('browser').value.trim() || 'Chrome' }
  if ($('token').value.trim()) update.token = $('token').value.trim()
  await chrome.storage.local.set(update)
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] })
  if (!granted) return status('Saved, but permission to reach the dashboard was refused. Click Save again to allow it.', 'bad')
  $('token').value = ''
  await show()
  status('Saved.', 'good')
})

$('send').addEventListener('click', async () => {
  status('Sending…')
  const r = await chrome.runtime.sendMessage({ type: 'send-now' })
  if (r?.ok) status(`Sent ${r.sent} visit(s). ${r.queued} waiting.`, 'good')
  else status(r?.error ?? 'Something went wrong.', 'bad')
})

show()
