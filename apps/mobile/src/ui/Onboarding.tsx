import { onboarding } from "@sm/theme";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { type ComponentProps, type ReactNode, useState } from "react";
import { Image, Platform, TextInput, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { LEGAL_VIEW_ONLY, type LegalDocId, legalDocs } from "./legalContent";
import { Sheet } from "./Sheet";
import { Tappable } from "./Tappable";
import { Heading, MAX_FONT_SCALE, Text } from "./Text";
import { TextField } from "./TextField";
import { useTheme } from "./theme";

const android = Platform.OS === "android";
const o = onboarding;

export function OnboardingFonts({ children }: { children: ReactNode }) {
  useFonts({
    "Anton-Regular": require("../../assets/fonts/Anton-Regular.ttf"),
    "Inter-Regular": require("../../assets/fonts/Inter-Regular.ttf"),
    "Inter-Medium": require("../../assets/fonts/Inter-Medium.ttf"),
    "Inter-SemiBold": require("../../assets/fonts/Inter-SemiBold.ttf"),
    "Inter-Bold": require("../../assets/fonts/Inter-Bold.ttf"),
  });
  return (
    <>
      <StatusBar style="dark" />
      {children}
    </>
  );
}

export function BrandLogo({
  height = o.size.logo,
  tone = "black",
}: {
  height?: number;
  tone?: "black" | "white";
}) {
  const source =
    tone === "white"
      ? require("../../assets/images/sideline360-logo-white.png")
      : require("../../assets/images/sideline360-logo.png");
  return (
    <Image
      source={source}
      accessibilityRole="image"
      accessibilityLabel="Sideline360"
      resizeMode="contain"
      style={{ height, width: height * o.size.logoAspect }}
    />
  );
}

export function PasswordToggle({
  shown,
  onPress,
  testID,
}: {
  shown: boolean;
  onPress: () => void;
  testID?: string | undefined;
}) {
  const t = useTheme();
  return (
    <Tappable
      label={shown ? "Hide password" : "Show password"}
      onPress={onPress}
      {...(testID ? { testID } : null)}
    >
      <View
        style={{
          minWidth: t.size.minTapTarget,
          minHeight: t.size.minTapTarget,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={shown ? "eye-off" : "eye"} tone="muted" />
      </View>
    </Tappable>
  );
}

export function PasswordField({
  label,
  value,
  onChangeText,
  error,
  testID,
  ...input
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  error?: string | undefined;
  testID?: string;
} & Omit<
  ComponentProps<typeof TextInput>,
  "style" | "value" | "onChangeText" | "secureTextEntry" | "ref"
>) {
  const [shown, setShown] = useState(false);
  return (
    <TextField
      {...input}
      label={label}
      value={value}
      onChangeText={onChangeText}
      error={error}
      testID={testID}
      secureTextEntry={!shown}
      autoCapitalize="none"
      autoCorrect={false}
      textContentType="password"
      trailing={
        <PasswordToggle
          shown={shown}
          onPress={() => setShown((v) => !v)}
          {...(testID ? { testID: `${testID}-toggle` } : null)}
        />
      }
    />
  );
}

export function AppleMark() {
  const t = useTheme();
  return (
    <Svg width={o.size.mark} height={o.size.mark} viewBox="0 0 20 24">
      <Path
        fill={t.color.onAccent}
        d="M16.4 12.7c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.3-.9-1.7 0-3.3 1-4.1 2.5-1.8 3.1-.5 7.6 1.3 10.1.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8s2 .8 3.3.8c1.4 0 2.3-1.2 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9-.1 0-2.8-1.1-2.8-3.9zM13.9 5.2c.7-.9 1.2-2 1-3.2-1 0-2.2.7-2.9 1.5-.6.7-1.2 1.9-1 3 1.1.1 2.2-.5 2.9-1.3z"
      />
    </Svg>
  );
}

export function GoogleMark() {
  return (
    <Svg width={o.size.mark} height={o.size.mark} viewBox="0 0 48 48">
      <Path
        fill={o.color.googleRed}
        d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.5 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"
      />
      <Path
        fill={o.color.googleBlue}
        d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.7 6c4.5-4.2 6.9-10.3 6.9-17.7z"
      />
      <Path
        fill={o.color.googleYellow}
        d="M10.5 28.7A14.5 14.5 0 0 1 9.7 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"
      />
      <Path
        fill={o.color.googleGreen}
        d="M24 48c6.3 0 11.6-2.1 15.5-5.7l-7.7-6c-2.1 1.4-4.8 2.3-7.8 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"
      />
    </Svg>
  );
}

export function AuthHeader({
  title,
  onBack,
  backTestID = "auth-back",
}: {
  title: string;
  onBack: () => void;
  backTestID?: string;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        minHeight: android ? o.size.appBarAndroid : o.size.appBarIos,
        paddingHorizontal: t.space.md,
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: o.color.navy,
      }}
    >
      <Tappable label="Back" onPress={onBack} testID={backTestID}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: t.space.xs }}>
          <Icon name="back" color="onAccent" />
          {android ? null : (
            <Text variant="body" color="onAccent">
              Back
            </Text>
          )}
        </View>
      </Tappable>
      <View style={{ flex: 1, alignItems: android ? "flex-start" : "center" }}>
        <Text variant="body" color="onAccent">
          {title}
        </Text>
      </View>
      <BrandLogo height={o.size.headerLogo} tone="white" />
    </View>
  );
}

