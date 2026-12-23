import type { FakeDeviceImpl } from "../device";
import { harness } from "../harness";

const device = (): FakeDeviceImpl => harness.device as FakeDeviceImpl;
const disk = () => device().disk;
const MARKER = "install-marker";

export const Paths = { document: "file:///document/", cache: "file:///cache/" };

/** The name under the documents folder (`emergency.bin`), or `cache/...` for the rest. */
const nameOf = (uri: string) => uri.replace(/^file:\/\/\//, "").replace(/^document\//, "");

type Part = string | { uri: string };
const join = (parts: Part[]) =>
  parts
    .map((p) => (typeof p === "string" ? p : p.uri))
    .reduce((a, b) => `${a.replace(/\/+$/, "")}/${b.replace(/^\/+/, "")}`);

/** The slice of the SDK's `File` the app uses, with the real rules: move and create refuse to overwrite unless told to. */
export class File {
  uri: string;
  /** 049: the system picker, closed unless a test says what was picked. */
  static async pickFileAsync(
    _options?: unknown,
  ): Promise<{ canceled: boolean; result: File | null }> {
    return { canceled: true, result: null };
  }
  /** 049: hands the file to another app (Android). */
  async preview(_options?: unknown): Promise<void> {}
  constructor(...parts: Part[]) {
    this.uri = join(parts);
  }
  get name(): string {
    return this.uri.split("/").pop() as string;
  }
  get exists(): boolean {
    const name = nameOf(this.uri);
    return name === MARKER ? device().installMarker.present : disk().read(name) !== null;
  }
  get size(): number {
    return disk().read(nameOf(this.uri))?.length ?? 0;
  }
  create(options: { overwrite?: boolean } = {}): void {
    if (this.exists && !options.overwrite) throw new Error("File already exists");
    this.write("");
  }
  write(content: string | Uint8Array, options: { encoding?: "utf8" | "base64" } = {}): void {
    const name = nameOf(this.uri);
    if (name === MARKER) {
      device().installMarker.present = true;
      return;
    }
    const data =
      typeof content === "string"
        ? new Uint8Array(Buffer.from(content, options.encoding ?? "utf8"))
        : new Uint8Array(content);
    const d = disk();
    if (d.faults.write?.test(name)) throw new Error("write failed");
    if (d.faults.tornWrite?.test(name)) {
      d.faults.tornWrite = undefined;
      d.put(name, data.slice(0, Math.floor(data.length / 2)));
      throw new Error("the app died while writing");
    }
    d.put(name, data);
    d.onWrite?.(name);
  }
  private content(): Uint8Array {
    const data = disk().read(nameOf(this.uri));
    if (data === null) throw new Error("File does not exist");
    return data;
  }
  bytesSync(): Uint8Array {
    return this.content();
  }
  async bytes(): Promise<Uint8Array> {
    return this.content();
  }
  textSync(): string {
    return Buffer.from(this.content()).toString("utf8");
  }
  async text(): Promise<string> {
    return this.textSync();
  }
  async base64(): Promise<string> {
    return Buffer.from(this.content()).toString("base64");
  }
  delete(): void {
    const name = nameOf(this.uri);
    if (disk().faults.remove?.test(name)) throw new Error("delete failed");
    this.content();
    disk().remove(name);
  }
  moveSync(destination: File, options: { overwrite?: boolean } = {}): void {
    const from = nameOf(this.uri);
    const to = nameOf(destination.uri);
    if (disk().faults.move?.test(from) || disk().faults.move?.test(to))
      throw new Error("the app died before the swap");
    const data = this.content();
    if (destination.exists && !options.overwrite) throw new Error("Destination already exists");
    disk().put(to, data);
    disk().remove(from);
    this.uri = destination.uri;
  }
  async move(destination: File, options: { overwrite?: boolean } = {}): Promise<void> {
    this.moveSync(destination, options);
  }
  async rename(newName: string): Promise<void> {
    this.moveSync(new File(this.uri.slice(0, this.uri.lastIndexOf("/")), newName));
  }
}
