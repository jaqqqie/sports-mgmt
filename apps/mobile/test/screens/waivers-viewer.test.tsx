/** 049: the PDF viewer, shared by every place that shows a PDF. */
import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { ApiError } from "@/api/client";
import { PdfViewer } from "@/features/waivers/PdfViewer";
import { press } from "../_support";
import { renderApp } from "../render";

const cached = () => new File(Paths.cache, "waiver-liability.pdf");
const load = async () => new TextEncoder().encode("%PDF-1.4 test");
const view = (props: Partial<Parameters<typeof PdfViewer>[0]> = {}) =>
  renderApp(<PdfViewer kind="liability" load={load} onClose={() => {}} {...props} />);

const platform = Platform.OS;
afterEach(() => {
  Platform.OS = platform;
  jest.restoreAllMocks();
});

describe("[049] PDF viewer", () => {
  it("shows only the one local file, with no scripts, and removes it on leaving", async () => {
    const onShown = jest.fn();
    const leftOver = new File(Paths.cache, "waiver-photo.pdf");
    let kept = true;
    // The load runs after the clean-up, on this render's disk.
    const r = await view({
      onShown,
      load: async () => {
        kept = leftOver.exists;
        return load();
      },
    });
    expect(kept).toBe(false);
    const web = r.byTestId("pdf-web").props;
    expect(web.source.uri).toBe(cached().uri);
    expect(web.javaScriptEnabled).toBe(false);
    expect(web.onShouldStartLoadWithRequest({ url: cached().uri })).toBe(true);
    expect(web.onShouldStartLoadWithRequest({ url: "https://example.com/" })).toBe(false);
    expect(web.onShouldStartLoadWithRequest({ url: "file:///cache/other.pdf" })).toBe(false);
    expect(onShown).toHaveBeenCalled();
    await r.view.unmount();
    expect(cached().exists).toBe(false);
  });

  it("warns about a damaged file and shows nothing of it", async () => {
    const onShown = jest.fn();
    const r = await view({
      onShown,
      load: async () => {
        throw new ApiError(409, "waiver_damaged");
      },
    });
    expect(r.queryByTestId("pdf-error")).not.toBeNull();
    expect(r.queryByTestId("pdf-web")).toBeNull();
    expect(r.queryByTestId("pdf-share")).toBeNull();
    expect(onShown).not.toHaveBeenCalled();
  });

  it("hands the file to another app on Android", async () => {
    Platform.OS = "android";
    const preview = jest.spyOn(File.prototype, "preview");
    const onShown = jest.fn();
    const r = await view({ onShown });
    expect(r.queryByTestId("pdf-web")).toBeNull();
    expect(preview).toHaveBeenCalledTimes(1);
    expect(onShown).toHaveBeenCalled();
    await press(r, "pdf-share");
    expect(preview).toHaveBeenCalledTimes(2);
  });

  it("does not count as read when no app can open it", async () => {
    Platform.OS = "android";
    jest.spyOn(File.prototype, "preview").mockRejectedValue(new Error("no app"));
    const onShown = jest.fn();
    const r = await view({ onShown });
    expect(r.queryByTestId("pdf-error")).not.toBeNull();
    expect(onShown).not.toHaveBeenCalled();
  });
});
