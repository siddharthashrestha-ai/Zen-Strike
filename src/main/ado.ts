import type { CreateResult, LoggedTask, PlanTask, TaskEdit } from '../shared/types'
import { collectionUrl, plainText } from '../shared/tasks'
import { aiFindings } from '../shared/fix'
import { buildState, latest, type Radar, type RadarPr } from '../shared/radar'

export interface PrDetail { id: number; repoId: string; repo: string; title: string; description: string; source: string; target: string; url: string; threads: any[]; workItems: { id: number; type: string; title: string }[] }
export class AccessError extends Error {}
type Fetch = (url: string, init: RequestInit) => Promise<Response>
interface WorkItem { id: number; rev?: number; url: string; fields: Record<string, any>; relations?: { rel: string; url: string }[] | null }

/** Not every DevOps server has these. Sending a field it does not know would make every task fail. */
const CUSTOM = ['Custom.DevTaskGroup', 'Custom.TaskCategory']
const known = new Map<string, Promise<Set<string>>>()
const FIELDS = ['System.Title', 'System.WorkItemType', 'System.State', 'System.AreaPath', 'System.IterationPath', 'System.CreatedDate', 'Microsoft.VSTS.Scheduling.CompletedWork']
const CHILD = 'System.LinkTypes.Hierarchy-Forward', PARENT = 'System.LinkTypes.Hierarchy-Reverse', RELATED = 'System.LinkTypes.Related'

export const hoursOf = (w: WorkItem) => Number(w.fields['Microsoft.VSTS.Scheduling.CompletedWork']) || 0
export const titleOf = (w: WorkItem) => String(w.fields['System.Title'] ?? '')
export const typeOf = (w: WorkItem) => String(w.fields['System.WorkItemType'] ?? '')

export class StaleError extends Error {}
const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const toHtml = (d: string) => d && `<p>${escapeHtml(d).replace(/\r?\n/g, '<br>')}</p>`

/** Port of the daily-devops-tasks helper: same links, same fields, same New -> Active -> Closed order. */
export class Ado {
  private collection: string
  private base: string
  private auth: string

