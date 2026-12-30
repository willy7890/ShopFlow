import type { SQLiteDatabase } from 'expo-sqlite'
import type { WorkspaceInput } from '../domain/validation.ts'
import { createWorkspace, type Workspace } from './workspace.ts'

export type PendingWorkspaceSetupStatus = 'pending' | 'ready' | 'error'

/**
 * Tracks workspace creation that was started from Setup but deliberately not
 * awaited there, so navigation to Activation can happen immediately.
 *
 * The entry lives at module scope, so leaving Setup (or Activation) does not
 * cancel the underlying createWorkspace() call: screen changes never lose the
 * in-flight write. createWorkspace() itself is atomic (password hashing runs
 * first, then a single exclusive transaction), so an interrupted attempt
 * leaves no partial business behind and retry() can safely start over with
 * fresh ids. Activation awaits `promise` before it lets the user unlock or
 * continue, and surfaces `error` state instead of proceeding silently.
 */
export interface PendingWorkspaceSetup {
  status: PendingWorkspaceSetupStatus
  promise: Promise<Workspace>
  error: unknown | null
  retry: () => Promise<Workspace>
  /** True exactly once, when Activation consumes this setup-originated arrival. */
  consume: () => boolean
}

let current: PendingWorkspaceSetup | null = null

export function startPendingWorkspaceSetup(
  database: SQLiteDatabase,
  input: WorkspaceInput,
  createId: () => string,
): PendingWorkspaceSetup {
  let consumed = false
  const entry: PendingWorkspaceSetup = {
    status: 'pending',
    // Replaced synchronously below, before this function returns.
    promise: new Promise<Workspace>(() => {}),
    error: null,
    retry: () => {
      entry.status = 'pending'
      entry.error = null
      entry.promise = track(createWorkspace(database, input, createId), entry)
      return entry.promise
    },
    consume: () => {
      if (consumed) return false
      consumed = true
      return true
    },
  }

  current = entry
  entry.promise = track(createWorkspace(database, input, createId), entry)
  return entry
}

function track(
  promise: Promise<Workspace>,
  entry: PendingWorkspaceSetup,
): Promise<Workspace> {
  // Observe the outcome for status reporting. This branch also counts as a
  // rejection handler, so an unawaited failure never becomes an unhandled
  // rejection; callers awaiting `promise` still see the original result.
  void promise.then(
    () => {
      entry.status = 'ready'
      entry.error = null
    },
    (reason: unknown) => {
      entry.status = 'error'
      entry.error = reason
    },
  )
  return promise
}

export function getPendingWorkspaceSetup(): PendingWorkspaceSetup | null {
  return current
}

export function clearPendingWorkspaceSetup(entry?: PendingWorkspaceSetup): void {
  if (!entry || current === entry) current = null
}
