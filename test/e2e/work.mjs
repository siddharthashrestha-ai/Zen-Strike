// What the daily log collects from chats and Git. Claude is pointed at a program that does not exist, so nothing reaches the real one.
import { readFileSync, utimesSync } from 'node:fs'
import { join } from 'node:path'
import { check, fakeDevOps, git, launch, sandbox, today, write } from './harness.mjs'
const box = sandbox(), ado = await fakeDevOps(), repo = join(box.ws, 'app')
for (const [id, t] of [[41001, 'Bug'], [41002, 'User Story'], [41003, 'Bug'], [41004, 'Bug']]) ado.add(id, t, `Item ${id}`)
const at = (h, day = today) => new Date(`${day}T${String(h).padStart(2, '0')}:00:00`).toISOString()
const line = (type, h, content, more = {}) => JSON.stringify({ type, cwd: box.ws, timestamp: at(h), message: { role: type, content }, ...more })
const says = (h, text, more) => line('assistant', h, [{ type: 'text', text }], more)
const cmd = (name, args) => `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>\n<command-args>${args}</command-args>`
const chat = (name, lines) => write(join(box.home, 'projects', box.ws.replace(/[^A-Za-z0-9]/g, '-'), `${name}.jsonl`), lines.join('\n'))
chat('a', [line('user', 1, cmd('team', 'resume 41001')), says(2, 'Early answer'), says(3, 'Masked the number and tested 32 cases'), says(4, 'Helper chatter', { isSidechain: true }),
  JSON.stringify({ type: 'ai-title', aiTitle: 'Team bug 41004' }), line('user', 5, cmd('clear', ''))])
chat('b', [line('user', 2, 'analyse https://h.example/Coll/Zen/_workitems/edit/41002')])
chat('c', [JSON.stringify({ type: 'ai-title', aiTitle: 'Old chat on bug 41003' }), JSON.stringify({ type: 'user', cwd: box.ws, timestamp: at(9, '2026-01-05'), message: { content: 'old work' } })])
git(box.ws, 'init', '-q', repo)
for (const f of ['edited.sql', 'untouched.sql', 'old.sql']) write(join(repo, f), 'one')
write(join(repo, '.gitignore'), 'ignored.txt'); git(repo, 'config', 'user.email', 'dev@example.test'); git(repo, 'config', 'user.name', 'Dev'); git(repo, 'add', '.')
git(repo, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'start', '--date=2026-01-05T09:00:00')
write(join(repo, 'edited.sql'), 'two top-secret-content'); write(join(repo, 'new file.sql'), 'x'); write(join(repo, 'ignored.txt'), 'x'); write(join(repo, 'old.sql'), 'two')
utimesSync(join(repo, 'old.sql'), new Date('2026-01-05'), new Date('2026-01-05'))

const { app, errors, page } = await launch(box, { opening: false, claudePath: join(box.dir, 'missing.exe'), daily: { url: ado.url, project: 'Zen', workspace: box.ws } })
const call = async (n, ...a) => { const r = await page.evaluate(([x, y]) => window.zen.call(x, y), [n, a]); if (r.error) throw new Error(r.error); return r.ok }
await call('savePat', 'fake-token'); await call('dailyDraft')
const s = await call('daily'), day = JSON.parse(readFileSync(join(box.data, 'daily.json'), 'utf8')).days[today], ev = day.evidence, ids = day.stories.map(([id]) => id)
check(ev.includes('/team resume 41001') && !ev.includes('/clear'), 'a slash command counts, one that only steers Claude does not')
check(ids.includes(41001), 'the bug number in a slash command is looked up')
check(ids.includes(41002), 'a work item link in a chat is looked up')
check(ids.includes(41004) && ev.includes('Team bug 41004: Masked the number and tested 32 cases') && !/Early answer|Helper chatter/.test(ev), 'the title and last answer of a chat are read')
check(!ids.includes(41003), 'a chat from another day is left out')
check(ev.includes('app: edited.sql') && ev.includes('app: new file.sql') && !/untouched\.sql|old\.sql|ignored\.txt|top-secret/.test(ev), 'files changed today and not committed are named, without their contents')
check(s.sources.prompts === 2 && s.sources.changed === 2, `the counts are right (${JSON.stringify(s.sources)})`)
check(errors.length === 0, `no page errors ${errors.join(' | ')}`); await app.close(); ado.close()
