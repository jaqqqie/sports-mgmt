import { noRawRnPrimitives } from "../src/rules/no-raw-rn-primitives.js";
import { tester } from "./helpers.js";

const bad = (code: string, n = 1) => ({
  code,
  errors: Array.from({ length: n }, () => ({ messageId: "raw" })),
});

tester.run("no-raw-rn-primitives", noRawRnPrimitives, {
  valid: [
    "import { View, ScrollView, StyleSheet, FlatList } from 'react-native';",
    "import { Text } from '../ui/Text';",
    "import { Text } from '@/ui';",
    "import { Text } from 'some-other-lib';",
    "import RN from 'react-native';",
    "import type { TextProps } from 'react-native';",
    "import { Platform, useColorScheme } from 'react-native';",
  ],
  invalid: [
    bad("import { Text } from 'react-native';"),
    bad("import { View, TextInput } from 'react-native';"),
    bad("import { Pressable } from 'react-native';"),
    bad("import { TouchableOpacity } from 'react-native';"),
    bad(
      "import { TouchableHighlight, TouchableWithoutFeedback, TouchableNativeFeedback } from 'react-native';",
      3,
    ),
    bad("import { Button } from 'react-native';"),
    bad("import { Text as RNText } from 'react-native';"),
    bad("import { Text, Pressable, TextInput } from 'react-native';", 3),
  ],
});
