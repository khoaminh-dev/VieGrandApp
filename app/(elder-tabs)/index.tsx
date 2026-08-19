import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { InteractionManager } from "react-native";
import { Alert, Image, ImageBackground, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../../src/config/supabase";
import { VpsAppService } from "../../src/services/VpsAppService";
import { getWeather, getWeatherIcon, getWeatherName } from "../../src/utils/weatherService";

const bgImage = require("../../assets/images/home_bg.png");
const weatherImages: any = { cloudy: require("../../assets/images/weather_cloudy.png"), rain_light: require("../../assets/images/weather_rain_light.png"), rain_heavy: require("../../assets/images/weather_rain_heavy.png") };
function FeatureButton({ icon, label, iconColor = "#0088cc", isEmergency, onPress }: any) {
  return <TouchableOpacity style={styles.featureItem} onPress={onPress} activeOpacity={0.7}>
    <View style={[styles.featureIconBox, isEmergency && styles.emergencyBox]}><Ionicons name={icon} size={28} color={isEmergency ? "white" : iconColor} /></View>
    <Text style={[styles.featureText, isEmergency && styles.emergencyText]}>{label}</Text>
  </TouchableOpacity>;
}

export default function ElderHomeScreen() {
  const router = useRouter();
  const [name, setName] = useState("Người dùng");
  const [temp, setTemp] = useState(0);
  const [weatherType, setWeatherType] = useState("cloudy");
  const [weatherLabel, setWeatherLabel] = useState("Đang tải...");
  const [maxTemp, setMaxTemp] = useState(0);
  const [locationName, setLocationName] = useState("TP. Hồ Chí Minh");

  useEffect(() => {
    let active = true;
    const load = async () => {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (active) setName(user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Người dùng");
      let lat = 10.82; let lon = 106.63; let city = "TP. Hồ Chí Minh";
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (permission.status === "granted") { const loc = await Location.getCurrentPositionAsync({}); lat = loc.coords.latitude; lon = loc.coords.longitude; const address = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lon }); city = address[0]?.district || address[0]?.city || city; }
      } catch { /* Giữ vị trí mặc định khi GPS chưa sẵn sàng. */ }
      try {
        const weather = await getWeather(lat, lon);
        if (!active || !weather) return;
        setLocationName(city); setTemp(Math.round(weather.current.temperature_2m)); setMaxTemp(Math.round(weather.daily.temperature_2m_max[0] || weather.current.temperature_2m + 2)); setWeatherType(getWeatherIcon(weather.current.weather_code)); setWeatherLabel(getWeatherName(weather.current.weather_code));
      } catch { /* Thời tiết chỉ là phần bổ trợ, không chặn màn hình chính. */ }
    };
    const task = InteractionManager.runAfterInteractions(() => { void load(); });
    return () => { active = false; task.cancel?.(); };
  }, []);

  const switchRole = () => Alert.alert("Đổi vai trò", "Chọn giao diện bạn muốn sử dụng", [
    { text: "Người thân", onPress: async () => { await VpsAppService.profile.setAppMode("relative"); router.replace("/(relative-tabs)" as any); } },
    { text: "Hủy", style: "cancel" },
  ]);
  const callEmergency = () => router.push("/emergency-settings");

  return <ImageBackground source={bgImage} style={styles.background} resizeMode="cover">
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <View style={styles.header}>
        <View style={styles.userInfo}><TouchableOpacity onPress={() => router.push("/profile")}><View style={styles.avatar}><Text style={styles.avatarText}>{name.charAt(0).toUpperCase()}</Text></View></TouchableOpacity><View><Text style={styles.greeting}>Chào buổi sáng</Text><Text style={styles.userName}>{name}</Text></View></View>
        <TouchableOpacity style={styles.roleButton} onPress={switchRole}><Ionicons name="swap-horizontal" size={22} color="#0055aa" /><Text style={styles.roleButtonText}>Đổi vai trò</Text></TouchableOpacity>
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <LinearGradient colors={["#007AFF", "#0055aa"]} style={styles.weatherCard} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
          <View style={styles.weatherInfo}><Text style={styles.tempText}>{temp}°</Text><Text style={styles.tempRange}>Cao nhất: {maxTemp || temp + 2}°</Text><Text style={styles.location}>{locationName}</Text></View>
          <View style={styles.weatherVisual}><Image source={weatherImages[weatherType] || weatherImages.cloudy} style={styles.weatherIconMain} resizeMode="contain" /><Text style={styles.weatherCondition}>{weatherLabel}</Text></View>
        </LinearGradient>
        <Text style={styles.sectionTitleCenter}>Chức năng</Text>
        <View style={styles.gridContainer}>
          <FeatureButton icon="heart-outline" label="Sức khỏe" onPress={() => router.push("/health")} />
          <FeatureButton icon="shield-checkmark-outline" label="Điểm danh" iconColor="#4CAF50" onPress={() => router.push("/safety-checkin")} />
          <FeatureButton icon="analytics-outline" label="Nguy cơ" iconColor="#FF9800" onPress={() => router.push("/stroke-risk")} />
          <FeatureButton icon="play-outline" label="Giải trí" />
          <FeatureButton icon="time-outline" label="Nhắc nhở" onPress={() => router.push("/reminders")} />
          <FeatureButton icon="chatbubble-outline" label="Tin nhắn" onPress={() => router.push("/(elder-tabs)/chat" as any)} />
          <FeatureButton icon="watch-outline" label="Thiết bị đeo" iconColor="#1769E0" onPress={() => router.push("/wearable")} />
          <FeatureButton icon="settings-outline" label="Cài đặt" onPress={() => router.push("/(elder-tabs)/settings" as any)} />
          <FeatureButton icon="call" label="Gọi khẩn cấp" isEmergency onPress={callEmergency} />
        </View>
      </ScrollView>
    </SafeAreaView>
  </ImageBackground>;
}

