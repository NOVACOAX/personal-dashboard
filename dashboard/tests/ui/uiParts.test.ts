import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

// shadcn-nuxt registers each capitalised export of components/shadcn/<part>/index.ts as Ui<Export>. A tag that
// matches none renders as an unknown element with no error, so check every <Ui…> used in the app exists.
const app = resolve(__dirname, '../../app')
const shadcn = join(app, 'components/shadcn')

const registered = new Set(readdirSync(shadcn).flatMap((dir) => {
  const index = readFileSync(join(shadcn, dir, 'index.ts'), 'utf8')
  return [...index.matchAll(/export\s*\{([^}]*)\}/g)].flatMap(m => m[1]!.split(',').map(s => s.trim().split(/\s+as\s+/).pop()!.trim()))
    .filter(n => /^[A-Z]/.test(n)).map(n => `Ui${n}`)
}))

function vueFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory()
    ? (e.name === 'shadcn' ? [] : vueFiles(join(dir, e.name)))
    : e.name.endsWith('.vue') ? [join(dir, e.name)] : [])
}

test('the shadcn parts are registered (sanity)', () => {
  expect(registered.has('UiButton')).toBe(true)
  expect(registered.has('UiToaster')).toBe(true)
})

test('every <Ui…> tag in the app is a registered shadcn part', () => {
  const unknown = vueFiles(app).flatMap(f => [...readFileSync(f, 'utf8').matchAll(/<(Ui[A-Z]\w*)/g)]
    .map(m => m[1]!).filter(t => !registered.has(t)).map(t => `${f.slice(app.length + 1)}: ${t}`))
  expect(unknown).toEqual([])
})

// shadcn parts type their props with types imported from reka-ui / vue-sonner (`defineProps<DialogContentProps>()`).
// Vue's compiler resolves those through TypeScript's JS API; TypeScript 7 (the native port) has none, and then
// every part fails to compile in `nuxt dev` with "No fs option provided to compileScript".
test('every shadcn part compiles, resolving its imported prop types', async () => {
  const { parse, compileScript, registerTS } = await import('vue/compiler-sfc')
  const ts = await import('typescript')
  registerTS(() => (ts as { default?: unknown }).default as never ?? ts as never)
  const shadcn = resolve(__dirname, '../../app/components/shadcn')
  const failed: string[] = []
  for (const dir of readdirSync(shadcn)) {
    for (const f of readdirSync(join(shadcn, dir)).filter(n => n.endsWith('.vue'))) {
      const filename = join(shadcn, dir, f)
      const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename })
      try { compileScript(descriptor, { id: f }) } catch (e) { failed.push(`${dir}/${f}: ${String(e).split('\n')[0]}`) }
    }
  }
  expect(failed).toEqual([])
}, 60_000)
