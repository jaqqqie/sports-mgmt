import type { FakeDeviceImpl } from "../device";
import { harness } from "../harness";

const device = (): FakeDeviceImpl => harness.device as FakeDeviceImpl;

const permissions = () => {
  const status = device().push.permission;
  return { status, granted: status === "granted", canAskAgain: status === "undetermined" };
};

export enum AndroidImportance {
  DEFAULT = 3,
  HIGH = 4,
}

export async function getPermissionsAsync() {
  return permissions();
}
export async function requestPermissionsAsync() {
  const d = device();
  d.recordPermissionRequest();
  d.setPermission(d.push.onRequest);
  return permissions();
}
export async function getExpoPushTokenAsync() {
  return { type: "expo", data: device().push.token };
}
export function setNotificationHandler() {}
export async function setNotificationChannelAsync() {}
export function addNotificationResponseReceivedListener() {
  return { remove() {} };
}
export function addNotificationReceivedListener() {
  return { remove() {} };
}
export async function getLastNotificationResponseAsync() {
  return null;
}
