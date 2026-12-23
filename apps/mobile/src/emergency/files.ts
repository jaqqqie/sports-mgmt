import { File, Paths } from "expo-file-system";

/**
 * The emergency page's files in the app sandbox (048). Kept apart from `store.ts` so `secure-storage` can remove them on a
 * fresh install without an import cycle.
 */
export const EMERGENCY_FILE = "emergency.bin";

const at = (name: string) => new File(Paths.document, name);
const temporary = (name: string) => at(`${name}.tmp`);

/**
 * A move with `overwrite` deletes the destination before moving (both platforms, expo-file-system 58), so a crash can leave
 * only the temporary file: it is then the last good copy and takes its place.
 */
async function recover(name: string): Promise<void> {
  if (!at(name).exists && temporary(name).exists) await temporary(name).move(at(name));
}

/** Write beside, then swap: a crash at any point leaves a readable last good copy. */
export async function writeSafely(name: string, content: string | Uint8Array): Promise<void> {
  await recover(name);
  await temporary(name).write(content);
  await temporary(name).move(at(name), { overwrite: true });
}

/** The file's bytes, or null when there is none. */
export async function readSafely(name: string): Promise<Uint8Array | null> {
  await recover(name).catch(() => {});
  const file = at(name).exists ? at(name) : temporary(name);
  return file.exists ? await file.bytes() : null;
}

/** Delete the file and its temporary copy. A file that can't be deleted doesn't stop the other. */
export function removeSafely(name: string): void {
  for (const file of [temporary(name), at(name)]) {
    try {
      if (file.exists) file.delete();
    } catch {
      // The key is deleted first, so what is left can't be read.
    }
  }
}
