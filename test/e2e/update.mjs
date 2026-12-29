// Installs a throwaway app with its own name, id and folder, then updates it with the real button.
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { createReadStream, cpSync, mkdirSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { check, launch, sandbox } from './harness.mjs'
const NAME = 'Zen Strike Update Test', ID = 'com.zenstrike.updatetest', box = sandbox(), feed = join(box.dir, 'feed'), app = join(box.dir, 'My Apps', NAME), exe = join(app, `${NAME}.exe`)
const ps = (c) => String(execFileSync('powershell', ['-NoProfile', '-Command', c])).trim()
const until = async (f, ms) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 500))) { try { if (await f()) return true } catch { /* not yet */ } } return false }
const version = () => ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`)
// Laid out like GitHub releases, with the same redirect to another address.
const hits = [], srv = createServer((q, r) => {
  const u = decodeURIComponent(q.url); hits.push(u)
  if (u.startsWith('/releases/')) { r.writeHead(302, { location: `/files/${u.split('/').pop()}` }); return r.end() }
  const f = join(feed, u.split('/').pop()); if (!existsSync(f)) { r.writeHead(404); return r.end() }
  r.writeHead(200, { 'content-length': statSync(f).size }); createReadStream(f).pipe(r)
})
await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); mkdirSync(feed)
const build = (v) => promisify(execFile)(process.execPath, ['node_modules/electron-builder/cli.js', '--win', `-c.appId=${ID}`, `-c.productName=${NAME}`, `-c.extraMetadata.name=zen-strike-update-test`, `-c.extraMetadata.productName=${NAME}`, `-c.extraMetadata.version=${v}`, `-c.extraMetadata.appUserModelId=${ID}`, `-c.extraMetadata.updateUrl=http://127.0.0.1:${srv.address().port}/releases`, `-c.directories.output=${join(box.dir, v)}`, '-c.compression=store', '-c.nsis.artifactName=${productName}-Setup-${version}.${ext}', '-c.nsis.createDesktopShortcut=false', '-c.nsis.createStartMenuShortcut=false', `-c.nsis.shortcutName=${NAME}`], { maxBuffer: 1e8 })
const running = () => ps(`(Get-CimInstance Win32_Process -Filter "Name='${NAME}.exe'" | Where-Object { $_.CommandLine -notmatch '--type=' }).ProcessId`)
try {
  await Promise.all([build('9.0.1'), build('9.0.2')])
  const file = `${NAME}-Setup-9.0.2.exe`
  execFileSync(join(box.dir, '9.0.1', `${NAME}-Setup-9.0.1.exe`), ['/S', `/D=${app}`], { windowsVerbatimArguments: true })
  check(await until(() => existsSync(join(app, `Uninstall ${NAME}.exe`)) && version().startsWith('9.0.1'), 30000), 'the old version is installed')
  process.env.ZEN_EXE = exe
  const a = await launch(box, {}), button = a.page.getByRole('button', { name: /^Update/ })
  check(await button.count() === 0, 'no button while there is nothing new')
  cpSync(join(box.dir, '9.0.2', file), join(feed, file))
  const offer = (sha512) => writeFileSync(join(feed, 'latest.json'), JSON.stringify({ version: '9.0.2', file, sha512, notes: 'Test notes' }))
  offer('0'.repeat(128))
  await a.go('Settings'); await a.page.getByRole('button', { name: 'Check now' }).click(); await button.waitFor()
  const [u, s] = [await button.boundingBox(), await a.page.getByRole('navigation').getByRole('button', { name: 'Settings' }).boundingBox()]
  check(u.y + u.height <= s.y && s.y - u.y < 90, 'the button sits right above Settings'); await a.shot('update')
  await button.click(); await a.page.getByText('incomplete or was changed').waitFor({ timeout: 20000 })
  check(version().startsWith('9.0.1') && await button.isEnabled(), 'a changed installer is refused')
  offer(createHash('sha512').update(readFileSync(join(feed, file))).digest('hex'))
  const closed = new Promise((r) => a.app.on('close', r)), started = Date.now()
  await button.click(); await closed
  check(hits.includes(`/releases/download/v9.0.2/${file}`), 'it came from the release of that version')
  check(await until(() => version().startsWith('9.0.2') && running(), 60000), `one click updated and reopened it (${Math.round((Date.now() - started) / 1000)} s)`)
  check(existsSync(join(box.data, 'settings.json')), 'settings are kept')
  check(a.errors.length === 0, `no page errors ${a.errors.join(' | ')}`)
} finally {
  srv.close()
  // Only processes started from this test's own folder.
  try { ps(`Get-CimInstance Win32_Process -Filter "Name='${NAME}.exe'" | Where-Object { $_.ExecutablePath -eq '${exe}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`) } catch { /* none left */ }
  const un = join(app, `Uninstall ${NAME}.exe`)
  if (existsSync(un)) { execFileSync(un, ['/S']); check(await until(() => !existsSync(exe), 30000), 'the test app is uninstalled') }
  for (const d of [join(process.env.APPDATA, NAME), join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs', `${NAME}.lnk`), join(process.env.LOCALAPPDATA, 'zen-strike-update-test-updater'), box.dir]) try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }) } catch (e) { console.log('left behind:', d, e.code) }
}
