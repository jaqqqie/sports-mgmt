import { describe, expect, it } from "@jest/globals";
import { useQuery } from "@tanstack/react-query";
import { userEvent } from "@testing-library/react-native";
import { usePreventRemove, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { api as client } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { Button, ConfirmDialog, Heading, Screen, Text, TextField } from "@/ui";
import { newApi } from "../_support";
import { expectAccessible } from "../a11y";
import { aliceMe, c1AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";

function Demo() {
  const ref = useRef(null);
  useInitialFocus(ref, { keyboard: true });
  const [v, setV] = useState("");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  usePreventRemove(v.length > 0, ({ repeat }) => {
    setOpen(true);
    void repeat;
  });
  const kids = useQuery({ queryKey: queryKeys.children, queryFn: client.listChildren });
  const child = useQuery({
    queryKey: queryKeys.child(ID.c1),
    queryFn: () => client.getChild(ID.c1),
  });
  useRefreshOnFocus(() => {});
  return (
    <Screen>
      <Heading>Title</Heading>
      <TextField
        ref={ref}
        testID="f"
        label="First"
        value={v}
        onChangeText={setV}
        error={v === "x" ? "bad" : undefined}
      />
      <Text>{kids.data?.children.map((c) => c.firstName).join(",")}</Text>
      <Text>{child.data?.firstName ?? "none"}</Text>
      <Button
        label="Go"
        testID="go"
        onPress={() =>
          router.push({ pathname: "/(tabs)/kids/[childId]", params: { childId: "abc" } })
        }
      />
      <ConfirmDialog
        visible={open}
        testIDPrefix="discard"
        title="T"
        message="M"
        confirmLabel="Discard"
        cancelLabel="Keep"
        onConfirm={() => setOpen(false)}
        onCancel={() => setOpen(false)}
      />
    </Screen>
  );
}

describe("test harness (renderApp, fake API, router and focus doubles)", () => {
  it("drives focus, back-prevention, router, announcements and the 404-on-child rule", async () => {
    const api = newApi({ me: aliceMe, children: [c1AsAlice()] });
    const r = await renderApp(<Demo />, { api });
    expect(r.focus.testID()).toBe("f");
    expect(r.focus.keyboardRaised()).toBe(true);
    expect(r.view.getAllByText("Sam").length).toBeGreaterThan(0);
    await userEvent.type(r.byTestId("f"), "x");
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
    await expectAccessible(r);
    await userEvent.press(r.byTestId("go"));
    expect(r.router.lastHref()).toBe("/(tabs)/kids/abc");
    // child lost
    api.seed({ children: [] });
    r.device.appState.emit("background");
    r.device.appState.emit("active");
    await r.settle();
    expect(r.router.lastHref()).toBe("/(tabs)/kids");
    expect(r.announcements.join()).toMatch(/You no longer have access to Sam/);
  });
});
