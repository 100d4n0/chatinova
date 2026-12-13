import React from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewProps,
  type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { initials } from "../lib/format";

export const colors = {
  bg: "#0B1B33",
  panel: "#0E223F",
  raised: "#123055",
  cyan: "#4CC9F0",
  text: "#E8F1FA",
  muted: "#8FA3BC",
  line: "#254260",
  danger: "#FF8A8A",
  success: "#7EE2B8",
};

/** Tela com safe area do Android/iOS aplicada automaticamente. */
export function Page({ children, style, ...props }: ViewProps) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={[styles.page, { paddingTop: insets.top + 18, paddingBottom: Math.max(insets.bottom, 12) }, style]}
      {...props}
    >
      {children}
    </View>
  );
}

type FieldProps = TextInputProps & {
  label?: string;
  hint?: string;
  invalid?: boolean;
  inputStyle?: StyleProp<TextStyle>;
};

/** Campo com rótulo persistente (melhor para leitores de tela do que só o placeholder). */
export function Field({ label, hint, invalid, style, inputStyle, ...props }: FieldProps) {
  return (
    <View style={styles.fieldGroup}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        placeholderTextColor={colors.muted}
        selectionColor={colors.cyan}
        accessibilityLabel={props.accessibilityLabel ?? label ?? props.placeholder}
        style={[styles.field, invalid && styles.fieldInvalid, inputStyle, style]}
        {...props}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

type ButtonProps = {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  quiet?: boolean;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
};

export function Button({
  title,
  onPress,
  disabled,
  loading,
  quiet,
  accessibilityLabel,
  accessibilityHint,
  style,
}: ButtonProps) {
  const inactive = Boolean(disabled) || Boolean(loading);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: Boolean(loading) }}
      onPress={onPress}
      disabled={inactive}
      hitSlop={6}
      style={({ pressed }) => [
        styles.button,
        quiet && styles.quiet,
        inactive && styles.buttonInactive,
        pressed && styles.buttonPressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={quiet ? colors.cyan : colors.bg} />
      ) : (
        <Text style={[styles.buttonText, quiet && { color: colors.cyan }]}>{title}</Text>
      )}
    </Pressable>
  );
}

export function ErrorText({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return (
    <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
      {children}
    </Text>
  );
}

export function Avatar({ name, size = 46 }: { name?: string | null; size?: number }) {
  return (
    <View
      accessible={false}
      importantForAccessibility="no"
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2 },
      ]}
    >
      <Text style={[styles.avatarText, { fontSize: Math.round(size * 0.36) }]}>{initials(name)}</Text>
    </View>
  );
}

export function Badge({ value }: { value: number }) {
  if (value <= 0) return null;
  return (
    <View
      style={styles.badge}
      accessibilityLabel={`${value} ${value === 1 ? "mensagem não lida" : "mensagens não lidas"}`}
    >
      <Text style={styles.badgeText}>{value > 99 ? "99+" : value}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.bg,
    paddingHorizontal: 20,
  },
  fieldGroup: { marginBottom: 12 },
  label: { color: colors.muted, fontSize: 13, fontWeight: "600", marginBottom: 6 },
  field: {
    color: colors.text,
    backgroundColor: colors.panel,
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 13,
    paddingHorizontal: 15,
    paddingVertical: 14,
    fontSize: 16,
    minHeight: 52,
  },
  fieldInvalid: { borderColor: colors.danger },
  hint: { color: colors.muted, fontSize: 12, marginTop: 6 },
  button: {
    backgroundColor: colors.cyan,
    borderRadius: 13,
    padding: 15,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 52,
    marginTop: 8,
  },
  quiet: { backgroundColor: "transparent", borderWidth: 1, borderColor: colors.line },
  buttonInactive: { opacity: 0.5 },
  buttonPressed: { opacity: 0.82 },
  buttonText: { color: colors.bg, fontSize: 16, fontWeight: "700" },
  error: { color: colors.danger, marginBottom: 10, fontSize: 14, lineHeight: 20 },
  avatar: {
    backgroundColor: colors.raised,
    borderWidth: 1,
    borderColor: colors.cyan,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: colors.cyan, fontWeight: "700" },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: colors.cyan,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { color: colors.bg, fontSize: 12, fontWeight: "800" },
});
