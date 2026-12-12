import React, { useState } from 'react';
import { Link } from 'expo-router';
import { Alert, ScrollView, Text, View } from 'react-native';
import { Button, ErrorText, Field, Page, colors } from '../components/ui';
import { trpc } from '../lib/api';
import { useSession } from './_layout';

export default function RegisterScreen() {
 const { setToken } = useSession(); const [name,setName]=useState(''); const [username,setUsername]=useState(''); const [phone,setPhone]=useState(''); const [email,setEmail]=useState(''); const [password,setPassword]=useState(''); const [error,setError]=useState(''); const [busy,setBusy]=useState(false);
 const submit=async()=>{setBusy(true);setError('');try{const result=await trpc.auth.register.mutate({name:name.trim(),username:username.trim().toLowerCase(),phone:phone.trim()||undefined,email:email.trim(),password});Alert.alert('Guarde seu código de recuperação',`${result.recoveryCode}\n\nEle será mostrado apenas agora. Guarde-o em um local seguro.`,[{text:'Entendi',onPress:()=>void setToken(result.token)}],{cancelable:false});}catch(e:any){setError(e.message||'Não foi possível criar a conta.');}finally{setBusy(false);}};
 return <Page style={{paddingTop:38}}><ScrollView keyboardShouldPersistTaps="handled"><Text style={{color:colors.cyan,fontWeight:'700',letterSpacing:2,marginBottom:14}}>NEXOCHAT</Text><Text style={{color:colors.text,fontSize:29,fontWeight:'800',marginBottom:8}}>Criar conta</Text><Text style={{color:colors.muted,marginBottom:22}}>Seu código de recuperação será exibido uma única vez.</Text>
 <Field placeholder="Nome" value={name} onChangeText={setName} autoCapitalize="words"/><Field placeholder="Nome de usuário (3–24 caracteres)" value={username} onChangeText={setUsername}/><Field placeholder="Telefone com código do país (opcional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad"/><Field placeholder="E-mail" keyboardType="email-address" value={email} onChangeText={setEmail} autoCapitalize="none"/><Field placeholder="Senha (mínimo 8 caracteres)" value={password} onChangeText={setPassword} secureTextEntry/><ErrorText>{error}</ErrorText><Button title="Criar conta" onPress={submit} disabled={busy||!name||!username||!email||password.length<8}/>
 <View style={{flexDirection:'row',justifyContent:'center',marginTop:20,marginBottom:30}}><Text style={{color:colors.muted}}>Já tem conta? </Text><Link href="/login" style={{color:colors.cyan,fontWeight:'700'}}>Entrar</Link></View></ScrollView></Page>;
}
