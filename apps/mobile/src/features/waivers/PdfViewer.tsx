import type { WaiverKind } from "@sm/domain";
import type { File } from "expo-file-system";
import { type ComponentRef, useCallback, useEffect, useRef, useState } from "react";
import { Modal, Platform, Share, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";
import { useInitialFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { describeError } from "@/features/common/errors";
import { Button, Heading, makeStyles, Text } from "@/ui";
import { removePdfs, writePdf } from "./pdfFile";
import { PAPER, VIEWER } from "./wording";

const useStyles = makeStyles((t) => ({
  root: { flex: 1, backgroundColor: t.color.background },
  head: { padding: t.space.lg, gap: t.space.sm },
  body: { flex: 1 },
  message: { padding: t.space.lg, gap: t.space.md },
  foot: { padding: t.space.lg, gap: t.space.sm },
}));

type State =
  | { status: "loading" }
  | { status: "shown"; file: File }
  | { status: "failed"; message: string };

/** iOS can report the app's own folder through its `/private` link. */
const sameFile = (a: string, b: string): boolean => {
  const plain = (uri: string) => uri.replace(/^file:\/\/\/private\//, "file:///");
  return plain(a) === plain(b);
};

/** Android's web view can't show a PDF: it goes to the phone's PDF app, which can save and share it. */
const outside = () => Platform.OS === "android";

/**
 * One PDF, over whatever opened it (049). The bytes are fetched with the caller's sign-in, written to the cache, shown (iOS) or
 * handed to the phone's PDF app (Android), and removed when the viewer closes. `onShown` runs once it is on the screen.
 */
export function PdfViewer({
  kind,
  load,
  onShown,
  onRefused,
  onClose,
}: {
  kind: WaiverKind;
  load: () => Promise<Uint8Array>;
  onShown?: () => void;
  /** Told of a refusal first; true when it has dealt with it (and closed the viewer). */
  onRefused?: (error: unknown) => boolean;
  onClose: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useInitialFocus(headingRef);
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  // Read through refs: the file is fetched once per try, however often the caller renders.
  const latest = useRef({ load, onShown, onRefused });
  latest.current = { load, onShown, onRefused };

  const handOver = useCallback(async (file: File): Promise<boolean> => {
    try {
      await file.preview({ mimeType: "application/pdf" });
      return true;
    } catch {
      setState({ status: "failed", message: VIEWER.noApp });
      return false;
    }
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is what asks for another try
  useEffect(() => {
    let closed = false;
    removePdfs();
    setState({ status: "loading" });
    void (async () => {
      try {
        const bytes = await latest.current.load();
        if (closed) return;
        const file = await writePdf(kind, bytes);
        if (closed) return removePdfs();
        if (outside() && !(await handOver(file))) return;
        if (closed) return;
        setState({ status: "shown", file });
        // Here the other app has it; the web view says for itself when the PDF is there (below).
        if (outside()) latest.current.onShown?.();
      } catch (error) {
        if (closed || latest.current.onRefused?.(error)) return;
        setState({
          status: "failed",
          message: isApiError(error, "waiver_damaged")
            ? VIEWER.damaged
            : describeError(error).message,
        });
      }
    })();
    return () => {
      closed = true;
      removePdfs();
    };
  }, [kind, attempt, handOver]);

  const file = state.status === "shown" ? state.file : null;
  return (
    <Modal animationType="slide" onRequestClose={onClose}>
      <View
        testID="pdf-viewer"
        style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      >
        <View style={styles.head}>
          <Heading ref={headingRef} level="heading">
            {PAPER[kind]}
          </Heading>
          <Button variant="secondary" label={VIEWER.close} testID="pdf-close" onPress={onClose} />
        </View>
        <View style={styles.body}>
          {state.status === "loading" ? (
            <View style={styles.message}>
              <Text tone="muted" testID="pdf-loading">
                {VIEWER.loading}
              </Text>
            </View>
          ) : null}
          {state.status === "failed" ? (
            <View style={styles.message}>
              <Text tone="danger" accessibilityRole="alert" testID="pdf-error">
                {state.message}
              </Text>
              <Button
                variant="secondary"
                label={VIEWER.retry}
                testID="pdf-retry"
                onPress={() => setAttempt((n) => n + 1)}
              />
            </View>
          ) : null}
          {file && !outside() ? (
            // Only this one file: no scripts and nowhere to go. Every address passes the whitelist, because the web view would
            // hand one that doesn't to the browser; the check below then refuses all but the file.
            <WebView
              testID="pdf-web"
              source={{ uri: file.uri }}
              onLoad={() => latest.current.onShown?.()}
              onError={() => setState({ status: "failed", message: VIEWER.cannotShow })}
              originWhitelist={["*"]}
              onShouldStartLoadWithRequest={(r) => sameFile(r.url, file.uri)}
              allowingReadAccessToURL={file.uri}
              allowFileAccess
              javaScriptEnabled={false}
              domStorageEnabled={false}
              allowsLinkPreview={false}
              setSupportMultipleWindows={false}
              dataDetectorTypes="none"
              incognito
            />
          ) : null}
          {file && outside() ? (
            <View style={styles.message}>
              <Text testID="pdf-outside">{VIEWER.opened}</Text>
            </View>
          ) : null}
        </View>
        {file ? (
          <View style={styles.foot}>
            <Button
              label={outside() ? VIEWER.openOutside : VIEWER.share}
              testID="pdf-share"
              onPress={() =>
                void (outside() ? handOver(file) : Share.share({ url: file.uri }).catch(() => {}))
              }
            />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}
