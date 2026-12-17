import COPY from './mascot.copy.json'
import { createCopy } from '../../core/i18n'
import type { MascotName } from './mascot-player'

export type CopyKey = keyof typeof COPY

export const copy = createCopy(COPY)

export function actionLabel(id: MascotName, action: string) {
  const own = `${id}-${action}`
  return copy((Object.hasOwn(COPY, own) ? own : `action-${action}`) as CopyKey)
}
