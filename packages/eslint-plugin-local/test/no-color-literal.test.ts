import { noColorLiteral } from "../src/rules/no-color-literal.js";
import { tester } from "./helpers.js";

const bad = (code: string, n = 1) => ({
  code,
  errors: Array.from({ length: n }, () => ({ messageId: "literal" })),
});

tester.run("no-color-literal", noColorLiteral, {
  valid: [
    "const a = <View style={{ backgroundColor: t.color.surface }} />;",
    "const s = StyleSheet.create({ c: { color: theme.color.text } });",
    "const a = <Icon name='orange' label='white' />;", // named colour words outside colour keys
    "const a = { team: 'red' };",
    "const a = <Text>#fff</Text>;", // text children are not props
    "const a = { id: '#1' };",
    "const a = <View testID='#abcd1' />;", // 5 hex digits is not a colour
    "const a = <View color={cond ? t.color.text : t.color.accent} />;",
  ],
  invalid: [
    bad("const a = <Text color='#fff' />;"),
    bad("const a = <Text color={'#FFFFFF'} />;"),
    bad("const a = <Icon fill='#12345678' />;"),
    bad("const a = <View style={{ backgroundColor: '#000' }} />;"),
    bad("const s = StyleSheet.create({ c: { color: 'rgb(0,0,0)' } });"),
    bad("const s = StyleSheet.create({ c: { color: 'RGBA(0,0,0,.5)' } });"),
    bad("const s = { x: { borderColor: 'hsl(10, 20%, 30%)' } };"),
    bad("const s = { backgroundColor: 'red' };"),
    bad("const s = { tintColor: 'White' };"),
    bad("const a = <View color='blue' />;"),
    bad("const a = <Text color={dark ? '#fff' : '#000'} />;", 2),
    bad("const a = { shadowColor: `#000` };"),
    bad("const a = <View style={{ anything: '#abc' }} />;"), // hex flagged under any key
  ],
});
