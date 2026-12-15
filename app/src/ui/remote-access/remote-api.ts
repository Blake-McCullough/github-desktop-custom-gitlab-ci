import { AppStore } from '../../lib/stores/app-store'
import { Dispatcher } from '../dispatcher'
import { Repository } from '../../models/repository'
import { Branch, BranchType } from '../../models/branch'
import { AppFileStatusKind } from '../../models/status'
import { FetchType } from '../../models/fetch'
import { getStatus, IStatusResult } from '../../lib/git/status'
import { getBranches } from '../../lib/git/for-each-ref'
import { getCommits } from '../../lib/git/log'
import { createCommit } from '../../lib/git/commit'
import { getSymbolicRef } from '../../lib/git/refs'
import { getRecentBranches } from '../../lib/git/reflog'
import { sanitizedRefName } from '../../lib/sanitize-ref-name'
import { ErrorWithMetadata } from '../../lib/error-with-metadata'
import { IRemoteRequest, IRemoteResponse } from '../../lib/remote-access/shared'
import { confirmRemoteAccessAction } from '../main-process-proxy'
import {
  getCustomGroups,
  getRepositoryGroupAssignments,
} from '../repositories-list/custom-repository-groups-store'
import { gitLabPipelineStatusStore } from '../../lib/stores/gitlab-pipeline-status-store'
import { getGitLabToken } from '../../lib/gitlab/gitlab-token'
import {
  fetchJobLog,
  getJobActionsForStatus,
  JobAction,
  runJobAction,
  runPipelineAction,
} from '../../lib/gitlab/pipeline-details'
import { logToText, parseJobLog } from '../../lib/gitlab/job-log'

/** The phone gets at most this much of a job log: the end, where failures are. */
const MaxLogChars = 200 * 1024

/** A failure the phone should show as is. */
class ApiError extends Error {
  public constructor(
    public readonly status: number,
    message: string,
    public readonly extra: Record<string, unknown> = {}
  ) {
    super(message)
  }
}

const ok = (body: unknown): IRemoteResponse => ({ status: 200, body })

type Route = {
  readonly method: 'GET' | 'POST'
  readonly pattern: RegExp
  readonly run: (
    request: IRemoteRequest,
    params: ReadonlyArray<string>
  ) => Promise<IRemoteResponse>
}

/** The kinds of change a file can have, as the phone shows them. */
const fileStatusNames: { readonly [kind in AppFileStatusKind]: string } = {
  [AppFileStatusKind.New]: 'added',
  [AppFileStatusKind.Untracked]: 'added',
  [AppFileStatusKind.Modified]: 'modified',
  [AppFileStatusKind.Deleted]: 'deleted',
  [AppFileStatusKind.Copied]: 'copied',
  [AppFileStatusKind.Renamed]: 'renamed',
  [AppFileStatusKind.Conflicted]: 'conflicted',
}

function bodyOf(request: IRemoteRequest): Record<string, unknown> {
  const { body } = request
  return body !== null && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {}
}

/**
 * Carries out API requests from paired phones, using the same git and
 * dispatcher code as the rest of the app so the desktop stays in step.
 */
export class RemoteApi {
  private readonly busy = new Set<number>()
  private readonly routes: Array<Route> = []

  public constructor(
    private readonly appStore: AppStore,
    private readonly dispatcher: Dispatcher
  ) {
    this.route('GET', /^\/repos$/, () => this.listRepositories())
    this.route('GET', /^\/repos\/(\d+)$/, (_, [id]) =>
      this.getRepositoryDetails(id)
    )
    this.route('GET', /^\/repos\/(\d+)\/branches$/, (_, [id]) =>
      this.listBranches(id)
    )
    this.route('POST', /^\/repos\/(\d+)\/fetch$/, (r, [id]) =>
      this.fetch(r, id)
    )
    this.route('POST', /^\/repos\/(\d+)\/pull$/, (r, [id]) => this.pull(r, id))
    this.route('POST', /^\/repos\/(\d+)\/push$/, (r, [id]) => this.push(r, id))
    this.route('POST', /^\/repos\/(\d+)\/checkout$/, (r, [id]) =>
      this.checkout(r, id)
    )
    this.route('POST', /^\/repos\/(\d+)\/branches$/, (r, [id]) =>
      this.createBranch(r, id)
    )
    this.route('POST', /^\/repos\/(\d+)\/commit$/, (r, [id]) =>
      this.commit(r, id)
    )
    this.route('GET', /^\/repos\/(\d+)\/pipeline$/, (_, [id]) =>
      this.getPipeline(id)
    )
    this.route('POST', /^\/repos\/(\d+)\/pipeline\/retry$/, (r, [id]) =>
      this.retryPipeline(r, id)
    )
    this.route('GET', /^\/repos\/(\d+)\/jobs\/(\d+)\/log$/, (_, [id, job]) =>
      this.getJobLog(id, job)
    )
    this.route(
      'POST',
      /^\/repos\/(\d+)\/jobs\/(\d+)\/(play|retry|cancel)$/,
      (r, [id, job, action]) => this.runJob(r, id, job, action as JobAction)
    )
  }

