import { CLAUDE_GIRL_FRAME_MS, CLAUDE_GIRL_SHEETS } from './sheets'
import { createMascotPlayer } from './mascot-player'
import { createRoutedSheetAdapter } from './routed-sheets'
import { CLAUDE_GIRL_SHEET_URLS } from 'virtual:dsh-claude-style/generated'
import type { HostContext } from '@dsh-claude-style/engine/host'
import type { FeatureUi } from '../../core/feature'
import type manifest from './mascot.manifest'

/**
 * The Claude girl, an orange-haired pixel ojou-sama drawn on Whalegirl's
 * 69×66 grid (packages/client/src/features/mascot/mascot-player.ts plays her;
 * packages/client/src/features/mascot/mascot.ts decides which mascot is out).
 *
 * Her keys are the shared ones, so the one state machine drives her too; the
 * keys she has no strip of yet play one she has (CLAUDE_GIRL_SOURCES). Each
 * frame carries its own duration, and her sheets are routed PNGs fetched the
 * first time an animation is wanted, as Whalegirl's are.
 *
 * @param ui - shared handle table (`ui.composer`).
 * @returns `{ sync, release, onActivity, dispose }`.
 */
export function createMascotClaudeGirl(ctx: HostContext, ui: FeatureUi<typeof manifest>) {
  return createMascotPlayer(ctx, ui, {
    name: 'claudegirl',
    sheets: CLAUDE_GIRL_SHEETS,
    frameMs: CLAUDE_GIRL_FRAME_MS,
    extras: ['idle-tea', 'idle-fan', 'idle-hair', 'idle-butterfly', 'idle-macaron', 'idle-curtsy', 'idle-monocle', 'idle-pinwheel'],
    doze: 'idle-yawn',
    createSheets: createRoutedSheetAdapter(CLAUDE_GIRL_SHEET_URLS, 'Claude girl'),
  })
}
