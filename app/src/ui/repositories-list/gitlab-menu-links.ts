import { Repository } from '../../models/repository'
import { getSymbolicRef } from '../../lib/git/refs'
import { gitLabPipelineStatusStore } from '../../lib/stores/gitlab-pipeline-status-store'
import { getGitLabLinks, IGitLabLinks } from '../../lib/gitlab/gitlab-links'
import { Repositoryish } from './group-repositories'

/**
 * Work out the GitLab pages for a repository's context menu, or null when it
 * has no GitLab remote. The project lookup is cached, so this is quick after
 * the first time.
 */
export async function loadGitLabMenuLinks(
  repository: Repositoryish
): Promise<IGitLabLinks | null> {
  if (!(repository instanceof Repository) || repository.missing) {
    return null
  }

  try {
    const project = await gitLabPipelineStatusStore.getGitLabProject(repository)
    if (project === null) {
      return null
    }
    const ref = await getSymbolicRef(repository, 'HEAD').catch(() => null)
    const branch =
      ref !== null && ref.startsWith('refs/heads/')
        ? ref.substring('refs/heads/'.length)
        : null
    const pipeline =
      gitLabPipelineStatusStore.getStatuses().get(repository.id)?.pipeline ??
      null
    return getGitLabLinks(project, branch, pipeline)
  } catch (e) {
    log.warn(`Couldn't work out GitLab links for ${repository.name}`, e)
    return null
  }
}
