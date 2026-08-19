import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Keyboard, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ChatService } from "../src/services/ChatService";

export default function ChatDetailScreen() {
  const router = useRouter();
  const { chatId, name } = useLocalSearchParams<{ chatId?: string; name?: string }>();
  const [room, setRoom] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [currentUserId, setCurrentUserId] = useState("");
  const [otherTyping, setOtherTyping] = useState(false);
  const channelRef = useRef<any>(null);
  const messagesRef = useRef<ScrollView>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scrollToLatest = useCallback((animated = true) => {
    requestAnimationFrame(() => messagesRef.current?.scrollToEnd({ animated }));
  }, []);

  const markRead = useCallback(async () => {
    if (!chatId) return;
    try {
      const participant: any = await ChatService.markRead(chatId);
      if (!participant) return;
      setRoom((previous: any) => previous ? {
        ...previous,
        participants: (previous.participants || []).map((item: any) => item.profile_id === participant.profile_id ? participant : item),
      } : previous);
    } catch {
      // Read receipt không chặn việc đọc tin nhắn.
    }
  }, [chatId]);

  const load = useCallback(async () => {
    if (!chatId) return;
    try {
      const [data, userId] = await Promise.all([ChatService.getRoom(chatId), ChatService.getCurrentUserId()]);
      setRoom(data);
      setCurrentUserId(userId);
      // Do not block the chat screen on the optional read-receipt policy.
      void ChatService.markRead(chatId).catch(() => undefined);
    } catch (error: any) {
      Alert.alert("Không thể tải chat", error?.message || "Vui lòng thử lại.");
    } finally { setLoading(false); }
  }, [chatId]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const keyboardSubscription = Keyboard.addListener("keyboardDidShow", () => {
      setTimeout(() => scrollToLatest(), 80);
    });
    return () => keyboardSubscription.remove();
  }, [scrollToLatest]);

  useEffect(() => {
    if (room?.messages?.length) scrollToLatest(false);
  }, [room?.messages?.length, scrollToLatest]);

  useEffect(() => {
    if (!chatId || !currentUserId) return;
    const channel = ChatService.subscribe(chatId, {
      onMessage: (message: any) => {
        setRoom((previous: any) => {
          if (!previous || previous.messages?.some((item: any) => item.id === message.id)) return previous;
          return { ...previous, messages: [...(previous.messages || []), message] };
        });
        if (message.sender_id !== currentUserId) markRead();
      },
      onRead: (participant: any) => {
        setRoom((previous: any) => previous ? {
          ...previous,
          participants: (previous.participants || []).map((item: any) => item.profile_id === participant.profile_id ? participant : item),
        } : previous);
      },
      onTyping: (payload: any) => {
        if (payload?.userId !== currentUserId) setOtherTyping(Boolean(payload?.isTyping));
      },
    });
    channelRef.current = channel;
    return () => {
      if (typingTimer.current) clearTimeout(typingTimer.current);
      channelRef.current?.send({ type: "broadcast", event: "typing", payload: { userId: currentUserId, isTyping: false } });
      channel.unsubscribe();
      channelRef.current = null;
    };
  }, [chatId, currentUserId, markRead]);

  const setTyping = (value: string) => {
    setText(value);
    channelRef.current?.send({ type: "broadcast", event: "typing", payload: { userId: currentUserId, isTyping: value.trim().length > 0 } });
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => {
      channelRef.current?.send({ type: "broadcast", event: "typing", payload: { userId: currentUserId, isTyping: false } });
    }, 1800);
  };

  const send = async () => {
    if (!chatId || !text.trim()) return;
    const value = text.trim();
    setText("");
    channelRef.current?.send({ type: "broadcast", event: "typing", payload: { userId: currentUserId, isTyping: false } });
    try {
      const message: any = await ChatService.sendMessage(chatId, value);
      if (!message) return;
      setRoom((previous: any) => previous && previous.messages?.some((item: any) => item.id === message.id) ? previous : ({ ...previous, messages: [...(previous?.messages || []), message] }));
      scrollToLatest();
    } catch (error: any) {
      setText(value);
      Alert.alert("Không thể gửi", error?.message || "Vui lòng thử lại.");
    }
  };

  const otherParticipant = room?.participants?.find((item: any) => item.profile_id !== currentUserId);

  return <SafeAreaView style={styles.container}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <View style={styles.header}><TouchableOpacity onPress={() => router.back()}><Ionicons name="chevron-back" size={26} color="#007AFF" /></TouchableOpacity><View style={styles.headerCenter}><Text style={styles.title}>{name || room?.name || "Chi tiết chat"}</Text>{otherTyping && <Text style={styles.typing}>Đang nhập...</Text>}</View><View style={{ width: 26 }} /></View>
      {loading ? <ActivityIndicator style={{ marginTop: 40 }} /> : <ScrollView ref={messagesRef} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.messages} onContentSizeChange={() => scrollToLatest(false)}>{(room?.messages || []).map((message: any) => {
        const mine = message.sender_id === currentUserId;
        const readAt = otherParticipant?.last_read_at;
        const read = mine && Boolean(readAt) && new Date(readAt).getTime() >= new Date(message.created_at).getTime();
        return <View key={message.id} style={[styles.message, mine ? styles.mine : styles.theirs]}><Text style={styles.messageText}>{message.content || "[Tin nhắn trống]"}</Text><View style={styles.messageMeta}><Text style={styles.messageTime}>{message.created_at ? new Date(message.created_at).toLocaleString() : ""}</Text>{mine && <Text style={styles.readText}>{read ? "Đã xem" : "Đã gửi"}</Text>}</View></View>;
      })}{!(room?.messages || []).length && <Text style={styles.empty}>Chưa có nội dung chat.</Text>}</ScrollView>}
      <View style={styles.composer}><TextInput style={styles.input} value={text} onChangeText={setTyping} onFocus={() => scrollToLatest()} onBlur={() => channelRef.current?.send({ type: "broadcast", event: "typing", payload: { userId: currentUserId, isTyping: false } })} placeholder="Nhập tin nhắn..." placeholderTextColor="#94a3b8" multiline textAlignVertical="top" /><TouchableOpacity style={styles.send} onPress={send}><Ionicons name="send" size={22} color="white" /></TouchableOpacity></View>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8F9FA" }, header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16, backgroundColor: "white" }, headerCenter: { alignItems: "center" }, title: { fontSize: 18, fontWeight: "700" }, typing: { color: "#007AFF", fontSize: 12, marginTop: 3 }, messages: { padding: 16, gap: 10, flexGrow: 1, paddingBottom: 20 }, message: { maxWidth: "85%", borderRadius: 14, padding: 12, elevation: 1 }, mine: { alignSelf: "flex-end", backgroundColor: "#dbeafe" }, theirs: { alignSelf: "flex-start", backgroundColor: "white" }, messageText: { color: "#1e293b", fontSize: 16 }, messageMeta: { flexDirection: "row", justifyContent: "flex-end", gap: 8, marginTop: 6 }, messageTime: { fontSize: 11, color: "#94a3b8" }, readText: { fontSize: 11, color: "#007AFF" }, empty: { textAlign: "center", color: "#94a3b8", marginTop: 30 }, composer: { flexDirection: "row", alignItems: "flex-end", padding: 10, gap: 8, backgroundColor: "white", borderTopWidth: 1, borderTopColor: "#e2e8f0" }, input: { flex: 1, maxHeight: 100, minHeight: 44, backgroundColor: "#f1f5f9", borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10, color: "#0f172a" }, send: { width: 44, height: 44, borderRadius: 22, backgroundColor: "#007AFF", alignItems: "center", justifyContent: "center" },
});
