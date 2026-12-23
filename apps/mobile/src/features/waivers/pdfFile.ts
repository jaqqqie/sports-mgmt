import { WAIVER_KINDS, type WaiverKind } from "@sm/domain";
import { File, Paths } from "expo-file-system";

/** The one copy of a PDF the viewer shows, in the cache folder. Named by paper, so what is shared has a readable name. */
const at = (kind: WaiverKind) => new File(Paths.cache, `waiver-${kind}.pdf`);

/** Removes the viewer's copy, and any an earlier run left behind. */
export function removePdfs(): void {
  for (const kind of WAIVER_KINDS) {
    try {
      const file = at(kind);
      if (file.exists) file.delete();
    } catch {
      // The next viewer tries again; the folder is the app's own cache.
    }
  }
}

export async function writePdf(kind: WaiverKind, bytes: Uint8Array): Promise<File> {
  const file = at(kind);
  await file.write(bytes);
  return file;
}
