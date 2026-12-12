import { type ComponentRef, type RefObject, useRef } from "react";
import { View } from "react-native";
import { LoadError } from "@/features/common/errors";
import { Heading, makeStyles, Placeholder, Row } from "@/ui";
import { type Go, to } from "./nav";
import type { TodoRow } from "./todoRows";
import { TODO } from "./wording";

const useStyles = makeStyles((t) => ({ block: { gap: t.space.sm } }));

/**
 * To do (020 US1 AS-3): "To do · <n>", then one row per thing waiting for an admin, each opening today's page for it (Registrations,
 * the confirm page, Staff). The org's name is each row's second line when the adult administers several orgs. Absent when there is
 * nothing to do; the 014 placeholder while the reads it is built from are on their way; the error box when one of them failed.
 */
export function ToDo({
  rows,
  several,
  pending,
  failed,
  onRetry,
  go,
}: {
  rows: readonly TodoRow[];
  several: boolean;
  pending: boolean;
  failed: unknown;
  onRetry: () => void;
  go: Go;
}) {
  const styles = useStyles();
  const refs = useRef(new Map<string, RefObject<ComponentRef<typeof Row> | null>>());
  const refFor = (id: string) => {
    let ref = refs.current.get(id);
    if (!ref) {
      ref = { current: null };
      refs.current.set(id, ref);
    }
    return ref;
  };
  if (rows.length === 0 && !failed) return pending ? <Placeholder /> : null;
  return (
    <View testID="manage-todo" style={styles.block}>
      {rows.length > 0 ? (
        <Heading level="title" testID="manage-todo-heading">
          {TODO.heading(rows.length)}
        </Heading>
      ) : null}
      {failed ? <LoadError error={failed} onRetry={onRetry} /> : null}
      {rows.map((row) => {
        const ref = refFor(row.id);
        return (
          <Row
            key={row.id}
            ref={ref}
            testID={`manage-todo-${row.id}`}
            title={row.title}
            subtitle={several ? row.orgName : undefined}
            onPress={() => go(ref as RefObject<unknown>, to.todo(row))}
          />
        );
      })}
    </View>
  );
}