  private route(method: Route['method'], pattern: RegExp, run: Route['run']) {
    this.routes.push({ method, pattern, run })
  }

  public async handle(request: IRemoteRequest): Promise<IRemoteResponse> {
    for (const route of this.routes) {
      const match = route.pattern.exec(request.path)
      if (match !== null && route.method === request.method) {
        try {
          return await route.run(request, match.slice(1))
        } catch (e) {
          if (e instanceof ApiError) {
            return { status: e.status, body: { error: e.message, ...e.extra } }
          }
          log.error(`Remote access: ${request.method} ${request.path}`, e)
          return {
            status: 500,
            body: { error: e instanceof Error ? e.message : String(e) },
          }
        }
      }
    }
    return { status: 404, body: { error: 'Not found' } }
  }

  // ----- helpers -------------------------------------------------------

  private getRepository(id: string): Repository {
    const repository = this.appStore
      .getState()
      .repositories.find(
        (r): r is Repository => r instanceof Repository && r.id === Number(id)
      )
    if (repository === undefined) {
      throw new ApiError(404, 'That repository is no longer in the app.')
    }
    if (repository.missing) {
      throw new ApiError(
        409,
        `${repository.alias ?? repository.name} can't be found on the computer.`
      )
    }
    return repository
  }

  private async getStatusOrFail(repository: Repository) {
    const status = await getStatus(repository)
    if (status === null || !status.exists) {
      throw new ApiError(409, `Couldn't read the status of ${repository.name}.`)
    }
    return status
  }

  /** Ask on the computer first, when Options → Remote access says to. */
  private async confirm(
    request: IRemoteRequest,
    action: string,
    risky: boolean
  ) {
    const allowed = await confirmRemoteAccessAction({
      deviceName: request.device.name,
      action,
      risky,
    })
    if (!allowed) {
      throw new ApiError(403, 'Denied on the computer.')
    }
    log.info(`Remote access: ${request.device.name} — ${action}`)
  }

  /**
   * Run an action on a repository, one at a time per repository, and
   * collect any errors the app reports while it runs (the app shows them
   * too), so the phone can show them.
   */
  private async runAction(
    repository: Repository,
    action: () => Promise<unknown>
  ): Promise<void> {
    if (this.busy.has(repository.id)) {
      throw new ApiError(
        409,
        'Something is already running in this repository. Try again when it finishes.'
      )
    }
    this.busy.add(repository.id)
    const errors: Error[] = []
    const subscription = this.appStore.onDidError(e => {
      const metadata = e instanceof ErrorWithMetadata ? e.metadata : undefined
      const about = metadata?.repository
      if (about === undefined || about.id === repository.id) {
        errors.push(e instanceof ErrorWithMetadata ? e.underlyingError ?? e : e)
      }
    })
    try {
      await action()
    } catch (e) {
      errors.push(e instanceof Error ? e : new Error(String(e)))
    } finally {
      subscription.dispose()
      this.busy.delete(repository.id)
    }
    if (errors.length > 0) {
      throw new ApiError(409, errors.map(e => e.message).join('\n'))
    }
  }

  private describeState(status: IStatusResult) {
    if (status.rebaseInternalState !== null) {
      return 'rebase'
    }
    if (status.mergeHeadFound) {
      return 'merge'
    }
    if (status.isCherryPickingHeadFound) {
      return 'cherry-pick'
    }
    return null
  }

  // ----- reads ---------------------------------------------------------

