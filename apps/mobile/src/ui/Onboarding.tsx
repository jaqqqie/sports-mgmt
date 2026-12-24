import { onboarding } from "@sm/theme";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import { type ComponentProps, type ReactNode, useState } from "react";
import {
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  Text as RNText,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { LEGAL_VIEW_ONLY, type LegalDocId, legalDocs } from "./legalContent";
import { MAX_FONT_SCALE } from "./Text";

const android = Platform.OS === "android";
const o = onboarding;

function Glyph({ d, color, size = o.size.mark }: { d: string; color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d={d}
        stroke={color}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

export function OnboardingText({
  children,
  look = "body",
  color = o.color.text,
  align,
  testID,
  alert,
  header,
  underline,
}: {
  children: ReactNode;
  look?:
    | "body"
    | "heading"
    | "org"
    | "kicker"
    | "button"
    | "label"
    | "legal"
    | "link"
    | "subtitle"
    | "navIos"
    | "navAndroid"
    | "step"
    | "strength"
    | "verify"
    | "sheetTitle"
    | "codeDigit";
  color?: string;
  align?: "left" | "center" | "right";
  testID?: string;
  alert?: boolean;
  header?: boolean;
  underline?: boolean;
}) {
  const spec =
    look === "heading"
      ? o.type.title
      : look === "org"
        ? o.type.org
        : look === "kicker"
          ? o.type.kicker
          : look === "button"
            ? o.type.button
            : look === "label"
              ? o.type.label
              : look === "legal"
                ? o.type.legal
                : look === "link"
                  ? o.type.link
                  : look === "subtitle"
                    ? o.type.subtitle
                    : look === "navIos"
                      ? o.type.navIos
                      : look === "navAndroid"
                        ? o.type.navAndroid
                        : look === "step"
                          ? o.type.step
                          : look === "strength"
                            ? o.type.strength
                            : look === "verify"
                              ? o.type.verify
                              : look === "sheetTitle"
                                ? o.type.sheetTitle
                                : look === "codeDigit"
                                  ? o.type.codeDigit
                                  : o.type.body;
  const display =
    look === "heading" || look === "org" || look === "verify" || look === "sheetTitle";
  const family = display
    ? o.font.heading
    : look === "kicker" ||
        look === "button" ||
        look === "link" ||
        look === "label" ||
        look === "step" ||
        look === "codeDigit"
      ? o.font.bold
      : look === "navIos" || look === "navAndroid"
        ? o.font.medium
        : o.font.regular;
  return (
    <RNText
      testID={testID}
      accessibilityRole={alert ? "alert" : header ? "header" : undefined}
      accessibilityLiveRegion={alert ? "polite" : undefined}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      style={{
        fontFamily: family,
        fontSize: spec.fontSize,
        lineHeight: spec.lineHeight,
        letterSpacing: "letterSpacing" in spec ? spec.letterSpacing : undefined,
        color,
        textAlign: align,
        textTransform: display || look === "kicker" ? "uppercase" : "none",
        textDecorationLine: underline ? "underline" : "none",
      }}
    >
      {children}
    </RNText>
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

export function OnboardingScreen({
  children,
  footer,
  header,
  testID = "screen",
}: {
  children: ReactNode;
  footer?: ReactNode;
  header?: ReactNode;
  testID?: string;
}) {
  const insets = useSafeAreaInsets();
  useFonts({
    "Anton-Regular": require("../../assets/fonts/Anton-Regular.ttf"),
    "Inter-Regular": require("../../assets/fonts/Inter-Regular.ttf"),
    "Inter-Medium": require("../../assets/fonts/Inter-Medium.ttf"),
    "Inter-SemiBold": require("../../assets/fonts/Inter-SemiBold.ttf"),
    "Inter-Bold": require("../../assets/fonts/Inter-Bold.ttf"),
  });
  return (
    <View
      testID={testID}
      style={{ flex: 1, backgroundColor: header ? o.color.navy : o.color.background }}
    >
      <StatusBar style={header ? "light" : "dark"} />
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: o.color.background }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {header ? (
          <View style={{ paddingTop: insets.top, backgroundColor: o.color.navy }}>{header}</View>
        ) : null}
        <ScrollView
          style={{ flex: 1, backgroundColor: o.color.background }}
          contentContainerStyle={{
            flexGrow: 1,
            paddingHorizontal: o.space.xl,
            paddingTop: header ? o.space.md : insets.top + o.space.lg,
            paddingBottom: o.space.lg,
            gap: o.space.md,
          }}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          contentInsetAdjustmentBehavior="never"
        >
          {children}
        </ScrollView>
        {footer ? (
          <View
            style={{
              paddingHorizontal: o.space.lg,
              paddingTop: o.space.sm,
              paddingBottom: Math.max(insets.bottom, o.space.md),
              backgroundColor: o.color.background,
              borderTopWidth: o.size.hairline,
              borderTopColor: o.color.line,
            }}
          >
            {footer}
          </View>
        ) : (
          <View style={{ height: insets.bottom, backgroundColor: o.color.background }} />
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

export function OnboardingField({
  label,
  value,
  onChangeText,
  error,
  testID,
  secure,
  trailing,
  ref,
  ...input
}: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  error?: string | undefined;
  testID?: string | undefined;
  secure?: boolean | undefined;
  trailing?: ReactNode;
  ref?: ComponentProps<typeof TextInput>["ref"];
} & Omit<
  ComponentProps<typeof TextInput>,
  "style" | "value" | "onChangeText" | "secureTextEntry" | "ref"
>) {
  const [focused, setFocused] = useState(false);
  const border = error
    ? o.color.danger
    : focused
      ? o.color.primary
      : android
        ? o.color.fieldBorderAndroid
        : o.color.fieldBorderIos;
  return (
    <View style={{ gap: o.space.xs, flex: 1 }}>
      {android ? null : (
        <RNText
          accessible={false}
          importantForAccessibility="no"
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{
            fontFamily: o.font.semiBold,
            fontSize: o.type.label.fontSize,
            lineHeight: o.type.label.lineHeight,
            color: o.color.muted,
            marginLeft: o.space.hair,
          }}
        >
          {label}
        </RNText>
      )}
      <View
        style={{
          minHeight: Math.max(o.size.field, o.size.minTap),
          borderRadius: android ? o.radius.fieldAndroid : o.radius.fieldIos,
          borderWidth: focused && android ? o.size.focus : o.size.hairline,
          borderColor: border,
          backgroundColor: o.color.surface,
          paddingHorizontal: o.space.md,
          flexDirection: "row",
          alignItems: "center",
          marginTop: android ? o.space.sm : 0,
        }}
      >
        {android ? (
          <RNText
            accessible={false}
            importantForAccessibility="no"
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            style={{
              position: "absolute",
              top: -o.space.sm,
              left: o.space.sm,
              paddingHorizontal: o.space.xs,
              backgroundColor: o.color.surface,
              fontFamily: o.font.medium,
              fontSize: o.type.label.fontSize,
              color: focused ? o.color.primary : o.color.muted,
            }}
          >
            {label}
          </RNText>
        ) : null}
        <TextInput
          {...input}
          ref={ref}
          testID={testID}
          value={value}
          onChangeText={onChangeText}
          accessibilityLabel={error ? `${label}. ${error}` : label}
          secureTextEntry={secure}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          placeholderTextColor={o.color.subtle}
          selectionColor={o.color.primary}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
          style={{
            flex: 1,
            minHeight: o.size.minTap,
            color: o.color.text,
            fontFamily: o.font.medium,
            fontSize: o.type.body.fontSize,
            paddingVertical: o.space.sm,
          }}
        />
        {trailing}
      </View>
      {error ? (
        <RNText
          testID={testID ? `${testID}-error` : undefined}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          style={{
            fontFamily: o.font.regular,
            fontSize: o.type.legal.fontSize,
            lineHeight: o.type.legal.lineHeight,
            color: o.color.danger,
          }}
        >
          {error}
        </RNText>
      ) : null}
    </View>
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
  testID?: string | undefined;
} & Omit<
  ComponentProps<typeof TextInput>,
  "style" | "value" | "onChangeText" | "secureTextEntry" | "ref"
>) {
  const [shown, setShown] = useState(false);
  return (
    <OnboardingField
      {...input}
      label={label}
      value={value}
      onChangeText={onChangeText}
      error={error}
      testID={testID}
      secure={!shown}
      autoCapitalize="none"
      autoCorrect={false}
      textContentType="password"
      trailing={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={shown ? "Hide password" : "Show password"}
          onPress={() => setShown((v) => !v)}
          testID={testID ? `${testID}-toggle` : undefined}
          style={{
            minWidth: o.size.minTap,
            minHeight: o.size.minTap,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Glyph
            d={
              shown
                ? "M3 3l18 18M10.6 10.6A3 3 0 0 0 12 15a3 3 0 0 0 2.4-4.8M9.9 5.1A11 11 0 0 1 12 5c6.4 0 10 7 10 7a18 18 0 0 1-3.2 3.8M6.1 6.1C3.8 7.8 2 12 2 12s3.6 7 10 7c1.4 0 2.7-.3 3.9-.8"
                : "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"
            }
            color={o.color.subtle}
          />
        </Pressable>
      }
    />
  );
}

export function OnboardingButton({
  label,
  onPress,
  variant = "primary",
  disabled,
  loading,
  testID,
  leading,
  trailing,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "outline" | "apple" | "google";
  disabled?: boolean;
  loading?: boolean;
  testID?: string;
  leading?: ReactNode;
  trailing?: ReactNode;
}) {
  const background =
    variant === "primary" ? o.color.primary : variant === "apple" ? o.color.apple : o.color.surface;
  const border =
    variant === "outline"
      ? o.color.primary
      : variant === "google"
        ? o.color.googleBorder
        : background;
  const color =
    variant === "primary" || variant === "apple"
      ? o.color.onPrimary
      : variant === "google"
        ? o.color.googleText
        : o.color.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled || loading), busy: Boolean(loading) }}
      disabled={disabled || loading}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => ({
        minHeight: o.size.button,
        borderRadius: android ? o.radius.buttonAndroid : o.radius.buttonIos,
        backgroundColor: background,
        borderWidth: variant === "outline" || variant === "google" ? o.size.border : 0,
        borderColor: border,
        alignItems: "center",
        justifyContent: "center",
        flexDirection: "row",
        gap: o.space.sm,
        paddingHorizontal: o.space.lg,
        opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
      })}
    >
      {leading}
      <RNText
        importantForAccessibility="no"
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        style={{
          fontFamily: o.font.semiBold,
          fontSize: o.type.button.fontSize,
          lineHeight: o.type.button.lineHeight,
          color,
        }}
      >
        {label}
      </RNText>
      {trailing}
    </Pressable>
  );
}

export function OrDivider() {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: o.space.sm }}>
      <View style={{ flex: 1, height: o.size.hairline, backgroundColor: o.color.line }} />
      <OnboardingText look="label" color={o.color.subtle}>
        or
      </OnboardingText>
      <View style={{ flex: 1, height: o.size.hairline, backgroundColor: o.color.line }} />
    </View>
  );
}

