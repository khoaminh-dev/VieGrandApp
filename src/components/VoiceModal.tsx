import { Ionicons } from "@expo/vector-icons";
import { Audio } from "expo-av";
import { LinearGradient } from "expo-linear-gradient";
import * as Speech from "expo-speech";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Modal,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { VoiceService, type VoiceAction } from "../services/VoiceService";

let ExpoSpeechRecognitionModule: any = null;
let useSpeechRecognitionEvent: any = () => {};

try {
  const speechRecognition = require("expo-speech-recognition");
  ExpoSpeechRecognitionModule = speechRecognition.ExpoSpeechRecognitionModule;
  useSpeechRecognitionEvent = speechRecognition.useSpeechRecognitionEvent;
} catch (error) {
  console.log("expo-speech-recognition not available", error);
}

interface VoiceModalProps {
  visible: boolean;
  onClose: () => void;
  onAction?: (action: VoiceAction) => Promise<{ message: string; closeVoice?: boolean }> | { message: string; closeVoice?: boolean };
  onSpeechText?: (text: string) => void;
  mode?: "command" | "text";
}

const WAVE_PATTERN = [0.18, 0.32, 0.54, 0.75, 0.46, 0.86, 0.58, 1, 0.64, 0.92, 0.48, 0.8, 0.53, 0.7, 0.38, 0.24];
const END_CONVERSATION_PATTERN = /\b(tạm biệt|chào nhé|chào cháu|hẹn gặp lại|bye(?:\s+nhé)?|goodbye|dừng (?:lại|đi)?|kết thúc|thoát (?:ra)?|ngừng (?:lại)?|đóng (?:voice|trợ lý))\b/i;
const THINKING_SOUND = require("../../thinksound.mp3");
const AUTO_SUBMIT_AFTER_SILENCE_MS = 1800;
const NO_SPEECH_RESTART_MS = 5000;
const MIN_PROCESSING_MS = 3000;
const ISLAND_SHRINK_MS = 760;
const ISLAND_REVEAL_SETTLE_MS = 260;
const CONFIRM_PATTERN = /^(?:có|đồng ý|được|ừ|uh|vâng|ok(?:e)?|xác nhận|làm đi|gửi đi|gọi đi)[.!\s]*$/i;
const CANCEL_PATTERN = /^(?:không|không đâu|hủy|dừng lại|thôi|bỏ đi)[.!\s]*$/i;

function isEndingConversation(text: string) {
  return END_CONVERSATION_PATTERN.test(text.trim());
}

