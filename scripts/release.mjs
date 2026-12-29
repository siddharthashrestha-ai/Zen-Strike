// Builds the installer on this computer, into release/. Publishing to everyone happens on GitHub, see README.md.
//   npm run release
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { notesFor, writeFeed } from './feed.mjs'

const { version } = JSON.parse(readFileSync('package.json', 'utf8')), dir = resolve('release')
const run = (...a) => execFileSync(process.execPath, a, { stdio: 'inherit' })
notesFor(version)
run('node_modules/typescript/bin/tsc', '--noEmit')
run('node_modules/vitest/vitest.mjs', 'run')
run('node_modules/electron-vite/bin/electron-vite.js', 'build')
// Built apart from release/win-unpacked, because that copy may be running.
rmSync('release/.staging', { recursive: true, force: true })
run('node_modules/electron-builder/cli.js', '--win', '--publish', 'never', '-c.directories.output=release/.staging')
const exe = join(dir, `Zen-Strike-Setup-${version}.exe`)
copyFileSync('release/.staging/Zen-Strike-Setup.exe', exe)
writeFeed(exe, dir)
// Swapped as a whole folder: Windows refuses the first rename while that copy is running, so it is never half replaced.
try {
  if (existsSync('release/win-unpacked')) renameSync('release/win-unpacked', 'release/.old')
  renameSync('release/.staging/win-unpacked', 'release/win-unpacked')
  rmSync('release/.old', { recursive: true, force: true })
} catch { console.log('\nrelease/win-unpacked is in use, so it keeps the older version.') }
try { rmSync('release/.staging', { recursive: true, force: true }) } catch { /* removed by the next release */ }
console.log(`\nBuilt ${version} in ${dir}.`)