export function AppleMark() {
  return (
    <Svg width={o.size.mark} height={o.size.mark} viewBox="0 0 20 24">
      <Path
        fill={o.color.onApple}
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

export function LinkPress({
  label,
  onPress,
  testID,
  align = "right",
}: {
  label: string;
  onPress: () => void;
  testID?: string;
  align?: "left" | "right" | "center";
}) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={onPress}
      testID={testID}
      style={{
        minHeight: o.size.minTap,
        justifyContent: "center",
        alignSelf: align === "right" ? "flex-end" : align === "center" ? "center" : "flex-start",
      }}
    >
      <OnboardingText look="link" color={o.color.primary}>
        {label}
      </OnboardingText>
    </Pressable>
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
  return (
    <View
      style={{
        minHeight: android ? o.size.appBarAndroid : o.size.appBarIos,
        paddingHorizontal: android ? o.space.sm : o.space.md,
        flexDirection: "row",
        alignItems: "center",
        backgroundColor: o.color.navy,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={onBack}
        testID={backTestID}
        style={{
          minWidth: o.size.minTap,
          minHeight: o.size.minTap,
          flexDirection: "row",
          alignItems: "center",
          gap: o.space.hair,
        }}
      >
        <Glyph d="M15 6l-6 6 6 6" color={android ? o.color.onPrimary : o.color.backIos} />
        {android ? null : (
          <OnboardingText look="navIos" color={o.color.backIos}>
            Back
          </OnboardingText>
        )}
      </Pressable>
      <View style={{ flex: 1, alignItems: android ? "flex-start" : "center" }}>
        <OnboardingText look={android ? "navAndroid" : "navIos"} color={o.color.onPrimary}>
          {title}
        </OnboardingText>
      </View>
      <BrandLogo height={o.size.headerLogo} tone="white" />
    </View>
  );
}

export function CreateAccountHeader({ onBack }: { onBack: () => void }) {
  return <AuthHeader title="Create Account" onBack={onBack} backTestID="create-account-back" />;
}

export function AccountStepper() {
  const steps = [
    { n: "1", label: "1. Account", current: true },
    { n: "2", label: "2. Family", current: false },
    { n: "3", label: "3. Players", current: false },
  ];
  return (
    <View
      style={{
        backgroundColor: o.color.surface,
        borderBottomWidth: o.size.hairline,
        borderBottomColor: o.color.line,
        paddingHorizontal: o.space.xxl,
        paddingVertical: o.space.md,
        gap: o.space.sm,
      }}
    >
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <OnboardingText look="label" color={o.color.primary}>
          Step 1 of 3
        </OnboardingText>
        <OnboardingText look="label" color={o.color.subtle}>
          Account
        </OnboardingText>
      </View>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: o.space.xxxl,
        }}
      >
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
                backgroundColor: step.current ? o.color.primary : o.color.surface,
                borderWidth: o.size.focus,
                borderColor: step.current ? o.color.primary : o.color.stepIdle,
              }}
            >
              <OnboardingText
                look="label"
                color={step.current ? o.color.onPrimary : o.color.stepIdleText}
              >
                {step.n}
              </OnboardingText>
            </View>
            {i < 2 ? (
              <View
                style={{
                  flex: 1,
                  height: o.size.stepLine,
                  marginHorizontal: o.space.sm,
                  borderRadius: o.radius.strength,
                  backgroundColor: o.color.line,
                }}
              />
            ) : null}
          </View>
        ))}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        {steps.map((step) => (
          <OnboardingText
            key={step.label}
            look="step"
            color={step.current ? o.color.primary : o.color.subtle}
            align="center"
          >
            {step.label}
          </OnboardingText>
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
  const { filled, label } = passwordScore(password);
  return (
    <View
      accessibilityLabel={label ? `Password strength ${label}` : "Password strength"}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: o.space.sm,
        marginTop: o.space.sm,
      }}
    >
      <View style={{ flex: 1, flexDirection: "row", gap: o.space.xs }}>
        {[0, 1, 2, 3].map((i) => (
          <View
            key={i}
            style={{
              flex: 1,
              height: o.size.strength,
              borderRadius: o.radius.strength,
              backgroundColor: i < filled ? o.color.strength : o.color.line,
            }}
          />
        ))}
      </View>
      {label ? (
        <OnboardingText look="strength" color={o.color.strengthText}>
          {label}
        </OnboardingText>
      ) : null}
    </View>
  );
}