export function AccountStepper() {
  const t = useTheme();
  const steps = [
    { n: "1", label: "1. Account", current: true },
    { n: "2", label: "2. Family", current: false },
    { n: "3", label: "3. Players", current: false },
  ];
  return (
    <View
      style={{
        backgroundColor: t.color.surface,
        borderBottomWidth: t.size.hairline,
        borderBottomColor: t.color.border,
        paddingHorizontal: t.space.xl,
        paddingVertical: t.space.md,
        gap: t.space.sm,
      }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text variant="caption" tone="accent">
          Step 1 of 3
        </Text>
        <Text variant="caption" tone="muted">
          Account
        </Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: t.space.xxl }}>
        {steps.map((step, i) => (
          <View
            key={step.n}
            style={{ flexDirection: "row", alignItems: "center", flex: i < 2 ? 1 : 0 }}
          >
            <View
              style={{
                width: o.size.step,
                height: o.size.step,
                borderRadius: o.radius.step,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: step.current ? t.color.accent : t.color.surface,
                borderWidth: t.size.hairline * 2,
                borderColor: step.current ? t.color.accent : t.color.border,
              }}
            >
              <Text variant="caption" tone={step.current ? "onAccent" : "muted"}>
                {step.n}
              </Text>
            </View>
            {i < 2 ? (
              <View
                style={{
                  flex: 1,
                  height: o.size.stepLine,
                  marginHorizontal: t.space.sm,
                  backgroundColor: t.color.border,
                }}
              />
            ) : null}
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        {steps.map((step) => (
          <Text
            key={step.label}
            variant="caption"
            tone={step.current ? "accent" : "muted"}
            align="center"
          >
            {step.label}
          </Text>
        ))}
      </View>
    </View>
  );
}

export function passwordScore(password: string): { filled: number; label: string } {
  if (!password) return { filled: 0, label: "" };
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  const labels = ["Weak", "Fair", "Good", "Strong"];
  const filled = Math.max(1, score);
  return { filled, label: labels[filled - 1] ?? "Weak" };
}

export function StrengthMeter({ password }: { password: string }) {
  const t = useTheme();
  const { filled, label } = passwordScore(password);
  return (
    <View
      accessibilityLabel={label ? `Password strength ${label}` : "Password strength"}
      style={{ flexDirection: "row", alignItems: "center", gap: t.space.sm, marginTop: t.space.sm }}
    >
      <View style={{ flex: 1, flexDirection: "row", gap: t.space.xs }}>
        {[0, 1, 2, 3].map((i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: o.size.strength,
              borderRadius: o.radius.strength,
              backgroundColor: i < filled ? t.color.success : t.color.border,
            }}
          />
        ))}
      </View>
      {label ? (
        <Text variant="caption" tone="success">
          {label}
        </Text>
      ) : null}
    </View>
  );
}

