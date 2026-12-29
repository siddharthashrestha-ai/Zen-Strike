// Describes an installer in latest.json, which is what installed apps read to find a new version.
//   node scripts/feed.mjs <installer> <folder for latest.json>
import { createHash } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { pathToFileURL } from 'node:url'

/** The newest section of CHANGELOG.md, which must belong to this version. */
export function notesFor(version) {
  const m = /^## (\S+)[^\n]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(readFileSync('CHANGELOG.md', 'utf8').replace(/\r/g, ''))
  if (m?.[1] !== version) throw new Error(`Add a "## ${version}" section to the top of CHANGELOG.md first. It is what people see before they update.`)
  return m[2].trim()
}
export function writeFeed(exe, dir) {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  const notes = notesFor(version).replace(/^- /gm, '').split('\n').filter(Boolean).join(' ').slice(0, 300)
  const sha512 = createHash('sha512').update(readFileSync(exe)).digest('hex')
  // Written in one step, so no app ever reads half a file.
  writeFileSync(join(dir, 'latest.json.tmp'), JSON.stringify({ version, file: basename(exe), sha512, notes }, null, 2))
  renameSync(join(dir, 'latest.json.tmp'), join(dir, 'latest.json'))
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--notes') console.log(notesFor(process.argv[3]))
  else writeFeed(process.argv[2], process.argv[3])
}