export function AlertsToggle({
  value,
  onValueChange,
}: {
  value: boolean;
  onValueChange: (next: boolean) => void;
}) {
  const width = android ? o.size.switchWidthAndroid : o.size.switchWidthIos;
  const height = android ? o.size.switchHeightAndroid : o.size.switchHeightIos;
  const knob = android ? o.size.switchKnobAndroid : o.size.switchKnobIos;
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel="Receive team and registration alerts via SMS/Push"
      accessibilityHint="Game-day changes, registration reminders, and club updates."
      accessibilityState={{ checked: value }}
      onPress={() => onValueChange(!value)}
      testID="create-account-alerts"
      style={{
        minHeight: o.size.minTap,
        flexDirection: "row",
        alignItems: "center",
        gap: o.space.md,
        padding: o.space.md,
        backgroundColor: o.color.surface,
        borderWidth: o.size.hairline,
        borderColor: o.color.line,
        borderRadius: android ? o.radius.cardAndroid : o.radius.cardIos,
      }}
    >
      <View style={{ flex: 1, gap: o.space.hair }}>
        <OnboardingText look="body" color={o.color.text}>
          Receive team & registration alerts via SMS/Push
        </OnboardingText>
        <OnboardingText look="legal" color={o.color.subtle}>
          Game-day changes, registration reminders, and club updates.
        </OnboardingText>
      </View>
      <View
        style={{
          width,
          height,
          borderRadius: o.size.switchRadius,
          backgroundColor: value ? o.color.primary : o.color.line,
          justifyContent: "center",
          paddingHorizontal: o.size.switchPad,
        }}
      >
        <View
          style={{
            width: knob,
            height: knob,
            borderRadius: o.size.knobRadius,
            backgroundColor: o.color.surface,
            alignSelf: value ? "flex-end" : "flex-start",
          }}
        />
      </View>
    </Pressable>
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
  onOpen: (doc: "terms" | "privacy") => void;
}) {
  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        justifyContent: align === "center" ? "center" : "flex-start",
        alignItems: "center",
      }}
    >
      <OnboardingText look="legal" color={o.color.subtle}>
        {prefix}
      </OnboardingText>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Terms of Service"
        testID="legal-terms"
        onPress={() => onOpen("terms")}
        style={{
          minHeight: o.size.minTap,
          justifyContent: "center",
          paddingHorizontal: o.space.hair,
        }}
      >
        <OnboardingText look="legal" color={o.color.primary} underline>
          Terms of Service
        </OnboardingText>
      </Pressable>
      <OnboardingText look="legal" color={o.color.subtle}>
        {" and "}
      </OnboardingText>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Privacy Policy"
        testID="legal-privacy"
        onPress={() => onOpen("privacy")}
        style={{
          minHeight: o.size.minTap,
          justifyContent: "center",
          paddingHorizontal: o.space.hair,
        }}
      >
        <OnboardingText look="legal" color={o.color.primary} underline>
          Privacy Policy
        </OnboardingText>
      </Pressable>
      {suffix ? (
        <OnboardingText look="legal" color={o.color.muted}>
          {suffix}
        </OnboardingText>
      ) : null}
    </View>
  );
}

