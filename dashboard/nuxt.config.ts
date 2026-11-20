import tailwindcss from '@tailwindcss/vite'

export default defineNuxtConfig({
  compatibilityDate: '2026-11-01',
  modules: ['nuxt-auth-utils', 'shadcn-nuxt'],
  // shadcn-vue parts live in components/shadcn and are used as <UiButton>, <UiDialog>, … so they never collide
  // with the dashboard's own <Card>, <StatTile>, …
  shadcn: { prefix: 'Ui', componentDir: './app/components/shadcn' },
  vite: { plugins: [tailwindcss()] },
  devtools: { enabled: false },
  // Chart and ui components are used unprefixed (<Echart>, <StatTile>, ...); shell/ and settings/ keep their folder prefix.
  components: [
    { path: '~/components/charts', pathPrefix: false },
    { path: '~/components/ui', pathPrefix: false },
    '~/components',
  ],
  css: ['~/assets/css/tailwind.css', '~/assets/css/fonts.css', '~/assets/css/tokens.css', '~/assets/css/base.css'],
  // Served over plain http on the LAN/Tailscale; a Secure cookie would be dropped by browsers.
  runtimeConfig: { session: { cookie: { secure: false } } },
  app: {
    head: {
      title: 'Personal Dashboard',
      meta: [
        { name: 'color-scheme', content: 'light dark' },
        { name: 'theme-color', content: '#f6f7fb', media: '(prefers-color-scheme: light)' },
        { name: 'theme-color', content: '#0f1117', media: '(prefers-color-scheme: dark)' },
      ],
      link: [
        { rel: 'icon', type: 'image/svg+xml', href: '/icon.svg' },
        { rel: 'icon', type: 'image/png', href: '/icon.png' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
      // Apply the saved theme before first paint, so there's no flash of the wrong theme.
      script: [{
        tagPosition: 'head',
        innerHTML: `try{var t=localStorage.getItem('pd-theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t;if(localStorage.getItem('pd-sidebar')==='1')document.documentElement.dataset.sidebar='mini'}catch(e){}`,
      }],
    },
  },
})
