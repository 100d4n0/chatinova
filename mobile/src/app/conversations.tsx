import React, { useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View, RefreshControl } from 'react-native';
import { router } from 'expo-router';
import { Button, Page, colors } from '../components/ui';
import { trpc } from '../lib/api';
import { useSession } from './_layout';

export default function ConversationsScreen(){
 const {setToken}=useSession(); const [items,setItems]=useState<any[]>([]); const [refreshing,setRefreshing]=useState(false); const [error,setError]=useState('');
 const load=async()=>{try{const data=await trpc.chat.conversations.query();setItems(data as any[]);setError('');}catch(e:any){setError(e.message||'Falha ao carregar conversas.');}};
 useEffect(()=>{void load();const id=setInterval(()=>void load(),5000);return()=>clearInterval(id);},[]);
 const logout=async()=>{try{await trpc.auth.logout.mutate();}catch{} await setToken(null);router.replace('/login');};
 return <Page style={{paddingTop:32}}><View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:26}}><View><Text style={{color:colors.cyan,fontSize:13,fontWeight:'700',letterSpacing:2}}>NEXOCHAT</Text><Text style={{color:colors.text,fontSize:27,fontWeight:'800',marginTop:5}}>Conversas</Text></View><Pressable onPress={()=>void logout()} accessibilityRole="button"><Text style={{color:colors.cyan,fontWeight:'700'}}>Sair</Text></Pressable></View>
 {error?<Text style={{color:'#FF8A8A',marginBottom:12}}>{error}</Text>:null}<FlatList data={items} keyExtractor={(item,index)=>String(item.id??item.conversationId??index)} refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.cyan} onRefresh={async()=>{setRefreshing(true);await load();setRefreshing(false);}}/>} ListEmptyComponent={<Text style={{color:colors.muted,marginTop:24}}>{error?'Verifique a conexão com a API e tente novamente.':'Nenhuma conversa por enquanto.'}</Text>} renderItem={({item})=>{const id=Number(item.id);const title=item.title??'Conversa';const preview=item.lastMessage?.preview??'Abra para ver as mensagens';return <Pressable onPress={()=>router.push({pathname:'/chat/[id]',params:{id:String(id)}})} style={{backgroundColor:colors.panel,borderColor:'#193553',borderWidth:1,borderRadius:16,padding:16,marginBottom:11}}><Text style={{color:colors.text,fontWeight:'700',fontSize:16}}>{title}</Text><Text numberOfLines={1} style={{color:colors.muted,marginTop:5}}>{preview}</Text></Pressable>;}} />
 </Page>;
}