export function TermsCheck({
  checked,
  onChange,
  onOpenLegal,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  onOpenLegal: (doc: "terms" | "privacy") => void;
}) {
  return (
    <View
      style={{
        minHeight: o.size.minTap,
        flexDirection: "row",
        alignItems: "flex-start",
        gap: o.space.md,
        paddingVertical: o.space.xs,
      }}
    >
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel="I agree to the Terms of Service and Privacy Policy, and confirm I am a parent or legal guardian"
        accessibilityState={{ checked }}
        onPress={() => onChange(!checked)}
        testID="create-account-terms"
        style={{
          minWidth: o.size.minTap,
          minHeight: o.size.minTap,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <View
          style={{
            width: o.size.check,
            height: o.size.check,
            borderRadius: android ? o.radius.checkAndroid : o.radius.checkIos,
            borderWidth: o.size.focus,
            borderColor: checked ? o.color.primary : o.color.lineStrong,
            backgroundColor: checked ? o.color.primary : o.color.surface,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {checked ? (
            <Glyph d="M5 12.5l4.5 4.5L19 7.5" color={o.color.onPrimary} size={o.size.check} />
          ) : null}
        </View>
      </Pressable>
      <View style={{ flex: 1, paddingTop: o.space.sm }}>
        <LegalLinks
          prefix="I agree to the "
          suffix=", and confirm I am a parent or legal guardian."
          align="left"
          onOpen={onOpenLegal}
        />
      </View>
    </View>
  );
}

export function ForwardMark() {
  return <Glyph d="M5 12h14M12 5l7 7-7 7" color={o.color.onPrimary} />;
}

export function ShieldMark() {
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
          backgroundColor: o.color.primary,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Svg width={o.size.mark + o.space.md} height={o.size.mark + o.space.md} viewBox="0 0 24 24">
          <Path
            d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"
            stroke={o.color.onPrimary}
            strokeWidth={2.1}
            fill="none"
          />
          <Path
            d="M8.5 12l2.5 2.5 4.5-5"
            stroke={o.color.onPrimary}
            strokeWidth={2.1}
            fill="none"
          />
        </Svg>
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
                borderWidth: current ? o.size.focus : o.size.border,
                borderColor: current ? o.color.primary : o.color.codeBorder,
                backgroundColor: o.color.surface,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <OnboardingText look="codeDigit" color={o.color.heading}>
                {filled}
              </OnboardingText>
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
          color: o.color.heading,
        }}
      />
    </View>
  );
}

export function LegalSheet({ doc, onClose }: { doc: LegalDocId | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const content = doc ? legalDocs[doc] : null;
  return (
    <Modal visible={doc !== null} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: o.color.dim }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={{ flex: 1 }}
        />
        <View
          testID="legal-sheet"
          style={{
            maxHeight: "88%",
            marginHorizontal: o.space.md,
            marginBottom: Math.max(insets.bottom, o.space.md),
            backgroundColor: o.color.surface,
            borderRadius: android ? o.size.sheetRadiusAndroid : o.size.sheetRadiusIos,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              width: o.size.grabW,
              height: o.size.grabH,
              borderRadius: o.size.grabH,
              backgroundColor: o.color.grab,
              alignSelf: "center",
              marginTop: o.space.sm,
            }}
          />
          <View
            style={{
              flexDirection: "row",
              alignItems: "flex-start",
              paddingHorizontal: o.space.xl,
              paddingVertical: o.space.md,
              gap: o.space.md,
              borderBottomWidth: o.size.hairline,
              borderBottomColor: o.color.line,
            }}
          >
            <View style={{ flex: 1 }}>
              <OnboardingText look="sheetTitle" color={o.color.heading} header>
                {content?.title ?? ""}
              </OnboardingText>
              <OnboardingText look="legal" color={o.color.subtle}>
                {content?.updated ?? ""}
              </OnboardingText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              testID="legal-sheet-x"
              onPress={onClose}
              style={{
                width: o.size.minTap,
                height: o.size.minTap,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <View
                style={{
                  width: o.size.close,
                  height: o.size.close,
                  borderRadius: o.size.close / 2,
                  backgroundColor: o.color.closeBg,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Glyph d="M6 6l12 12M18 6L6 18" color={o.color.closeIcon} />
              </View>
            </Pressable>
          </View>
          <View
            style={{
              marginHorizontal: o.space.xl,
              marginTop: o.space.md,
              padding: o.space.sm,
              borderRadius: o.radius.cardAndroid,
              backgroundColor: o.color.amberBg,
              borderWidth: o.size.hairline,
              borderColor: o.color.amberBorder,
              borderStyle: "dashed",
            }}
          >
            <OnboardingText look="legal" color={o.color.amberText}>
              {content?.banner ?? ""}
            </OnboardingText>
          </View>
          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ paddingHorizontal: o.space.xl, paddingBottom: o.space.md }}
          >
            {content?.sections.map((section) => (
              <View key={section.heading} style={{ marginTop: o.space.md, gap: o.space.xs }}>
                <OnboardingText look="body" color={o.color.heading}>
                  {section.heading}
                </OnboardingText>
                <OnboardingText look="legal" color={o.color.muted}>
                  {section.body}
                </OnboardingText>
              </View>
            ))}
          </ScrollView>
          <View
            style={{
              borderTopWidth: o.size.hairline,
              borderTopColor: o.color.line,
              paddingHorizontal: o.space.xl,
              paddingTop: o.space.sm,
              paddingBottom: o.space.md,
              gap: o.space.sm,
            }}
          >
            <OnboardingText look="legal" color={o.color.subtle} align="center">
              {LEGAL_VIEW_ONLY}
            </OnboardingText>
            <OnboardingButton
              label="Close"
              variant="outline"
              testID="legal-sheet-close"
              onPress={onClose}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}
