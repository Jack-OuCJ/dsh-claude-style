/** Live configuration reader for host-side workspace checkpoints (D73). */
import { isAbsolute, resolve } from 'node:path'
import {
  PREFS,
  REWIND_STORAGE_DIR_MAX,
  rewindStorageLimitBytes,
} from '@dsh-claude-style/contracts/prefs'
import { readField, type DshContext, type HostConfigSource } from '@dsh-claude-style/engine/node/dsh'
import { pluginPath } from './paths.js'

export interface RewindRuntimeConfig {
  /** Whether new turn checkpoints should be recorded at all. */
  checkpointsEnabled: boolean
  /** Maximum total bytes retained across objects/ and captures/. */
  storageLimitBytes: number
  /** Active storage directory for objects/, captures/ and temporary indexes. */
  storageDir: string
}

export type { HostConfigSource }

export function readRewindConfig(ctx: DshContext, config: HostConfigSource, fallbackStorage?: string): RewindRuntimeConfig {
  const defaultStorage = fallbackStorage ?? pluginPath(ctx, 'rewind')
  const rawMessageActions = readField(ctx, config, 'messageActions')
  const messageActions = typeof rawMessageActions === 'boolean' ? rawMessageActions : PREFS.messageActions.default
  const rawCheckpoints = readField(ctx, config, 'rewindCheckpoints')
  const rewindCheckpoints = typeof rawCheckpoints === 'boolean' ? rawCheckpoints : PREFS.rewindCheckpoints.default
  const rawLimit = readField(ctx, config, 'rewindStorageLimit')
  const limitValue = typeof rawLimit === 'string' ? rawLimit : PREFS.rewindStorageLimit.default
  const rawDir = readField(ctx, config, 'rewindStorageDir')
  const trimmedDir = typeof rawDir === 'string' ? rawDir.trim().slice(0, REWIND_STORAGE_DIR_MAX).trim() : ''
  const storageDir = trimmedDir !== '' && isAbsolute(trimmedDir) ? resolve(trimmedDir) : defaultStorage
  return {
    checkpointsEnabled: messageActions && rewindCheckpoints,
    storageLimitBytes: rewindStorageLimitBytes(limitValue),
    storageDir,
  }
}
