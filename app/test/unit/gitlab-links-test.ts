import { describe, it } from 'node:test'
import assert from 'node:assert'
import { getGitLabLinks } from '../../src/lib/gitlab/gitlab-links'
import { generateRepositoryListContextMenu } from '../../src/ui/repositories-list/repository-list-item-context-menu'
import { Repository } from '../../src/models/repository'
import { IMenuItem } from '../../src/lib/menu-item'

const project = {
  webBaseUrl: 'https://git.example.com/gitlab/',
  projectPath: 'acme/backend/payments-api',
}
const flat = (sections: ReturnType<typeof getGitLabLinks>['sections']) =>
  sections.flat().map(l => `${l.label} ${l.url}`)

describe('GitLab links', () => {
  it('links to the project, branch, pipelines, merge requests and issues', () => {
    const links = getGitLabLinks(project, 'feature/new checkout', {
      id: 7,
      sha: 'abc',
      status: 'failed',
      webUrl:
        'https://git.example.com/gitlab/acme/backend/payments-api/-/pipelines/7',
      jobs: [],
    })
    const base = 'https://git.example.com/gitlab/acme/backend/payments-api'
    assert.equal(links.project, base)
    assert.deepEqual(flat(links.sections), [
      `Project ${base}`,
      `Branch “feature/new checkout” ${base}/-/tree/feature/new%20checkout`,
      `Latest pipeline ${base}/-/pipelines/7`,
      `Pipelines ${base}/-/pipelines`,
      `Merge requests ${base}/-/merge_requests`,
      `Create merge request ${base}/-/merge_requests/new?merge_request%5Bsource_branch%5D=feature%2Fnew+checkout`,
      `Issues ${base}/-/issues`,
    ])
  })

  it('leaves out branch links when detached and the pipeline when unknown', () => {
    const links = getGitLabLinks(project, null, null)
    assert.deepEqual(
      links.sections.flat().map(l => l.label),
      ['Project', 'Pipelines', 'Merge requests', 'Issues']
    )
  })
})

describe('repository context menu with GitLab links', () => {
  const repository = new Repository('/code/payments-api', 1, null, false)
  const noop = () => {}
  const base = {
    repository,
    shellLabel: undefined,
    externalEditorLabel: undefined,
    askForConfirmationOnRemoveRepository: false,
    accounts: [],
    onViewOnGitHub: noop,
    onOpenInShell: noop,
    onShowRepository: noop,
    onOpenInExternalEditor: noop,
    onRemoveRepository: noop,
    onChangeRepositoryAlias: noop,
    onRemoveRepositoryAlias: noop,
    onChangeRepositoryAccount: noop,
    onShowRepositorySettings: noop,
  }
  const labels = (items: ReadonlyArray<IMenuItem>) =>
    items.map(i => i.label).filter(l => l !== undefined)

  it('shows Open on GitLab instead of View on GitHub', () => {
    const opened: Array<string> = []
    const items = generateRepositoryListContextMenu({
      ...base,
      gitLabLinks: getGitLabLinks(project, 'main', null),
      onOpenInBrowser: url => opened.push(url),
    })
    assert.ok(labels(items).includes('Open on GitLab'))
    assert.ok(!labels(items).includes('View on GitHub'))

    const submenu = items.find(i => i.label === 'Open on GitLab')!.submenu!
    assert.deepEqual(labels(submenu), [
      'Project',
      'Branch “main”',
      'Pipelines',
      'Merge requests',
      'Create merge request',
      'Issues',
      'Copy GitLab link',
    ])
    submenu.find(i => i.label === 'Pipelines')!.action!()
    assert.deepEqual(opened, [
      'https://git.example.com/gitlab/acme/backend/payments-api/-/pipelines',
    ])
  })

  it('keeps View on GitHub when the repository is not on GitLab', () => {
    const items = generateRepositoryListContextMenu({
      ...base,
      gitLabLinks: null,
      onOpenInBrowser: noop,
    })
    assert.ok(labels(items).includes('View on GitHub'))
    assert.ok(!labels(items).includes('Open on GitLab'))
  })
})
