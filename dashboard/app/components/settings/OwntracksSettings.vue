<template>
  <section>
    <h2>Location (OwnTracks)</h2>
    <p class="muted">Install OwnTracks on each phone (App Store / Play Store), then set it up like this:</p>
    <ol>
      <li>Above, create a device token named after the phone: <code>iphone</code> or <code>android</code>.</li>
      <li>In OwnTracks → Settings (iPhone: the ⓘ icon → Settings; Android: Preferences → Connection):
        <ul>
          <li>Mode: <strong>HTTP</strong></li>
          <li>URL: <code>https://home-server.example.ts.net:10000/api/ingest/owntracks</code> (works anywhere Tailscale is on; the iPhone requires https). Android can also use <code>http://100.64.0.10:8790/api/ingest/owntracks</code>.</li>
          <li>Authentication on; username <code>mine</code>; password: that phone's device token</li>
        </ul>
      </li>
      <li>Allow location access "Always". "Significant changes" mode is easiest on the battery; "Move" mode gives a detailed trail.</li>
    </ol>
    <p class="muted">Both phones' trails are merged into one. Places you stay 10+ minutes are named after the nearest town.
      Place names: <a href="https://www.geonames.org/" target="_blank" rel="noopener">GeoNames</a> (CC BY 4.0), looked up on this server; your locations never leave it.</p>
  </section>
</template>