  private async listRepositories(): Promise<IRemoteResponse> {
    const state = this.appStore.getState()
    const groups = new Map(getCustomGroups().map(g => [g.id, g]))
    const assignments = getRepositoryGroupAssignments()
    const repositories = state.repositories.filter(
      (r): r is Repository => r instanceof Repository
    )

    const list = await Promise.all(
      repositories.map(async repository => {
        const local = state.localRepositoryStateLookup.get(repository.id)
        const ref = repository.missing
          ? null
          : await getSymbolicRef(repository, 'HEAD').catch(() => null)
        const groupId = assignments.get(repository.id)
        const group = groupId === undefined ? undefined : groups.get(groupId)
        return {
          id: repository.id,
          name: repository.alias ?? repository.name,
          missing: repository.missing,
          group: group?.name ?? null,
          groupColor: group?.color ?? null,
          branch:
            ref !== null && ref.startsWith('refs/heads/')
              ? ref.substring('refs/heads/'.length)
              : null,
          ahead: local?.aheadBehind?.ahead ?? 0,
          behind: local?.aheadBehind?.behind ?? 0,
          changedFiles: local?.changedFilesCount ?? 0,
          ...this.getRepositoryExtras(repository),
        }
      })
    )

    // Same order as the sidebar's groups, then by name.
    const order = new Map(getCustomGroups().map((g, i) => [g.name, i]))
    list.sort((a, b) => {
      const ga = a.group === null ? Infinity : order.get(a.group) ?? Infinity
      const gb = b.group === null ? Infinity : order.get(b.group) ?? Infinity
      return ga - gb || a.name.localeCompare(b.name)
    })
    return ok({
      repositories: list,
      groups: getCustomGroups().map(g => g.name),
    })
  }

  /** The pipeline status shown next to a repository in the list. */
  private getRepositoryExtras(repository: Repository) {
    const state = gitLabPipelineStatusStore.getStatuses().get(repository.id)
    return { pipelineStatus: state?.pipeline?.status ?? null }
  }

  private async describeRepository(repository: Repository) {
    const status = await this.getStatusOrFail(repository)
    const commits = await getCommits(repository, 'HEAD', 5).catch(() => [])
    const files = status.workingDirectory.files.map(f => ({
      path: f.path,
      oldPath:
        f.status.kind === AppFileStatusKind.Renamed ||
        f.status.kind === AppFileStatusKind.Copied
          ? f.status.oldPath
          : undefined,
      status: fileStatusNames[f.status.kind],
    }))

    return {
      id: repository.id,
      name: repository.alias ?? repository.name,
      branch: status.currentBranch ?? null,
      upstream: status.currentUpstreamBranch ?? null,
      ahead: status.branchAheadBehind?.ahead ?? 0,
      behind: status.branchAheadBehind?.behind ?? 0,
      inProgress: this.describeState(status),
      conflicted: files.some(f => f.status === 'conflicted'),
      files,
      commits: commits.map(c => ({
        sha: c.sha,
        shortSha: c.shortSha,
        summary: c.summary,
        author: c.author.name,
        date: c.author.date.getTime(),
      })),
      ...(await this.getRepositoryDetailExtras(repository)),
    }
  }

  private async getRepositoryDetailExtras(repository: Repository) {
    return { pipeline: await this.describePipeline(repository) }
  }

  // ----- pipelines -----------------------------------------------------

  /**
   * The pipeline for the branch's latest pushed commit, as the sidebar
   * shows it, or null when the repository isn't on GitLab.
   */
  private async describePipeline(repository: Repository) {
    const project = await gitLabPipelineStatusStore
      .getGitLabProject(repository)
      .catch(() => null)
    if (project === null) {
      return null
    }
    const state = gitLabPipelineStatusStore.getStatuses().get(repository.id)
    const pipeline = state?.pipeline ?? null
    return {
      awaiting: state?.awaitingPipeline ?? false,
      error: state?.error ?? null,
      fetchedAt: state?.fetchedAt ?? null,
      id: pipeline?.id ?? null,
      sha: pipeline?.sha ?? null,
      status: pipeline?.status ?? null,
      webUrl: pipeline?.webUrl ?? null,
      jobs: (pipeline?.jobs ?? []).map(job => ({
        id: job.id,
        name: job.name,
        stage: job.stage ?? null,
        status: job.status,
        actions: getJobActionsForStatus(job.status),
      })),
    }
  }

