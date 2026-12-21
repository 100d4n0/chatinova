import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  Text,
  TextInput,
  View,
} from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Button, Field, colors } from "../../components/ui";
import { Avatar } from "../../components/Avatar";
import { AudioMessage } from "../../components/AudioMessage";
import { ImageMessage } from "../../components/ImageMessage";
import { LiveLocationControls } from "../../components/LiveLocationControls";
import { trpc } from "../../lib/api";
import { calculateAudioDurationSeconds } from "../../lib/audio-duration";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioRecorderState } from "expo-audio";

type MessageView = {
  id: number;
  body: string | null;
  mine: boolean;
  deleted: boolean;
  kind: string;
  attachmentName?: string | null;
  attachmentMime?: string | null;
  attachmentSize?: number | null;
  readByPeer?: boolean | null;
  createdAt?: string;
  durationSec?: number | null;
  edited?: boolean;
  senderName?: string | null;
  replyTo?: { id: number; preview: string; senderName: string | null } | null;
  forwardedFromTitle?: string | null;
  expiresAt?: string | null;
  reactions?: Array<{ emoji: string; count: number; mine: boolean }>;
  poll?: { options: Array<{ id: number; label: string; voteCount: number; voters: Array<{ userId: number; name: string }> }>; totalVotes: number; myOptionId: number | null; closedAt: string | null } | null;
};