export default function VoiceModal({
  visible,
  onClose,
  onAction,
  onSpeechText,
  mode = "command",
}: VoiceModalProps) {
  const [isListening, setIsListening] = useState(false);
  const [status, setStatus] = useState("Đang nghe");
  const [userText, setUserText] = useState("");
  const [interimText, setInterimText] = useState("");
  const [aiResponse, setAiResponse] = useState("");
  const [isProcessing, setIsProcessing] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isFailed, setIsFailed] = useState(false);
  const [volume, setVolume] = useState(0.15);
  const [isIsland, setIsIsland] = useState(false);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const hasProcessedRef = useRef(false);
  const latestTranscriptRef = useRef("");
  const stopRequestedRef = useRef(false);
  const conversationActiveRef = useRef(false);
  const micPausedRef = useRef(false);
  const shouldEndAfterReplyRef = useRef(false);
  const pendingActionRef = useRef<VoiceAction | null>(null);
  const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoSubmitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noSpeechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasDetectedSpeechRef = useRef(false);
  const thinkingSoundRef = useRef<Audio.Sound | null>(null);
  const islandReveal = useRef(new Animated.Value(0)).current;
  const waveMotion = useRef(new Animated.Value(0)).current;
  const processingStartedAtRef = useRef(0);
  const minimizeAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!isIsland) {
      islandReveal.stopAnimation();
      islandReveal.setValue(0);
      return;
    }
    Animated.timing(islandReveal, {
      toValue: 1,
      duration: 520,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [isIsland, islandReveal]);

  const clearAutoSubmitTimer = () => {
    if (autoSubmitTimerRef.current) {
      clearTimeout(autoSubmitTimerRef.current);
      autoSubmitTimerRef.current = null;
    }
  };

  const clearNoSpeechTimer = () => {
    if (noSpeechTimerRef.current) {
      clearTimeout(noSpeechTimerRef.current);
      noSpeechTimerRef.current = null;
    }
  };

  const stopThinkingSound = async () => {
    const sound = thinkingSoundRef.current;
    thinkingSoundRef.current = null;
    if (!sound) return;

    try {
      await sound.stopAsync();
      await sound.unloadAsync();
    } catch (error) {
      console.log("Could not stop thinking sound", error);
    }
  };

  const startThinkingSound = async () => {
    try {
      await stopThinkingSound();
      const { sound } = await Audio.Sound.createAsync(THINKING_SOUND, {
        shouldPlay: true,
        isLooping: true,
        volume: 0.42,
      });
      thinkingSoundRef.current = sound;
    } catch (error) {
      // Voice replies still work when a device cannot play the optional effect.
      console.log("Could not start thinking sound", error);
    }
  };

  useEffect(() => {
    if (!isListening && !isSpeaking && !isProcessing) {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(1);
      return;
    }

    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: isSpeaking ? 1.18 : 1.1,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    pulse.start();

    return () => pulse.stop();
  }, [isListening, isSpeaking, isProcessing, pulseAnim]);

  const waveActive = isListening || isSpeaking || isProcessing;

  useEffect(() => {
    if (!waveActive) {
      waveMotion.stopAnimation();
      waveMotion.setValue(0);
      return;
    }

    const wave = Animated.loop(
      Animated.sequence([
        Animated.timing(waveMotion, {
          toValue: 1,
          duration: isProcessing ? 520 : 420,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(waveMotion, {
          toValue: 0,
          duration: isProcessing ? 520 : 420,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    wave.start();

    return () => wave.stop();
  }, [isProcessing, waveActive, waveMotion]);

  useSpeechRecognitionEvent("start", () => {
    setIsListening(true);
    setStatus("Đang nghe");
  });

  useSpeechRecognitionEvent("volumechange", (event: any) => {
    const rawVolume = Number(event?.value ?? -1);
    // expo-speech-recognition reports input volume from -2 to 10.
    const normalized = Math.max(0.08, Math.min(1, (rawVolume + 2) / 10));
    setVolume(normalized);

  });

  useSpeechRecognitionEvent("end", () => {
    setIsListening(false);
    setVolume(0.12);
    clearAutoSubmitTimer();
    clearNoSpeechTimer();

    if (stopRequestedRef.current && !hasProcessedRef.current) {
      const transcript = latestTranscriptRef.current.trim();
      stopRequestedRef.current = false;
      if (transcript) {
        processTranscript(transcript);
      } else {
        handleAIError("Cháu chưa nghe rõ, bác nói lại nhé?");
      }
      return;
    }

    // Một số máy Android phát sự kiện end trước kết quả cuối. Chờ ngắn để
    // dùng transcript tạm nếu bộ nhận diện không gửi isFinal.
    if (!hasProcessedRef.current && conversationActiveRef.current && !micPausedRef.current) {
      const transcript = latestTranscriptRef.current.trim();
      if (transcript) {
        setTimeout(() => {
          if (!hasProcessedRef.current && conversationActiveRef.current && !micPausedRef.current) {
            processTranscript(transcript);
          }
        }, 450);
      } else {
        scheduleListening(450);
      }
    }
  });

  useSpeechRecognitionEvent("result", (event: any) => {
    const transcript = event.results[0]?.transcript || "";
    if (transcript.trim()) {
      const hasNewWords = latestTranscriptRef.current !== transcript.trim();
      latestTranscriptRef.current = transcript.trim();
      hasDetectedSpeechRef.current = true;
      clearNoSpeechTimer();
      // Chỉ lời nói được nhận dạng mới làm mới thời gian chờ. Âm lượng mic
      // không được dùng ở đây vì tiếng quạt/xe có thể giữ mic mở mãi.
      if (hasNewWords) scheduleAutoSubmit();
    }

    if (event.isFinal) {
      stopRequestedRef.current = false;
      setInterimText("");
      if (transcript.trim()) {
        processTranscript(transcript.trim());
      } else {
        handleAIError("Cháu chưa nghe rõ, bác nói lại nhé?");
      }
    } else {
      setInterimText(transcript);
    }
  });

  useSpeechRecognitionEvent("error", (event: any) => {
    console.log("STT error:", event.error, event.message);
    setIsListening(false);
    setVolume(0.12);
    clearAutoSubmitTimer();
    clearNoSpeechTimer();

    if (event.error === "no-speech") {
      if (conversationActiveRef.current && !micPausedRef.current) {
        setStatus("Cháu vẫn đang nghe");
        scheduleListening(450);
      }
    } else if (event.error === "not-allowed") {
      handleAIError("Bác cần cấp quyền micro cho ứng dụng ạ.");
    } else {
      handleAIError("Cháu chưa nghe rõ, bác nói lại nhé?");
    }
  });

  const startListening = useCallback(async () => {
    if (!conversationActiveRef.current || micPausedRef.current) return;

    if (!ExpoSpeechRecognitionModule) {
      handleAIError("Tính năng nhận diện giọng nói chưa khả dụng. Vui lòng build app để sử dụng.");
      return;
    }

    try {
      const result = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
      if (!result.granted) {
        handleAIError("Bác cần cấp quyền micro cho ứng dụng ạ.");
        return;
      }

      hasProcessedRef.current = false;
      hasDetectedSpeechRef.current = false;
      latestTranscriptRef.current = "";
      stopRequestedRef.current = false;
      clearAutoSubmitTimer();
      clearNoSpeechTimer();
      setVolume(0.12);
      setIsFailed(false);
      setStatus("Đang nghe");

      ExpoSpeechRecognitionModule.start({
        lang: "vi-VN",
        interimResults: true,
        continuous: false,
        addsPunctuation: true,
        requiresOnDeviceRecognition: false,
        volumeChangeEventOptions: {
          enabled: true,
          intervalMillis: 70,
        },
        androidIntentOptions: {
          EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 1000,
          EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 1800,
        },
      });
      scheduleNoSpeechRestart();
    } catch (error) {
      console.log("Start listening error:", error);
      handleAIError("Không thể bắt đầu nghe, bác thử lại nhé.");
    }
  }, []);

  const stopListening = useCallback((submit = true) => {
    if (!ExpoSpeechRecognitionModule) return;
    stopRequestedRef.current = submit;
    setVolume(0.12);
    try {
      if (submit) {
        ExpoSpeechRecognitionModule.stop();
        setStatus("Đang nghĩ");
        setIsProcessing(true);
        setTimeout(() => {
          if (stopRequestedRef.current && !hasProcessedRef.current) {
            const transcript = latestTranscriptRef.current.trim();
            if (transcript) processTranscript(transcript);
          }
        }, 500);
      } else {
        ExpoSpeechRecognitionModule.abort();
      }
    } catch (error) {
      stopRequestedRef.current = false;
      setIsProcessing(false);
    }
  }, []);

  const clearRestartTimer = () => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  };

  const scheduleAutoSubmit = () => {
    clearAutoSubmitTimer();
    autoSubmitTimerRef.current = setTimeout(() => {
      autoSubmitTimerRef.current = null;
      if (
        hasDetectedSpeechRef.current &&
        !hasProcessedRef.current &&
        conversationActiveRef.current &&
        !micPausedRef.current
      ) {
        stopListening(true);
      }
    }, AUTO_SUBMIT_AFTER_SILENCE_MS);
  };

  const scheduleNoSpeechRestart = () => {
    clearNoSpeechTimer();
    noSpeechTimerRef.current = setTimeout(() => {
      noSpeechTimerRef.current = null;
      if (
        !hasDetectedSpeechRef.current &&
        conversationActiveRef.current &&
        !micPausedRef.current &&
        !hasProcessedRef.current
      ) {
        // The recognizer can consider ambient noise to be sound forever.
        // Reset its listening session when it has not produced any words.
        try {
          ExpoSpeechRecognitionModule?.abort();
        } catch (error) {
          console.log("Could not reset silent recognition", error);
        }
        scheduleListening(200);
      }
    }, NO_SPEECH_RESTART_MS);
  };

  const scheduleListening = (delay = 350) => {
    clearRestartTimer();
    restartTimerRef.current = setTimeout(() => {
      restartTimerRef.current = null;
      if (conversationActiveRef.current && !micPausedRef.current) {
        void startListening();
      }
    }, delay);
  };

  const closeVoiceConversation = () => {
    conversationActiveRef.current = false;
    micPausedRef.current = true;
    shouldEndAfterReplyRef.current = false;
    pendingActionRef.current = null;
    setIsIsland(false);
    clearRestartTimer();
    clearAutoSubmitTimer();
    clearNoSpeechTimer();
    stopListening(false);
    void stopThinkingSound();
    void Speech.stop();
    onClose();
  };

  const waitForMinimumProcessing = () => {
    const remaining = MIN_PROCESSING_MS - (Date.now() - processingStartedAtRef.current);
    return remaining > 0 ? new Promise<void>((resolve) => setTimeout(resolve, remaining)) : Promise.resolve();
  };

  const shrinkIntoIsland = () => new Promise<void>((resolve) => {
    islandReveal.stopAnimation();
    islandReveal.setValue(0);
    minimizeAnim.stopAnimation();
    Animated.timing(minimizeAnim, {
      toValue: 0,
      duration: ISLAND_SHRINK_MS,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      minimizeAnim.setValue(1);
      if (!finished) {
        resolve();
        return;
      }
      setIsIsland(true);
      setTimeout(resolve, ISLAND_REVEAL_SETTLE_MS);
    });
  });

  const processTranscript = useCallback(
    async (rawText: string) => {
      if (hasProcessedRef.current) return;
      hasProcessedRef.current = true;
      clearAutoSubmitTimer();
      clearNoSpeechTimer();
      setUserText(rawText);
      shouldEndAfterReplyRef.current = isEndingConversation(rawText);

      if (mode === "text") {
        setTimeout(() => {
          onSpeechText?.(rawText);
          closeVoiceConversation();
        }, 500);
        return;
      }

      setStatus("Đang nghĩ");
      processingStartedAtRef.current = Date.now();
      setIsProcessing(true);
      void startThinkingSound();

      try {
        const pendingAction = pendingActionRef.current;
        if (pendingAction) {
          await waitForMinimumProcessing();
          if (CONFIRM_PATTERN.test(rawText.trim())) {
            pendingActionRef.current = null;
            await executeAction(pendingAction, "Dạ, cháu đang thực hiện.");
          } else if (CANCEL_PATTERN.test(rawText.trim())) {
            pendingActionRef.current = null;
            handleAIResponse("CHAT", "Dạ, cháu đã hủy thao tác này.");
          } else {
            handleAIResponse("CHAT", "Bác chỉ cần nói có để xác nhận, hoặc nói hủy để bỏ qua ạ.");
          }
          return;
        }
        const result = await VoiceService.processUserRequest(rawText);
        await waitForMinimumProcessing();

        if (result.type === "ACTION") {
          if (result.action.requiresConfirmation) {
            pendingActionRef.current = result.action;
            handleAIResponse("CHAT", `${result.message || "Dạ vâng ạ"} Bác có đồng ý để cháu thực hiện không ạ?`);
          } else {
            await executeAction(result.action, result.message || "Dạ vâng ạ");
          }
        } else if (result.type === "CHAT" && result.content !== "UNKNOWN") {
          handleAIResponse("CHAT", result.content);
        } else {
          handleAIError("Cháu không nghe rõ, bác nói lại nhé?");
        }
      } catch (error) {
        handleAIError("Có lỗi kết nối, bác thử lại giúp cháu.");
      }
    },
    [mode, onClose, onSpeechText],
  );

  const executeAction = async (action: VoiceAction, fallbackMessage: string) => {
    try {
      await shrinkIntoIsland();
      const result = onAction ? await onAction(action) : { message: fallbackMessage };
      handleAIResponse("CHAT", result.message || fallbackMessage);
    } catch (error: any) {
      handleAIError(error?.message || "Cháu chưa thể thực hiện thao tác này. Bác thử lại nhé.");
    }
  };

  const handleAIResponse = (_type: "ACTION" | "CHAT", message: string) => {
    void stopThinkingSound();
    setIsProcessing(false);
    setIsFailed(false);
    setAiResponse(message);
    setStatus("VieGrand đang trả lời");
    setIsSpeaking(true);

    const finishSpeech = () => {
      setIsSpeaking(false);
      if (shouldEndAfterReplyRef.current) {
        closeVoiceConversation();
        return;
      }

      setStatus("Đang nghe");
      scheduleListening(350);
    };

    void Speech.stop();
    Speech.speak(message, {
      rate: 0.9,
      onDone: finishSpeech,
      onError: finishSpeech,
    });
  };

  const handleAIError = (message: string) => {
    clearAutoSubmitTimer();
    clearNoSpeechTimer();
    void stopThinkingSound();
    setIsProcessing(false);
    setIsFailed(true);
    setAiResponse(message);
    setStatus("Bác nói lại nhé?");
    if (conversationActiveRef.current && !micPausedRef.current && !shouldEndAfterReplyRef.current) {
      scheduleListening(900);
    }
  };

  const resetState = () => {
    setUserText("");
    setInterimText("");
    setAiResponse("");
    setIsProcessing(false);
    setIsSpeaking(false);
    setIsFailed(false);
    setIsIsland(false);
    setVolume(0.12);
    latestTranscriptRef.current = "";
    stopRequestedRef.current = false;
    hasDetectedSpeechRef.current = false;
    hasProcessedRef.current = false;
    processingStartedAtRef.current = 0;
    clearNoSpeechTimer();
    shouldEndAfterReplyRef.current = false;
    pendingActionRef.current = null;
    setStatus("Đang nghe");
  };

  useEffect(() => {
    if (visible) {
      conversationActiveRef.current = true;
      micPausedRef.current = false;
      resetState();
      const timer = setTimeout(() => startListening(), 300);
      return () => {
        clearTimeout(timer);
        clearRestartTimer();
        clearAutoSubmitTimer();
        clearNoSpeechTimer();
        void stopThinkingSound();
      };
    }

    conversationActiveRef.current = false;
    micPausedRef.current = true;
    clearRestartTimer();
    clearAutoSubmitTimer();
    clearNoSpeechTimer();
    stopListening(false);
    void stopThinkingSound();
    void Speech.stop();
  }, [visible]);

  const handleMainAction = () => {
    if (isListening) {
      stopListening(true);
    } else if (isSpeaking) {
      void Speech.stop();
      setIsSpeaking(false);
      setStatus("Đang nghe");
      scheduleListening(200);
    } else if (!isProcessing) {
      conversationActiveRef.current = true;
      micPausedRef.current = false;
      resetState();
      void startListening();
    }
  };

  const waveBoost = isListening ? volume : isSpeaking ? 0.48 : isProcessing ? 0.34 : 0;
  const displayTranscript = interimText || userText;

  return (
    isIsland ? (
      <View style={styles.islandOverlay} pointerEvents="box-none">
        <SafeAreaView edges={["top"]} style={styles.islandSafeArea} pointerEvents="box-none">
          <Animated.View style={[styles.islandCard, { opacity: islandReveal, transform: [{ translateY: islandReveal.interpolate({ inputRange: [0, 1], outputRange: [-36, 0] }) }, { scale: islandReveal.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1] }) }] }]}>
            <TouchableOpacity style={styles.islandBody} onPress={() => setIsIsland(false)} activeOpacity={0.9} accessibilityLabel="Mở rộng trợ lý giọng nói">
              <LinearGradient colors={["#151526", "#27204A", "#182C4C"]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.islandIcon}>
                <Ionicons name={isProcessing ? "ellipsis-horizontal" : isListening ? "mic" : isSpeaking ? "volume-high" : "ellipse"} size={20} color="#FFFFFF" />
              </LinearGradient>
              <View style={styles.islandCopy}>
                <Text style={styles.islandTitle} numberOfLines={1}>{isProcessing ? "Đang thực hiện" : isSpeaking ? "VieGrand đang trả lời" : isListening ? "Đang nghe" : status}</Text>
                <Text style={styles.islandSubtitle} numberOfLines={1}>{aiResponse || displayTranscript || "Chạm để mở lại trợ lý"}</Text>
              </View>
              {waveActive ? <View style={styles.islandWave} pointerEvents="none">
                {WAVE_PATTERN.slice(2, 10).map((pattern, index) => (
                  <Animated.View
                    key={index}
                    style={[
                      styles.islandWaveBar,
                      {
                        height: 5 + Math.round(pattern * waveBoost * 22),
                        transform: [{ scaleY: waveMotion.interpolate({ inputRange: [0, 1], outputRange: [0.62 + pattern * 0.14, 0.9 + pattern * 0.5] }) }],
                      },
                    ]}
                  />
                ))}
              </View> : null}
            </TouchableOpacity>
            <TouchableOpacity style={styles.islandClose} onPress={closeVoiceConversation} accessibilityLabel="Kết thúc trợ lý giọng nói">
              <Ionicons name="close" size={18} color="#F5F2FF" />
            </TouchableOpacity>
          </Animated.View>
        </SafeAreaView>
      </View>
    ) : (
    <Modal visible={visible} animationType="fade" presentationStyle="fullScreen" onRequestClose={closeVoiceConversation}>
      <StatusBar barStyle="light-content" backgroundColor="#090A12" />
      <Animated.View style={[styles.modalTransition, { opacity: minimizeAnim, transform: [{ scale: minimizeAnim.interpolate({ inputRange: [0, 1], outputRange: [0.18, 1] }) }, { translateY: minimizeAnim.interpolate({ inputRange: [0, 1], outputRange: [-280, 0] }) }] }]}>
      <LinearGradient colors={["#090A12", "#12101F", "#090B14"]} style={styles.screen}>
        <SafeAreaView style={styles.safeArea} edges={["top", "bottom"]}>
          <View style={styles.header}>
            <Text style={styles.brand}>VieGrand</Text>
            <TouchableOpacity style={styles.closeButton} onPress={closeVoiceConversation} accessibilityLabel="Đóng trò chuyện giọng nói">
              <Ionicons name="close" size={21} color="#F6F4FF" />
            </TouchableOpacity>
          </View>

          <View style={styles.content}>
            <View style={styles.copyBlock}>
              <Text style={styles.status}>{status}</Text>
              <Text style={styles.subtitle}>
                {isListening
                  ? "Bác cứ nói tự nhiên nhé"
                  : isProcessing
                    ? "Cháu đang hiểu và chuẩn bị thực hiện"
                    : isSpeaking
                      ? "Cháu sẽ tự nghe lại sau khi trả lời"
                      : "Micro đang tạm dừng"}
              </Text>
              {isProcessing ? <View style={styles.processingChip}>
                <Text style={styles.processingChipText}>Đang xử lý yêu cầu của bác</Text>
                <View style={styles.processingDots}><View style={styles.processingDot} /><View style={[styles.processingDot, styles.processingDotMid]} /><View style={styles.processingDot} /></View>
              </View> : null}
            </View>

            <View style={styles.voiceStage}>
              <Animated.View style={[styles.outerHalo, { transform: [{ scale: pulseAnim }] }]} />
              <Animated.View style={[styles.innerHalo, { transform: [{ scale: pulseAnim }] }]} />

              {waveActive ? <View style={styles.waveRow} pointerEvents="none">
                {WAVE_PATTERN.map((pattern, index) => {
                  const height = 12 + Math.round(pattern * waveBoost * 72);
                  return (
                    <Animated.View
                      key={index}
                      style={[
                        styles.waveBar,
                        {
                          height,
                          transform: [{ scaleY: waveMotion.interpolate({ inputRange: [0, 1], outputRange: [0.58 + pattern * 0.16, 0.9 + pattern * 0.55] }) }],
                        },
                      ]}
                    />
                  );
                })}
              </View> : null}

              <TouchableOpacity
                style={styles.orbTapTarget}
                onPress={handleMainAction}
                disabled={isProcessing}
                accessibilityLabel={isListening ? "Dừng nghe và gửi câu nói" : "Bắt đầu nói"}
              >
                <LinearGradient
                  colors={isFailed ? ["#C85D78", "#7D3452"] : isSpeaking ? ["#50D3C5", "#577BDE"] : isProcessing ? ["#756F91", "#4F4D63"] : ["#9077FF", "#5D5AE6", "#3D8FED"]}
                  start={{ x: 0.12, y: 0.08 }}
                  end={{ x: 0.9, y: 1 }}
                  style={styles.orb}
                >
                  <View style={styles.orbHighlight} />
                  {isFailed ? <Ionicons name="refresh" size={32} color="#FFFFFF" /> : null}
                </LinearGradient>
              </TouchableOpacity>
            </View>

            <View style={styles.transcriptArea}>
              {displayTranscript ? (
                <Text style={styles.transcript} numberOfLines={3}>
                  {displayTranscript}
                </Text>
              ) : (
                <Text style={styles.placeholderTranscript}>Lời bác nói sẽ hiện ở đây</Text>
              )}
              {aiResponse ? (
                <Text style={[styles.responseText, isFailed && styles.responseTextError]} numberOfLines={4}>
                  {aiResponse}
                </Text>
              ) : null}
            </View>
          </View>

          <View style={styles.controls}>
            <TouchableOpacity
              style={[styles.control, isListening && styles.controlActive]}
              onPress={() => {
                if (isListening) {
                  micPausedRef.current = true;
                  stopListening(false);
                  setIsListening(false);
                  setStatus("Micro đang tạm dừng");
                } else {
                  micPausedRef.current = false;
                  conversationActiveRef.current = true;
                  void startListening();
                }
              }}
              disabled={isProcessing}
              accessibilityLabel={isListening ? "Tắt micro" : "Bật micro"}
            >
              <Ionicons name={isListening ? "mic" : "mic-off"} size={21} color="#F6F4FF" />
              <Text style={styles.controlLabel}>{isListening ? "Đang nghe" : "Bật micro"}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.endControl} onPress={closeVoiceConversation} accessibilityLabel="Kết thúc trò chuyện">
              <Ionicons name="call" size={23} color="#FFFFFF" style={styles.endIcon} />
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </LinearGradient>
      </Animated.View>
    </Modal>
    )
  );
}

const styles = StyleSheet.create({
  islandOverlay: { ...StyleSheet.absoluteFillObject, zIndex: 5000, elevation: 5000, pointerEvents: "box-none" },
  islandSafeArea: { paddingTop: 6, paddingHorizontal: 18, alignItems: "center" },
  islandCard: { width: "100%", maxWidth: 430, minHeight: 72, borderRadius: 28, flexDirection: "row", alignItems: "center", overflow: "hidden", backgroundColor: "#151526", borderWidth: 1, borderColor: "rgba(255,255,255,0.16)", shadowColor: "#000", shadowOpacity: 0.32, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 18 },
  islandBody: { flex: 1, minHeight: 70, flexDirection: "row", alignItems: "center", paddingLeft: 10, paddingRight: 8, gap: 10 },
  islandIcon: { width: 47, height: 47, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  islandCopy: { flex: 1, minWidth: 0 },
  islandTitle: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
  islandSubtitle: { color: "rgba(239,235,255,0.68)", fontSize: 12, marginTop: 3 },
  islandWave: { width: 34, height: 32, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  islandWaveBar: { width: 2.5, minHeight: 4, borderRadius: 10, backgroundColor: "#C1B6FF" },
  islandClose: { width: 45, height: 70, alignItems: "center", justifyContent: "center", borderLeftWidth: 1, borderLeftColor: "rgba(255,255,255,0.1)" },
  screen: {
    flex: 1,
  },
  modalTransition: { flex: 1 },
  safeArea: {
    flex: 1,
    paddingHorizontal: 24,
  },
  header: {
    height: 64,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brand: {
    color: "rgba(246,244,255,0.72)",
    fontSize: 15,
    fontWeight: "600",
    letterSpacing: 0.4,
  },
  closeButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  content: {
    flex: 1,
    alignItems: "center",
    justifyContent: "space-between",
    paddingTop: 30,
    paddingBottom: 24,
  },
  copyBlock: {
    alignItems: "center",
    minHeight: 84,
  },
  status: {
    color: "#F7F6FF",
    fontSize: 27,
    fontWeight: "600",
    letterSpacing: -0.5,
    textAlign: "center",
  },
  subtitle: {
    minHeight: 24,
    color: "rgba(225,220,245,0.62)",
    fontSize: 16,
    marginTop: 10,
    textAlign: "center",
  },
  processingChip: { marginTop: 16, minHeight: 36, paddingHorizontal: 14, borderRadius: 18, flexDirection: "row", alignItems: "center", gap: 7, backgroundColor: "rgba(145,123,255,0.16)", borderWidth: 1, borderColor: "rgba(199,187,255,0.2)" },
  processingChipText: { color: "rgba(240,237,255,0.88)", fontSize: 13, fontWeight: "600" },
  processingDots: { flexDirection: "row", alignItems: "center", gap: 3, marginLeft: 1 },
  processingDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: "#B9AEFF" },
  processingDotMid: { opacity: 0.58, transform: [{ scale: 0.75 }] },
  voiceStage: {
    width: 300,
    height: 300,
    alignItems: "center",
    justifyContent: "center",
  },
  waveRow: {
    position: "absolute",
    zIndex: 5,
    width: 260,
    height: 112,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  waveBar: {
    width: 4,
    minHeight: 12,
    borderRadius: 99,
    backgroundColor: "rgba(255,255,255,0.92)",
    shadowColor: "#A594FF",
    shadowOpacity: 0.75,
    shadowRadius: 8,
    elevation: 4,
  },
  outerHalo: {
    position: "absolute",
    width: 244,
    height: 244,
    borderRadius: 122,
    backgroundColor: "rgba(112, 92, 255, 0.10)",
    borderWidth: 1,
    borderColor: "rgba(182,166,255,0.12)",
  },
  innerHalo: {
    position: "absolute",
    width: 198,
    height: 198,
    borderRadius: 99,
    backgroundColor: "rgba(92, 149, 255, 0.14)",
  },
  orbTapTarget: {
    zIndex: 3,
    width: 168,
    height: 168,
    borderRadius: 84,
    shadowColor: "#8470FF",
    shadowOpacity: 0.7,
    shadowRadius: 34,
    shadowOffset: { width: 0, height: 8 },
    elevation: 14,
  },
  orb: {
    flex: 1,
    borderRadius: 84,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  orbHighlight: {
    position: "absolute",
    top: 14,
    left: 26,
    width: 88,
    height: 38,
    borderRadius: 50,
    backgroundColor: "rgba(255,255,255,0.20)",
    transform: [{ rotate: "-24deg" }],
  },
  transcriptArea: {
    width: "100%",
    minHeight: 116,
    paddingHorizontal: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  transcript: {
    color: "rgba(244,241,255,0.82)",
    fontSize: 18,
    lineHeight: 27,
    textAlign: "center",
    marginBottom: 12,
  },
  placeholderTranscript: {
    color: "rgba(225,220,245,0.35)",
    fontSize: 16,
  },
  responseText: {
    color: "#FFFFFF",
    fontSize: 16,
    lineHeight: 24,
    textAlign: "center",
    opacity: 0.96,
  },
  responseTextError: { color: "#FFC5D1" },
  controls: {
    height: 74,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  control: {
    height: 48,
    paddingHorizontal: 16,
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.09)",
  },
  controlActive: {
    backgroundColor: "rgba(144,119,255,0.22)",
    borderColor: "rgba(177,158,255,0.34)",
  },
  controlLabel: {
    color: "#F6F4FF",
    fontSize: 14,
    fontWeight: "600",
  },
  endControl: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#E05272",
    shadowColor: "#E05272",
    shadowOpacity: 0.38,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 5 },
    elevation: 8,
  },
  endIcon: { transform: [{ rotate: "135deg" }] },
});
