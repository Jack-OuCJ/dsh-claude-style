/**
 * The workspace section in the shape of the host, stood for the specs that
 * judge the menu trigger over its heading: the header padding carries the label in
 * from the edge, and the list seat below makes the section one the view
 * feature dresses (#378). The section stands inside the sidebar slot, where
 * the engine marks the sidebar parts. The host's class names are assembled at
 * runtime so this file spells no mark.
 */
export async function mountSection(t) {
  await t.page.evaluate(async () => {
    const suffix = 'w1_1'
    const cls = (name) => '_' + name + '_' + suffix
    const root = document.createElement('div')
    root.className = cls('root')
    const header = document.createElement('div')
    header.className = cls('sectionHeader')
    header.style.paddingLeft = '11px'
    const label = document.createElement('span')
    label.className = cls('sectionLabel') + ' ' + cls('wide')
    label.textContent = 'Workspaces'
    header.appendChild(label)
    const list = document.createElement('div')
    list.setAttribute('role', 'tree')
    list.className = cls('listArea')
    root.append(header, list)
    document.querySelector('[data-slot="sidebar"]').appendChild(root)
    window.dispatchEvent(new Event('resize'))
    await document.fonts?.ready
  })
  await t.settle()
}

/** The new host's list-seat marker stays mounted even without a visible Projects heading. */
export async function mountNativeSections(t) {
  await t.page.evaluate(({ sidebarSelector, sectionsAttribute, searchAttribute }) => {
    const cls = (name) => '_' + name + '_w1_1'
    const root = document.createElement('div')
    root.className = cls('root')
    const search = document.createElement('div')
    search.setAttribute(searchAttribute, '')
    search.className = cls('sectionHeader')
    const slot = document.createElement('div')
    slot.className = cls('searchSlot')
    const input = document.createElement('input')
    input.tabIndex = -1
    slot.append(input)
    search.append(slot)
    const list = document.createElement('div')
    list.setAttribute(sectionsAttribute, '')
    list.className = cls('listArea')
    root.append(search, list)
    document.querySelector(sidebarSelector).append(root)
  }, {
    sidebarSelector: t.host('shell.sidebar-slot'),
    sectionsAttribute: t.host.attribute('sidebar.native-sections'),
    searchAttribute: t.host.attribute('sidebar.search-row'),
  })
  await t.settle()
}

export function readNativeView(t) {
  return t.page.evaluate(() => ({ ...window.__dshSmokeHost.workspaceViewStore.getSnapshot() }))
}

/** Seed the only legacy record that distinguishes a theme-forced flat view from a reader's flat view. */
export async function restartWithLegacyDateBackup(t) {
  await t.page.evaluate(() => {
    window.__dispose()
    window.__dshSmokeHost.workspaceViewStore.actions.setGroupBy('flat')
    localStorage.setItem('dsh-claude-group-before-date-view', 'workspace-tree')
    window.__skin.apply(window.__ctx)
  })
  await t.settle()
}

export async function setNativeView(t, groupBy, archivedFilter) {
  await t.page.evaluate(([group, filter]) => {
    const { actions } = window.__dshSmokeHost.workspaceViewStore
    actions.setGroupBy(group)
    actions.setArchivedFilter(filter)
    window.dispatchEvent(new Event('resize'))
  }, [groupBy, archivedFilter])
  await t.settle()
}

/** Stand-in host menu service and two rows the real host would expose to it. */
export async function setupArchiveMenu(t) {
  await t.page.evaluate(({ sidebar, list, rowKey }) => {
    const get = window.__ctx.get.bind(window.__ctx)
    const workspaces = get('workspaces').list
    const snapshot = workspaces.getSnapshot.bind(workspaces)
    let archivedSessions = ['archived', 'another', 'child']
    workspaces.getSnapshot = () => ({ ...snapshot(), archivedSessionIds: archivedSessions })
    const sessions = get('sessions').list
    const summaries = sessions.getSnapshot.bind(sessions)
    const summary = (id, origin = 'session') => ({ id, origin, displayTitle: id, updatedAt: 0 })
    sessions.getSnapshot = () => {
      const current = summaries()
      return { ...current, byId: { ...current.byId, archived: summary('archived'), another: summary('another'), child: summary('child', 'subagent') } }
    }
    let contribution
    let action
    const menus = {
      register(next) {
        contribution = next
        return () => { contribution = undefined }
      },
    }
    window.__ctx.get = name => name === 'contextMenus' ? menus : get(name)
    const slot = document.querySelector(sidebar)
    const outside = document.createElement('button')
    outside.textContent = 'Outside sidebar'
    document.body.append(outside)
    window.__archiveMenu = {
      addRows() {
        const seat = slot.querySelector(list)
        for (const id of ['archived', 'ordinary', 'child']) {
          const row = document.createElement('div')
          row.tabIndex = 0
          row.setAttribute(rowKey, `session:${id}`)
          const button = document.createElement('button')
          button.textContent = `Menu for ${id}`
          row.append(button)
          seat.append(row)
        }
      },
      hasProvider: () => contribution !== undefined,
      archived(ids) { archivedSessions = ids },
      resolve(id) {
        action = contribution?.resolve({ sessionId: id }, new AbortController().signal)[0]
        return action === undefined ? null : { danger: action.danger, label: action.label }
      },
      pick() { action?.run() },
    }
  }, {
    sidebar: t.host('shell.sidebar-slot'),
    list: t.host('sidebar.native-sections'),
    rowKey: t.host('session.row-key'),
  })
}

export function readAlignment(t) {
  return t.page.evaluate(() => {
    const trigger = document.querySelector('.dsh-claude-ws-menu-trigger')
    const words = trigger === null ? null : trigger.querySelector('.dsh-claude-ws-menu-label')
    const label = document.querySelector('[data-dsh-claude-ws-label]')
    if (words === null || label === null) return null
    const wordsBox = words.getBoundingClientRect()
    const labelBox = label.getBoundingClientRect()
    return {
      delta: Math.round(wordsBox.left - labelBox.left),
      topDelta: Math.round(wordsBox.top - labelBox.top),
      offset: label.offsetLeft,
    }
  })
}
