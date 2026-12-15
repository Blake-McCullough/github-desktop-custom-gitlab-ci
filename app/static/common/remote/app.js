// GitHub Desktop Custom — remote access page for phones.
//
// Plain JavaScript with no build step, so the server can serve it as is under
// a strict content security policy (no inline scripts or styles). Talks to
// the app's /api endpoints with the key it got when it was paired.
'use strict'
;(function () {
  var TokenKey = 'gdc-remote-token'
  var DeviceKey = 'gdc-remote-device'
  var RefreshMs = 15000

  var app = document.getElementById('app')
  var toastEl = document.getElementById('toast')
  var state = {
    token: readStorage(TokenKey),
    device: readStorage(DeviceKey),
    computer: null,
    repos: null,
    groups: [],
    filter: '',
    repo: null, // details of the open repository
    selected: null, // Set of paths chosen for the next commit
    busy: null, // name of the action running, e.g. 'push'
    error: null,
    sheet: null, // the open bottom sheet, if any
  }
  var refreshTimer = null
  var lastRepoId = null

  // ----- helpers -------------------------------------------------------

  function readStorage(key) {
    try {
      return localStorage.getItem(key)
    } catch (e) {
      return null
    }
  }

  function writeStorage(key, value) {
    try {
      if (value === null) {
        localStorage.removeItem(key)
      } else {
        localStorage.setItem(key, value)
      }
    } catch (e) {}
  }

  /** Make an element: h('div', { class: 'x', onclick: fn }, child, ...) */
  function h(tag, attrs) {
    var el = document.createElement(tag)
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key]
        if (value === undefined || value === null || value === false) {
          return
        }
        if (key.indexOf('on') === 0) {
          el.addEventListener(key.substring(2), value)
        } else if (key === 'class') {
          el.className = value
        } else if (key === 'text') {
          el.textContent = value
        } else if (value === true) {
          el.setAttribute(key, '')
        } else {
          el.setAttribute(key, String(value))
        }
      })
    }
    for (var i = 2; i < arguments.length; i++) {
      append(el, arguments[i])
    }
    return el
  }

  function append(el, child) {
    if (child === undefined || child === null || child === false) {
      return
    }
    if (Array.isArray(child)) {
      child.forEach(function (c) {
        append(el, c)
      })
    } else if (typeof child === 'string' || typeof child === 'number') {
      el.appendChild(document.createTextNode(String(child)))
    } else {
      el.appendChild(child)
    }
  }

  var IconPaths = {
    branch:
      'M9.5 3.25a2.25 2.25 0 1 1 3 2.122V6A2.5 2.5 0 0 1 10 8.5H6a1 1 0 0 0-1 1v1.128a2.251 2.251 0 1 1-1.5 0V5.372a2.25 2.25 0 1 1 1.5 0v1.836A2.493 2.493 0 0 1 6 7h4a1 1 0 0 0 1-1v-.628A2.25 2.25 0 0 1 9.5 3.25Zm-6 0a.75.75 0 1 0 1.5 0 .75.75 0 0 0-1.5 0Zm8.25-.75a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5ZM4.25 12a.75.75 0 1 0 0 1.5.75.75 0 0 0 0-1.5Z',
    up: 'M3.47 7.78a.75.75 0 0 1 0-1.06l4.25-4.25a.75.75 0 0 1 1.06 0l4.25 4.25a.751.751 0 0 1-.018 1.042.751.751 0 0 1-1.042.018L9 4.81v7.44a.75.75 0 0 1-1.5 0V4.81L4.53 7.78a.75.75 0 0 1-1.06 0Z',
    down: 'M13.03 8.22a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06 0L3.47 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018l2.97 2.97V3.75a.75.75 0 0 1 1.5 0v7.44l2.97-2.97a.75.75 0 0 1 1.06 0Z',
    sync: 'M1.705 8.005a.75.75 0 0 1 .834.656 5.5 5.5 0 0 0 9.592 2.97l-1.204-1.204a.25.25 0 0 1 .177-.427h3.646a.25.25 0 0 1 .25.25v3.646a.25.25 0 0 1-.427.177l-1.38-1.38A7.002 7.002 0 0 1 1.05 8.84a.75.75 0 0 1 .656-.834ZM8 2.5a5.487 5.487 0 0 0-4.131 1.869l1.204 1.204A.25.25 0 0 1 4.896 6H1.25A.25.25 0 0 1 1 5.75V2.104a.25.25 0 0 1 .427-.177l1.38 1.38A7.002 7.002 0 0 1 14.95 7.16a.75.75 0 0 1-1.49.178A5.5 5.5 0 0 0 8 2.5Z',
    back: 'M9.78 12.78a.75.75 0 0 1-1.06 0L4.47 8.53a.75.75 0 0 1 0-1.06l4.25-4.25a.751.751 0 0 1 1.042.018.751.751 0 0 1 .018 1.042L6.06 8l3.72 3.72a.75.75 0 0 1 0 1.06Z',
    check:
      'M13.78 4.22a.75.75 0 0 1 0 1.06l-7.25 7.25a.75.75 0 0 1-1.06 0L2.22 9.28a.751.751 0 0 1 .018-1.042.751.751 0 0 1 1.042-.018L6 10.94l6.72-6.72a.75.75 0 0 1 1.06 0Z',
    commit:
      'M11.93 8.5a4.002 4.002 0 0 1-7.86 0H.75a.75.75 0 0 1 0-1.5h3.32a4.002 4.002 0 0 1 7.86 0h3.32a.75.75 0 0 1 0 1.5Zm-1.43-.75a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0Z',
    repo: 'M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.249.249 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z',
    plus: 'M7.75 2a.75.75 0 0 1 .75.75V7h4.25a.75.75 0 0 1 0 1.5H8.5v4.25a.75.75 0 0 1-1.5 0V8.5H2.75a.75.75 0 0 1 0-1.5H7V2.75A.75.75 0 0 1 7.75 2Z',
    play: 'M8 0a8 8 0 1 1 0 16A8 8 0 0 1 8 0ZM1.5 8a6.5 6.5 0 1 0 13 0 6.5 6.5 0 0 0-13 0Zm4.879-2.773 4.264 2.559a.25.25 0 0 1 0 .428l-4.264 2.559A.25.25 0 0 1 6 10.559V5.442a.25.25 0 0 1 .379-.215Z',
    rocket:
      'M14.064 0h.186C15.216 0 16 .784 16 1.75v.186a8.752 8.752 0 0 1-2.564 6.186l-.458.459c-.314.314-.641.616-.979.904v3.207c0 .608-.315 1.172-.833 1.49l-2.774 1.707a.749.749 0 0 1-1.11-.418l-.954-3.102a1.214 1.214 0 0 1-.145-.125L3.754 9.816a1.218 1.218 0 0 1-.124-.145L.528 8.717a.749.749 0 0 1-.418-1.11l1.71-2.774A1.748 1.748 0 0 1 3.31 4h3.204c.288-.338.59-.665.904-.979l.459-.458A8.749 8.749 0 0 1 14.064 0ZM8.938 3.623h-.002l-.458.458c-.76.76-1.437 1.598-2.02 2.5l-1.5 2.317 2.143 2.143 2.317-1.5c.902-.583 1.74-1.26 2.499-2.02l.459-.458a7.25 7.25 0 0 0 2.123-5.127V1.75a.25.25 0 0 0-.25-.25h-.186a7.249 7.249 0 0 0-5.125 2.123ZM3.56 14.56c-.732.732-2.334 1.045-3.005 1.148a.234.234 0 0 1-.201-.064.234.234 0 0 1-.064-.201c.103-.671.416-2.273 1.15-3.003a1.502 1.502 0 1 1 2.12 2.12Zm6.94-3.935c-.088.06-.177.118-.266.175l-2.35 1.521.548 1.783 1.949-1.2a.25.25 0 0 0 .119-.213ZM3.678 8.116 5.2 5.766c.058-.09.117-.178.176-.266H3.309a.25.25 0 0 0-.213.119l-1.2 1.95ZM12 5a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
    alert:
      'M6.457 1.047c.659-1.234 2.427-1.234 3.086 0l6.082 11.378A1.75 1.75 0 0 1 14.082 15H1.918a1.75 1.75 0 0 1-1.543-2.575Zm1.763.707a.25.25 0 0 0-.44 0L1.698 13.132a.25.25 0 0 0 .22.368h12.164a.25.25 0 0 0 .22-.368Zm.53 3.996v2.5a.75.75 0 0 1-1.5 0v-2.5a.75.75 0 0 1 1.5 0ZM9 11a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z',
  }

  function icon(name, extraClass) {
    var ns = 'http://www.w3.org/2000/svg'
    var svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('viewBox', '0 0 16 16')
    svg.setAttribute('width', '16')
    svg.setAttribute('height', '16')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('class', 'icon' + (extraClass ? ' ' + extraClass : ''))
    var path = document.createElementNS(ns, 'path')
    path.setAttribute('d', IconPaths[name])
    svg.appendChild(path)
    return svg
  }

  function plural(n, word) {
    return n + ' ' + word + (n === 1 ? '' : 's')
  }

  function timeAgo(ms) {
    var s = Math.round((Date.now() - ms) / 1000)
    if (s < 60) return 'just now'
    var m = Math.round(s / 60)
    if (m < 60) return m + ' min ago'
    var hr = Math.round(m / 60)
    if (hr < 24) return hr + ' h ago'
    var d = Math.round(hr / 24)
    if (d < 30) return d + ' d ago'
    return new Date(ms).toLocaleDateString()
  }

  var toastTimer = null
  function toast(message, kind) {
    toastEl.textContent = message
    toastEl.className = 'show' + (kind ? ' ' + kind : '')
    clearTimeout(toastTimer)
    toastTimer = setTimeout(function () {
      toastEl.className = ''
    }, 3500)
  }

  function guessDeviceName() {
    var ua = navigator.userAgent
    if (/iPad/.test(ua)) return 'iPad'
    if (/iPhone/.test(ua)) return 'iPhone'
    var m = /Android[^;]*;\s*([^;)]+?)(?:\sBuild|\))/.exec(ua)
    if (m && m[1] && m[1].length < 40 && !/^(K|wv)$/.test(m[1])) return m[1]
    if (/Android/.test(ua)) return 'Android phone'
    return 'Phone'
  }

  // ----- API -----------------------------------------------------------

  function api(method, path, body) {
    var headers = { Accept: 'application/json' }
    if (state.token) {
      headers.Authorization = 'Bearer ' + state.token
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
    }
    return fetch('/api' + path, {
      method: method,
      headers: headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    })
      .catch(function () {
        var err = new Error(
          "Can't reach the computer. Check it's on, the app is open, and you're on the same network."
        )
        err.offline = true
        throw err
      })
      .then(function (res) {
        return res
          .json()
          .catch(function () {
            return {}
          })
          .then(function (data) {
            if (res.status === 401 && data.needsPairing) {
              forget()
              throw new Error(data.error || 'Pair this phone again.')
            }
            if (!res.ok) {
              var err = new Error(data.error || 'Something went wrong.')
              err.status = res.status
              err.data = data
              throw err
            }
            return data
          })
      })
  }

  function forget() {
    state.token = null
    state.device = null
    state.repos = null
    state.repo = null
    writeStorage(TokenKey, null)
    writeStorage(DeviceKey, null)
    stopRefresh()
    render()
  }

  // ----- routing -------------------------------------------------------

  function route() {
    var hash = location.hash || ''
    var pair = /^#pair=([A-Za-z0-9-]+)/.exec(hash)
    if (pair) {
      return { view: 'pair', code: pair[1] }
    }
    if (!state.token) {
      return { view: 'pair', code: '' }
    }
    var repo = /^#\/repo\/(\d+)/.exec(hash)
    if (repo) {
      return { view: 'repo', id: Number(repo[1]) }
    }
    return { view: 'list' }
  }

  function go(hash) {
    if (location.hash !== hash) {
      location.hash = hash
    } else {
      onRoute()
    }
  }

  function onRoute() {
    var r = route()
    state.error = null
    state.sheet = null
    if (r.view === 'repo') {
      if (lastRepoId !== r.id) {
        state.repo = null
        state.selected = null
      }
      lastRepoId = r.id
      loadRepo(r.id)
    } else {
      lastRepoId = null
      state.repo = null
      if (r.view === 'list') {
        loadRepos()
      }
    }
    render()
    window.scrollTo(0, 0)
  }

  // ----- data ----------------------------------------------------------

  function loadSession() {
    return api('GET', '/session').then(function (data) {
      state.computer = data.computer
      state.device = data.device.name
      writeStorage(DeviceKey, data.device.name)
    })
  }

  function loadRepos(quiet) {
    return api('GET', '/repos')
      .then(function (data) {
        state.repos = data.repositories
        state.groups = data.groups
        if (!quiet) state.error = null
        render()
      })
      .catch(function (e) {
        state.error = e.message
        render()
      })
  }

  function loadRepo(id, quiet) {
    return api('GET', '/repos/' + id)
      .then(function (data) {
        setRepo(data)
        if (!quiet) state.error = null
        render()
      })
      .catch(function (e) {
        state.error = e.message
        render()
      })
  }

  /** Keep the commit selection when the file list refreshes. */
  function setRepo(data) {
    var before = state.repo
    state.repo = data
    var paths = data.files.map(function (f) {
      return f.path
    })
    if (state.selected === null || !before || before.id !== data.id) {
      state.selected = new Set(paths)
    } else {
      var known = new Set(
        before.files.map(function (f) {
          return f.path
        })
      )
      var next = new Set()
      paths.forEach(function (p) {
        // New files start selected; others keep their choice.
        if (!known.has(p) || state.selected.has(p)) next.add(p)
      })
      state.selected = next
    }
  }

  function startRefresh() {
    stopRefresh()
    refreshTimer = setInterval(function () {
      if (document.hidden || state.busy || state.sheet) return
      // Don't redraw under someone typing a commit message.
      var active = document.activeElement
      if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && active.id !== 'repo-filter') return
      var r = route()
      if (r.view === 'list') loadRepos(true)
      else if (r.view === 'repo') loadRepo(r.id, true)
    }, RefreshMs)
  }

  function stopRefresh() {
    if (refreshTimer !== null) {
      clearInterval(refreshTimer)
      refreshTimer = null
    }
  }

  /** Run an action, showing progress and the result. */
  function act(name, method, path, body) {
    if (state.busy) return Promise.resolve()
    state.busy = name
    state.error = null
    render()
    return api(method, path, body)
      .then(function (data) {
        state.busy = null
        if (data.repository) setRepo(data.repository)
        if (data.message) toast(data.message, 'ok')
        render()
        return data
      })
      .catch(function (e) {
        state.busy = null
        render()
        throw e
      })
  }

  function showError(e) {
    state.error = e.message
    render()
  }

  // ----- actions -------------------------------------------------------

  function doFetch() {
    act('fetch', 'POST', '/repos/' + state.repo.id + '/fetch').catch(showError)
  }

  function doPull() {
    act('pull', 'POST', '/repos/' + state.repo.id + '/pull').catch(showError)
  }

  function doPush(force) {
    act(force ? 'force' : 'push', 'POST', '/repos/' + state.repo.id + '/push', {
      force: !!force,
    }).catch(function (e) {
      var needs = e.data && e.data.needs
      if (needs === 'pull') {
        openSheet({
          title: 'Pull first?',
          text: e.message,
          actions: [{ label: 'Pull', primary: true, run: doPull }],
        })
      } else if (needs === 'pull-or-force') {
        openSheet({
          title: 'The branch has diverged',
          text: e.message,
          actions: [
            { label: 'Pull', primary: true, run: doPull },
            {
              label: 'Force push',
              danger: true,
              run: function () {
                confirmForcePush()
              },
            },
          ],
        })
      } else {
        showError(e)
      }
    })
  }

  function confirmForcePush() {
    openSheet({
      title: 'Force push ' + state.repo.branch + '?',
      text:
        'This replaces the remote branch with yours. Commits others pushed that you haven’t pulled will be lost from it.',
      actions: [
        {
          label: 'Force push',
          danger: true,
          run: function () {
            doPush(true)
          },
        },
      ],
    })
  }

  function doCommit(summary, description) {
    var paths = Array.from(state.selected)
    return act('commit', 'POST', '/repos/' + state.repo.id + '/commit', {
      summary: summary,
      description: description,
      paths: paths,
    })
  }

  function doCheckout(branch) {
    closeSheet()
    act('checkout', 'POST', '/repos/' + state.repo.id + '/checkout', {
      branch: branch,
    }).catch(showError)
  }

  function doCreateBranch(name) {
    return act('branch', 'POST', '/repos/' + state.repo.id + '/branches', {
      name: name,
    })
  }

  // ----- sheets --------------------------------------------------------

  function openSheet(sheet) {
    state.sheet = sheet
    render()
  }

  function closeSheet() {
    state.sheet = null
    render()
  }

  function renderSheet() {
    var sheet = state.sheet
    if (!sheet) return null
    var body = sheet.render
      ? sheet.render()
      : [
          sheet.text ? h('p', { class: 'sheet-text', text: sheet.text }) : null,
          h(
            'div',
            { class: 'sheet-actions' },
            sheet.actions.map(function (a) {
              return h('button', {
                class:
                  'btn' +
                  (a.primary ? ' primary' : '') +
                  (a.danger ? ' danger' : ''),
                text: a.label,
                onclick: function () {
                  closeSheet()
                  a.run()
                },
              })
            }),
            h('button', { class: 'btn', text: 'Cancel', onclick: closeSheet })
          ),
        ]
    return h(
      'div',
      {
        class: 'sheet-backdrop',
        onclick: function (e) {
          if (e.target === e.currentTarget) closeSheet()
        },
      },
      h(
        'div',
        {
          class: 'sheet' + (sheet.full ? ' full' : ''),
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': sheet.title,
        },
        h('div', { class: 'sheet-handle' }),
        h('h2', { class: 'sheet-title', text: sheet.title }),
        body
      )
    )
  }

  function openBranches() {
    var repo = state.repo
    var data = null
    var error = null
    var filter = ''
    var sheet = {
      title: 'Branches',
      render: function () {
        var input = h('input', {
          class: 'input',
          id: 'branch-filter',
          type: 'search',
          placeholder: 'Filter or name a new branch',
          value: filter,
          autocapitalize: 'off',
          autocorrect: 'off',
          spellcheck: 'false',
          oninput: function (e) {
            filter = e.target.value
            renderList()
          },
        })
        var list = h('div', { class: 'branch-list' })
        function renderList() {
          list.textContent = ''
          if (error) {
            append(list, h('p', { class: 'error-text', text: error }))
            return
          }
          if (!data) {
            append(list, h('p', { class: 'muted', text: 'Loading…' }))
            return
          }
          var f = filter.trim().toLowerCase()
          var match = function (b) {
            return b.name.toLowerCase().indexOf(f) !== -1
          }
          var local = data.local.filter(match)
          var remote = data.remote.filter(match)
          var exact = data.local.some(function (b) {
            return b.name === filter.trim()
          })
          if (f && !exact) {
            append(
              list,
              h(
                'button',
                {
                  class: 'branch-row create',
                  onclick: function () {
                    var name = filter.trim()
                    closeSheet()
                    doCreateBranch(name).catch(function (e) {
                      if (e.data && e.data.suggestion) {
                        filter = e.data.suggestion
                        openSheet(sheet)
                        toast(e.message, 'error')
                      } else {
                        showError(e)
                      }
                    })
                  },
                },
                icon('plus'),
                h(
                  'span',
                  null,
                  'Create ',
                  h('strong', { text: filter.trim() }),
                  ' from ',
                  repo.branch || 'HEAD'
                )
              )
            )
          }
          if (local.length) {
            append(list, h('div', { class: 'list-heading', text: 'Local' }))
            local.forEach(function (b) {
              var current = b.name === data.current
              append(
                list,
                h(
                  'button',
                  {
                    class: 'branch-row' + (current ? ' current' : ''),
                    disabled: current,
                    onclick: function () {
                      doCheckout(b.name)
                    },
                  },
                  icon(current ? 'check' : 'branch'),
                  h('span', { class: 'branch-name', text: b.name }),
                  b.upstream
                    ? null
                    : h('span', { class: 'tag', text: 'not published' })
                )
              )
            })
          }
          if (remote.length) {
            append(list, h('div', { class: 'list-heading', text: 'Remote' }))
            remote.forEach(function (b) {
              append(
                list,
                h(
                  'button',
                  {
                    class: 'branch-row',
                    onclick: function () {
                      doCheckout(b.name)
                    },
                  },
                  icon('branch'),
                  h('span', { class: 'branch-name', text: b.name })
                )
              )
            })
          }
          if (!local.length && !remote.length && !f) {
            append(list, h('p', { class: 'muted', text: 'No branches.' }))
          }
        }
        renderList()
        return [input, list]
      },
    }
    openSheet(sheet)
    api('GET', '/repos/' + repo.id + '/branches')
      .then(function (d) {
        data = d
      })
      .catch(function (e) {
        error = e.message
      })
      .then(function () {
        if (state.sheet === sheet) render()
      })
  }

  // ----- views ---------------------------------------------------------

  function renderPair(code) {
    var codeInput = h('input', {
      class: 'input code-input',
      id: 'pair-code',
      value: code ? code.replace(/^(.{4})(.{4})$/, '$1-$2') : '',
      placeholder: 'ABCD-EFGH',
      autocapitalize: 'characters',
      autocomplete: 'one-time-code',
      autocorrect: 'off',
      spellcheck: 'false',
      inputmode: 'text',
      maxlength: '12',
    })
    var nameInput = h('input', {
      class: 'input',
      id: 'pair-name',
      value: guessDeviceName(),
      maxlength: '60',
    })
    var message = h('p', { class: 'error-text', role: 'alert' })
    var button = h('button', { class: 'btn primary wide', type: 'submit', text: 'Pair' })

    var form = h(
      'form',
      {
        class: 'pair-form',
        onsubmit: function (e) {
          e.preventDefault()
          button.disabled = true
          button.textContent = 'Pairing…'
          message.textContent = ''
          api('POST', '/pair', { code: codeInput.value, name: nameInput.value })
            .then(function (data) {
              state.token = data.token
              state.device = data.device.name
              writeStorage(TokenKey, data.token)
              writeStorage(DeviceKey, data.device.name)
              history.replaceState(null, '', '/')
              toast('Paired as ' + data.device.name, 'ok')
              start()
            })
            .catch(function (err) {
              button.disabled = false
              button.textContent = 'Pair'
              message.textContent = err.message
            })
        },
      },
      h('label', { for: 'pair-code', text: 'Pairing code' }),
      codeInput,
      h('label', { for: 'pair-name', text: 'Name for this phone' }),
      nameInput,
      message,
      button
    )

    return h(
      'main',
      { class: 'pair' },
      h('img', { class: 'pair-logo', src: '/icon-192.png', alt: '' }),
      h('h1', { text: 'Pair with GitHub Desktop Custom' }),
      h('p', {
        class: 'muted',
        text: code
          ? 'Check the name, then tap Pair.'
          : 'On the computer, open Options → Remote access and choose “Pair a phone”. Then scan the QR code, or type the code shown there.',
      }),
      form
    )
  }

  function header(title, back, extra) {
    return h(
      'header',
      { class: 'topbar' },
      back
        ? h(
            'button',
            {
              class: 'icon-btn',
              'aria-label': 'Back to repositories',
              onclick: function () {
                go('#/')
              },
            },
            icon('back')
          )
        : h('img', { class: 'topbar-logo', src: '/icon-192.png', alt: '' }),
      h('div', { class: 'topbar-title' }, title),
      extra || null
    )
  }

  function badge(kind, text, iconName) {
    return h('span', { class: 'badge ' + kind }, iconName ? icon(iconName) : null, text)
  }

  function errorBanner() {
    if (!state.error) return null
    return h(
      'div',
      { class: 'banner error', role: 'alert' },
      icon('alert'),
      h('span', { text: state.error }),
      h('button', {
        class: 'banner-close',
        'aria-label': 'Dismiss',
        text: '×',
        onclick: function () {
          state.error = null
          render()
        },
      })
    )
  }

  function renderList() {
    var refresh = h(
      'button',
      {
        class: 'icon-btn',
        'aria-label': 'Refresh',
        onclick: function () {
          loadRepos()
        },
      },
      icon('sync')
    )
    var content
    if (state.repos === null) {
      content = h('p', { class: 'muted center', text: 'Loading…' })
    } else {
      var f = state.filter.trim().toLowerCase()
      var repos = state.repos.filter(function (r) {
        return (
          !f ||
          r.name.toLowerCase().indexOf(f) !== -1 ||
          (r.branch || '').toLowerCase().indexOf(f) !== -1
        )
      })
      var sections = []
      var current = undefined
      var section = null
      repos.forEach(function (r) {
        if (r.group !== current || section === null) {
          current = r.group
          section = h('section', { class: 'group' })
          var title = h(
            'h2',
            { class: 'group-title' },
            r.groupColor ? h('span', { class: 'group-dot group-' + colorClass(r.groupColor) }) : null,
            r.group || (state.groups.length ? 'Other' : 'Repositories')
          )
          append(section, title)
          sections.push(section)
        }
        append(section, renderRepoRow(r))
      })
      content = sections.length
        ? sections
        : h('p', { class: 'muted center', text: f ? 'No matches.' : 'No repositories in the app yet.' })
    }

    return h(
      'main',
      null,
      header(
        h('span', null, h('strong', { text: 'Repositories' }), state.computer ? h('span', { class: 'sub', text: 'on ' + state.computer }) : null),
        false,
        refresh
      ),
      errorBanner(),
      h('div', { class: 'search' },
        h('input', {
          class: 'input',
          type: 'search',
          placeholder: 'Filter repositories',
          'aria-label': 'Filter repositories',
          value: state.filter,
          id: 'repo-filter',
          oninput: function (e) {
            state.filter = e.target.value
            render()
          },
        })
      ),
      content,
      renderFooter()
    )
  }

  // Map the sidebar's group colours to a fixed set of classes (the page's
  // security policy doesn't allow inline styles).
  var GroupColors = [
    ['red', [218, 54, 51]],
    ['orange', [219, 109, 40]],
    ['yellow', [212, 167, 44]],
    ['green', [46, 160, 67]],
    ['teal', [32, 145, 145]],
    ['blue', [47, 129, 247]],
    ['purple', [137, 87, 229]],
    ['pink', [219, 97, 162]],
    ['gray', [110, 118, 129]],
  ]
  function colorClass(hex) {
    var m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '')
    if (!m) return 'gray'
    var rgb = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)]
    var best = 'gray'
    var bestDist = Infinity
    GroupColors.forEach(function (c) {
      var d = 0
      for (var i = 0; i < 3; i++) d += Math.pow(c[1][i] - rgb[i], 2)
      if (d < bestDist) {
        bestDist = d
        best = c[0]
      }
    })
    return best
  }

  function renderRepoRow(r) {
    var badges = []
    if (r.ahead) badges.push(badge('ahead', String(r.ahead), 'up'))
    if (r.behind) badges.push(badge('behind', String(r.behind), 'down'))
    if (r.changedFiles) badges.push(badge('changes', String(r.changedFiles)))
    if (r.pipelineStatus) {
      badges.push(h('span', { class: 'pipeline-dot ' + statusKind(r.pipelineStatus), title: 'Pipeline ' + statusLabel(r.pipelineStatus), 'aria-label': 'Pipeline ' + statusLabel(r.pipelineStatus) }))
    }
    return h(
      'a',
      { class: 'repo-row' + (r.missing ? ' missing' : ''), href: '#/repo/' + r.id },
      h('div', { class: 'repo-row-main' },
        h('div', { class: 'repo-name', text: r.name }),
        h('div', { class: 'repo-branch' },
          r.missing ? 'Missing on the computer' : r.branch ? [icon('branch'), ' ', r.branch] : 'Detached HEAD'
        )
      ),
      h('div', { class: 'repo-badges' }, badges)
    )
  }

  function renderRepo() {
    var repo = state.repo
    var r = route()
    var listed = (state.repos || []).filter(function (x) {
      return x.id === r.id
    })[0]
    var title = repo ? repo.name : listed ? listed.name : 'Repository'

    if (!repo) {
      return h('main', null, header(h('strong', { text: title }), true), errorBanner(),
        state.error ? null : h('p', { class: 'muted center', text: 'Loading…' }))
    }

    var busy = state.busy
    var label = function (name, idle, running) {
      return busy === name ? running : idle
    }

    var branchButton = h(
      'button',
      { class: 'branch-button', onclick: openBranches, disabled: !!busy },
      icon('branch'),
      h('span', { class: 'branch-name', text: repo.branch || 'Detached HEAD' }),
      h('span', { class: 'chevron', text: '▾' })
    )

    var status = repo.upstream
      ? repo.ahead || repo.behind
        ? [repo.ahead ? plural(repo.ahead, 'commit') + ' to push' : null, repo.ahead && repo.behind ? ' · ' : null, repo.behind ? plural(repo.behind, 'commit') + ' to pull' : null]
        : 'Up to date with ' + repo.upstream
      : repo.branch
      ? 'Not published yet'
      : ''

    var actions = h(
      'div',
      { class: 'actions' },
      h('button', { class: 'btn', disabled: !!busy, onclick: doFetch }, icon('sync'), label('fetch', 'Fetch', 'Fetching…')),
      h('button', { class: 'btn' + (repo.behind ? ' primary' : ''), disabled: !!busy || !repo.branch || !repo.upstream, onclick: doPull },
        icon('down'), label('pull', 'Pull', 'Pulling…'), repo.behind ? h('span', { class: 'count', text: String(repo.behind) }) : null),
      h('button', { class: 'btn' + (repo.ahead && !repo.behind ? ' primary' : ''), disabled: !!busy || !repo.branch, onclick: function () { doPush(false) } },
        icon('up'),
        busy === 'force' ? 'Force pushing…' : label('push', repo.upstream ? 'Push' : 'Publish', repo.upstream ? 'Pushing…' : 'Publishing…'),
        repo.ahead ? h('span', { class: 'count', text: String(repo.ahead) }) : null)
    )

    var warning = null
    if (repo.inProgress || repo.conflicted) {
      warning = h('div', { class: 'banner warn' }, icon('alert'),
        h('span', { text: repo.conflicted ? 'There are conflicts. Resolve them on the computer.' : 'A ' + repo.inProgress + ' is in progress. Finish it on the computer.' }))
    }

    return h(
      'main',
      null,
      header(h('strong', { text: title }), true),
      errorBanner(),
      h('section', { class: 'card' },
        branchButton,
        h('p', { class: 'status-line' }, status),
        actions
      ),
      warning,
      renderPipeline(repo),
      renderChanges(repo),
      renderCommits(repo),
      renderFooter()
    )
  }

  function renderChanges(repo) {
    var files = repo.files
    if (!files.length) {
      return h('section', { class: 'card' }, h('h2', { class: 'card-title', text: 'Changes' }),
        h('p', { class: 'muted', text: 'No uncommitted changes.' }))
    }
    var selected = state.selected
    var allChecked = files.every(function (f) { return selected.has(f.path) })

    var list = h('ul', { class: 'file-list' }, files.map(function (f) {
      var id = 'f-' + btoa(unescape(encodeURIComponent(f.path))).replace(/[^A-Za-z0-9]/g, '')
      var slash = f.path.lastIndexOf('/')
      return h('li', { class: 'file' },
        h('input', {
          type: 'checkbox', id: id, checked: selected.has(f.path), disabled: f.status === 'conflicted' || !!state.busy,
          onchange: function (e) {
            if (e.target.checked) selected.add(f.path)
            else selected.delete(f.path)
            render()
          },
        }),
        h('label', { for: id },
          h('span', { class: 'file-status ' + f.status, title: f.status, text: f.status.charAt(0).toUpperCase() }),
          h('span', { class: 'file-path' },
            slash === -1 ? null : h('span', { class: 'file-dir', text: f.path.substring(0, slash + 1) }),
            h('span', { class: 'file-base', text: f.path.substring(slash + 1) }),
            f.oldPath ? h('span', { class: 'file-dir', text: ' (from ' + f.oldPath + ')' }) : null
          )
        )
      )
    }))

    var summary = h('input', { class: 'input', id: 'commit-summary', placeholder: 'Summary (required)', maxlength: '200', autocomplete: 'off' })
    var description = h('textarea', { class: 'input', id: 'commit-description', placeholder: 'Description', rows: '3' })
    var count = selected.size
    var commitButton = h('button', { class: 'btn primary wide', type: 'submit', disabled: !!state.busy || count === 0 },
      icon('commit'), state.busy === 'commit' ? 'Committing…' : 'Commit ' + plural(count, 'file') + ' to ' + (repo.branch || 'HEAD'))

    // Keep what was typed across re-renders.
    var draft = state.commitDraft || { summary: '', description: '' }
    summary.value = draft.summary
    description.value = draft.description
    summary.addEventListener('input', function () { draft.summary = summary.value; state.commitDraft = draft })
    description.addEventListener('input', function () { draft.description = description.value; state.commitDraft = draft })

    var form = h('form', {
      class: 'commit-form',
      onsubmit: function (e) {
        e.preventDefault()
        if (!summary.value.trim()) {
          summary.focus()
          toast('Enter a summary for the commit.', 'error')
          return
        }
        doCommit(summary.value, description.value).then(function () {
          state.commitDraft = null
          render()
        }).catch(showError)
      },
    }, summary, description, commitButton)

    return h('section', { class: 'card' },
      h('div', { class: 'card-title-row' },
        h('h2', { class: 'card-title', text: 'Changes' }),
        h('label', { class: 'select-all' },
          h('input', { type: 'checkbox', checked: allChecked, disabled: !!state.busy, onchange: function (e) {
            files.forEach(function (f) { if (f.status !== 'conflicted') { if (e.target.checked) selected.add(f.path); else selected.delete(f.path) } })
            render()
          } }), ' All')
      ),
      list,
      form
    )
  }

  // ----- pipelines -----------------------------------------------------

  var StatusLabels = {
    success: 'Passed',
    failed: 'Failed',
    running: 'Running',
    pending: 'Pending',
    created: 'Created',
    preparing: 'Preparing',
    waiting_for_resource: 'Waiting',
    scheduled: 'Scheduled',
    manual: 'Manual',
    canceled: 'Cancelled',
    skipped: 'Skipped',
  }

  function statusLabel(status) {
    return StatusLabels[status] || status
  }

  /** Colour group for a GitLab status. */
  function statusKind(status) {
    switch (status) {
      case 'success':
        return 'success'
      case 'failed':
        return 'failed'
      case 'running':
        return 'running'
      case 'pending':
      case 'created':
      case 'preparing':
      case 'waiting_for_resource':
      case 'scheduled':
        return 'pending'
      default:
        return 'neutral'
    }
  }

  var ActionLabels = { play: 'Run', retry: 'Retry', cancel: 'Cancel job' }

  function setPipeline(pipeline) {
    if (state.repo) {
      state.repo.pipeline = pipeline
    }
  }

  function refreshPipeline() {
    if (state.busy) return
    state.busy = 'pipeline'
    render()
    api('GET', '/repos/' + state.repo.id + '/pipeline')
      .then(function (data) {
        setPipeline(data.pipeline)
      })
      .catch(showError)
      .then(function () {
        state.busy = null
        render()
      })
  }

  function runJob(job, action) {
    closeSheet()
    act('job', 'POST', '/repos/' + state.repo.id + '/jobs/' + job.id + '/' + action)
      .then(function (data) {
        if (data && data.pipeline) {
          setPipeline(data.pipeline)
          render()
        }
      })
      .catch(showError)
  }

  function retryPipeline() {
    act('job', 'POST', '/repos/' + state.repo.id + '/pipeline/retry')
      .then(function (data) {
        if (data && data.pipeline) {
          setPipeline(data.pipeline)
          render()
        }
      })
      .catch(showError)
  }

  function openJob(job) {
    openSheet({
      title: job.name,
      render: function () {
        return [
          h('p', { class: 'sheet-text' },
            h('span', { class: 'status-pill ' + statusKind(job.status), text: statusLabel(job.status) }),
            job.stage ? ' \u00b7 stage ' + job.stage : null),
          h('div', { class: 'sheet-actions' },
            job.actions.map(function (action) {
              return h('button', {
                class: 'btn' + (action === 'cancel' ? ' danger' : ' primary'),
                onclick: function () { runJob(job, action) },
              }, icon(action === 'cancel' ? 'alert' : action === 'play' ? 'play' : 'sync'), ActionLabels[action] || action)
            }),
            h('button', { class: 'btn', onclick: function () { openLog(job) } }, 'View log'),
            h('button', { class: 'btn', text: 'Close', onclick: closeSheet })
          ),
        ]
      },
    })
  }

  function openLog(job) {
    var text = null
    var error = null
    var truncated = false
    var sheet = {
      title: job.name + ' log',
      full: true,
      render: function () {
        var pre = h('pre', { class: 'log' }, error ? '' : text === null ? 'Loading\u2026' : text || '(The log is empty.)')
        if (text !== null) {
          requestAnimationFrame(function () { pre.scrollTop = pre.scrollHeight })
        }
        return [
          error ? h('p', { class: 'error-text', text: error }) : null,
          truncated ? h('p', { class: 'muted small', text: 'Showing the end of a long log.' }) : null,
          pre,
          h('div', { class: 'sheet-actions row' },
            h('button', { class: 'btn', onclick: load }, icon('sync'), 'Refresh'),
            h('button', { class: 'btn', text: 'Close', onclick: closeSheet })
          ),
        ]
      },
    }
    function load() {
      api('GET', '/repos/' + state.repo.id + '/jobs/' + job.id + '/log')
        .then(function (data) {
          text = data.text
          truncated = data.truncated
          error = null
        })
        .catch(function (e) {
          error = e.message
        })
        .then(function () {
          if (state.sheet === sheet) render()
        })
    }
    openSheet(sheet)
    load()
  }

  function renderPipeline(repo) {
    var p = repo.pipeline
    if (!p) return null
    var head = h('div', { class: 'card-title-row' },
      h('h2', { class: 'card-title' }, icon('rocket'), ' Pipeline', p.id ? h('span', { class: 'muted', text: ' #' + p.id }) : null),
      h('button', { class: 'icon-btn small', 'aria-label': 'Refresh pipeline', disabled: !!state.busy, onclick: refreshPipeline }, icon('sync'))
    )

    var body
    if (!p.status) {
      body = h('p', { class: 'muted', text: p.awaiting ? 'Waiting for GitLab to start a pipeline for the latest push\u2026' : p.error ? p.error : repo.upstream ? 'No pipeline for the latest pushed commit.' : 'Push the branch to run its pipeline.' })
    } else {
      // Jobs grouped by stage, in order.
      var stages = []
      var byStage = {}
      p.jobs.forEach(function (job) {
        var stage = job.stage || 'jobs'
        if (!byStage[stage]) {
          byStage[stage] = []
          stages.push(stage)
        }
        byStage[stage].push(job)
      })
      var failedCount = p.jobs.filter(function (j) { return j.status === 'failed' }).length
      body = [
        h('p', { class: 'pipeline-summary' },
          h('span', { class: 'status-pill ' + statusKind(p.status), text: statusLabel(p.status) }),
          p.sha ? h('code', { text: p.sha.substring(0, 8) }) : null,
          p.jobs.length ? h('span', { class: 'muted', text: plural(p.jobs.length, 'job') }) : null
        ),
        stages.map(function (stage) {
          return h('div', { class: 'stage' },
            h('div', { class: 'list-heading', text: stage }),
            byStage[stage].map(function (job) {
              return h('button', { class: 'job-row', onclick: function () { openJob(job) } },
                h('span', { class: 'pipeline-dot ' + statusKind(job.status) }),
                h('span', { class: 'job-name', text: job.name }),
                h('span', { class: 'job-status', text: statusLabel(job.status) }),
                job.actions.indexOf('play') !== -1 ? h('span', { class: 'tag', text: 'Run' }) : null
              )
            })
          )
        }),
        failedCount && p.id
          ? h('button', { class: 'btn wide', disabled: !!state.busy, onclick: retryPipeline }, icon('sync'), 'Retry ' + plural(failedCount, 'failed job'))
          : null,
      ]
    }
    return h('section', { class: 'card' }, head, body)
  }

  function renderCommits(repo) {
    if (!repo.commits || !repo.commits.length) return null
    return h('section', { class: 'card' },
      h('h2', { class: 'card-title', text: 'Recent commits' }),
      h('ul', { class: 'commit-list' }, repo.commits.map(function (c) {
        return h('li', null,
          h('div', { class: 'commit-summary', text: c.summary }),
          h('div', { class: 'commit-meta' }, h('code', { text: c.shortSha }), ' · ', c.author, ' · ', timeAgo(c.date))
        )
      }))
    )
  }

  function renderFooter() {
    return h('footer', { class: 'footer' },
      h('span', { text: state.device ? 'Paired as ' + state.device : '' }),
      h('button', { class: 'link', text: 'Unpair this phone', onclick: function () {
        openSheet({
          title: 'Unpair this phone?',
          text: 'You’ll need a new code from the computer to pair again. To remove it completely, also remove it in Options → Remote access.',
          actions: [{ label: 'Unpair', danger: true, run: forget }],
        })
      } })
    )
  }

  // ----- render --------------------------------------------------------

  function render() {
    // Remember focus and scroll so periodic refreshes don't disturb typing.
    var active = document.activeElement
    var activeId = active && active.id
    var selStart = active && 'selectionStart' in active ? active.selectionStart : null
    var scroll = window.scrollY

    var r = route()
    var view = r.view === 'pair' ? renderPair(r.code) : r.view === 'repo' ? renderRepo() : renderList()
    app.textContent = ''
    append(app, view)
    append(app, renderSheet())
    document.body.classList.toggle('sheet-open', !!state.sheet)

    if (activeId) {
      var el = document.getElementById(activeId)
      if (el && el !== document.activeElement && r.view !== 'pair') {
        el.focus()
        if (selStart !== null && 'setSelectionRange' in el) {
          try { el.setSelectionRange(selStart, selStart) } catch (e) {}
        }
      }
    }
    window.scrollTo(0, scroll)
  }

  function start() {
    if (!state.token) {
      render()
      return
    }
    loadSession().catch(function () {})
    startRefresh()
    onRoute()
  }

  window.addEventListener('hashchange', onRoute)
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && state.token) {
      var r = route()
      if (r.view === 'list') loadRepos(true)
      else if (r.view === 'repo') loadRepo(r.id, true)
    }
  })

  start()
})()