const styles = StyleSheet.create({
  background: { flex: 1, width: "100%", height: "100%" }, safeArea: { flex: 1 }, scrollContent: { paddingBottom: 120 },
  header: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 10, alignItems: "center" }, userInfo: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }, avatar: { width: 50, height: 50, borderRadius: 25, borderWidth: 2, borderColor: "white", backgroundColor: "#0055aa", justifyContent: "center", alignItems: "center" }, avatarText: { fontSize: 20, fontWeight: "bold", color: "white" }, greeting: { color: "#666", fontSize: 14 }, userName: { color: "#0055aa", fontSize: 18, fontWeight: "bold" }, roleButton: { backgroundColor: "rgba(255,255,255,0.95)", borderRadius: 14, paddingHorizontal: 10, paddingVertical: 8, alignItems: "center" }, roleButtonText: { color: "#0055aa", fontSize: 10, fontWeight: "700", marginTop: 2 },
  weatherCard: { margin: 20, borderRadius: 25, padding: 25, flexDirection: "row", justifyContent: "space-between", height: 180, elevation: 8, shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 10 }, weatherInfo: { justifyContent: "space-between" }, tempText: { fontSize: 60, color: "white", fontWeight: "bold" }, tempRange: { color: "white", fontSize: 14, opacity: 0.9 }, location: { color: "white", fontSize: 18, fontWeight: "600" }, weatherVisual: { alignItems: "center", justifyContent: "center", width: 140 }, weatherIconMain: { width: 100, height: 100, marginBottom: 5 }, weatherCondition: { color: "white", fontSize: 16, fontWeight: "bold", textAlign: "center" },
  sectionTitleCenter: { fontSize: 18, fontWeight: "bold", color: "#666", textAlign: "center", marginVertical: 20 }, gridContainer: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 10 }, featureItem: { width: "33.33%", alignItems: "center", marginBottom: 20 }, featureIconBox: { width: 65, height: 65, backgroundColor: "white", borderRadius: 25, justifyContent: "center", alignItems: "center", marginBottom: 8, elevation: 4, shadowColor: "#000", shadowOpacity: 0.1, shadowRadius: 5 }, featureText: { color: "#333", fontSize: 14, fontWeight: "500", textAlign: "center" }, emergencyBox: { backgroundColor: "#FF3B30" }, emergencyText: { color: "#FF3B30", fontWeight: "bold" },
});