export function LegalLinks({
  prefix,
  suffix,
  align = "center",
  onOpen,
}: {
  prefix: string;
  suffix?: string;
  align?: "left" | "center";
  onOpen: (doc: LegalDocId) => void;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: align === "center" ? "center" : "flex-start",
        alignItems: "center",
      }}
    >
      {prefix ? (
        <Text variant="caption" tone="muted">
          {prefix}
        </Text>
      ) : null}
      <Tappable
        label="Terms of Service"
        role="link"
        testID="legal-terms"
        onPress={() => onOpen("terms")}
      >
        <Text variant="caption" tone="accent" underline>
          Terms of Service
        </Text>
      </Tappable>
      <Text variant="caption" tone="muted">
        {" and "}
      </Text>
      <Tappable
        label="Privacy Policy"
        role="link"
        testID="legal-privacy"
        onPress={() => onOpen("privacy")}
      >
        <Text variant="caption" tone="accent" underline>
          Privacy Policy
        </Text>
      </Tappable>
      {suffix ? (
        <Text variant="caption" tone="muted">
          {suffix}
        </Text>
      ) : null}
      <View style={{ width: t.space.none }} />
    </View>
  );
}

export function ShieldMark() {
  const t = useTheme();
  return (
    <View
      style={{
        width: o.size.shieldRing,
        height: o.size.shieldRing,
        borderRadius: o.size.shieldRing / 2,
        backgroundColor: o.color.shieldRing,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <View
        style={{
          width: o.size.shieldCore,
          height: o.size.shieldCore,
          borderRadius: o.size.shieldCore / 2,
          backgroundColor: t.color.accent,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name="shield" color="onAccent" />
      </View>
    </View>
  );
}

export function CodeBoxes({
  value,
  onChange,
  inputRef,
}: {
  value: string;
  onChange: (next: string) => void;
  inputRef: ComponentProps<typeof TextInput>["ref"];
}) {
  const t = useTheme();
  const active = Math.min(value.length, 5);
  return (
    <View style={{ alignItems: "center" }}>
      <View
        style={{
          flexDirection: "row",
          gap: o.size.codeGap,
          width: "100%",
          justifyContent: "center",
        }}
      >
        {[0, 1, 2, 3, 4, 5].map((i) => {
          const filled = value[i] ?? "";
          const current = i === active || (value.length === 6 && i === 5);
          return (
            <View
              key={i}
              style={{
                flex: 1,
                maxWidth: o.size.codeBoxW,
                height: o.size.codeBoxH,
                borderRadius: android ? o.size.codeRadiusAndroid : o.size.codeRadiusIos,
                borderWidth: current ? t.size.hairline * 2 : t.size.hairline,
                borderColor: current ? t.color.accent : t.color.border,
                backgroundColor: t.color.surface,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text variant="title">{filled}</Text>
            </View>
          );
        })}
      </View>
      <TextInput
        ref={inputRef}
        testID="code-input"
        value={value}
        onChangeText={(text) => onChange(text.replace(/\D/g, "").slice(0, 6))}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={6}
        autoCorrect={false}
        caretHidden
        accessibilityLabel="6-digit code"
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{
          position: "absolute",
          width: "100%",
          height: o.size.codeBoxH,
          opacity: 0.02,
          color: t.color.text,
        }}
      />
    </View>
  );
}

export function LegalSheet({ doc, onClose }: { doc: LegalDocId | null; onClose: () => void }) {
  const content = doc ? legalDocs[doc] : null;
  if (!doc || !content) return null;
  return (
    <Sheet testID="legal-sheet" onClose={onClose}>
      <Heading level="title">{content.title}</Heading>
      <Text variant="caption" tone="muted">
        {content.updated}
      </Text>
      <Text variant="caption" tone="default">
        {content.banner}
      </Text>
      {content.sections.map((section) => (
        <View key={section.heading}>
          <Text variant="label">{section.heading}</Text>
          <Text variant="caption" tone="muted">
            {section.body}
          </Text>
        </View>
      ))}
      <Text variant="caption" tone="muted" align="center">
        {LEGAL_VIEW_ONLY}
      </Text>
      <Button label="Close" variant="secondary" testID="legal-sheet-close" onPress={onClose} />
    </Sheet>
  );
}

export function CreateAccountHeader({ onBack }: { onBack: () => void }) {
  return <AuthHeader title="Create Account" onBack={onBack} backTestID="create-account-back" />;
}
