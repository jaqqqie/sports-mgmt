import { noStyleLiteral } from "../src/rules/no-style-literal.js";
import { tester } from "./helpers.js";

const bad = (code: string, n = 1) => ({
  code,
  errors: Array.from({ length: n }, () => ({ messageId: "literal" })),
});

tester.run("no-style-literal", noStyleLiteral, {
  valid: [
    "const s = StyleSheet.create({ c: { flex: 1, flexGrow: 1, opacity: 0.5, zIndex: 2, aspectRatio: 1 } });",
    "const s = StyleSheet.create({ c: { margin: 0, padding: 0, width: '100%', height: '50%', top: 'auto' } });",
    "const s = makeStyles((t) => StyleSheet.create({ c: { padding: t.space.md, borderRadius: t.radius.sm, fontSize: t.type.body.fontSize } }));",
    "const s = StyleSheet.create({ c: { borderWidth: StyleSheet.hairlineWidth, minHeight: t.size.minTapTarget } });",
    "const a = <View style={{ width: layout.maxContentWidth, gap: t.space.sm }} />;",
    "const a = <View style={[styles.a, { padding: t.space.lg }]} />;",
    "const a = { padding: 8 };", // outside a style context
    "const a = <View hitSlop={{ top: 8, left: 8 }} />;", // not a style prop
    "const s = StyleSheet.create({ c: { flexDirection: 'row', alignItems: 'center' } });",
    "const s = StyleSheet.create({ c: { width: pct } });",
  ],
  invalid: [
    bad("const s = StyleSheet.create({ c: { padding: 8 } });"),
    bad("const s = StyleSheet.create({ c: { paddingHorizontal: 16, marginTop: 4 } });", 2),
    bad("const s = StyleSheet.create({ c: { gap: 4, rowGap: 2, columnGap: 2 } });", 3),
    bad(
      "const s = StyleSheet.create({ c: { fontSize: 16, lineHeight: 24, fontWeight: '600', letterSpacing: 0.5 } });",
      4,
    ),
    bad("const s = StyleSheet.create({ c: { fontFamily: 'Inter' } });"),
    bad(
      "const s = StyleSheet.create({ c: { color: 'x', backgroundColor: 1, borderTopColor: 'y' } });",
      3,
    ),
    bad(
      "const s = StyleSheet.create({ c: { borderRadius: 8, borderTopLeftRadius: 4, borderWidth: 1, borderBottomWidth: 2 } });",
      4,
    ),
    bad("const s = StyleSheet.create({ c: { width: 200, minWidth: 100, maxWidth: 400 } });", 3),
    bad("const s = StyleSheet.create({ c: { height: 44, minHeight: 44, maxHeight: 10 } });", 3),
    bad(
      "const s = StyleSheet.create({ c: { top: 4, right: 4, bottom: 4, left: 4, insetInline: 2 } });",
      5,
    ),
    bad("const s = StyleSheet.create({ c: { marginLeft: -4 } });"),
    bad("const s = StyleSheet.create({ c: { width: '80px' } });"),
    bad("const s = makeStyles((t) => StyleSheet.create({ c: { padding: 12 } }));"),
    bad("const s = makeStyles((t) => ({ c: { padding: 12 } }));"),
    bad("const a = <View style={{ margin: 8 }} />;"),
    bad("const a = <ScrollView contentContainerStyle={{ padding: 16 }} />;"),
    bad("const a = <View style={[styles.a, { padding: 16 }]} />;"),
    bad("const a = <View style={{ padding: big ? 16 : t.space.sm }} />;"),
    bad("const s = StyleSheet.create({ c: { shadowOffset: { width: 2, height: 2 } } });", 2),
  ],
});
