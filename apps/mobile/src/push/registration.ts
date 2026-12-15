import {
  ADMIN_PUSH_CONSENT_WORDING_VERSION,
  PUSH_CONSENT_WORDING_VERSION,
  type RecordConsentRequest,
  STAFF_INVITE_ORG_PUSH_CONSENT_WORDING_VERSION,
  STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION,
  STAFF_PUSH_CONSENT_WORDING_VERSION,
} from "@sm/contracts";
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

/** A `personal` build (free developer team, plan D4) or a `beta` build (an Apple account with no APNs key) has no push entitlement: it never asks for a token. */
export function isPushAvailable(): boolean {
  const variant = Constants.expoConfig?.extra?.appVariant;
  return variant !== "personal" && variant !== "beta";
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

/**
 * Account "Notifications on this phone" (guardian notices) turned off. When admin or staff notices are on for this adult
 * here the registration also serves them, so only the guardian no is recorded and the registration stays; otherwise the
 * registration is removed with the opt-out. Throws when it could not.
 */
export async function disablePush(): Promise<void> {
  const installationId = await getInstallationId();
  if ((await getAdminNoticesConsent()) || (await getStaffNoticesConsent())) {
    await api.recordConsent({
      installationId,
      channel: "push",
      purpose: "guardian_notices",
      granted: false,
      consentWordingVersion: PUSH_CONSENT_WORDING_VERSION,
    });
    await setConsentMirror(false);
    return;
  }
  await api.deletePushRegistration(installationId, true);
  await setPushEnabled(false);
  await setConsentMirror(false);
}

/**
 * True when the Account guardian switch shows on: this phone is registered and guardian notices have not been
 * turned off while admin notices kept the registration alive.
 */
export async function isGuardianNoticesOn(): Promise<boolean> {
  if (!(await isPushEnabled())) return false;
  const adult = await currentAdultId();
  if (adult !== null && (await getSecure(SECURE_KEYS.pushConsentAdult)) === adult) return true;
  return !((await getAdminNoticesConsent()) || (await getStaffNoticesConsent()));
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

/** Mirror of "this adult's latest admin-notices consent on this phone is yes" (the API has no GET for consent). */
async function setAdminConsentMirror(on: boolean): Promise<void> {
  const adult = on ? await currentAdultId() : null;
  if (adult) await setSecure(SECURE_KEYS.pushAdminConsentAdult, adult);
  else await deleteSecure(SECURE_KEYS.pushAdminConsentAdult);
}

/** True when the signed-in adult's latest admin-notices consent on this phone is yes (contracts/push.md "Consent mirror"). */
export async function getAdminNoticesConsent(): Promise<boolean> {
  const adult = await currentAdultId();
  return adult !== null && (await getSecure(SECURE_KEYS.pushAdminConsentAdult)) === adult;
}

/** Mirror of "this adult's latest staff-notices consent on this phone is yes" (006; the API has no GET for consent). */
async function setStaffConsentMirror(on: boolean): Promise<void> {
  const adult = on ? await currentAdultId() : null;
  if (adult) await setSecure(SECURE_KEYS.pushStaffConsentAdult, adult);
  else await deleteSecure(SECURE_KEYS.pushStaffConsentAdult);
}

/** True when the signed-in adult's latest staff-notices consent on this phone is yes. */
export async function getStaffNoticesConsent(): Promise<boolean> {
  const adult = await currentAdultId();
  return adult !== null && (await getSecure(SECURE_KEYS.pushStaffConsentAdult)) === adult;
}

type NoticesPurpose = {
  /** The `POST /v1/consent` body for this purpose and the wording the person saw. */
  body: (installationId: string, granted: boolean) => RecordConsentRequest;
  setMirror: (on: boolean) => Promise<void>;
  /** True when another purpose still needs this phone's registration. */
  otherOn: () => Promise<boolean>;
};

/**
 * One purpose's consent for THIS phone (Principle VII). `true`: ask the OS if it has not been asked, register this phone
 * if it has no registration yet (without a guardian consent version), then record the yes. An OS "no" is recorded as the
 * user's no and resolves `false` ("off in Settings"). `false`: record the no and resolve `false`; the registration stays
 * while another purpose uses it. Resolves with whether the purpose is now on; THROWS when it could not complete (offline,
 * push unavailable in this build, server error), so callers can tell the user.
 */
async function recordNoticesConsent(p: NoticesPurpose, granted: boolean): Promise<boolean> {
  const record = async (value: boolean) => {
    await api.recordConsent(p.body(await getInstallationId(), value));
    await p.setMirror(value);
  };
  if (!granted) {
    const othersOn = (await isGuardianNoticesOn()) || (await p.otherOn()); // read before this mirror is cleared
    await record(false);
    // Every purpose off: nothing needs the registration any more (no opt-out: the guardian no is already recorded).
    if (!othersOn && (await isPushEnabled())) {
      await api.deletePushRegistration(await getInstallationId(), false);
      await setPushEnabled(false);
    }
    return false;
  }
  if (!isPushAvailable()) throw new Error("Push is not available in this build");
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && permission.canAskAgain) {
    permission = await Notifications.requestPermissionsAsync();
  }
  if (!permission.granted) {
    await record(false);
    return false;
  }
  if (!(await isPushEnabled())) {
    await api.putPushRegistration(await getInstallationId(), {
      expoPushToken: await currentToken(),
      platform: platform(),
    });
    await setPushEnabled(true);
  }
  await record(true);
  return true;
}

/** Admin notices consent for THIS phone (FR-020; purpose `admin_notices`, separate from guardian notices). */
export const recordAdminNoticesConsent = (granted: boolean): Promise<boolean> =>
  recordNoticesConsent(
    {
      body: (installationId, granted) => ({
        installationId,
        channel: "push",
        purpose: "admin_notices",
        granted,
        consentWordingVersion: ADMIN_PUSH_CONSENT_WORDING_VERSION,
      }),
      setMirror: setAdminConsentMirror,
      otherOn: getStaffNoticesConsent,
    },
    granted,
  );

export const STAFF_CONSENT_VERSIONS = {
  teams: STAFF_PUSH_CONSENT_WORDING_VERSION,
  invite: STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION,
  invite_org: STAFF_INVITE_ORG_PUSH_CONSENT_WORDING_VERSION,
} as const;

/**
 * Staff notices consent for THIS phone (006 FR-025; purpose `staff_notices`, separate from guardian and admin notices).
 * `variant` picks the wording version the person saw: "teams" (the Teams-tab ask, `push.staff_notices.v3`, the default and
 * the Account switch) "invite" (the ask right after a team-role Accept, `push.staff_notices.invite.v3`) or "invite_org"
 * (after an org-wide role's Accept, `push.staff_notices.invite_org.v1`, 007).
 */
export const recordStaffNoticesConsent = (
  granted: boolean,
  variant: "invite" | "invite_org" | "teams" = "teams",
): Promise<boolean> =>
  recordNoticesConsent(
    {
      body: (installationId, granted) => ({
        installationId,
        channel: "push",
        purpose: "staff_notices",
        granted,
        consentWordingVersion: STAFF_CONSENT_VERSIONS[variant],
      }),
      setMirror: setStaffConsentMirror,
      otherOn: getAdminNoticesConsent,
    },
    granted,
  );
