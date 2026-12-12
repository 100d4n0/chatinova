import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewProps } from 'react-native';

export const colors = { bg: '#0B1B33', panel: '#0E223F', cyan: '#4CC9F0', text: '#F4F8FC', muted: '#A9B9CA', line: '#254260', danger: '#FF8A8A' };
export function Page({ children, style, ...props }: ViewProps) { return <View style={[styles.page, style]} {...props}>{children}</View>; }
export function Field(props: TextInputProps) { return <TextInput placeholderTextColor={colors.muted} style={styles.field} autoCapitalize="none" {...props} />; }
export function Button({ title, onPress, disabled, quiet }: { title: string; onPress: () => void; disabled?: boolean; quiet?: boolean }) {
  return <Pressable accessibilityRole="button" onPress={onPress} disabled={disabled} style={[styles.button, quiet && styles.quiet, disabled && { opacity: .55 }]}>
    {disabled ? <ActivityIndicator color={colors.text} /> : <Text style={[styles.buttonText, quiet && { color: colors.cyan }]}>{title}</Text>}
  </Pressable>;
}
export function ErrorText({ children }: { children?: React.ReactNode }) { return children ? <Text accessibilityRole="alert" style={styles.error}>{children}</Text> : null; }
export const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: 22, paddingTop: 58 },
  field: { color: colors.text, backgroundColor: colors.panel, borderColor: colors.line, borderWidth: 1, borderRadius: 13, paddingHorizontal: 15, paddingVertical: 14, fontSize: 16, marginBottom: 12 },
  button: { backgroundColor: colors.cyan, borderRadius: 13, padding: 15, alignItems: 'center', justifyContent: 'center', minHeight: 52, marginTop: 8 },
  quiet: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.line },
  buttonText: { color: colors.bg, fontSize: 16, fontWeight: '700' },
  error: { color: colors.danger, marginBottom: 10, fontSize: 14 },
});
