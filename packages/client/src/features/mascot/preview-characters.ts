import { DEPLOY_ROOT, assetUrlUnder } from '@dsh-claude-style/contracts/routes'
import { CLAUDE_GIRL_SHEET_URLS, CRAB_SHEET_URLS, DEEPY_SHEET_URLS, KNIT_GIRL_SHEET_URLS, WHALE_GIRL_SHEET_URLS } from 'virtual:dsh-claude-style/generated'
import { MASCOT_CLAUDEGIRL, MASCOT_CRAB, MASCOT_DEEPY, MASCOT_KNITGIRL, MASCOT_WHALEGIRL } from '../../constants'
import { CLAUDE_GIRL_FRAME_MS, CLAUDE_GIRL_SHEETS, CRAB_FRAME_MS, CRAB_GUTTER, CRAB_SHEETS, DEEPY_FRAME_MS, DEEPY_GUTTER, DEEPY_SHEETS, KNIT_GIRL_FRAME_MS, KNIT_GIRL_SHEETS, WHALE_GIRL_FRAME_MS, WHALE_GIRL_SHEETS } from './sheets'
import type { CopyKey } from './copy'
import type { BuiltinMascotName, MascotSheet } from './mascot-player'

interface Character {
  labelKey: CopyKey
  sheets: Record<string, MascotSheet>
  urls: Record<string, string | { body: string, ink: string }>
  frameMs: number
  gutter: number
  cardPx: number
  actionPx: number
}

const girlSize = { gutter: 0, cardPx: 1, actionPx: 3 }

export const characters: Record<BuiltinMascotName, Character> = {
  [MASCOT_CRAB]: {
    labelKey: 'mascotCrab', sheets: CRAB_SHEETS, urls: CRAB_SHEET_URLS,
    frameMs: CRAB_FRAME_MS, gutter: CRAB_GUTTER, cardPx: 2, actionPx: 5,
  },
  [MASCOT_DEEPY]: {
    labelKey: 'mascotDeepy', sheets: DEEPY_SHEETS, urls: DEEPY_SHEET_URLS,
    frameMs: DEEPY_FRAME_MS, gutter: DEEPY_GUTTER, cardPx: 2, actionPx: 4,
  },
  [MASCOT_WHALEGIRL]: {
    labelKey: 'mascotWhaleGirl', sheets: WHALE_GIRL_SHEETS, urls: WHALE_GIRL_SHEET_URLS,
    frameMs: WHALE_GIRL_FRAME_MS, ...girlSize,
  },
  [MASCOT_CLAUDEGIRL]: {
    labelKey: 'mascotClaudeGirl', sheets: CLAUDE_GIRL_SHEETS, urls: CLAUDE_GIRL_SHEET_URLS,
    frameMs: CLAUDE_GIRL_FRAME_MS, ...girlSize,
  },
  [MASCOT_KNITGIRL]: {
    labelKey: 'mascotKnitGirl', sheets: KNIT_GIRL_SHEETS, urls: KNIT_GIRL_SHEET_URLS,
    frameMs: KNIT_GIRL_FRAME_MS, ...girlSize,
  },
}

export function previewStrip(id: BuiltinMascotName, action: string, cellPx: number) {
  const { sheets, urls, frameMs, gutter } = characters[id]
  const sheet = sheets[action]
  const url = urls[action]
  const columns = sheet.columns ?? 8
  const width = (sheet.box[2] + gutter * 2) * columns * cellPx
  const height = (sheet.box[3] + gutter * 2) * Math.ceil(sheet.frames / columns) * cellPx
  return {
    id, sheet, frameMs, gutter, cellPx, width, height,
    body: typeof url === 'string' ? assetUrlUnder(url, DEPLOY_ROOT) : url.body,
    ink: typeof url === 'string' ? undefined : url.ink,
  }
}

export const cards = (Object.keys(characters) as BuiltinMascotName[]).map(id => previewStrip(id, 'idle', characters[id].cardPx))
