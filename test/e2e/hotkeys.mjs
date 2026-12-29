// Presses real keys, but only while Zen Strike's own window is in front.
import { spawnSync } from 'node:child_process'
import { check, launch, sandbox } from './harness.mjs'
const F = { ctrl: 0x11, alt: 0x12, shift: 0x10, F9: 0x78, F10: 0x79, U: 0x55 }
// Electron can report focus while Windows keeps another app in front, so the real front window is checked right before the keys.
const press = (pid, ...combos) => String(spawnSync('powershell', ['-NoProfile', '-Command', `Add-Type -Name K -Namespace Z -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte a, byte b, uint c, UIntPtr d); [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); public static uint Front() { uint p; GetWindowThreadProcessId(GetForegroundWindow(), out p); return p; }'; $f=[Z.K]::Front(); if ($f -ne ${pid}) { "other:$((Get-Process -Id $f).ProcessName)"; exit }; ${combos.map((c) => `${c.map((k) => `[Z.K]::keybd_event(${F[k]},0,0,[UIntPtr]::Zero)`).join(';')};Start-Sleep -m 40;${[...c].reverse().map((k) => `[Z.K]::keybd_event(${F[k]},0,2,[UIntPtr]::Zero)`).join(';')};Start-Sleep -m 150`).join(';')}; 'sent'`]).stdout).trim()
const { app, page, go } = await launch(sandbox(), { shortcuts: { open: '', format: 'Ctrl+Alt+Shift+F9', unescape: 'Ctrl+Alt+Shift+F10, U', todo: 'Ctrl+A', note: 'Ctrl+Alt+Shift+F10, F10' } })
await go('Settings')
check(await page.getByText('Ctrl+A is used by nearly every app').count() === 1, 'refuses Ctrl+A with a reason')
const doc = () => page.evaluate(() => document.querySelector('.cm').editorView.state.doc.toString())
const ready = async (text) => {
  await go('To-dos'); await page.getByLabel('New to-do').fill(text); await page.getByLabel('New to-do').selectText()
  return app.evaluate(({ BrowserWindow }) => { const w = BrowserWindow.getAllWindows().find((x) => x.isFocusable()); w.show(); w.focus(); return w.isFocused() })
}
await page.waitForTimeout(2500) // the copy helper compiles on first use
const yours = await app.evaluate(({ clipboard }) => clipboard.readText()).catch(() => '')
await app.evaluate(({ clipboard }) => clipboard.writeText('keep me')).catch(() => {})
await page.evaluate(() => { window.seen = []; for (const t of ['blur', 'focus', 'keydown', 'copy']) window.addEventListener(t, (e) => window.seen.push(`${Math.round(performance.now())} ${t} ${e.key ?? ''} ${document.activeElement?.tagName} ${String(getSelection()).slice(0, 12)}`), true) })
const pid = await app.evaluate(() => process.pid)
const run = async (text, want, name, ...keys) => {
  const flag = await ready(text), sent = press(pid, ...keys)
  if (sent !== 'sent') { console.log(`SKIP ${name}: Windows has ${sent} in front (Electron says focused: ${flag}), so no keys were sent`); process.exitCode ||= 2; return }
  await page.waitForTimeout(1500)
  check(await doc() === want, `${name} (${JSON.stringify(await doc())})`)
  check(await app.evaluate(({ clipboard }) => clipboard.readText()) === 'keep me', 'the clipboard is put back')
}
await run('{"a":1}', '{\n  "a": 1\n}', 'format shortcut picks up the selection', ['ctrl', 'alt', 'shift', 'F9'])
await run('{\\"b\\":2}', '{\n  "b": 2\n}', 'two-step shortcut unescapes', ['ctrl', 'alt', 'shift', 'F10'], ['U'])
// The same combination twice, without ever letting go of Ctrl: this used to do nothing.
await ready('x'); const twice = press(pid, ['ctrl', 'alt', 'shift', 'F10'], ['ctrl', 'alt', 'shift', 'F10'])
if (twice === 'sent') { await page.waitForTimeout(1200); check(app.windows().some((w) => w.url().includes('popup-note')), 'pressing the same keys twice works as the second step') } else { console.log(`SKIP the same keys twice: Windows has ${twice} in front`); process.exitCode ||= 2 }
if (process.exitCode === 1) console.log(await page.evaluate(() => window.seen))
if (yours) await app.evaluate(({ clipboard }, t) => clipboard.writeText(t), yours)
await app.close()