  private async getProjectAndToken(repository: Repository) {
    const project = await gitLabPipelineStatusStore.getGitLabProject(repository)
    if (project === null) {
      throw new ApiError(409, "This repository isn't a GitLab project.")
    }
    const token = await getGitLabToken(project.webBaseUrl)
    if (token === null) {
      throw new ApiError(
        409,
        `No GitLab token is set for ${project.hostname}. Add one on the computer in Options → GitLab.`
      )
    }
    return { project, token }
  }

  /** Only act on jobs from the pipeline the phone is looking at. */
  private getLatestJob(repository: Repository, jobId: number) {
    const state = gitLabPipelineStatusStore.getStatuses().get(repository.id)
    const job = state?.pipeline?.jobs.find(j => j.id === jobId)
    if (job === undefined) {
      gitLabPipelineStatusStore.refresh([repository], { force: true })
      throw new ApiError(
        409,
        "That job isn't in the latest pipeline any more. Refresh and try again."
      )
    }
    return job
  }

  private async getPipeline(id: string) {
    const repository = this.getRepository(id)
    await gitLabPipelineStatusStore.refresh([repository], { force: true })
    return ok({ pipeline: await this.describePipeline(repository) })
  }

  private async retryPipeline(request: IRemoteRequest, id: string) {
    const repository = this.getRepository(id)
    const state = gitLabPipelineStatusStore.getStatuses().get(repository.id)
    const pipelineId = state?.pipeline?.id
    if (pipelineId === undefined) {
      throw new ApiError(409, 'There is no pipeline to retry.')
    }
    const { project, token } = await this.getProjectAndToken(repository)
    await this.confirm(
      request,
      `retry the failed jobs of pipeline #${pipelineId} in ${
        repository.alias ?? repository.name
      }`,
      false
    )
    await runPipelineAction(project, pipelineId, 'retry', token).catch(e => {
      throw new ApiError(409, e instanceof Error ? e.message : String(e))
    })
    await gitLabPipelineStatusStore.refresh([repository], { force: true })
    return ok({
      message: 'Retrying the failed jobs.',
      pipeline: await this.describePipeline(repository),
    })
  }

  private async runJob(
    request: IRemoteRequest,
    id: string,
    jobIdText: string,
    action: JobAction
  ) {
    const repository = this.getRepository(id)
    const jobId = Number(jobIdText)
    const job = this.getLatestJob(repository, jobId)
    if (!getJobActionsForStatus(job.status).includes(action)) {
      throw new ApiError(
        409,
        `${job.name} can't be ${
          action === 'play'
            ? 'run'
            : action === 'retry'
            ? 'retried'
            : 'cancelled'
        } right now.`
      )
    }
    const verb = action === 'play' ? 'run' : action
    await this.confirm(
      request,
      `${verb} the job ${job.name} in ${repository.alias ?? repository.name}`,
      false
    )

    try {
      if (action === 'play') {
        // Same path as the sidebar's Run button, with its checks that the
        // job belongs to the latest pushed commit.
        await gitLabPipelineStatusStore.playJob(repository, jobId)
      } else {
        const { project, token } = await this.getProjectAndToken(repository)
        await runJobAction(project, jobId, action, token)
        await gitLabPipelineStatusStore.refresh([repository], { force: true })
      }
    } catch (e) {
      if (e instanceof ApiError) {
        throw e
      }
      throw new ApiError(409, e instanceof Error ? e.message : String(e))
    }

    const done =
      action === 'play'
        ? `Started ${job.name}.`
        : action === 'retry'
        ? `Retrying ${job.name}.`
        : `Cancelled ${job.name}.`
    return ok({
      message: done,
      pipeline: await this.describePipeline(repository),
    })
  }

  private async getJobLog(id: string, jobIdText: string) {
    const repository = this.getRepository(id)
    const jobId = Number(jobIdText)
    const job = this.getLatestJob(repository, jobId)
    const { project, token } = await this.getProjectAndToken(repository)
    let raw: string
    try {
      raw = await fetchJobLog(project, jobId, token)
    } catch (e) {
      throw new ApiError(409, e instanceof Error ? e.message : String(e))
    }
    const text = logToText(parseJobLog(raw))
    const truncated = text.length > MaxLogChars
    return ok({
      job: { id: job.id, name: job.name, status: job.status },
      truncated,
      text: truncated ? text.slice(text.length - MaxLogChars) : text,
    })
  }

