/** Chat file links on DSH 0.3.0-rc.4 (D3): menus capture the target when the gesture begins. */
export interface HostFileLinkOwner<Trigger> {
  sessionId?: string
  openFile(path: string, options?: { line: number }): void
  useContextMenu?(): {
    getTriggerProps(target: () => { kind: 'file', value: { sessionId: string, path: string, line?: number } }): Trigger
  }
}
