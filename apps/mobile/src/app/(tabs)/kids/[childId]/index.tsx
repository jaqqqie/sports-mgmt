import type { ChildDetail } from "@sm/contracts";
import { useQuery } from "@tanstack/react-query";
import { Stack, useFocusEffect, useRouter, useScrollToTop } from "expo-router";
import {
  type ComponentRef,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type ScrollView, View } from "react-native";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { useSession } from "@/auth/session";
import { useChatRooms } from "@/features/chat/useChatRooms";
import { ChildHeader } from "@/features/children/ChildHeader";
import { ChildNextCard, ChildQuickActions, type Go } from "@/features/children/ChildNextCard";
import { ChildSignUps, useChildSignUps } from "@/features/children/ChildSignUps";
import { ChildSwitcher } from "@/features/children/ChildSwitcher";
import { useChild } from "@/features/children/useChild";
import { CHILD_PAGE } from "@/features/children/wording";
import { LoadError } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { GuardianList } from "@/features/guardians/GuardianList";
import { useNeedsYou } from "@/features/home/useNeedsYou";
import { useOriginBack } from "@/features/notices/useOriginBack";
import { DETAILS } from "@/features/registration/detailsWording";
import { takePayAfterRegister } from "@/features/registration/payAfterRegister";
import { SeasonsCard } from "@/features/registration/SeasonsCard";
import { useChildRegistrations } from "@/features/registration/useRegistrationQueries";
import { SEASONS } from "@/features/registration/wording";
import { useChildSchedules } from "@/features/schedules/NextBox";
import { Button, Card, Heading, makeStyles, Placeholder, Row, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({ section: { gap: t.space.md } }));

/**
 * The child page's parts, in order (018 FR-001): the after-Register line (when due), the switcher, the header, Next up and the quick
 * actions, Teams & seasons with the open sign-ups, Guardians, Details (047), More options. Remounted per child (the switcher swaps the child in place).
 */