  private async getRepositoryDetails(id: string) {
    return ok(await this.describeRepository(this.getRepository(id)))
  }

  private async listBranches(id: string) {
    const repository = this.getRepository(id)
    const [branches, ref, recent] = await Promise.all([
      getBranches(repository),
      getSymbolicRef(repository, 'HEAD').catch(() => null),
      getRecentBranches(repository, 10).catch(() => []),
    ])
    const current =
      ref !== null && ref.startsWith('refs/heads/')
        ? ref.substring('refs/heads/'.length)
        : null

    // Recently used branches first (as the app's branch list does), then A–Z.
    const rank = new Map(recent.map((name, i) => [name, i]))
    const order = (a: Branch, b: Branch) =>
      (rank.get(a.name) ?? Infinity) - (rank.get(b.name) ?? Infinity) ||
      a.name.localeCompare(b.name)

    const local = branches.filter(b => b.type === BranchType.Local)
    const localUpstreams = new Set(local.map(b => b.upstream))
    return ok({
      current,
      local: [...local].sort(order).map(b => ({
        name: b.name,
        upstream: b.upstream,
        recent: rank.has(b.name),
      })),
      // Remote branches that don't have a local branch yet.
      remote: branches
        .filter(
          b =>
            b.type === BranchType.Remote &&
            !b.name.endsWith('/HEAD') &&
            !localUpstreams.has(b.name)
        )
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(b => ({ name: b.name })),
    })
  }

  // ----- actions -------------------------------------------------------

  private async fetch(request: IRemoteRequest, id: string) {
    const repository = this.getRepository(id)
    await this.runAction(repository, () =>
      this.dispatcher.fetch(repository, FetchType.UserInitiatedTask)
    )
    return ok({
      message: 'Fetched.',
      repository: await this.describeRepository(repository),
    })
  }

  private async pull(request: IRemoteRequest, id: string) {
    const repository = this.getRepository(id)
    const name = repository.alias ?? repository.name
    const before = await this.getStatusOrFail(repository)
    if (before.currentBranch === undefined) {
      throw new ApiError(
        409,
        "You're not on a branch, so there's nothing to pull."
      )
    }
    await this.confirm(
      request,
      `pull ${before.currentBranch} in ${name}`,
      false
    )
    await this.runAction(repository, async () => {
      // Load the repository's branch state, as the app does before pulling.
      await this.dispatcher.refreshRepository(repository)
      await this.dispatcher.pull(repository)
    })

    const details = await this.describeRepository(repository)
    return ok({
      message: details.conflicted
        ? 'The pull stopped with conflicts. Resolve them on the computer.'
        : `Pulled ${before.currentBranch}.`,
      repository: details,
    })
  }

  private async push(request: IRemoteRequest, id: string) {
    const repository = this.getRepository(id)
    const name = repository.alias ?? repository.name
    const force = bodyOf(request).force === true

    await this.dispatcher.refreshRepository(repository)
    const status = await this.getStatusOrFail(repository)
    const branch = status.currentBranch
    if (branch === undefined) {
      throw new ApiError(
        409,
        "You're not on a branch, so there's nothing to push."
      )
    }
    const ahead = status.branchAheadBehind?.ahead ?? 0
    const behind = status.branchAheadBehind?.behind ?? 0
    const published = status.currentUpstreamBranch !== undefined

    if (!force && published && behind > 0) {
      // Same as the app: pull first, or (when the branch was rewritten)
      // choose to force push.
      throw new ApiError(
        409,
        ahead > 0
          ? `${branch} and its remote have both changed (${ahead} ahead, ${behind} behind). Pull first, or force push to replace the remote branch.`
          : `${branch} is ${behind} commit${
              behind === 1 ? '' : 's'
            } behind. Pull first.`,
        { needs: ahead > 0 ? 'pull-or-force' : 'pull', ahead, behind }
      )
    }
    if (!force && published && ahead === 0) {
      return ok({
        message: 'Nothing to push.',
        repository: await this.describeRepository(repository),
      })
    }

    if (force) {
      await this.confirm(request, `force push ${branch} in ${name}`, true)
      await this.runAction(repository, () =>
        this.appStore._push(repository, { forceWithLease: true })
      )
    } else {
      await this.confirm(
        request,
        published
          ? `push ${branch} in ${name}`
          : `publish ${branch} in ${name}`,
        false
      )
      await this.runAction(repository, () => this.dispatcher.push(repository))
    }

    return ok({
      message: force
        ? `Force pushed ${branch}.`
        : published
        ? `Pushed ${branch}.`
        : `Published ${branch}.`,
      repository: await this.describeRepository(repository),
    })
  }

