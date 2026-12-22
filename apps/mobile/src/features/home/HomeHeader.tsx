import type { ComponentRef, Ref } from "react";
import { View } from "react-native";
import { Heading, Icon, IconButton, makeStyles, Tappable, Text } from "@/ui";
import { HOME } from "./wording";

const useStyles = makeStyles((t) => ({
  row: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    alignItems: "center" as const,
    gap: t.space.sm,
  },
  title: { flexGrow: 1 },
  controls: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.xs },
  avatar: {
    width: t.size.avatar,
    height: t.size.avatar,
    minWidth: t.size.minTapTarget,
    minHeight: t.size.minTapTarget,
    borderRadius: t.radius.full,
    backgroundColor: t.color.surfaceRaised,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
}));

/** The avatar's initials are drawn at most this large (it is a fixed-size circle; the name beside it is spoken in full). */
const AVATAR_MAX_FONT_SCALE = 2;

/**
 * Home's header (FR-003, FR-005): the heading (today's weekday), the adult's initials
 * (spoken "Account") and a bell (spoken "Activity"). Neither shows an unread count.
 */
export function HomeHeader({
  title,
  titleRef,
  initials,
  onAccount,
  onActivity,
  onAdmin,
  avatarRef,
  bellRef,
  adminRef,
}: {
  title: string;
  titleRef: Ref<ComponentRef<typeof Heading>>;
  initials: string;
  onAccount: () => void;
  onActivity: () => void;
  /** 038: the way into admin mode; undefined for an adult with no admin role. */
  onAdmin?: (() => void) | undefined;
  avatarRef: (node: unknown) => void;
  bellRef: (node: unknown) => void;
  adminRef: (node: unknown) => void;
}) {
  const styles = useStyles();
  return (
    <View>
      <View style={styles.row}>
        <View style={styles.title}>
          <Heading ref={titleRef} level="display" testID="home-title">
            {title}
          </Heading>
        </View>
        <View style={styles.controls}>
          {onAdmin ? (
            <Tappable
              ref={adminRef}
              look="chip"
              label={HOME.adminMode}
              onPress={onAdmin}
              testID="home-admin"
            >
              <Icon name="admin" />
              <Text variant="label" maxFontSizeMultiplier={AVATAR_MAX_FONT_SCALE}>
                {HOME.admin}
              </Text>
            </Tappable>
          ) : null}
          <IconButton
            ref={bellRef}
            icon="bell"
            label={HOME.activity}
            onPress={onActivity}
            testID="home-bell"
          />
          <Tappable ref={avatarRef} label={HOME.account} onPress={onAccount} testID="home-avatar">
            <View style={styles.avatar}>
              <Text
                variant="label"
                importantForAccessibility="no"
                maxFontSizeMultiplier={AVATAR_MAX_FONT_SCALE}
              >
                {initials}
              </Text>
            </View>
          </Tappable>
        </View>
      </View>
    </View>
  );
}
