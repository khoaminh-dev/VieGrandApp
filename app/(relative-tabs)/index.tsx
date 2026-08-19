import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import React, { useEffect, useState } from "react";
import { InteractionManager } from "react-native";
import { ActivityIndicator, Alert, Dimensions, Image, ImageBackground, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { supabase } from "../../src/config/supabase";
import { getWeather, getWeatherIcon, getWeatherName } from "../../src/utils/weatherService";

const { width } = Dimensions.get("window");
const bgImage = require("../../assets/images/home_bg.png");
const weatherImages: any = {
  cloudy: require("../../assets/images/weather_cloudy.png"),
  rain_light: require("../../assets/images/weather_rain_light.png"),
  rain_heavy: require("../../assets/images/weather_rain_heavy.png"),
};

const getDayLabel = (dateString: string, index: number) => {
  if (index === 0) return "Hôm nay";
  return ["CN", "T2", "T3", "T4", "T5", "T6", "T7"][new Date(dateString).getDay()];
};

export default function RelativeHomeScreen() {
  const router = useRouter();
  const [name, setName] = useState("Người thân");
  const [temp, setTemp] = useState(0);
  const [weatherType, setWeatherType] = useState("cloudy");
  const [weatherLabel, setWeatherLabel] = useState("Đang tải...");
  const [forecast, setForecast] = useState<any[]>([]);
  const [locationName, setLocationName] = useState("TP. Hồ Chí Minh");

  useEffect(() => {
    let active = true;
    const loadName = async () => {
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      const user = data.session?.user;
      setName(user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Người dùng");
    };
    const loadWeather = async () => {
      let lat = 10.82;
      let lon = 106.63;
      let city = "TP. Hồ Chí Minh";
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === "granted") {
          const loc = await Location.getCurrentPositionAsync({});
          lat = loc.coords.latitude;
          lon = loc.coords.longitude;
          const addr = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lon });
          city = addr[0]?.district || addr[0]?.city || "Vị trí của bạn";
        }
      } catch { /* Dùng thời tiết mặc định nếu GPS chưa sẵn sàng. */ }
      try {
        const data = await getWeather(lat, lon);
        if (!active || !data) return;
        setLocationName(city);
        setTemp(Math.round(data.current.temperature_2m));
        setWeatherType(getWeatherIcon(data.current.weather_code));
        setWeatherLabel(getWeatherName(data.current.weather_code));
        setForecast(data.daily.time.slice(0, 3).map((date: string, index: number) => ({ date, max: Math.round(data.daily.temperature_2m_max[index]), icon: getWeatherIcon(data.daily.weather_code[index]) })));
      } catch { /* Thẻ thời tiết vẫn hiển thị với dữ liệu mặc định. */ }
    };
    void loadName();
    const task = InteractionManager.runAfterInteractions(() => { void loadWeather(); });
    return () => { active = false; task.cancel?.(); };
  }, []);

  const ActionCard = ({ icon, title, subtitle, onPress }: any) => (
    <TouchableOpacity style={styles.actionCard} onPress={onPress} activeOpacity={0.85}>
      <View style={styles.actionIconCircle}><Ionicons name={icon} size={26} color="#0055aa" /></View>
      <View style={styles.actionText}><Text style={styles.actionTitle}>{title}</Text><Text style={styles.actionSub} numberOfLines={2}>{subtitle}</Text></View>
      <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.7)" />
    </TouchableOpacity>
  );

  const switchToElderMode = async () => {
    try {
      await supabase.auth.updateUser({ data: { app_mode: "elder" } });
      router.replace("/(elder-tabs)" as any);
    } catch {
      // Settings vẫn là nơi chuyển đổi dự phòng nếu phiên vừa hết hạn.
    }
  };

  const chooseRole = () => Alert.alert("Đổi vai trò", "Chọn giao diện bạn muốn sử dụng", [
    { text: "Người cao tuổi", onPress: () => void switchToElderMode() },
    { text: "Hủy", style: "cancel" },
  ]);

  return <ImageBackground source={bgImage} style={styles.background} resizeMode="cover">
    <SafeAreaView style={styles.safeArea} edges={["top"]}>
      <View style={styles.header}>
        <View style={styles.userInfo}><TouchableOpacity onPress={() => router.push("/profile")}><View style={styles.avatar}><Text style={styles.avatarText}>{name.charAt(0).toUpperCase()}</Text></View></TouchableOpacity><View><Text style={styles.greeting}>Chào buổi sáng</Text><Text style={styles.userName}>{name}</Text></View></View>
        <TouchableOpacity style={styles.modeButton} onPress={chooseRole}><Ionicons name="swap-horizontal" size={20} color="#0055aa" /><Text style={styles.modeButtonText}>Đổi vai trò</Text></TouchableOpacity>
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent}>
        <LinearGradient colors={["#007AFF", "#0055aa"]} style={styles.weatherCard} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
          <View style={styles.weatherInfo}><Text style={styles.tempText}>{temp}°</Text><Text style={styles.tempRange}>Cao nhất: {forecast[0]?.max || temp + 2}°</Text><Text style={styles.location}>{locationName}</Text></View>
          <View style={styles.weatherVisual}><Image source={weatherImages[weatherType] || weatherImages.cloudy} style={styles.weatherIconMain} resizeMode="contain" /><Text style={styles.weatherCondition}>{weatherLabel}</Text></View>
        </LinearGradient>
        <Text style={styles.sectionTitleSmall}>Dự báo 3 ngày</Text>
        <View style={styles.forecastRow}>{forecast.length ? forecast.map((day, index) => <View key={day.date} style={styles.forecastItem}><Image source={weatherImages[day.icon] || weatherImages.cloudy} style={styles.smallWeatherIcon} resizeMode="contain" /><Text style={styles.forecastTemp}>{day.max}°</Text><Text style={styles.forecastDay}>{getDayLabel(day.date, index)}</Text></View>) : <View style={styles.forecastLoading}><ActivityIndicator color="#0088cc" /></View>}</View>
        <Text style={styles.sectionTitle}>Thao tác nhanh</Text>
        <View style={styles.gridContainer}>
          <ActionCard icon="camera-outline" title="Đo huyết áp" subtitle="Chụp ảnh máy đo và lưu số liệu" onPress={() => router.push("/health")} />
          <ActionCard icon="stats-chart-outline" title="Báo cáo" subtitle="Xem thống kê sức khỏe" onPress={() => router.push("/(relative-tabs)/reports")} />
          <ActionCard icon="medkit-outline" title="Thuốc" subtitle="Quản lý lịch uống thuốc" onPress={() => router.push("/medicine-management")} />
          <ActionCard icon="add-circle-outline" title="Tạo nhắc nhở" subtitle="Thêm nhắc nhở cho người thân" onPress={() => router.push("/create-reminder")} />
          <ActionCard icon="alarm-outline" title="Lịch điểm danh" subtitle="Thiết lập giờ điểm danh" onPress={() => router.push("/safety-checkin-schedule")} />
          <ActionCard icon="watch-outline" title="Theo dõi thiết bị" subtitle="Xem nhịp tim và trạng thái trực tiếp" onPress={() => router.push("/wearable")} />
          <ActionCard icon="videocam-outline" title="Camera an ninh" subtitle="Xem camera trong nhà" onPress={() => router.push("/camera-monitor")} />
        </View>
      </ScrollView>
    </SafeAreaView>
  </ImageBackground>;
}

