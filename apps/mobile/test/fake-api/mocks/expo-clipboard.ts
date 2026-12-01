import type { FakeDeviceImpl } from "../device";
import { harness } from "../harness";

const device = (): FakeDeviceImpl => harness.device as FakeDeviceImpl;

export async function setStringAsync(text: string): Promise<boolean> {
  device().clipboard.text = text;
  return true;
}
export async function getStringAsync(): Promise<string> {
  return device().clipboard.text ?? "";
}
export async function hasStringAsync(): Promise<boolean> {
  return device().clipboard.text !== null;
}
