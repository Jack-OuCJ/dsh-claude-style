/** The column is being laid out for a session switch (D91). */
export const HISTORY_MOUNT = 'data-dsh-claude-history-mount'

export function mountingHistory(element: Element) {
  return element.closest(`[${HISTORY_MOUNT}]`) !== null
}
