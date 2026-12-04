/**
 * Housekeeping after a slot's root is committed: storage nothing points at any more is
 * deleted, so a long career, a run of failed saves on a full disk or a pile of quarantine
 * copies does not keep eating the browser's share of the disk.
 *
 * Every deletion here waits until a root has been committed, and nothing the committed root
 * names is deleted, whatever else pointed at it: chunk keys are content-addressed, so an
 * unchanged or retried chunk keeps its key and is still in use. Where the slot's quarantine
 * copies can be listed, what they name is kept as well. Failures are swallowed: leftover
 * data costs space, a failed save would cost the player's progress.
 */
import { tombstoneArchiveChunk } from '../worldArchive';
import type { ArchiveChunkRef } from '../worldArchive';
import { quarantineKeyPrefix, type SaveSlot, type StorageBackend } from './types';
import { allArchiveRefs, parseJson, parsePersistedSaveV4 } from './root';

/** Quarantine copies kept per slot: enough to recover from a run of bad saves, without each
 * one holding a whole world's root forever. */
const QUARANTINE_COPIES_KEPT = 3;

/** Every archive chunk key of a slot starts with this (see worldArchive's key builders). */
const slotChunkPrefix = (slot: SaveSlot): string => `npb_sim_v4_slot_${slot}_`;

/**
 * Run once a root naming `live` has been committed to the slot (an empty set after a
 * clear): `superseded` (chunks the replaced root named) and chunks this page wrote that no
 * root took up go, and old quarantine copies are pruned. Never throws.
 */
export async function cleanUpAfterCommit(
  backend: StorageBackend,
  slot: SaveSlot,
  live: ReadonlySet<string>,
  superseded: readonly ArchiveChunkRef[],
  justQuarantined: string | null,
): Promise<void> {
  const quarantined = await keptQuarantineNames(backend, slot, live, justQuarantined);
  const keep = quarantined ? new Set([...live, ...quarantined]) : live;
  await deleteUnreferencedChunks(backend, slot, superseded, keep);
  // Without a full listing a quarantine copy might name one of them; they wait instead.
  await settleUncommittedChunks(backend, slot, keep, quarantined !== null);
}

/**
 * Delete (or, on a backend that cannot delete, tombstone with `''`) the chunks among
 * `candidates` that `keep` does not name. Only the slot's own chunks are touched: a root
 * naming another slot's (copied across by hand, say) must not take that slot's history.
 */
async function deleteUnreferencedChunks(
  backend: StorageBackend,
  slot: SaveSlot,
  candidates: readonly ArchiveChunkRef[],
  keep: ReadonlySet<string>,
): Promise<void> {
  const done = new Set<string>();
  for (const ref of candidates) {
    if (keep.has(ref.key) || done.has(ref.key) || !ref.key.startsWith(slotChunkPrefix(slot)))
      continue;
    done.add(ref.key);
    try {
      await tombstoneArchiveChunk(backend, ref);
    } catch {
      // Cleanup failure only leaves an unreachable old revision; it must never fail a save.
    }
  }
}

/**
 * Chunk keys this page has written and no committed root is known to name yet. Most are
 * named by the root committed right after them; the rest were written by a save whose root
 * never landed (a full disk part-way through, say) or are an optional chunk whose own write
 * failed. Nothing would ever point at those, so every written key is held here until the
 * slot's next commit (or clear) and deleted then unless something still names it. Only this
 * page's own writes are known: a tab closed mid-save still leaves its chunks behind. Only
 * backends that can delete and list are tracked, so a tombstone is never written over a key
 * that was never there and a quarantine copy's chunks are never mistaken for leftovers.
 */
const uncommittedChunks = new WeakMap<StorageBackend, Map<SaveSlot, Set<string>>>();

/** Called before each chunk write, so even a write that fails part-way is cleaned up. */
export function rememberUncommittedChunk(
  backend: StorageBackend,
  slot: SaveSlot,
  key: string,
): void {
  if (!backend.remove || !backend.keys) return;
  let slots = uncommittedChunks.get(backend);
  if (!slots) {
    slots = new Map();
    uncommittedChunks.set(backend, slots);
  }
  const pending = slots.get(slot) ?? new Set<string>();
  pending.add(key);
  slots.set(slot, pending);
}

