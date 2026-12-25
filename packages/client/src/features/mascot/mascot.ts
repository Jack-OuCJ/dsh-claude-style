import { MASCOT_BRAND, MASCOT_CLAUDEGIRL, MASCOT_CRAB, MASCOT_DEEPY, MASCOT_KNITGIRL, MASCOT_MODEL, MASCOT_OFF, MASCOT_PACK, MASCOT_SCOPE_ALL, MASCOT_WHALEGIRL } from '../../constants'
import { readPrefs, resolveMascot } from '../../core/prefs'
import { createMascotGirl } from './claude-girl'
import { createMascotCrab } from './crab'
import { createMascotWhaleGirl } from './whale-girl'
import { createMascotWhale } from './whale'
import { resolvePack } from '@dsh-claude-style/contracts/mascot-packs'
import { createMascotPlayer } from './mascot-player'
import { packCharacter } from './pack-player'
import { createRotation } from './pack-motion'
import { registerRightPage } from '@dsh-claude-style/engine/host'
import { Workshop, connectWorkshop } from './workshop'
import { copy } from './copy'
import { getCatalogue, getPack, packChange } from './pack-store'
import type { Catalogue } from './pack-store'
import { createModelCatalog } from '../../shared/model-catalog'
import type { HostContext } from '@dsh-claude-style/engine/host'
import type { FeatureUi } from '../../core/feature'
import type manifest from './mascot.manifest'

function samePlayback(a: Catalogue, b: Catalogue) {
  return JSON.stringify([a.packs, a.options]) === JSON.stringify([b.packs, b.options])
}

export function install(ctx: HostContext, ui: FeatureUi<typeof manifest>) {
  const workshop = registerRightPage(ctx, 'dsh-claude-style-mascot-workshop', () => copy('packWorkshop'), Workshop, connectWorkshop)
  const players = {
    [MASCOT_CRAB]: createMascotCrab(ctx, ui),
    [MASCOT_DEEPY]: createMascotWhale(ctx, ui),
    [MASCOT_WHALEGIRL]: createMascotWhaleGirl(ctx, ui),
    [MASCOT_CLAUDEGIRL]: createMascotGirl(ctx, ui, MASCOT_CLAUDEGIRL),
    [MASCOT_KNITGIRL]: createMascotGirl(ctx, ui, MASCOT_KNITGIRL),
  }
  let active: (typeof players)[keyof typeof players] | undefined

  const models = createModelCatalog({ ctx, schedule: () => ui.schedule?.() })
  const rotations = new Map<string, ReturnType<typeof createRotation>>()
  let external: ReturnType<typeof createMascotPlayer> | undefined
  let catalogue: Catalogue | undefined
  let requested = ''
  let revision = 0
  let disposed = false
  let failed = ''

  function disposeExternal() {
    if (active === external) active = undefined
    external?.dispose()
    external = undefined
  }

  function setCatalogue(next: Catalogue) {
    if (disposed) return
    const matches = catalogue && samePlayback(catalogue, next)
    catalogue = next
    if (matches && external) return
    failed = requested = ''
    revision++
    sync()
  }
  function onChange(event: Event) { setCatalogue((event as CustomEvent<Catalogue>).detail) }
  window.addEventListener(packChange, onChange)
  void getCatalogue().then(data => { if (!catalogue) setCatalogue(data) }, () => {
    if (!disposed && !catalogue) console.warn('[dsh-claude-style] Local mascot catalogue unavailable')
  })

  function sync() {
    const prefs = readPrefs()
    let mascot = resolveMascot(prefs)
    if (mascot === MASCOT_MODEL) { models.directory(); models.warm() }
    else models.reset()
    const selection = !catalogue ? undefined : mascot === MASCOT_MODEL
      ? resolvePack(catalogue.options, catalogue.packs, models.snapshot()?.current?.model ?? '')
      : mascot === MASCOT_PACK ? catalogue.packs.find(pack => pack.id === catalogue!.options.id) : undefined
    const wanted = selection ? selection.id + '/' + selection.rev : ''
    if (!selection || failed === wanted) {
      if (requested) { revision++; requested = '' }
      disposeExternal()
    } else if (wanted !== requested && catalogue) {
      requested = wanted
      const ticket = ++revision
      const options = catalogue.options
      const unavailable = () => {
        if (disposed || revision !== ticket) return
        failed = wanted
        sync()
      }
      void getPack(selection).then(pack => {
        if (disposed || revision !== ticket) return
        disposeExternal()
        const rotation = rotations.get(pack.id) ?? createRotation()
        rotations.set(pack.id, rotation)
        external = createMascotPlayer(ctx, ui, packCharacter(pack, options, unavailable, rotation))
        sync()
      }, unavailable)
    }
    if (!external && (mascot === MASCOT_MODEL || mascot === MASCOT_PACK)) {
      mascot = resolveMascot({ ...prefs, mascot: MASCOT_BRAND })
    }
    const next = mascot === MASCOT_OFF ? undefined
      : mascot === MASCOT_MODEL || mascot === MASCOT_PACK ? external : players[mascot]
    // The outgoing player must release the shared standing mark before its successor places it.
    if (active !== next) active?.release()
    active = next
    active?.sync(prefs.mascotScope === MASCOT_SCOPE_ALL)
  }

  ui.mascot = {
    sync,
    flightObstacle: () => active === players.knitgirl ? active.standingElement() : null,
    onComposerMount(card, main) {
      if (!main || readPrefs().mascotScope !== MASCOT_SCOPE_ALL) return
      active?.reseat(card)
    },
    onActivity() { active?.onActivity() },
    skipOnContentOnly: true,
  }

  return () => {
    disposed = true
    workshop?.dispose()
    window.removeEventListener(packChange, onChange)
    models.reset()
    external?.dispose()
    for (const player of Object.values(players)) player.dispose()
    delete ui.mascot
  }
}
