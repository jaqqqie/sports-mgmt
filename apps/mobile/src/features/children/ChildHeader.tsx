import type { ChildDetail } from "@sm/contracts";
import type { ComponentRef, Ref } from "react";
import { View } from "react-native";
import { Button, Heading, makeStyles, Text } from "@/ui";
import { bornLine, CHILD_PAGE } from "./wording";

const useStyles = makeStyles((t) => ({
  header: { gap: t.space.xs },
  row: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    gap: t.space.sm,
  },
  name: { flexShrink: 1 },
}));

/**
 * The child page's header (018 FR-003, US1 AS-3): the full name (the page's heading), "Born April 2, 2016 · Goes by Avie", and Edit
 * (spoken "Edit details", today's label) opening today's Edit page. No grade: no guardian read returns it (FR-011).
 */
export function ChildHeader({
  child,
  headingRef,
  editRef,
  onEdit,
}: {
  child: ChildDetail;
  headingRef: Ref<ComponentRef<typeof Text>>;
  editRef: Ref<ComponentRef<typeof Button>>;
  onEdit: () => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.header}>
      <View style={styles.row}>
        <View style={styles.name}>
          <Heading ref={headingRef} testID="child-heading">
            {`${child.firstName} ${child.lastName}`}
          </Heading>
        </View>
        <Button
          ref={editRef}
          variant="secondary"
          label={CHILD_PAGE.edit}
          accessibilityLabel={CHILD_PAGE.editSpoken}
          testID="child-edit"
          onPress={onEdit}
        />
      </View>
      <Text tone="muted" testID="child-born">
        {bornLine(child.dateOfBirth, child.preferredName)}
      </Text>
    </View>
  );
}
