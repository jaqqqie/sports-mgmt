/**
 * The files in the app sandbox (048), except the first-launch marker, which stays `device.installMarker`. Faults are matched
 * against the file's name, so a test can break one file and leave the rest.
 */
export interface FakeDisk {
  names(): string[];
  /** A copy of the file's bytes, or null. */
  read(name: string): Uint8Array | null;
  put(name: string, data: Uint8Array): void;
  remove(name: string): void;
  faults: {
    /** The next write to a matching file stores half the bytes and throws: the app died in the middle. */
    tornWrite?: RegExp | undefined;
    /** Every write to a matching file throws and changes nothing. */
    write?: RegExp | undefined;
    /** Every move or rename of a matching file throws and changes nothing: the app died before the swap. */
    move?: RegExp | undefined;
    /** Every delete of a matching file throws and changes nothing. */
    remove?: RegExp | undefined;
  };
  /** Called after each successful write. */
  onWrite?: ((name: string) => void) | undefined;
}

export function createFakeDisk(): FakeDisk {
  const files = new Map<string, Uint8Array>();
  return {
    names: () => [...files.keys()],
    read: (name) => {
      const data = files.get(name);
      return data ? data.slice() : null;
    },
    put: (name, data) => {
      files.set(name, data.slice());
    },
    remove: (name) => {
      files.delete(name);
    },
    faults: {},
  };
}
