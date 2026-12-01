import { PUSH_CONSENT_WORDING_VERSION } from "@sm/contracts";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { api } from "@/api/client";
import {
  deleteSecure,
  getInstallationId,
  getSecure,
  SECURE_KEYS,
  setSecure,
} from "@/auth/secure-storage";
import { currentAdultId } from "@/auth/session";

/**
 * Push registration for THIS phone (contracts/push.md "Client side"; FR-024, FR-034, Principle VII).
 * The phone's on/off state lives in SecureStore `pushEnabled` ("true" / "false"): the API has no GET
 * for a registration.
 */

export type EnableResult =
  | { ok: true }
  | { ok: false; reason: "denied" | "unavailable" | "failed" };

/** A `personal` build (free developer team, plan D4) has no push entitlement: it never asks for a token. */
export function isPushAvailable(): boolean {
  return Constants.expoConfig?.extra?.appVariant !== "personal";
}

export async function isPushEnabled(): Promise<boolean> {
  return (await getSecure(SECURE_KEYS.pushEnabled)) === "true";
}

const setPushEnabled = (on: boolean) => setSecure(SECURE_KEYS.pushEnabled, on ? "true" : "false");

/** Mirror of "this adult's latest consent on this phone is yes", keyed by the signed-in adult (the API has no GET for consent). */
async function setConsentMirror(on: boolean): Promise<void> {
  const adult = on ? await currentAdultId() : null;
  if (adult) await setSecure(SECURE_KEYS.pushConsentAdult, adult);
  else await deleteSecure(SECURE_KEYS.pushConsentAdult);
}

const platform = (): "ios" | "android" => (Platform.OS === "android" ? "android" : "ios");

async function currentToken(): Promise<string> {
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  const { data } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  return data;
}

/**
 * Turn push on for this phone after the user said yes (pre-prompt "Allow", or the Account switch): ask the
 * OS if it has not been asked, fetch the token, and `PUT` it with the consent wording version, which
 * records the yes. An OS "no" returns `denied`; the caller records it as the user's no.
 */
export async function enablePush(): Promise<EnableResult> {
  if (!isPushAvailable()) return { ok: false, reason: "unavailable" };
  try {
    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) {
      permission = await Notifications.requestPermissionsAsync();
    }
    if (!permission.granted) return { ok: false, reason: "denied" };
    const expoPushToken = await currentToken();
    await api.putPushRegistration(await getInstallationId(), {
      expoPushToken,
      platform: platform(),
      consentWordingVersion: PUSH_CONSENT_WORDING_VERSION,
    });
    await setPushEnabled(true);
    await setConsentMirror(true);
    return { ok: true };
  } catch {
    return { ok: false, reason: "failed" };
  }
}

/**
 * After sign-in on a phone that was onboarded before (T079): when the OS permission is still granted and this
 * adult's latest consent here is yes, register this phone again without asking and return true. Otherwise false
 * (the caller shows the pre-prompt). No consent field is sent: the yes is already recorded.
 */
export async function restorePushIfConsented(): Promise<boolean> {
  if (!isPushAvailable()) return false;
  try {
    const adult = await currentAdultId();
    if (!adult || (await getSecure(SECURE_KEYS.pushConsentAdult)) !== adult) return false;
    if (!(await Notifications.getPermissionsAsync()).granted) return false;
    await api.putPushRegistration(await getInstallationId(), {
      expoPushToken: await currentToken(),
      platform: platform(),
    });
    await setPushEnabled(true);
    return true;
  } catch {
    return false;
  }
}

/** "Not now" on the pre-prompt, or an OS refusal after "Allow": the no is stored as a consent record, with no token (`POST /v1/consent`). */
export async function recordPushDeclined(): Promise<void> {
  await setConsentMirror(false);
  await api.recordConsent({
    installationId: await getInstallationId(),
    channel: "push",
    purpose: "guardian_notices",
    granted: false,
    consentWordingVersion: PUSH_CONSENT_WORDING_VERSION,
  });
}

/** Account "Notifications on this phone" turned off: remove the registration and record the opt-out. Throws when it could not. */
export async function disablePush(): Promise<void> {
  await api.deletePushRegistration(await getInstallationId(), true);
  await setPushEnabled(false);
  await setConsentMirror(false);
}

/** Sign out on this phone: remove this phone's registration without an opt-out. The flag is cleared even if the call fails. */
export async function unregisterThisPhone(): Promise<void> {
  try {
    await api.deletePushRegistration(await getInstallationId(), false);
  } finally {
    await setPushEnabled(false);
  }
}

/** Sign out everywhere: remove all of this adult's registrations. Throws when it could not (the caller says so). */
export async function unregisterAllPhones(): Promise<void> {
  await api.deleteAllPushRegistrations();
  await setPushEnabled(false);
}

/**
 * Every cold start while signed in and push is on: refresh `last_seen_at` and the token (no consent field).
 * If the OS permission was revoked in Settings, drop the registration without an opt-out (the OS already
 * stops display; the consent record is unchanged).
 */
export async function syncPushRegistration(): Promise<void> {
  if (!isPushAvailable() || !(await isPushEnabled())) return;
  try {
    const permission = await Notifications.getPermissionsAsync();
    const installationId = await getInstallationId();
    if (!permission.granted) {
      await api.deletePushRegistration(installationId, false);
      await setPushEnabled(false);
      return;
    }
    await api.putPushRegistration(installationId, {
      expoPushToken: await currentToken(),
      platform: platform(),
    });
  } catch {
    // Best effort: the next start tries again. Nothing about the failure is user-visible.
  }
}
