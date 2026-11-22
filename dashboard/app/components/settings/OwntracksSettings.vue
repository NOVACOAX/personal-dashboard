<template>
  <div class="st-block">
    <SettingsMore label="Set up a phone">
      <ol class="st-steps">
        <li>In Account → Device tokens, create a token named after the phone: <code>iphone</code> or <code>android</code>.</li>
        <li>In OwnTracks → Settings (iPhone: the ⓘ icon → Settings; Android: Preferences → Connection):
          <ul class="st-bullets">
            <li>Mode: <strong>HTTP</strong></li>
            <li>URL: <code>https://home-server.example.ts.net:10000/api/ingest/owntracks</code> (works anywhere Tailscale is on; the iPhone requires https). Android can also use <code>http://100.64.0.10:8790/api/ingest/owntracks</code>.</li>
            <li>Authentication on; username <code>mine</code>; password: that phone's device token</li>
          </ul>
        </li>
        <li>Allow location access "Always". The recording mode is in Places below.</li>
      </ol>
    </SettingsMore>
    <p class="st-help">Both phones' trails are merged into one.</p>
  </div>
</template>
