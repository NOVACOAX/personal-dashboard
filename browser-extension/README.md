# Website time (browser extension)

Counts how long you spend on each website and sends it to the Personal Dashboard (`POST /api/ingest/web`).

- Counts only while a website is the **active tab**, the **browser window has focus**, and you're **not idle (60 s) or locked**.
- Sends the **site name only** (`youtube.com`), never full addresses. Private windows are ignored.
- Its state and finished visits are kept in the extension's storage (they survive a browser restart) and are sent every minute. Nothing is lost if the dashboard is unreachable; the queue keeps up to 10,000 visits.
- Long visits are sent in one-minute pieces, so a 2-hour YouTube session shows up as it happens.

## YouTube videos (1.1.0)

On `youtube.com` it also records each video you watch: its id, title, channel, and the **seconds the video actually played** (from the page's video element; seeking and pausing don't count, and under 5 s is not sent). They are sent with the website visits. Music videos and mixes go to the dashboard's Music page, the rest to Watching; a video also in your Google Takeout history is counted once.

**After updating:** open `chrome://extensions`, click the extension's reload button, and accept the new "Read your data on www.youtube.com" permission when Chrome asks (Chrome may turn the extension off until you do).

Works in Chrome and Chromium browsers (Brave, Edge, Arc). Phone browsers can't run extensions.

## Install (Developer mode)

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick this `browser-extension/` folder.
2. Click the extension's icon (pin it from the puzzle-piece menu) and fill in:
   - Dashboard address: `https://home-server.example.ts.net:10000` (the Tailscale HTTPS address: the token is encrypted in transit). Use the LAN address `http://192.168.1.10:8790` only on a computer without Tailscale.
   - Device token: create one in the dashboard (Settings → Device tokens), named after the browser, e.g. `chrome-mac`
3. Click **Save** (allow access to the dashboard's address when asked), then **Send now**.

## Develop

```sh
node --test      # tracker logic and the YouTube tracker (no dependencies)
```
