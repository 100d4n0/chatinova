import React from 'react';
import { Link } from 'expo-router';
import { Text, View } from 'react-native';
import { Page, colors } from '../components/ui';

export default function RegisterScreen() {
  return <Page>
    <Text style={{ color: colors.cyan, fontWeight: '700', letterSpacing: 2, marginBottom: 18 }}>NEXOCHAT</Text>
    <Text style={{ color: colors.text, fontSize: 30, fontWeight: '800', marginBottom: 10 }}>Acesso pelo telefone</Text>
    <Text style={{ color: colors.muted, fontSize: 16, lineHeight: 24 }}>Não é necessário criar uma conta separada. Solicite um código por SMS para entrar ou começar a usar o NexoChat.</Text>
    <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 26 }}>
      <Link href="/login" style={{ color: colors.cyan, fontWeight: '700', fontSize: 16 }}>Continuar com meu telefone</Link>
    </View>
  </Page>;
}
