import { IGitLabPipelineInfo, IGitLabProject } from './gitlab-api'
import { getCreateMergeRequestUrl } from './merge-requests'

/** A page on GitLab that a repository's context menu can open. */
export interface IGitLabLink {
  readonly label: string
  readonly url: string
}

/** The pages offered under "Open on GitLab", grouped by separators. */
export interface IGitLabLinks {
  /** The project's home page, also used for "Copy GitLab link". */
  readonly project: string
  readonly sections: ReadonlyArray<ReadonlyArray<IGitLabLink>>
}

/** Encode a branch name for a URL path, keeping `/` between its parts. */
function encodeBranchPath(branch: string) {
  return branch.split('/').map(encodeURIComponent).join('/')
}

/**
 * Build the GitLab pages for a repository: the project, its current branch
 * (when on one), pipelines, merge requests and issues.
 *
 * @param branch The checked-out branch, or null when detached or unknown.
 * @param pipeline The latest pipeline shown for the branch, if any.
 */
export function getGitLabLinks(
  project: Pick<IGitLabProject, 'webBaseUrl' | 'projectPath'>,
  branch: string | null,
  pipeline: IGitLabPipelineInfo | null
): IGitLabLinks {
  const webBaseUrl = project.webBaseUrl.replace(/\/+$/, '')
  const base = `${webBaseUrl}/${project.projectPath}`
  const label = (darwin: string, other: string) => (__DARWIN__ ? darwin : other)

  const main: Array<IGitLabLink> = [{ label: 'Project', url: base }]
  if (branch !== null) {
    main.push({
      label: `Branch “${branch}”`,
      url: `${base}/-/tree/${encodeBranchPath(branch)}`,
    })
  }

  const ci: Array<IGitLabLink> = []
  if (pipeline?.webUrl !== undefined) {
    ci.push({
      label: label('Latest Pipeline', 'Latest pipeline'),
      url: pipeline.webUrl,
    })
  }
  ci.push({ label: 'Pipelines', url: `${base}/-/pipelines` })

  const work: Array<IGitLabLink> = [
    {
      label: label('Merge Requests', 'Merge requests'),
      url: `${base}/-/merge_requests`,
    },
  ]
  if (branch !== null) {
    work.push({
      label: label('Create Merge Request', 'Create merge request'),
      url: getCreateMergeRequestUrl(
        { webBaseUrl, projectPath: project.projectPath },
        branch
      ),
    })
  }
  work.push({ label: 'Issues', url: `${base}/-/issues` })

  return { project: base, sections: [main, ci, work] }
}
