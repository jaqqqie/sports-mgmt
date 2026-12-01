import type { FakeDeviceImpl } from "../device";
import { harness } from "../harness";

const device = (): FakeDeviceImpl => harness.device as FakeDeviceImpl;

/** Only the install-marker file is modelled: `exists` and `write` map to `device.installMarker`. */
export class File {
  get exists(): boolean {
    return device().installMarker.present;
  }
  async write(_content: string): Promise<void> {
    device().installMarker.present = true;
  }
}

export const Paths = { document: "file:///document/" };