  private async checkout(request: IRemoteRequest, id: string) {
    const repository = this.getRepository(id)
    const name = bodyOf(request).branch
    if (typeof name !== 'string' || name.length === 0) {
      throw new ApiError(400, 'Choose a branch.')
    }
    const status = await this.getStatusOrFail(repository)
    if (status.workingDirectory.files.length > 0) {
      throw new ApiError(
        409,
        'There are uncommitted changes. Commit them first, or deal with them on the computer.'
      )
    }
    const branch = (await getBranches(repository)).find(b => b.name === name)
    if (branch === undefined) {
      throw new ApiError(404, `There's no branch called ${name}.`)
    }

    await this.confirm(
      request,
      `switch ${repository.alias ?? repository.name} to ${name}`,
      false
    )
    await this.runAction(repository, () =>
      this.dispatcher.checkoutBranch(repository, branch)
    )
    return ok({
      message: `Switched to ${branch.nameWithoutRemote}.`,
      repository: await this.describeRepository(repository),
    })
  }

  private async createBranch(request: IRemoteRequest, id: string) {
    const repository = this.getRepository(id)
    const name = bodyOf(request).name
    if (typeof name !== 'string' || name.trim().length === 0) {
      throw new ApiError(400, 'Enter a name for the branch.')
    }
    const clean = sanitizedRefName(name.trim())
    if (clean !== name.trim()) {
      throw new ApiError(
        400,
        `That isn't a valid branch name. Try "${clean}".`,
        {
          suggestion: clean,
        }
      )
    }
    const existing = await getBranches(repository)
    if (existing.some(b => b.type === BranchType.Local && b.name === clean)) {
      throw new ApiError(409, `A branch called ${clean} already exists.`)
    }

    await this.confirm(
      request,
      `create the branch ${clean} in ${repository.alias ?? repository.name}`,
      false
    )
    await this.runAction(repository, async () => {
      await this.dispatcher.refreshRepository(repository)
      await this.dispatcher.createBranch(repository, clean, null)
    })
    return ok({
      message: `Created and switched to ${clean}.`,
      repository: await this.describeRepository(repository),
    })
  }

  private async commit(request: IRemoteRequest, id: string) {
    const repository = this.getRepository(id)
    const body = bodyOf(request)
    const summary = typeof body.summary === 'string' ? body.summary.trim() : ''
    const description =
      typeof body.description === 'string' ? body.description.trim() : ''
    const paths = Array.isArray(body.paths)
      ? new Set(body.paths.filter((p): p is string => typeof p === 'string'))
      : new Set<string>()

    if (summary.length === 0) {
      throw new ApiError(400, 'Enter a summary for the commit.')
    }
    const status = await this.getStatusOrFail(repository)
    if (this.describeState(status) !== null) {
      throw new ApiError(
        409,
        `A ${this.describeState(
          status
        )} is in progress. Finish it on the computer.`
      )
    }
    const files = status.workingDirectory.files
      .filter(f => paths.has(f.path))
      .map(f => f.withIncludeAll(true))
    if (files.length === 0) {
      throw new ApiError(400, 'Choose at least one file to commit.')
    }
    if (files.some(f => f.status.kind === AppFileStatusKind.Conflicted)) {
      throw new ApiError(409, 'Resolve the conflicts on the computer first.')
    }

    const branch = status.currentBranch ?? 'HEAD'
    await this.confirm(
      request,
      `commit ${files.length} file${
        files.length === 1 ? '' : 's'
      } to ${branch} in ${repository.alias ?? repository.name}`,
      false
    )

    let sha = ''
    await this.runAction(repository, async () => {
      const message =
        description.length > 0 ? `${summary}\n\n${description}` : summary
      sha = await createCommit(repository, message, files)
      await this.dispatcher.refreshRepository(repository)
    })
    return ok({
      message: `Committed ${files.length} file${
        files.length === 1 ? '' : 's'
      } to ${branch}.`,
      sha,
      repository: await this.describeRepository(repository),
    })
  }
}