  constructor(private fetch: Fetch, url: string, project: string, pat: string) {
    const u = new URL(url)
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)
    if (u.protocol !== 'https:' && !local) throw new Error('The DevOps address must start with https:// so your token stays private.')
    if (!project) throw new Error('Add your DevOps project name in Settings.')
    this.collection = collectionUrl(url)
    this.base = `${this.collection}/${encodeURIComponent(project)}`
    this.auth = 'Basic ' + Buffer.from(`:${pat}`).toString('base64')
  }

  private async call(method: string, path: string, body?: unknown, base = this.base): Promise<any> {
    const patch = method !== 'GET' && path.includes('/wit/') && !path.includes('/wiql')
    let r: Response
    try {
      r = await this.fetch(`${base}/${path}`, {
        method, body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error', // never carry the token to another address
        credentials: 'omit', signal: AbortSignal.timeout(60_000),
        headers: { Authorization: this.auth, Accept: 'application/json', 'Content-Type': patch ? 'application/json-patch+json' : 'application/json' }
      })
    } catch (e) {
      throw new Error(`Could not reach DevOps (${e instanceof Error ? e.message : e}). Check your VPN and the address in Settings.`)
    }
    if (r.status === 401 || r.status === 403 || r.status === 203) throw new AccessError('DevOps refused the token. It may be expired, or missing the Work Items (Read & write) scope.')
    const text = await r.text()
    if (!r.ok) {
      let msg = text.slice(0, 300)
      try { msg = JSON.parse(text).message ?? msg } catch { /* not JSON */ }
      throw new Error(`DevOps said ${r.status}: ${msg}`)
    }
    try { return JSON.parse(text || '{}') } catch { throw new Error('DevOps sent a sign-in page instead of data. Check the address and token.') }
  }

  async me(): Promise<string> {
    const d = await this.call('GET', '_apis/connectionData', undefined, this.collection)
    const name = d.authenticatedUser?.providerDisplayName
    if (!name || name === 'Anonymous') throw new Error('DevOps did not accept the token.')
    return name
  }

  /** Read-only: reviews waiting on you, your open pull requests, and your failed builds. */
  async radar(): Promise<Pick<Radar, 'review' | 'mine' | 'builds' | 'buildError'> & { user: string }> {
    const scope = async <T>(name: string, p: Promise<T>) => p.catch((e) => {
      throw e instanceof AccessError ? new AccessError(`Your DevOps token cannot read ${name}. In DevOps, edit the token and tick ${name} (Read). The token itself stays the same.`) : e
    })
    // Works with any scope, so an expired token is not mistaken for a missing one.
    const user = (await this.call('GET', '_apis/connectionData', undefined, this.collection)).authenticatedUser?.id as string | undefined
    if (!user) throw new Error('DevOps did not accept the token.')
    const prs = (who: string) => this.call('GET', `_apis/git/pullrequests?searchCriteria.status=active&searchCriteria.${who}=${user}&$top=100&api-version=7.0`).then((r) => r.value as any[])
    const [asked, own] = await scope('Code', Promise.all([prs('reviewerId'), prs('creatorId')]))
    const shape = (p: any): RadarPr => {
      const votes = (p.reviewers ?? []).filter((r: any) => !r.isContainer && r.id !== p.createdBy?.id)
      return {
        id: p.pullRequestId, title: p.title, repo: p.repository.name, author: p.createdBy?.displayName ?? 'Someone', created: p.creationDate,
        target: String(p.targetRefName).replace('refs/heads/', ''), url: `${this.base}/_git/${encodeURIComponent(p.repository.name)}/pullrequest/${p.pullRequestId}`,
        draft: !!p.isDraft, conflicts: p.mergeStatus === 'conflicts', required: !!(p.reviewers ?? []).find((r: any) => r.id === user)?.isRequired,
        approvals: votes.filter((r: any) => r.vote > 0).length, ai: 0, changesFrom: votes.filter((r: any) => r.vote < 0).map((r: any) => r.displayName), comments: 0, build: 'none'
      }
    }
    const review = asked.filter((p) => !p.isDraft && p.createdBy?.id !== user && (p.reviewers ?? []).some((r: any) => r.id === user && !r.vote && !r.hasDeclined)).map(shape)
      .sort((a, b) => Number(b.required) - Number(a.required) || a.created.localeCompare(b.created))

    const mine = own.map(shape)
    let buildError: string | undefined
    const failBuild = (e: unknown) => { buildError ??= (e as Error).message }
    const queue = own.map((p, i) => async () => {
      const [threads, builds] = await Promise.all([
        scope('Code', this.call('GET', `_apis/git/repositories/${p.repository.id}/pullRequests/${p.pullRequestId}/threads?api-version=7.0`)),
        scope('Build', this.call('GET', `_apis/build/builds?branchName=${encodeURIComponent(`refs/pull/${p.pullRequestId}/merge`)}&statusFilter=all&queryOrder=queueTimeDescending&$top=30&api-version=7.0`)).catch(failBuild)])
      mine[i].comments = threads.value.filter((t: any) => !t.isDeleted && ['active', 'pending'].includes(t.status) && t.comments?.some((c: any) => !c.isDeleted && c.commentType !== 'system')).length
      mine[i].ai = aiFindings(threads.value).length
      if (builds) mine[i].build = buildState(builds.value)
    })
    // A few at a time, to stay gentle on the server.
    const work = Promise.all(Array.from({ length: 4 }, async () => { for (let job = queue.shift(); job; job = queue.shift()) await job() }))
    const since = new Date(Date.now() - 3 * 864e5).toISOString()
    const [recent] = await Promise.all([scope('Build', this.call('GET', `_apis/build/builds?requestedFor=${user}&minTime=${since}&statusFilter=all&queryOrder=queueTimeDescending&$top=100&api-version=7.0`)).catch(failBuild), work])
    const builds = latest((recent?.value ?? []) as any[]).filter((b) => b.result === 'failed' && !String(b.sourceBranch).startsWith('refs/pull/')).map((b) => ({
      id: b.id, name: b.definition?.name ?? 'Build', branch: String(b.sourceBranch).replace('refs/heads/', ''), finished: b.finishTime ?? b.queueTime, url: `${this.base}/_build/results?buildId=${b.id}` }))
    return { user, review, mine, builds, buildError }
  }

  async prDetail(id: number): Promise<PrDetail> {
    const [p, me] = await Promise.all([this.call('GET', `_apis/git/pullrequests/${id}?api-version=7.0`), this.call('GET', '_apis/connectionData', undefined, this.collection)])
    if (p.status !== 'active') throw new Error('This pull request is no longer open.')
    if (p.createdBy?.id !== me.authenticatedUser?.id) throw new Error('Only your own pull requests can be fixed here.')
    if (p.forkSource) throw new Error('Pull requests from a fork are not supported.')
    const root = `_apis/git/repositories/${p.repository.id}/pullRequests/${id}`
    const [threads, refs] = await Promise.all([this.call('GET', `${root}/threads?api-version=7.0`), this.call('GET', `${root}/workitems?api-version=7.0`)])
    const items = await this.items(refs.value.map((w: { id: string }) => Number(w.id)).slice(0, 50))
    return {
      id, repoId: p.repository.id, repo: p.repository.name, title: p.title, description: p.description ?? '', source: p.sourceRefName, target: p.targetRefName,
      url: `${this.base}/_git/${encodeURIComponent(p.repository.name)}/pullrequest/${id}`, threads: threads.value, workItems: items.map((w) => ({ id: w.id, type: typeOf(w), title: titleOf(w) }))
    }
  }

  /** Refuses to overwrite a title or description that changed since the developer saw it. */
  async updatePr(seen: PrDetail, title: string, description: string): Promise<void> {
    const now = await this.call('GET', `_apis/git/pullrequests/${seen.id}?api-version=7.0`)
    if (now.title !== seen.title || (now.description ?? '') !== seen.description) throw new Error('Someone changed the title or description in DevOps. Start again to see it.')
    await this.call('PATCH', `_apis/git/repositories/${seen.repoId}/pullrequests/${seen.id}?api-version=7.0`, { title, description }).catch((e) => {
      throw e instanceof AccessError ? new AccessError('Your DevOps token cannot change pull requests. In DevOps, edit the token and tick Code (Read & write).') : e
    })
  }

  /** The custom fields this server has. When it cannot be asked, they are assumed to exist, and DevOps itself reports a problem. */
  private custom(): Promise<Set<string>> {
    let p = known.get(this.base)
    if (!p) {
      p = this.call('GET', '_apis/wit/fields?api-version=7.0').then((r) => { const all = new Set((r.value as { referenceName: string }[]).map((f) => f.referenceName)); return new Set(CUSTOM.filter((f) => all.has(f))) })
        .catch(() => { known.delete(this.base); return new Set(CUSTOM) })
      known.set(this.base, p)
    }
    return p
  }

  get(id: number): Promise<WorkItem> { return this.call('GET', `_apis/wit/workitems/${id}?$expand=relations&api-version=7.0`) }

  async items(ids: number[]): Promise<WorkItem[]> {
    const parts: number[][] = [], fields = [...FIELDS, ...await this.custom()].join(',')
    for (let i = 0; i < ids.length; i += 200) parts.push(ids.slice(i, i + 200))
    const all = await Promise.all(parts.map((p) => this.call('GET', `_apis/wit/workitems?ids=${p.join(',')}&fields=${fields}&api-version=7.0`)))
    return all.flatMap((r) => r.value)
  }

  async myTasksSince(days: number): Promise<WorkItem[]> {
    const query = "SELECT [System.Id] FROM WorkItems WHERE [System.WorkItemType]='Task' AND [System.AssignedTo]=@Me " +
      `AND [System.CreatedDate] >= @Today-${days} ORDER BY [System.CreatedDate] DESC`
    const r = await this.call('POST', '_apis/wit/wiql?api-version=7.0&$top=200', { query })
    const items = await this.items(r.workItems.map((w: { id: number }) => w.id))
    return items.sort((a, b) => String(b.fields['System.CreatedDate'] ?? '').localeCompare(String(a.fields['System.CreatedDate'] ?? '')))
  }

  /** Tasks with everything that can be edited, straight from DevOps. */
  async editable(list: number[]): Promise<LoggedTask[]> {
    const ids = list.slice(0, 200)
    if (!ids.length) return []
    const all = (await this.call('GET', `_apis/wit/workitems?ids=${ids.join(',')}&$expand=relations&api-version=7.0`)).value as WorkItem[]
    const parentOf = (w: WorkItem) => { const r = (w.relations ?? []).find((x) => x.rel === PARENT) ?? (w.relations ?? []).find((x) => x.rel === RELATED && x.url.includes('/workItems/')); return r ? Number(r.url.split('/').pop()) : null }
    const names = new Map((await this.items([...new Set(all.map(parentOf).filter((p): p is number => p !== null))])).map((w) => [w.id, titleOf(w)]))
    return all.sort((a, b) => a.id - b.id).map((w) => {
      const parent = parentOf(w), d = plainText(String(w.fields['System.Description'] ?? ''))
      return { id: w.id, rev: w.rev ?? 0, url: `${this.base}/_workitems/edit/${w.id}`, title: titleOf(w), hours: hoursOf(w), description: d.text, rich: d.rich, group: w.fields['Custom.DevTaskGroup'] ?? '', category: w.fields['Custom.TaskCategory'] ?? '', parent, parentTitle: parent === null ? undefined : names.get(parent) }
    })
  }

  /** Changes only the given fields, and only if nobody changed the task since the developer saw it. */
  async updateTask(id: number, e: TaskEdit): Promise<void> {
    const w = await this.get(id)
    if (typeOf(w) !== 'Task') throw new Error(`${id} is not a task.`)
    if (w.rev !== e.rev) throw new StaleError(`${id} was changed in DevOps meanwhile. Check it and save again.`)
    const set: [string, unknown][] = []
    if (e.title !== undefined) set.push(['System.Title', e.title])
    if (e.description !== undefined) set.push(['System.Description', toHtml(e.description)])
    const custom = await this.custom()
    if (e.group !== undefined && custom.has(CUSTOM[0])) set.push(['Custom.DevTaskGroup', e.group])
    if (e.category !== undefined && custom.has(CUSTOM[1])) set.push(['Custom.TaskCategory', e.category])
    if (e.hours !== undefined) {
      // The estimate follows only when it was the same number, as on every task Zen Strike creates.
      if (w.fields['Microsoft.VSTS.Scheduling.OriginalEstimate'] === w.fields['Microsoft.VSTS.Scheduling.CompletedWork']) set.push(['Microsoft.VSTS.Scheduling.OriginalEstimate', e.hours])
      set.push(['Microsoft.VSTS.Scheduling.CompletedWork', e.hours])
    }
    if (!set.length) return
    await this.call('PATCH', `_apis/wit/workitems/${id}?api-version=7.0`, [{ op: 'test', path: '/rev', value: e.rev }, ...set.map(([k, value]) => ({ op: 'add', path: `/fields/${k}`, value }))])
  }

  async childTasks(p: WorkItem): Promise<WorkItem[]> {
    const ids = (p.relations ?? []).filter((r) => (r.rel === CHILD || r.rel === RELATED) && r.url.includes('/workItems/')).map((r) => Number(r.url.split('/').pop()))
    return (await this.items(ids)).filter((w) => typeOf(w) === 'Task')
  }

  /** The name exactly as DevOps stores it on the developer's own tasks. */
  private async assignee(recent: WorkItem[]): Promise<string> {
    for (const w of recent.slice(0, 5)) {
      const a = (await this.call('GET', `_apis/wit/workitems/${w.id}?fields=System.AssignedTo&api-version=7.0`)).fields?.['System.AssignedTo']
      if (a?.uniqueName) return a.uniqueName
    }
    return this.me()
  }

  /** Tasks without a parent follow the developer's latest parentless task. */
  private async looseArea(recent: WorkItem[]): Promise<[string, string] | null> {
    for (const w of recent.slice(0, 40)) {
      const full = await this.get(w.id)
      if (!(full.relations ?? []).some((r) => r.rel === PARENT || r.rel === RELATED)) return [full.fields['System.AreaPath'], full.fields['System.IterationPath']]
    }
    return null
  }

  /** Titles in `taken` are already logged for that day and are never created twice. */
  async create(plan: PlanTask[], taken: string[], onResult: (r: CreateResult) => void): Promise<void> {
    const recent = await this.myTasksSince(60)
    const done = new Set(taken)
    const assignee = await this.assignee(recent), custom = await this.custom()
    let loose: [string, string] | null | undefined
    for (const t of plan) {
      const report = (status: CreateResult['status'], detail: string, id?: number) => onResult({ title: t.title, status, detail, id })
      try {
        let rel: string | null = null, link = 'No parent', parent: WorkItem | null = null, area: string, iteration: string
        const existing = new Set(done)
        if (t.parent) {
          parent = await this.get(t.parent)
          const type = typeOf(parent)
          if (type !== 'User Story' && type !== 'Bug') throw new Error(`${t.parent} is a ${type}, not a user story or bug.`)
          rel = type === 'Bug' ? RELATED : PARENT
          link = `${type === 'Bug' ? 'Related to' : 'Child of'} ${type} ${t.parent}`
          area = parent.fields['System.AreaPath']; iteration = parent.fields['System.IterationPath']
          for (const c of await this.childTasks(parent)) existing.add(titleOf(c))
        } else {
          loose ??= await this.looseArea(recent)
          if (!loose) throw new Error('No earlier task without a parent was found to copy the Area and Iteration from. Link this task to a story.')
          ;[area, iteration] = loose
        }
        if (existing.has(t.title)) { report('skipped', 'A task with this title already exists'); continue }
        const d = t.description.trim()
        const fields: [string, unknown][] = [
          ['System.Title', t.title], ['System.Description', toHtml(d)],
          ['System.AreaPath', area], ['System.IterationPath', iteration], ['System.AssignedTo', assignee],
          ['Custom.DevTaskGroup', t.group], ['Custom.TaskCategory', t.category],
          ['Microsoft.VSTS.Scheduling.OriginalEstimate', t.hours], ['Microsoft.VSTS.Scheduling.CompletedWork', t.hours], ['Microsoft.VSTS.Scheduling.RemainingWork', 0]]
        const ops: unknown[] = fields.filter(([k, v]) => v !== '' && v != null && (!CUSTOM.includes(k) || custom.has(k))).map(([k, value]) => ({ op: 'add', path: `/fields/${k}`, value }))
        if (rel && parent) ops.push({ op: 'add', path: '/relations/-', value: { rel, url: parent.url } })
        const { id } = await this.call('POST', '_apis/wit/workitems/$Task?api-version=7.0', ops)
        done.add(t.title)
        let state = 'New'
        try {
          for (const next of ['Active', 'Closed']) {
            await this.call('PATCH', `_apis/wit/workitems/${id}?api-version=7.0`, [{ op: 'add', path: '/fields/System.State', value: next }])
            state = next
          }
          report('created', link, id)
        } catch (e) {
          report('created', `${link}. Stopped at ${state}, close it in DevOps: ${(e as Error).message}`, id)
        }
      } catch (e) { report('failed', (e as Error).message) }
    }
  }
}