/** Named keys stop being leftovers (a later root that drops them supersedes them); the
 * others are deleted when `canDelete`, and otherwise wait for a commit that can. */
async function settleUncommittedChunks(
  backend: StorageBackend,
  slot: SaveSlot,
  keep: ReadonlySet<string>,
  canDelete: boolean,
): Promise<void> {
  const pending = uncommittedChunks.get(backend)?.get(slot);
  if (!pending?.size || !backend.remove) return;
  for (const key of [...pending]) {
    if (!keep.has(key)) {
      if (!canDelete) continue;
      try {
        await backend.remove(key);
      } catch {
        // Kept for the next commit to try again.
        continue;
      }
    }
    pending.delete(key);
  }
}

/** The archive chunks a stored root names, if it reads as a v4 root. */
function chunkRefsOfRoot(raw: string | null): ArchiveChunkRef[] {
  if (!raw) return [];
  try {
    const root = parsePersistedSaveV4(parseJson(raw));
    return root ? allArchiveRefs(root.archive) : [];
  } catch {
    return [];
  }
}

/** Every chunk key a stored text mentions, whatever its format (a newer build's root, say),
 * so a copy this build cannot read still keeps what it names. */
const chunkKeysNamedIn = (raw: string): string[] => raw.match(/npb_sim_v4_[^"\\]*/g) ?? [];

/** The chunk keys each quarantine copy names, by copy key. A copy is written once and never
 * changed, so each is read and scanned once per page rather than on every autosave. */
const quarantineNames = new WeakMap<StorageBackend, Map<string, readonly string[]>>();

async function namesInCopy(backend: StorageBackend, key: string): Promise<readonly string[]> {
  let names = quarantineNames.get(backend);
  if (!names) {
    names = new Map();
    quarantineNames.set(backend, names);
  }
  const known = names.get(key);
  if (known) return known;
  const found = chunkKeysNamedIn((await backend.get(key)) ?? '');
  names.set(key, found);
  return found;
}

/**
 * Keep only the newest few quarantine copies of a slot (and always `justWritten`), and
 * return the chunk keys the kept ones name; null when the copies cannot all be seen. Copies
 * are found by listing the backend's keys rather than through an index of them: a listing
 * also finds the copies older builds left before this pruning existed, and cannot drift from
 * the copies themselves the way a separately written index could after a failed write.
 * Backends that cannot list (or delete) skip all of this. A pruned copy that reads as a v4
 * root takes its archive chunks with it, except those the committed root or a kept copy
 * still names. Keys that do not end in a timestamp are never touched.
 */
async function keptQuarantineNames(
  backend: StorageBackend,
  slot: SaveSlot,
  live: ReadonlySet<string>,
  justWritten: string | null,
): Promise<string[] | null> {
  if (!backend.keys || !backend.remove) return null;
  const prefix = quarantineKeyPrefix(slot);
  let copies: Array<{ key: string; stamp: number }>;
  const names: string[] = [];
  try {
    copies = (await backend.keys(prefix))
      .flatMap((key) => {
        const suffix = key.slice(prefix.length);
        const stamp = Number(suffix);
        return key.startsWith(prefix) && suffix !== '' && Number.isFinite(stamp)
          ? [{ key, stamp }]
          : [];
      })
      .sort(
        (first, second) =>
          Number(second.key === justWritten) - Number(first.key === justWritten) ||
          second.stamp - first.stamp,
      );
    for (const copy of copies.slice(0, QUARANTINE_COPIES_KEPT))
      names.push(...(await namesInCopy(backend, copy.key)));
  } catch {
    return null;
  }
  const keep = new Set([...live, ...names]);
  for (const copy of copies.slice(QUARANTINE_COPIES_KEPT)) {
    try {
      const raw = await backend.get(copy.key);
      await backend.remove(copy.key);
      quarantineNames.get(backend)?.delete(copy.key);
      await deleteUnreferencedChunks(backend, slot, chunkRefsOfRoot(raw), keep);
    } catch {
      // Housekeeping only: a copy left behind is pruned after a later save.
    }
  }
  return names;
}
