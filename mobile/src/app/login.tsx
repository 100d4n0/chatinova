import React, { useState } from 'react';
import { Link } from 'expo-router';
import { KeyboardAvoidingView, Platform, Text, View } from 'react-native';
import { Button, ErrorText, Field, Page, colors, styles } from '../components/ui';
import { trpc } from '../lib/api';
import { useSession } from './_layout';

export default function LoginScreen() {
  const { setToken } = useSession();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async () => { setBusy(true); setError(''); try { const result = await trpc.auth.login.mutate({ email: email.trim(), password }); await setToken(result.token); } catch (e: any) { setError(e.message || 'Não foi possível entrar.'); } finally { setBusy(false); } };
  return <Page><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <Text style={{ color: colors.cyan, fontSize: 15, fontWeight: '700', letterSpacing: 2, marginBottom: 18 }}>NEXOCHAT</Text>
    <Text style={{ color: colors.text, fontSize: 32, fontWeight: '800', marginBottom: 8 }}>Boas-vindas</Text>
    <Text style={{ color: colors.muted, fontSize: 16, marginBottom: 28 }}>Entre para continuar suas conversas.</Text>
    <Field placeholder="E-mail" keyboardType="email-address" value={email} onChangeText={setEmail} autoCapitalize="none" />
    <Field placeholder="Senha" value={password} onChangeText={setPassword} secureTextEntry />
    <ErrorText>{error}</ErrorText><Button title="Entrar" onPress={submit} disabled={busy || !email || !password} />
    <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 22 }}><Text style={{ color: colors.muted }}>Ainda não tem conta? </Text><Link href="/register" style={{ color: colors.cyan, fontWeight: '700' }}>Criar conta</Link></View>
    <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 30 }}>Este primeiro app oferece conversas por texto. Chamadas nativas e recursos avançados virão em uma próxima etapa.</Text>
  </KeyboardAvoidingView></Page>;
}
