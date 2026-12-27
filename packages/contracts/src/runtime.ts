/** Cordis added its built-in namespace after Alpha.1, on both halves (D3). */
export function hasStandardNamespace(ctx: object): boolean {
  return 'std' in ctx
}

/** Storage and pressure rules through DSH 0.4.0-alpha.1 (D75, D100).
 * A profile-less RC.1 launcher still exposes Cordis's built-in `std` namespace. */
export function legacyRuntime(version: string | undefined, namespaced: boolean): boolean {
  if (version === undefined) return !namespaced
  return version.startsWith('0.2.') || version.startsWith('0.3.') || version.split('+', 1)[0] === '0.4.0-alpha.1'
}
