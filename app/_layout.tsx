import { Stack } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  Animated,
  Dimensions,
  Image,
  StyleSheet,
  View
} from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { VoiceAssistantProvider } from "../src/contexts/VoiceAssistantContext";

const logo = require("../assets/images/logo_viegrand.png");
// Chỉ hiện splash một lần trong mỗi phiên JS. Khi Voice Agent chuyển màn hình
// hoặc quay lại từ STT/camera, navigator có thể được dựng lại nhưng modal phải
// tiếp tục cuộc hội thoại thay vì bị splash che và reset.
let hasShownStartupSplash = false;

export default function RootLayout() {
  const [splashVisible, setSplashVisible] = useState(() => {
    if (hasShownStartupSplash) return false;
    hasShownStartupSplash = true;
    return true;
  });
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!splashVisible) return;
    const t = setTimeout(() => {
      Animated.timing(opacity, {
        toValue: 0,
        duration: 400,
        useNativeDriver: true,
      }).start(() => setSplashVisible(false));
    }, 1000);
    return () => clearTimeout(t);
  }, [opacity, splashVisible]);

  return (
    <SafeAreaProvider>
      <View style={{ flex: 1 }}>
      <VoiceAssistantProvider>
      <Stack screenOptions={{ headerShown: false }}>
        {/* 1. Màn hình khởi động */}
        <Stack.Screen name="index" />

        {/* 2. Các nhóm màn hình (Folder) */}
        {/* 3. Các màn hình lẻ (nằm trực tiếp trong app/) */}
        <Stack.Screen name="chat-detail" />
        <Stack.Screen name="profile" />
        <Stack.Screen name="wearable" />
        <Stack.Screen name="wearable-pair" options={{ presentation: "modal" }} />
        {/* ...Thêm các tên file khác nếu cần, nhưng Expo Router thường tự động nhận diện... */}
      </Stack>
      </VoiceAssistantProvider>

      {splashVisible && (
        <Animated.View style={[styles.overlay, { opacity }]}>
          <View style={styles.logoBox}>
            <Image source={logo} style={styles.logo} resizeMode="contain" />
          </View>
        </Animated.View>
      )}
      </View>
    </SafeAreaProvider>
  );
}

const { width } = Dimensions.get("window");
const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "white",
    justifyContent: "center",
    alignItems: "center",
    zIndex: 9999,
  },
  logoBox: {
    width: Math.min(220, width * 0.5),
    height: Math.min(220, width * 0.5),
    justifyContent: "center",
    alignItems: "center",
  },
  logo: {
    width: "100%",
    height: "100%",
  },
});