function defaultScheduleTime() {
  const date = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const IMAGE_MIME_BY_EXTENSION: Record<string, string> = {
  avif: "image/avif", bmp: "image/bmp", gif: "image/gif", heic: "image/heic",
  heif: "image/heif", jpeg: "image/jpeg", jpg: "image/jpeg", png: "image/png",
  webp: "image/webp",
};
const IMAGE_EXTENSION_BY_MIME: Record<string, string> = {
  "image/avif": "avif", "image/bmp": "bmp", "image/gif": "gif",
  "image/heic": "heic", "image/heif": "heif", "image/jpeg": "jpg",
  "image/png": "png", "image/webp": "webp",
};

export default function ChatScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const conversationId = Number(params.id);
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [title, setTitle] = useState("Conversa");
  const [conversationKind, setConversationKind] = useState("direct");
  const [memberRole, setMemberRole] = useState("member");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [subtitle, setSubtitle] = useState("");
  const [typingNames, setTypingNames] = useState<string[]>([]);
  const [peerId, setPeerId] = useState<number | null>(null);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [muted, setMuted] = useState(false);
  const [inviteCode, setInviteCode] = useState<string | null>(null);
  const [disappearingTtlSeconds, setDisappearingTtlSeconds] = useState<number | null>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [searchResults, setSearchResults] = useState<Array<{ id: number; body: string; createdAt: string; mine: boolean }>>([]);
  const [searching, setSearching] = useState(false);
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<MessageView | null>(null);
  const [editingMessageId, setEditingMessageId] = useState<number | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<MessageView | null>(null);
  const [forwardingMessageId, setForwardingMessageId] = useState<number | null>(null);
  const [forwardTargets, setForwardTargets] = useState<any[]>([]);
  const [showForwardModal, setShowForwardModal] = useState(false);
  const [forwarding, setForwarding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [showPollModal, setShowPollModal] = useState(false);
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [pollBusy, setPollBusy] = useState(false);
  const [topics, setTopics] = useState<Array<{ id: number; name: string }>>([]);
  const [activeTopicId, setActiveTopicId] = useState<number | null>(null);
  const [newTopic, setNewTopic] = useState("");
  const [creatingTopic, setCreatingTopic] = useState(false);
  const [scheduledMessages, setScheduledMessages] = useState<Array<{ id: number; body: string; scheduledAt: string; status: "scheduled" | "failed"; lastError: string | null }>>([]);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [scheduledAtInput, setScheduledAtInput] = useState(defaultScheduleTime);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [showLocationModal, setShowLocationModal] = useState(false);
  const [showGroupPolicy, setShowGroupPolicy] = useState(false);
  const [groupPolicy, setGroupPolicy] = useState<any>(null);
  const [groupPolicyBusy, setGroupPolicyBusy] = useState(false);
  const focused = useRef(false);
  const inFlight = useRef(false);
  const lastReadMessageId = useRef(0);
  const lastTypingPing = useRef(0);
  const recordingStartedAtMs = useRef<number | null>(null);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);

  const load = useCallback(async () => {
    if (
      !Number.isInteger(conversationId) ||
      conversationId <= 0 ||
      !focused.current ||
      inFlight.current
    )
      return;
    inFlight.current = true;
    try {
      const header = await trpc.chat.header.query({ conversationId });
      const isGroup = header.conversation?.kind === "group";
      const [result, typing, scheduled, topicList] = await Promise.all([
        trpc.chat.messages.query({
          conversationId,
          limit: 100,
          ...(isGroup ? { topicId: activeTopicId } : {}),
        }),
        trpc.chat.typing.query({ conversationId }),
        trpc.chat.scheduledMessages.query({ conversationId }),
        isGroup ? trpc.topics.list.query({ conversationId }) : Promise.resolve([]),
      ]);
      if (!focused.current) return;
      setTopics((topicList as Array<{ id: number; name: string }>) ?? []);
      setMessages(result.messages as MessageView[]);
      setTitle(header.conversation?.title || "Conversa");
      setConversationKind(header.conversation?.kind || "direct");
      setMemberRole(header.conversation?.role || "member");
      setAvatarUrl(header.conversation?.avatarUrl ?? null);
      setSubtitle(header.peer?.online ? "online" : header.peer?.lastSeenLabel ?? "");
      setTypingNames(typing as string[]);
      setScheduledMessages(scheduled as typeof scheduledMessages);
      setPeerId(header.peer?.id ?? null);
      setMuted(Boolean(header.conversation?.muted));
      setInviteCode(header.conversation?.inviteCode ?? null);
      setDisappearingTtlSeconds(header.conversation?.disappearingTtlSeconds ?? null);
      if (header.peer?.id) {
        const status = await trpc.chat.blockStatus.query({ targetUserId: header.peer.id });
        if (focused.current) setBlockedByMe(status.blockedByMe);
      } else {
        setBlockedByMe(false);
      }
      setError("");
      const latestId = result.messages.reduce(
        (max: number, message: { id: number }) => Math.max(max, message.id),
        0
      );
      if (latestId > lastReadMessageId.current) {
        lastReadMessageId.current = latestId;
        void trpc.chat.markRead.mutate({ conversationId }).catch(() => {});
      }
    } catch (e: any) {
      if (focused.current)
        setError(e.message || "Não foi possível carregar mensagens.");
    } finally {
      inFlight.current = false;
      if (focused.current) setLoading(false);
    }
  }, [conversationId, activeTopicId]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      void load();
      const id = setInterval(() => void load(), 4000);
      return () => {
        focused.current = false;
        clearInterval(id);
      };
    }, [load])
  );

  useEffect(() => {
    const query = searchTerm.trim();
    if (!showSearch || query.length < 2) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = setTimeout(() => {
      void trpc.chat.searchMessages.query({ conversationId, query })
        .then((results: any[]) => { if (active) setSearchResults(results); })
        .catch((e: any) => { if (active) setError(e.message || "Não foi possível buscar mensagens."); })
        .finally(() => { if (active) setSearching(false); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [conversationId, searchTerm, showSearch]);

  const send = async () => {
    const text = body.trim();
    if (!text || sending) return;
    setSending(true);
    setError("");
    try {
      if (editingMessageId) {
        await trpc.chat.edit.mutate({ messageId: editingMessageId, body: text });
      } else {
        await trpc.chat.send.mutate({
          conversationId,
          body: text,
          kind: "text",
          replyToId: replyTo?.id ?? null,
          ...(conversationKind === "group" ? { topicId: activeTopicId } : {}),
        });
      }
      setBody("");
      setReplyTo(null);
      setEditingMessageId(null);
      await load();
    } catch (e: any) {
      setError(e.message || "Não foi possível enviar.");
    } finally {
      setSending(false);
    }
  };

  const scheduleText = async () => {
    const text = body.trim();
    const when = new Date(scheduledAtInput.trim().replace(" ", "T"));
    if (!text) {
      setError("Escreva uma mensagem de texto para programar.");
      return;
    }
    if (!Number.isFinite(when.getTime()) || when.getTime() <= Date.now()) {
      setError("Informe uma data futura no formato AAAA-MM-DD HH:MM.");
      return;
    }
    setScheduleBusy(true);
    try {
      await trpc.chat.scheduleMessage.mutate({ conversationId, body: text, scheduledAt: when.toISOString() });
      setBody("");
      setReplyTo(null);
      setEditingMessageId(null);
      setShowScheduleModal(false);
      setError("");
      await load();
      Alert.alert("Mensagem programada", "Você pode cancelar antes do horário de envio.");
    } catch (e: any) {
      setError(e.message || "Não foi possível programar a mensagem.");
    } finally {
      setScheduleBusy(false);
    }
  };

  const cancelScheduledText = async (scheduledId: number) => {
    try {
      await trpc.chat.cancelScheduledMessage.mutate({ scheduledId });
      await load();
    } catch (e: any) {
      setError(e.message || "Não foi possível cancelar o agendamento.");
    }
  };

  const createPoll = async () => {
    const question = pollQuestion.trim();
    const options = pollOptions.map(option => option.trim()).filter(Boolean);
    if (!question || options.length < 2 || new Set(options.map(option => option.toLocaleLowerCase())).size !== options.length) {
      setError("Informe uma pergunta e pelo menos duas opções diferentes.");
      return;
    }
    setPollBusy(true);
    try {
      await trpc.chat.pollCreate.mutate({ conversationId, question, options });
      setShowPollModal(false);
      setPollQuestion("");
      setPollOptions(["", ""]);
      await load();
      setError("");
    } catch (e: any) {
      setError(e.message || "Não foi possível criar a enquete.");
    } finally {
      setPollBusy(false);
    }
  };

  const votePoll = async (messageId: number, optionId: number) => {
    try {
      await trpc.chat.pollVote.mutate({ messageId, optionId });
      await load();
    } catch (e: any) {
      setError(e.message || "Não foi possível registrar o voto.");
    }
  };

  const closePoll = (messageId: number) => {
    Alert.alert("Encerrar enquete?", "Depois de encerrada, ninguém poderá alterar ou adicionar votos.", [
      { text: "Cancelar", style: "cancel" },
      { text: "Encerrar", style: "destructive", onPress: () => {
        void trpc.chat.pollClose.mutate({ messageId }).then(() => load()).catch((e: any) => setError(e.message || "Não foi possível encerrar a enquete."));
      } },
    ]);
  };

  const startRecording = async () => {
    try {
      const permission = await requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setError("Permita o acesso ao microfone para gravar uma mensagem de voz.");
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recordingStartedAtMs.current = Date.now();
      recorder.record();
      setError("");
    } catch (e: any) {
      recordingStartedAtMs.current = null;
      setError(e.message || "Não foi possível iniciar a gravação.");
    }
  };

  const stopAndSendRecording = async () => {
    if (!recorderState.isRecording || uploadingAudio) return;
    const statusDurationMs = recorderState.durationMillis;
    setUploadingAudio(true);
    try {
      await recorder.stop();
      const stoppedAtMs = Date.now();
      const durationSec = calculateAudioDurationSeconds(recordingStartedAtMs.current, statusDurationMs, stoppedAtMs);
      recordingStartedAtMs.current = null;
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = recorder.uri;
      if (!uri) throw new Error("A gravação não foi salva.");
      const info = await FileSystem.getInfoAsync(uri);
      if (!info.exists || !info.size) throw new Error("Não foi possível ler a gravação.");
      if (info.size > 25 * 1024 * 1024) throw new Error("O áudio passou do limite de 25 MB.");
      const fileName = `voice-${Date.now()}.m4a`;
      const mimeType = "audio/mp4";
      const upload = await trpc.files.presign.mutate({ conversationId, fileName, mimeType, size: info.size });
      const form = new FormData();
      for (const [key, value] of Object.entries(upload.uploadFields)) form.append(key, String(value));
      form.append("file", { uri, name: fileName, type: mimeType } as any);
      const response = await fetch(upload.uploadUrl, { method: "POST", body: form });
      if (!response.ok) {
        const responseBody = await response.text().catch(() => "");
        const detail = /<Message>([^<]+)<\/Message>/i.exec(responseBody)?.[1];
        throw new Error(detail || `Falha ao enviar áudio ao armazenamento (HTTP ${response.status}).`);
      }
      await trpc.chat.send.mutate({
        conversationId,
        kind: "audio",
        attachmentKey: upload.key,
        attachmentName: fileName,
        attachmentMime: mimeType,
        attachmentSize: info.size,
        durationSec,
        ...(conversationKind === "group" ? { topicId: activeTopicId } : {}),
      });
      await load();
      setError("");
    } catch (e: any) {
      setError(e.message || "Não foi possível enviar o áudio.");
    } finally {
      recordingStartedAtMs.current = null;
      setUploadingAudio(false);
    }
  };

  const chooseAndSendImage = async () => {
    if (uploadingImage || editingMessageId) return;
    setError("");
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setError("Permita acesso às fotos para escolher uma imagem ou GIF.");
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"] });
      if (result.canceled || !result.assets[0]) return;

      const asset = result.assets[0];
      const uriName = decodeURIComponent(asset.uri.split(/[?#]/)[0].split("/").pop() || "");
      const rawName = (asset.fileName?.trim() || uriName).replace(/[\\/]/g, "_");
      const extension = /\.([a-z0-9]{1,8})$/i.exec(rawName)?.[1]?.toLowerCase();
      const mimeType = (asset.mimeType?.trim().toLowerCase() || IMAGE_MIME_BY_EXTENSION[extension || ""] || "image/jpeg");
      if (!mimeType.startsWith("image/")) {
        throw new Error("Escolha um arquivo de imagem ou GIF compatível.");
      }

      setUploadingImage(true);
      const fileResponse = await fetch(asset.uri);
      const fileBlob = await fileResponse.blob();
      const size = Math.floor(fileBlob.size || asset.fileSize || 0);
      if (size <= 0) throw new Error("Não foi possível ler o arquivo escolhido.");
      if (size > MAX_IMAGE_BYTES) throw new Error("A imagem ou GIF pode ter até 25 MB.");

      const suffix = IMAGE_EXTENSION_BY_MIME[mimeType] || "img";
      let fileName = rawName || `imagem-${Date.now()}.${suffix}`;
      if (!/\.[a-z0-9]{1,8}$/i.test(fileName)) fileName += `.${extension || suffix}`;
      if (fileName.length > 200) {
        const ext = /\.[a-z0-9]{1,8}$/i.exec(fileName)?.[0] || `.${suffix}`;
        fileName = `${fileName.slice(0, 200 - ext.length)}${ext}`;
      }

      const upload = await trpc.files.presign.mutate({ conversationId, fileName, mimeType, size });
      const form = new FormData();
      for (const [key, value] of Object.entries(upload.uploadFields as Record<string, string>)) {
        form.append(key, value);
      }
      form.append("file", { uri: asset.uri, name: fileName, type: mimeType } as any);
      const response = await fetch(upload.uploadUrl, { method: "POST", body: form });
      if (!response.ok) {
        const responseBody = await response.text().catch(() => "");
        const detail = /<Message>([^<]+)<\/Message>/i.exec(responseBody)?.[1];
        throw new Error(detail || `Falha ao enviar imagem (HTTP ${response.status}).`);
      }

      await trpc.chat.send.mutate({
        conversationId,
        body: body.trim() || undefined,
        kind: "image",
        attachmentKey: upload.key,
        attachmentName: fileName,
        attachmentMime: mimeType,
        attachmentSize: size,
        replyToId: replyTo?.id ?? null,
      });
      setBody("");
      setReplyTo(null);
      await load();
    } catch (e: any) {
      setError(e.message || "Não foi possível enviar a imagem ou GIF.");
    } finally {
      setUploadingImage(false);
    }
  };

  const toggleBlock = () => {
    if (!peerId) return;
    Alert.alert(blockedByMe ? "Desbloquear pessoa" : "Bloquear pessoa", blockedByMe ? "Esta pessoa poderá voltar a falar com você." : "Esta pessoa não poderá continuar falando com você nesta conversa.", [
      { text: "Cancelar", style: "cancel" },
      { text: blockedByMe ? "Desbloquear" : "Bloquear", style: blockedByMe ? "default" : "destructive", onPress: () => {
        const action = blockedByMe ? trpc.chat.unblockUser : trpc.chat.blockUser;
        void action.mutate({ targetUserId: peerId }).then(() => setBlockedByMe(!blockedByMe)).catch((e: any) => setError(e.message || "Não foi possível atualizar o bloqueio."));
      } },
    ]);
  };

  const toggleMuted = async () => {
    const nextMuted = !muted;
    try {
      await trpc.chat.setFlags.mutate({ conversationId, muted: nextMuted });
      setMuted(nextMuted);
      setError("");
    } catch (e: any) {
      setError(e.message || "Não foi possível atualizar as notificações desta conversa.");
    }
  };

  const updateDisappearing = async (ttlSeconds: number | null) => {
    try {
      await trpc.chat.setDisappearing.mutate({ conversationId, ttlSeconds });
      setDisappearingTtlSeconds(ttlSeconds);
      await load();
    } catch (e: any) {
      setError(e.message || "Não foi possível atualizar mensagens temporárias.");
    }
  };

  const chooseDisappearing = () => {
    const current = disappearingTtlSeconds === 86400 ? "24 horas" : disappearingTtlSeconds === 604800 ? "7 dias" : disappearingTtlSeconds === 7776000 ? "90 dias" : "desativadas";
    Alert.alert(
      "Mensagens temporárias",
      `Agora: ${current}. A mudança vale apenas para mensagens enviadas depois. Cópias e backups podem sobreviver.`,
      [
        { text: "24 horas", onPress: () => void updateDisappearing(86400) },
        { text: "7 dias", onPress: () => void updateDisappearing(604800) },
        { text: "90 dias", onPress: () => void updateDisappearing(7776000) },
        { text: "Desativar", onPress: () => void updateDisappearing(null) },
        { text: "Cancelar", style: "cancel" },
      ]
    );
  };

  const openAttachmentActions = () => {
    const canPost = conversationKind !== "channel" || memberRole !== "member";
    Alert.alert("Anexos e ações", "Escolha uma ação para esta conversa.", [
      ...(canPost ? [{ text: uploadingImage ? "Enviando imagem/GIF…" : "Foto ou GIF (até 25 MB)", onPress: () => void chooseAndSendImage() }] : []),
      ...(conversationKind === "direct" ? [{ text: "Localização ao vivo", onPress: () => setShowLocationModal(true) }] : []),
      { text: "Mensagens temporárias", onPress: chooseDisappearing },
      ...(canPost ? [{ text: `Agendar mensagem (${scheduledMessages.length})`, onPress: () => { setError(""); setScheduledAtInput(defaultScheduleTime()); setShowScheduleModal(true); } }] : []),
      { text: "Cancelar", style: "cancel" },
    ]);
  };

  const shareInvite = async () => {
    if (!inviteCode) return;
    try {
      await Share.share({ message: `Entre em “${title}” no Chatinova com este código de convite: ${inviteCode}` });
    } catch (e: any) {
      setError(e?.message || "Não foi possível compartilhar o convite.");
    }
  };

  const openGroupPolicy = async () => {
    setGroupPolicyBusy(true);
    try {
      setGroupPolicy(await trpc.chat.groupPolicy.query({ conversationId }));
      setShowGroupPolicy(true);
    } catch (e: any) { setError(e?.message || "Não foi possível carregar as permissões do grupo."); }
    finally { setGroupPolicyBusy(false); }
  };

  const toggleGroupPolicy = async (key: "approvalRequired" | "allowLinks" | "antiSpamEnabled" | "mediaApprovalRequired") => {
    if (!groupPolicy) return;
    const value = !groupPolicy.settings[key];
    setGroupPolicy((current: any) => ({ ...current, settings: { ...current.settings, [key]: value } }));
    try { await trpc.chat.updateGroupPolicy.mutate({ conversationId, [key]: value }); }
    catch (e: any) { setGroupPolicy((current: any) => ({ ...current, settings: { ...current.settings, [key]: !value } })); setError(e?.message || "Não foi possível salvar a política."); }
  };

  const report = (reason: "spam" | "harassment" | "other") => {
    if (!peerId) return;
    void trpc.chat.reportUser.mutate({ targetUserId: peerId, conversationId, reason })
      .then(() => Alert.alert("Denúncia enviada", "A equipe do Chatinova poderá analisar este relato."))
      .catch((e: any) => setError(e.message || "Não foi possível enviar a denúncia."));
  };

  const deleteMessage = (message: MessageView) => {
    setSelectedMessage(null);
    Alert.alert("Apagar para todos?", "A mensagem será removida para todas as pessoas da conversa.", [
      { text: "Cancelar", style: "cancel" },
      { text: "Apagar", style: "destructive", onPress: () => {
        void trpc.chat.remove.mutate({ messageId: message.id })
          .then(() => load())
          .catch((e: any) => setError(e?.message || "Não foi possível apagar a mensagem."));
      } },
    ]);
  };

  const deleteMessageForMe = (message: MessageView) => {
    setSelectedMessage(null);
    Alert.alert("Apagar para mim?", "A mensagem deixará de aparecer na sua conta, mas continuará visível para as outras pessoas.", [
      { text: "Cancelar", style: "cancel" },
      { text: "Apagar para mim", style: "destructive", onPress: () => {
        void trpc.chat.removeForMe.mutate({ messageId: message.id })
          .then(() => load())
          .catch((e: any) => setError(e?.message || "Não foi possível ocultar a mensagem."));
      } },
    ]);
  };

  const toggleReaction = async (message: MessageView, emoji: string) => {
    try {
      await trpc.chat.react.mutate({ messageId: message.id, emoji });
      setSelectedMessage(null);
      await load();
    } catch (e: any) {
      setError(e?.message || "Não foi possível reagir à mensagem.");
    }
  };

  const beginForward = async () => {
    if (!selectedMessage) return;
    const messageId = selectedMessage.id;
    setSelectedMessage(null);
    setForwardingMessageId(messageId);
    try {
      const targets = await trpc.chat.conversations.query();
      setForwardTargets(targets as any[]);
      setShowForwardModal(true);
    } catch (e: any) {
      setError(e?.message || "Não foi possível carregar as conversas.");
      setForwardingMessageId(null);
    }
  };

  const forwardTo = async (target: { id: number }) => {
    if (!forwardingMessageId || forwarding) return;
    setForwarding(true);
    try {
      await trpc.chat.forward.mutate({ messageId: forwardingMessageId, targetConversationIds: [target.id] });
      setShowForwardModal(false);
      setForwardingMessageId(null);
      await load();
      Alert.alert("Mensagem encaminhada", "A mensagem foi enviada para a conversa escolhida.");
    } catch (e: any) {
      setError(e?.message || "Não foi possível encaminhar a mensagem.");
    } finally {
      setForwarding(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View
        style={{
          paddingTop: 52,
          paddingHorizontal: 18,
          paddingBottom: 14,
          flexDirection: "row",
          alignItems: "center",
          borderBottomColor: "#193553",
          borderBottomWidth: 1,
        }}
      >
        <Pressable onPress={() => router.back()} accessibilityRole="button">
          <Text style={{ color: colors.cyan, fontSize: 16, marginRight: 18 }}>
            ‹ Voltar
          </Text>
        </Pressable>
        <Avatar name={title} avatarUrl={avatarUrl} size={40} />
        <Text
          numberOfLines={1}
          style={{
            color: colors.text,
            fontSize: 19,
            fontWeight: "700",
            flex: 1,
            minWidth: 0,
            marginLeft: 12,
          }}
        >
          {title}
        </Text>
        <Pressable onPress={() => { setShowSearch(value => !value); setSearchTerm(""); }} accessibilityRole="button" accessibilityLabel="Buscar mensagens">
          <Text style={{ color: colors.cyan, fontWeight: "700", marginLeft: 8 }}>Buscar</Text>
        </Pressable>
        {conversationKind === "group" && (memberRole === "owner" || memberRole === "admin") ? <Pressable onPress={() => void openGroupPolicy()} disabled={groupPolicyBusy} accessibilityRole="button" accessibilityLabel="Permissões do grupo"><Text style={{ color: colors.cyan, fontWeight: "700", marginLeft: 8 }}>{groupPolicyBusy ? "…" : "Grupo"}</Text></Pressable> : null}
      </View>
      {showSearch ? (
        <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
          <Field placeholder="Buscar no histórico (mín. 2 caracteres)" value={searchTerm} onChangeText={setSearchTerm} />
          {searchTerm.trim().length >= 2 ? <Text style={{ color: colors.muted, fontSize: 11, paddingTop: 5 }}>{searching ? "Buscando…" : `${searchResults.length} resultados`}</Text> : null}
        </View>
      ) : null}
      {typingNames.length > 0 || subtitle ? (
        <Text style={{ color: typingNames.length ? colors.cyan : colors.muted, paddingHorizontal: 76, paddingBottom: 8, fontSize: 12 }}>
          {typingNames.length ? `${typingNames.slice(0, 2).join(", ")} digitando…` : subtitle}
        </Text>
      ) : null}
      <View style={{ paddingHorizontal: 18, paddingBottom: 9 }}>
        <Pressable onPress={() => void toggleMuted()} accessibilityRole="button" accessibilityLabel={muted ? "Ativar notificações da conversa" : "Silenciar notificações da conversa"}>
          <Text style={{ color: colors.cyan, fontSize: 12, fontWeight: "700" }}>{muted ? "Ativar notificações desta conversa" : "Silenciar notificações desta conversa"}</Text>
        </Pressable>
        {inviteCode ? (
          <Pressable onPress={() => void shareInvite()} accessibilityRole="button" style={{ marginTop: 8 }}>
            <Text style={{ color: colors.cyan, fontSize: 12, fontWeight: "700" }}>Compartilhar convite: {inviteCode}</Text>
          </Pressable>
        ) : null}
      </View>
      {peerId ? (
        <View style={{ flexDirection: "row", gap: 16, paddingHorizontal: 18, paddingBottom: 10 }}>
          <Pressable onPress={toggleBlock} accessibilityRole="button"><Text style={{ color: "#FF9E9E", fontSize: 12, fontWeight: "700" }}>{blockedByMe ? "Desbloquear" : "Bloquear"}</Text></Pressable>
          <Pressable onPress={() => Alert.alert("Denunciar pessoa", "Escolha um motivo para a denúncia.", [
            { text: "Spam", onPress: () => report("spam") },
            { text: "Abuso ou assédio", onPress: () => report("harassment") },
            { text: "Outro", onPress: () => report("other") },
            { text: "Cancelar", style: "cancel" },
          ])} accessibilityRole="button"><Text style={{ color: "#FFD37A", fontSize: 12, fontWeight: "700" }}>Denunciar</Text></Pressable>
        </View>
      ) : null}
      {conversationKind === "group" ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0, paddingHorizontal: 16, paddingBottom: 8 }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Mostrar mensagens do Geral"
            onPress={() => setActiveTopicId(null)}
            style={{
              borderWidth: 1,
              borderColor: activeTopicId === null ? colors.cyan : colors.line,
              backgroundColor: activeTopicId === null ? "#164D68" : colors.panel,
              borderRadius: 999,
              paddingHorizontal: 12,
              paddingVertical: 7,
              marginRight: 8,
            }}
          >
            <Text style={{ color: activeTopicId === null ? colors.text : colors.muted, fontWeight: "700" }}>Geral</Text>
          </Pressable>
          {topics.map(topic => (
            <Pressable
              key={topic.id}
              accessibilityRole="button"
              accessibilityLabel={`Mostrar mensagens do tópico ${topic.name}`}
              onPress={() => setActiveTopicId(topic.id)}
              style={{
                borderWidth: 1,
                borderColor: activeTopicId === topic.id ? colors.cyan : colors.line,
                backgroundColor: activeTopicId === topic.id ? "#164D68" : colors.panel,
                borderRadius: 999,
                paddingHorizontal: 12,
                paddingVertical: 7,
                marginRight: 8,
              }}
            >
              <Text style={{ color: activeTopicId === topic.id ? colors.text : colors.muted, fontWeight: "700" }}>{topic.name}</Text>
            </Pressable>
          ))}
          {memberRole !== "member" ? (
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <TextInput
                value={newTopic}
                onChangeText={setNewTopic}
                placeholder="Novo tópico"
                placeholderTextColor={colors.muted}
                maxLength={40}
                accessibilityLabel="Nome do novo tópico"
                style={{
                  color: colors.text,
                  backgroundColor: colors.panel,
                  borderColor: colors.line,
                  borderWidth: 1,
                  borderRadius: 999,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                  minWidth: 130,
                  marginRight: 8,
                }}
              />
              <Pressable
                accessibilityRole="button"
                disabled={creatingTopic || !newTopic.trim()}
                onPress={async () => {
                  const name = newTopic.trim();
                  if (!name) return;
                  setCreatingTopic(true);
                  try {
                    await trpc.topics.create.mutate({ conversationId, name });
                    setNewTopic("");
                    setError("");
                    await load();
                  } catch (e: any) {
                    setError(e.message || "Não foi possível criar o tópico.");
                  } finally {
                    setCreatingTopic(false);
                  }
                }}
                style={{ opacity: creatingTopic || !newTopic.trim() ? 0.55 : 1 }}
              >
                <Text style={{ color: colors.cyan, fontWeight: "800" }}>Criar</Text>
              </Pressable>
            </View>
          ) : null}
        </ScrollView>
      ) : null}
      {loading ? (
        <ActivityIndicator color={colors.cyan} style={{ flex: 1 }} />
      ) : (
        <FlatList
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 15 }}
          data={(showSearch && searchTerm.trim().length >= 2 ? searchResults : messages) as MessageView[]}
          keyExtractor={item => String(item.id)}
          ListEmptyComponent={
            <Text
              style={{
                color: colors.muted,
                textAlign: "center",
                marginTop: 30,
              }}
            >
              {showSearch && searchTerm.trim().length >= 2 ? searching ? "Buscando mensagens…" : "Nenhuma mensagem encontrada." : "Ainda não há mensagens."}
            </Text>
          }
          renderItem={({ item }) => {
            const poll = item.poll;
            const text = item.deleted
              ? "Mensagem apagada"
              : item.body ||
                (item.kind === "system" ? "Atualização da conversa" : "");
            return (
              <Pressable
                onLongPress={() => !item.deleted && setSelectedMessage(item)}
                delayLongPress={350}
                accessibilityRole="button"
                accessibilityLabel="Opções da mensagem"
                style={{
                  alignSelf: item.mine ? "flex-end" : "flex-start",
                  backgroundColor: item.mine ? "#164D68" : colors.panel,
                  borderRadius: 15,
                  padding: 12,
                  maxWidth: "84%",
                  marginBottom: 9,
                }}
              >
                {item.forwardedFromTitle ? <Text style={{ color: colors.cyan, fontSize: 11, marginBottom: 4 }}>Encaminhada de {item.forwardedFromTitle}</Text> : null}
                {item.replyTo ? (
                  <View style={{ borderLeftWidth: 2, borderLeftColor: colors.cyan, paddingLeft: 8, marginBottom: 7 }}>
                    <Text numberOfLines={1} style={{ color: colors.cyan, fontSize: 11, fontWeight: "700" }}>{item.replyTo.senderName || "Mensagem"}</Text>
                    <Text numberOfLines={2} style={{ color: colors.muted, fontSize: 11 }}>{item.replyTo.preview}</Text>
                  </View>
                ) : null}
                {item.kind === "poll" && poll && !item.deleted ? (
                  <View style={{ minWidth: 220 }}>
                    <Text style={{ color: colors.text, fontSize: 15, fontWeight: "800", marginBottom: 8 }}>{item.body}</Text>
                    {poll.options.map(option => (
                      <View key={option.id} style={{ marginBottom: 7 }}>
                        <Pressable
                          onPress={() => !poll.closedAt && void votePoll(item.id, option.id)}
                          disabled={Boolean(poll.closedAt)}
                          accessibilityRole="button"
                          accessibilityLabel={`Votar em ${option.label}`}
                          style={{ flexDirection: "row", justifyContent: "space-between", backgroundColor: poll.myOptionId === option.id ? "#1C6380" : "#203A55", borderColor: poll.myOptionId === option.id ? colors.cyan : "#36506B", borderWidth: 1, borderRadius: 9, padding: 9 }}
                        >
                          <Text style={{ color: colors.text, flex: 1 }}>{option.label}{poll.myOptionId === option.id ? " · seu voto" : ""}</Text>
                          <Text style={{ color: colors.cyan, fontWeight: "800", marginLeft: 8 }}>{option.voteCount}</Text>
                        </Pressable>
                        {option.voters.length ? <Text style={{ color: colors.muted, fontSize: 10, marginTop: 3 }}>Votaram: {option.voters.map(voter => voter.name).join(", ")}</Text> : null}
                      </View>
                    ))}
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 2 }}>
                      <Text style={{ color: colors.muted, fontSize: 10 }}>{poll.totalVotes} voto(s) · {poll.closedAt ? "encerrada" : "aberta"}</Text>
                      {!poll.closedAt && (item.mine || memberRole === "owner" || memberRole === "admin") ? <Pressable onPress={() => closePoll(item.id)} accessibilityRole="button"><Text style={{ color: colors.cyan, fontSize: 11, fontWeight: "700" }}>Encerrar</Text></Pressable> : null}
                    </View>
                  </View>
                ) : item.kind === "audio" && !item.deleted ? (
                  <AudioMessage messageId={item.id} durationSec={item.durationSec} />
                ) : item.kind === "image" && !item.deleted ? (
                  <View>
                    <ImageMessage messageId={item.id} fileName={item.attachmentName} />
                    {item.body ? <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21, marginTop: 7 }}>{item.body}</Text> : null}
                  </View>
                ) : (
                  <Text style={{ color: colors.text, fontSize: 15, lineHeight: 21 }}>{text}{item.edited && !item.deleted ? <Text style={{ color: colors.muted, fontSize: 10 }}>  (editada)</Text> : null}</Text>
                )}
                {item.reactions?.length ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5, marginTop: 7 }}>
                    {item.reactions.map(reaction => (
                      <Pressable key={reaction.emoji} onPress={() => void toggleReaction(item, reaction.emoji)} style={{ backgroundColor: reaction.mine ? "#1C6380" : "#203A55", borderRadius: 12, paddingHorizontal: 7, paddingVertical: 3 }}>
                        <Text style={{ color: colors.text, fontSize: 12 }}>{reaction.emoji} {reaction.count}</Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
                {item.kind !== "system" && item.mine && item.readByPeer !== null ? (
                  <Text style={{ color: item.readByPeer ? colors.cyan : colors.muted, fontSize: 10, textAlign: "right", marginTop: 4 }}>
                    {item.readByPeer ? "✓✓ Lida" : "✓ Enviada"}
                  </Text>
                ) : null}
                {item.expiresAt ? <Text style={{ color: colors.muted, fontSize: 9, textAlign: "right", marginTop: 3 }}>Mensagem temporária</Text> : null}
              </Pressable>
            );
          }}
        />
      )}
      <View
        style={{ padding: 14, borderTopColor: "#193553", borderTopWidth: 1 }}
      >
        {replyTo || editingMessageId ? (
          <View style={{ flexDirection: "row", alignItems: "center", backgroundColor: "#102B46", borderLeftWidth: 3, borderLeftColor: colors.cyan, padding: 8, marginBottom: 8, borderRadius: 6 }}>
            <Text numberOfLines={2} style={{ color: colors.cyan, fontSize: 11, flex: 1 }}>
              {editingMessageId ? "Editando mensagem" : `Respondendo ${replyTo?.senderName || "mensagem"}: ${replyTo?.body || (replyTo?.kind === "audio" ? "Áudio" : "Anexo")}`}
            </Text>
            <Pressable onPress={() => { setReplyTo(null); setEditingMessageId(null); setBody(""); }} accessibilityRole="button">
              <Text style={{ color: colors.text, fontWeight: "700", paddingHorizontal: 8 }}>Cancelar</Text>
            </Pressable>
          </View>
        ) : null}
        {error ? (
          <Text style={{ color: "#FF8A8A", marginBottom: 6 }}>{error}</Text>
        ) : null}
        {(conversationKind === "group" || conversationKind === "channel") && (conversationKind !== "channel" || memberRole !== "member") ? (
          <Pressable onPress={() => setShowPollModal(true)} accessibilityRole="button" style={{ alignSelf: "flex-start", paddingHorizontal: 10, paddingVertical: 6, marginBottom: 8, borderRadius: 12, backgroundColor: "#164D68" }}>
            <Text style={{ color: colors.text, fontSize: 11, fontWeight: "800" }}>Criar enquete</Text>
          </Pressable>
        ) : null}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Pressable onPress={openAttachmentActions} accessibilityRole="button" accessibilityLabel="Abrir anexos e ações da conversa" style={{ width: 42, height: 42, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: "#164D68" }}>
            <Text style={{ color: colors.text, fontSize: 23, fontWeight: "700" }}>＋</Text>
          </Pressable>
          <Field
            placeholder={editingMessageId ? "Edite a mensagem" : "Escreva uma mensagem"}
            value={body}
            onChangeText={value => {
              setBody(value);
              const now = Date.now();
              if (value.trim() && now - lastTypingPing.current > 1800) {
                lastTypingPing.current = now;
                void trpc.chat.ping.mutate({ conversationId }).catch(() => {});
              }
            }}
            multiline
            maxLength={4000}
            style={{
              flex: 1,
              color: colors.text,
              backgroundColor: colors.panel,
              borderColor: "#254260",
              borderWidth: 1,
              borderRadius: 13,
              paddingHorizontal: 14,
              paddingVertical: 11,
              maxHeight: 110,
            }}
          />
          <Pressable
            onPress={() => recorderState.isRecording ? void stopAndSendRecording() : void startRecording()}
            disabled={uploadingAudio || uploadingImage}
            accessibilityRole="button"
            accessibilityLabel={recorderState.isRecording ? "Parar e enviar gravação" : "Gravar áudio"}
            style={{ paddingHorizontal: 10, paddingVertical: 11, borderRadius: 12, backgroundColor: recorderState.isRecording ? "#7F2638" : "#164D68", opacity: uploadingAudio ? 0.5 : 1 }}
          >
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 12 }}>{uploadingAudio ? "Enviando…" : recorderState.isRecording ? `Parar ${Math.round(recorderState.durationMillis / 1000)}s` : "Áudio"}</Text>
          </Pressable>
          <Button
            title={sending ? "…" : editingMessageId ? "Salvar" : "Enviar"}
            onPress={send}
            disabled={!body.trim() || sending || uploadingImage}
          />
        </View>
      </View>
      <Modal visible={showGroupPolicy} transparent animationType="slide" onRequestClose={() => setShowGroupPolicy(false)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.55)" }}>
          <View style={{ backgroundColor: colors.panel, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 20 }}>
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: "700", marginBottom: 12 }}>Permissões do grupo</Text>
            {groupPolicy ? ([
              ["approvalRequired", "Aprovar novos participantes"],
              ["allowLinks", "Permitir links"],
              ["antiSpamEnabled", "Anti-spam"],
              ["mediaApprovalRequired", "Aprovar arquivos e mídias"],
            ] as const).map(([key, label]) => <Pressable key={key} onPress={() => void toggleGroupPolicy(key)} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: colors.line }}><Text style={{ color: colors.text }}>{label}</Text><Text style={{ color: groupPolicy.settings[key] ? colors.cyan : colors.muted, fontWeight: "700" }}>{groupPolicy.settings[key] ? "Ativado" : "Desativado"}</Text></Pressable>) : <ActivityIndicator color={colors.cyan} />}
            <Pressable onPress={() => setShowGroupPolicy(false)} style={{ paddingVertical: 14 }}><Text style={{ color: colors.cyan, fontWeight: "700", textAlign: "center" }}>Fechar</Text></Pressable>
          </View>
        </View>
      </Modal>
      <Modal visible={showLocationModal} transparent animationType="slide" onRequestClose={() => setShowLocationModal(false)}>
        <View style={{ flex: 1, justifyContent: "center", padding: 12, backgroundColor: "rgba(0,0,0,0.68)" }}>
          <View style={{ backgroundColor: colors.panel, borderRadius: 18, paddingVertical: 12, borderWidth: 1, borderColor: colors.line }}>
            <LiveLocationControls conversationId={conversationId} conversationKind={conversationKind} />
            <Pressable onPress={() => setShowLocationModal(false)} style={{ paddingVertical: 10 }}><Text style={{ color: colors.cyan, fontWeight: "700", textAlign: "center" }}>Fechar</Text></Pressable>
          </View>
        </View>
      </Modal>
      <Modal visible={showScheduleModal} transparent animationType="slide" onRequestClose={() => setShowScheduleModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "center", padding: 18, backgroundColor: "rgba(0,0,0,0.68)" }}>
          <View style={{ maxHeight: "90%", backgroundColor: colors.panel, borderRadius: 18, padding: 18, borderWidth: 1, borderColor: colors.line }}>
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: "800", marginBottom: 12 }}>Programar mensagem de texto</Text>
            <Text style={{ color: colors.muted, fontSize: 11, lineHeight: 16, marginBottom: 8 }}>Digite a data e hora local no formato AAAA-MM-DD HH:MM. O envio pode ser programado até 30 dias à frente.</Text>
            <Field placeholder="AAAA-MM-DD HH:MM" value={scheduledAtInput} onChangeText={setScheduledAtInput} autoCapitalize="none" style={{ color: colors.text, backgroundColor: colors.bg, borderColor: colors.line, borderWidth: 1, borderRadius: 10, padding: 11, marginBottom: 10 }} />
            <Button title={scheduleBusy ? "Programando…" : "Programar texto atual"} onPress={() => void scheduleText()} disabled={scheduleBusy || !body.trim() || Boolean(editingMessageId)} />
            {editingMessageId ? <Text style={{ color: colors.muted, fontSize: 10, marginTop: 6 }}>Salve ou cancele a edição antes de programar.</Text> : null}
            <View style={{ borderTopWidth: 1, borderTopColor: colors.line, marginTop: 14, paddingTop: 10, flexShrink: 1 }}>
              <Text style={{ color: colors.text, fontSize: 13, fontWeight: "700", marginBottom: 6 }}>Seus próximos envios</Text>
              <FlatList
                data={scheduledMessages}
                keyExtractor={item => String(item.id)}
                ListEmptyComponent={<Text style={{ color: colors.muted, paddingVertical: 10, fontSize: 11 }}>Nenhuma mensagem programada.</Text>}
                renderItem={({ item }) => (
                  <View style={{ borderBottomWidth: 1, borderBottomColor: colors.line, paddingVertical: 8 }}>
                    <Text numberOfLines={3} style={{ color: colors.text, fontSize: 12 }}>{item.body}</Text>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 5 }}>
                      <Text style={{ color: colors.muted, fontSize: 10, flex: 1 }}>{item.status === "failed" ? `Não enviada: ${item.lastError ?? "permissão indisponível"}` : new Date(item.scheduledAt).toLocaleString()}</Text>
                      {item.status === "scheduled" ? <Pressable onPress={() => void cancelScheduledText(item.id)} accessibilityRole="button" style={{ padding: 5 }}><Text style={{ color: "#FF9E9E", fontSize: 11, fontWeight: "700" }}>Cancelar</Text></Pressable> : null}
                    </View>
                  </View>
                )}
              />
            </View>
            <Pressable onPress={() => setShowScheduleModal(false)} style={{ paddingVertical: 10, marginTop: 4 }}><Text style={{ color: colors.cyan, fontWeight: "700", textAlign: "center" }}>Fechar</Text></Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <Modal visible={showPollModal} transparent animationType="slide" onRequestClose={() => setShowPollModal(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "center", padding: 18, backgroundColor: "rgba(0,0,0,0.68)" }}>
          <View style={{ backgroundColor: colors.panel, borderRadius: 18, padding: 18, borderWidth: 1, borderColor: colors.line }}>
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: "800", marginBottom: 12 }}>Criar enquete</Text>
            <Field placeholder="Faça uma pergunta" value={pollQuestion} onChangeText={setPollQuestion} maxLength={280} style={{ color: colors.text, backgroundColor: colors.bg, borderColor: colors.line, borderWidth: 1, borderRadius: 10, padding: 11, marginBottom: 9 }} />
            {pollOptions.map((option, index) => (
              <View key={index} style={{ flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 8 }}>
                <Field placeholder={`Opção ${index + 1}`} value={option} onChangeText={value => setPollOptions(items => items.map((item, i) => i === index ? value : item))} maxLength={100} style={{ flex: 1, color: colors.text, backgroundColor: colors.bg, borderColor: colors.line, borderWidth: 1, borderRadius: 10, padding: 10 }} />
                {pollOptions.length > 2 ? <Pressable onPress={() => setPollOptions(items => items.filter((_, i) => i !== index))} accessibilityRole="button" accessibilityLabel={`Remover opção ${index + 1}`}><Text style={{ color: "#FF9E9E", fontWeight: "800", padding: 6 }}>×</Text></Pressable> : null}
              </View>
            ))}
            {pollOptions.length < 10 ? <Pressable onPress={() => setPollOptions(items => [...items, ""])} accessibilityRole="button" style={{ paddingVertical: 8 }}><Text style={{ color: colors.cyan, fontWeight: "700" }}>+ Adicionar opção</Text></Pressable> : null}
            <Text style={{ color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 4, marginBottom: 12 }}>Voto único identificado; você pode alterar seu voto enquanto a enquete estiver aberta.</Text>
            <Button title={pollBusy ? "Publicando…" : "Publicar enquete"} onPress={() => void createPoll()} disabled={pollBusy || !pollQuestion.trim() || pollOptions.filter(item => item.trim()).length < 2} />
            <Pressable onPress={() => setShowPollModal(false)} style={{ paddingVertical: 12, marginTop: 2 }}><Text style={{ color: colors.cyan, fontWeight: "700", textAlign: "center" }}>Cancelar</Text></Pressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      <Modal visible={Boolean(selectedMessage)} transparent animationType="fade" onRequestClose={() => setSelectedMessage(null)}>
        <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.62)" }}>
          <View style={{ backgroundColor: colors.panel, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, borderTopWidth: 1, borderColor: colors.line }}>
            <Text style={{ color: colors.text, fontSize: 17, fontWeight: "800", marginBottom: 12 }}>Ações da mensagem</Text>
            {selectedMessage?.mine && selectedMessage.kind === "text" && !selectedMessage.deleted ? (
              <Pressable onPress={() => { setBody(selectedMessage.body ?? ""); setEditingMessageId(selectedMessage.id); setReplyTo(null); setSelectedMessage(null); }} style={{ paddingVertical: 12 }}>
                <Text style={{ color: colors.text, fontWeight: "700" }}>Editar mensagem</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => { if (selectedMessage) setReplyTo(selectedMessage); setEditingMessageId(null); setSelectedMessage(null); }} style={{ paddingVertical: 12 }}>
              <Text style={{ color: colors.text, fontWeight: "700" }}>Responder</Text>
            </Pressable>
            {selectedMessage?.kind !== "poll" ? (
              <Pressable onPress={() => void beginForward()} style={{ paddingVertical: 12 }}>
                <Text style={{ color: colors.text, fontWeight: "700" }}>Encaminhar</Text>
              </Pressable>
            ) : null}
            <View style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 10 }}>
              {["👍", "❤️", "😂", "😮", "😢", "🙏"].map(emoji => (
                <Pressable key={emoji} onPress={() => selectedMessage && void toggleReaction(selectedMessage, emoji)} accessibilityRole="button" accessibilityLabel={`Reagir com ${emoji}`}>
                  <Text style={{ fontSize: 23 }}>{emoji}</Text>
                </Pressable>
              ))}
            </View>
            {selectedMessage ? (
              <Pressable onPress={() => selectedMessage && deleteMessageForMe(selectedMessage)} style={{ paddingVertical: 12 }}>
                <Text style={{ color: colors.text, fontWeight: "700" }}>Apagar para mim</Text>
              </Pressable>
            ) : null}
            {selectedMessage?.mine && !selectedMessage.deleted ? (
              <Pressable onPress={() => selectedMessage && deleteMessage(selectedMessage)} style={{ paddingVertical: 12 }}>
                <Text style={{ color: "#FF9E9E", fontWeight: "700" }}>Apagar para todos</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => setSelectedMessage(null)} style={{ paddingVertical: 12, marginTop: 4 }}>
              <Text style={{ color: colors.cyan, fontWeight: "700", textAlign: "center" }}>Fechar</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <Modal visible={showForwardModal} transparent animationType="slide" onRequestClose={() => setShowForwardModal(false)}>
        <View style={{ flex: 1, justifyContent: "center", padding: 20, backgroundColor: "rgba(0,0,0,0.68)" }}>
          <View style={{ maxHeight: "80%", backgroundColor: colors.panel, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: colors.line }}>
            <Text style={{ color: colors.text, fontSize: 17, fontWeight: "800", marginBottom: 12 }}>Encaminhar para</Text>
            <FlatList
              keyboardShouldPersistTaps="handled"
              data={forwardTargets.filter(target => Number(target.id) !== conversationId)}
              keyExtractor={target => String(target.id)}
              ListEmptyComponent={<Text style={{ color: colors.muted, paddingVertical: 16 }}>Nenhuma outra conversa disponível.</Text>}
              renderItem={({ item }) => (
                <Pressable onPress={() => void forwardTo(item)} disabled={forwarding} style={{ paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: colors.line }}>
                  <Text numberOfLines={1} style={{ color: colors.text, fontWeight: "700" }}>{item.title || "Conversa"}</Text>
                  <Text style={{ color: colors.muted, fontSize: 11, marginTop: 3 }}>{forwarding ? "Enviando…" : item.kind === "direct" ? "Conversa direta" : item.kind === "channel" ? "Canal" : "Grupo"}</Text>
                </Pressable>
              )}
            />
            <Pressable onPress={() => setShowForwardModal(false)} disabled={forwarding} style={{ paddingVertical: 12 }}>
              <Text style={{ color: colors.cyan, fontWeight: "700", textAlign: "center" }}>Cancelar</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      </KeyboardAvoidingView>
  );
}