function Profile({ child }: { child: ChildDetail }) {
  const styles = useStyles();
  const router = useRouter();
  const session = useSession();
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const bannerRef = useRef<ComponentRef<typeof Text>>(null);
  const editRef = useRef<ComponentRef<typeof Button>>(null);
  const moreRef = useRef<ComponentRef<typeof Button>>(null);
  const detailsRef = useRef<ComponentRef<typeof Button>>(null);
  // Back from a page opened here focuses the control that opened it; pages that don't remember one leave focus alone (001 FR-031).
  const noFallback = useRef<unknown>(null);
  // 013: back from the pay step opened by Register (no opener to remember) focuses the after-Register card.
  const returnTarget = useMemo(
    () => ({
      get current() {
        return bannerRef.current ?? noFallback.current;
      },
    }),
    [],
  );
  const remember = useReturnFocus(returnTarget as RefObject<unknown>);
  const go: Go = (opener, href) => {
    remember(opener);
    router.push(href as never);
  };
  /** 013: the row's Pay opens the pay step (the blur ends the confirmation line, as for any page opened from here). */
  const openPay = (opener: RefObject<unknown>, registrationId: string) => {
    remember(opener);
    router.push({
      pathname: "/(tabs)/kids/[childId]/pay",
      params: { childId: child.id, registrationId, from: "child" },
    });
  };
  // 009: right after Register the page opens with `registered=<id>`: the confirmation line (from the child's registrations, matched by
  // id) is shown and takes focus when it arrives. It is shown for this visit only: leaving the page drops it.
  // Blur ends it (009), except the blur by the pay step Register pushes (013: Pay later returns to it, focused; `payAfterRegister`).
  const registeredParam = useStringParam("registered");
  const [bannerFor, setBannerFor] = useState(registeredParam);
  const shownFor = useRef(bannerFor);
  shownFor.current = bannerFor;
  useFocusEffect(
    useCallback(
      () => () => {
        if (!takePayAfterRegister(shownFor.current)) setBannerFor("");
      },
      [],
    ),
  );
  const registrations = useChildRegistrations(child.id);
  // 050: an offer arrives while the page is out of sight.
  useRefreshOnFocus(registrations.refetch);
  const confirmed =
    bannerFor === "" ? undefined : registrations.data?.items.find((i) => i.id === bannerFor);
  useFocusWhenReady(headingRef, true);
  useFocusWhenReady(bannerRef, confirmed !== undefined);

  const kids = useQuery({
    queryKey: queryKeys.children,
    queryFn: api.listChildren,
    enabled: session.status === "signedIn",
  });
  const schedules = useChildSchedules(child.id);
  const rooms = useChatRooms();
  const inRoom = (teamId: string) => rooms.data?.active.some((r) => r.teamId === teamId) ?? false;
  const signUps = useChildSignUps(child.id);
  const offers = useNeedsYou();

  const managing = child.myRole === "managing";
  const atLimit = managing && !child.can.invite;
  const id = child.id;

  return (
    <>
      {confirmed ? (
        <Card testID="child-registered-card">
          <Text ref={bannerRef} accessibilityRole="alert" testID="child-registered-banner">
            {SEASONS.banner(child.firstName, confirmed.seasonName, confirmed.orgName)}
          </Text>
        </Card>
      ) : null}
      <ChildSwitcher
        kids={kids.data?.children ?? []}
        current={id}
        onSwitch={(next) => router.setParams({ childId: next, registered: "" })}
        onAdd={() => router.push("/(tabs)/kids/add")}
      />
      <ChildHeader
        child={child}
        headingRef={headingRef}
        editRef={editRef}
        onEdit={() =>
          go(editRef, { pathname: "/(tabs)/kids/[childId]/edit", params: { childId: id } })
        }
      />

      <ChildNextCard childId={id} schedules={schedules} go={go} />
      <ChildQuickActions childId={id} schedules={schedules} inRoom={inRoom} go={go} />

      <SeasonsCard
        child={child}
        registrations={registrations}
        afterCount={signUps.length}
        after={
          <ChildSignUps
            items={signUps}
            childId={id}
            onOpen={(opener, code) =>
              go(opener, { pathname: "/(tabs)/kids/sign-up", params: { c: code } })
            }
          />
        }
        teamIdFor={(registrationId) =>
          schedules.data?.items.find((x) => x.registrationId === registrationId)?.team.id
        }
        openSchedule={go}
        openPay={openPay}
        openWaivers={(opener, registrationId) =>
          go(opener, {
            pathname: "/(tabs)/kids/[childId]/waivers",
            params: { childId: id, registrationId },
          })
        }
        openSignUp={(opener, code) =>
          go(opener, { pathname: "/(tabs)/kids/sign-up", params: { c: code } })
        }
        onFind={offers.isPending ? undefined : (opener) => go(opener, "/(tabs)/kids/find")}
      />

      <View style={styles.section}>
        <Heading level="heading">Guardians</Heading>
        <GuardianList
          child={child}
          go={{
            remove: (g) =>
              router.push({
                pathname: "/(tabs)/kids/[childId]/remove",
                params: { childId: id, guardianshipId: g.guardianshipId },
              }),
            handOff: (g) =>
              router.push({
                pathname: "/(tabs)/kids/[childId]/hand-off",
                params: { childId: id, guardianshipId: g.guardianshipId },
              }),
            openInvite: (invite) =>
              router.push({
                pathname: "/(tabs)/kids/[childId]/invite",
                params: { childId: id, inviteId: invite.inviteId },
              }),
          }}
        />
        {child.can.invite || atLimit ? (
          <Button
            label="Invite a guardian"
            testID="child-invite"
            disabled={atLimit}
            onPress={() =>
              router.push({ pathname: "/(tabs)/kids/[childId]/invite", params: { childId: id } })
            }
          />
        ) : null}
        {atLimit ? (
          <Text variant="caption" tone="muted" testID="child-invite-limit">
            {`A child can have up to ${child.limits.maxGuardiansAndInvites} guardians and pending invites.`}
          </Text>
        ) : null}
      </View>

      <Row
        ref={detailsRef}
        title={DETAILS.row}
        testID="child-details"
        onPress={() =>
          go(detailsRef, { pathname: "/(tabs)/kids/[childId]/details", params: { childId: id } })
        }
      />
      <Row
        ref={moreRef}
        title={CHILD_PAGE.more}
        testID="child-more"
        onPress={() =>
          go(moreRef, { pathname: "/(tabs)/kids/[childId]/more", params: { childId: id } })
        }
      />
    </>
  );
}

/** Child profile (001 US2, 009, 011, 018): the child's page in the Family tab. */
export default function ChildProfile() {
  const childId = useStringParam("childId");
  const originBack = useOriginBack(childId);
  const child = useChild(childId);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef);
  useRefreshOnFocus(child.refetch);
  // The switcher swaps the child in place (018 D3): the new child's page starts at the top.
  const shown = useRef(childId);
  useEffect(() => {
    if (shown.current === childId) return;
    shown.current = childId;
    scrollRef.current?.scrollTo?.({ y: 0, animated: false });
  }, [childId]);

  return (
    <Screen scroll scrollRef={scrollRef}>
      <Stack.Screen options={{ title: CHILD_PAGE.title, ...originBack }} />
      {child.isError ? (
        <LoadError error={child.error} onRetry={() => void child.refetch()} />
      ) : null}
      {child.isPending ? <Placeholder /> : null}
      {child.data ? <Profile key={child.data.id} child={child.data} /> : null}
    </Screen>
  );
}