const styles = StyleSheet.create({
  background: { flex: 1, width: "100%", height: "100%" }, safeArea: { flex: 1 }, scrollContent: { paddingBottom: 120 },
  header: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 10, alignItems: "center" }, userInfo: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 }, avatar: { width: 50, height: 50, borderRadius: 25, borderWidth: 2, borderColor: "white", backgroundColor: "#0055aa", justifyContent: "center", alignItems: "center" }, avatarText: { fontSize: 20, fontWeight: "bold", color: "white" }, greeting: { color: "#666", fontSize: 14 }, userName: { color: "#0055aa", fontSize: 18, fontWeight: "bold" }, modeButton: { backgroundColor: "rgba(255,255,255,0.92)", borderRadius: 14, paddingHorizontal: 8, paddingVertical: 8, alignItems: "center", gap: 2 }, modeButtonText: { color: "#0055aa", fontSize: 9, fontWeight: "700" },
  weatherCard: { margin: 20, borderRadius: 25, padding: 25, flexDirection: "row", justifyContent: "space-between", height: 180, elevation: 8, shadowColor: "#000", shadowOpacity: 0.2, shadowRadius: 10 }, weatherInfo: { justifyContent: "space-between" }, tempText: { fontSize: 60, color: "white", fontWeight: "bold" }, tempRange: { color: "white", fontSize: 14, opacity: 0.9 }, location: { color: "white", fontSize: 18, fontWeight: "600" }, weatherVisual: { alignItems: "center", justifyContent: "center", width: 140 }, weatherIconMain: { width: 100, height: 100, marginBottom: 5 }, weatherCondition: { color: "white", fontSize: 16, fontWeight: "bold", textAlign: "center" },
  sectionTitleSmall: { fontSize: 16, fontWeight: "bold", color: "#333", marginLeft: 20, marginBottom: 10 }, forecastRow: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 20, marginBottom: 28 }, forecastItem: { backgroundColor: "rgba(255,255,255,0.9)", width: "31%", borderRadius: 15, padding: 15, alignItems: "center", elevation: 3 }, forecastLoading: { width, alignItems: "center", padding: 20 }, smallWeatherIcon: { width: 40, height: 40, marginBottom: 5 }, forecastTemp: { fontSize: 20, fontWeight: "bold", color: "#333" }, forecastDay: { color: "#666", fontSize: 14 },
  sectionTitle: { textAlign: "center", fontSize: 20, fontWeight: "bold", color: "#0055aa", marginBottom: 20 }, gridContainer: { flexDirection: "row", flexWrap: "wrap", paddingHorizontal: 20, justifyContent: "space-between" }, actionCard: { backgroundColor: "rgba(0,122,255,0.92)", width: "48%", minHeight: 132, borderRadius: 18, padding: 14, marginBottom: 14, justifyContent: "space-between", elevation: 4 }, actionIconCircle: { width: 42, height: 42, borderRadius: 21, backgroundColor: "white", alignItems: "center", justifyContent: "center" }, actionText: { flex: 1, marginTop: 12 }, actionTitle: { color: "white", fontSize: 15, fontWeight: "700" }, actionSub: { color: "#dbeafe", fontSize: 11, marginTop: 4 },
});
