import { WAIVER_MAX_BYTES, WAIVER_NAME_MAX } from "@sm/domain";
import { File } from "expo-file-system";
import { ApiError } from "@/api/client";

/** The picked file's own name where the phone gives one ending in ".pdf", else `fallback`. */
function nameOf(raw: string, fallback: string): string {
  let name = raw;
  try {
    name = decodeURIComponent(raw);
  } catch {
    // not an encoded name
  }
  // Android's pickers can name a file by a document id ("primary:Forms/waiver.pdf").
  name = (name.split(/[/:]/).pop() ?? "").replace(/\p{Cc}/gu, "").trim();
  if (!/.\.pdf$/i.test(name)) return fallback;
  return name.length > WAIVER_NAME_MAX ? `${name.slice(0, WAIVER_NAME_MAX - 4)}.pdf` : name;
}

/** A PDF chosen from the phone, or null when the picker was closed. Too big is refused before anything is sent. */
export async function pickPdf(
  fallback: string,
): Promise<{ name: string; bytes: Uint8Array<ArrayBuffer> } | null> {
  const picked = await File.pickFileAsync({ mimeTypes: "application/pdf" });
  if (picked.canceled) return null;
  const file = picked.result;
  const tooBig = () => new ApiError(422, "validation_failed", { file: "too_big" });
  if (file.size > WAIVER_MAX_BYTES) throw tooBig();
  const bytes = await file.bytes();
  if (bytes.length > WAIVER_MAX_BYTES) throw tooBig();
  return { name: nameOf(file.name, fallback), bytes };
}
