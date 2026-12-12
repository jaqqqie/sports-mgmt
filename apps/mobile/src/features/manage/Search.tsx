import { type ComponentRef, type RefObject, useEffect, useRef } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { Button, EmptyState, Heading, makeStyles, Placeholder, Row, TextField } from "@/ui";
import { type Go, to } from "./nav";
import type { SearchResult, SearchResults } from "./searchResults";
import { SEARCH } from "./wording";

const useStyles = makeStyles((t) => ({
  block: { gap: t.space.sm },
  field: { gap: t.space.xs },
  group: { gap: t.space.sm },
}));

/**
 * The search field (020 US1 AS-6): "Search players, teams and families", with Clear once something is typed. `onFirstFocus` lets the
 * root read registrations only when search is first used (D4).
 */
export function SearchField({
  value,
  onChange,
  onFirstFocus,
}: {
  value: string;
  onChange: (text: string) => void;
  onFirstFocus: () => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.field}>
      <TextField
        label={SEARCH.label}
        value={value}
        onChangeText={onChange}
        onFocus={onFirstFocus}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        clearButtonMode="never"
        testID="manage-search"
      />
      {value !== "" ? (
        <View>
          <Button
            variant="secondary"
            label={SEARCH.clear}
            testID="manage-search-clear"
            onPress={() => onChange("")}
          />
        </View>
      ) : null}
    </View>
  );
}

function Group({
  title,
  items,
  go,
  refFor,
}: {
  title: string;
  items: readonly SearchResult[];
  go: Go;
  refFor: (id: string) => RefObject<ComponentRef<typeof Row> | null>;
}) {
  const styles = useStyles();
  if (items.length === 0) return null;
  return (
    <View style={styles.group}>
      <Heading level="heading">{title}</Heading>
      {items.map((r) => {
        const ref = refFor(r.id);
        return (
          <Row
            key={r.id}
            ref={ref}
            testID={`manage-result-${r.id}`}
            title={r.title}
            subtitle={r.subtitle}
            onPress={() => go(ref as RefObject<unknown>, to.result(r.target))}
          />
        );
      })}
    </View>
  );
}

/**
 * Search results in place of the root's other parts: Players, Families, Teams (each at most 20), "No matches" when none. The counts
 * are said when they change ("3 players, 1 family, 2 teams"), so a screen reader user typing in the field hears what they found.
 */
export function SearchResultsView({
  results,
  pending,
  go,
}: {
  results: SearchResults;
  pending: boolean;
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
  const { players, families, teams } = results;
  const total = players.length + families.length + teams.length;
  const said = SEARCH.announce(players.length, families.length, teams.length);
  const message = total === 0 ? (pending ? null : SEARCH.none) : said;
  useEffect(() => {
    if (message) announce(message);
  }, [message]);
  return (
    <View testID="manage-results" style={styles.block}>
      {total === 0 && !pending ? (
        <EmptyState testID="manage-no-matches" title={SEARCH.none} />
      ) : null}
      <Group title={SEARCH.players} items={players} go={go} refFor={refFor} />
      <Group title={SEARCH.families} items={families} go={go} refFor={refFor} />
      <Group title={SEARCH.teams} items={teams} go={go} refFor={refFor} />
      {pending ? <Placeholder /> : null}
    </View>
  );
}
