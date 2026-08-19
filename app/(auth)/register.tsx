import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  ImageBackground,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import CustomInput from "../../src/components/Input/CustomInput";
import PrimaryButton from "../../src/components/PrimaryButton";
import { supabase } from "../../src/config/supabase";
import { Colors } from "../../src/constants/Colors";

const bgImage = require("../../assets/images/onboarding_bg.png");
const logo = require("../../assets/images/logo_viegrand.png");

export default function RegisterScreen() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({ name: "", email: "", password: "" });

  const notify = (title: string, message: string) => {
    if (Platform.OS === "web") window.alert(`${title}: ${message}`);
    else Alert.alert(title, message);
  };

  const validate = () => {
    const next = { name: "", email: "", password: "" };
    if (!name.trim()) next.name = "Vui lòng nhập họ và tên";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      next.email = "Email không hợp lệ";
    }
    if (password.length < 6) next.password = "Mật khẩu tối thiểu 6 ký tự";
    setErrors(next);
    return !next.name && !next.email && !next.password;
  };

  const handleRegister = async () => {
    if (!validate()) return;
    setLoading(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: { data: { full_name: name.trim(), app_mode: "relative" } },
      });
      if (error) throw error;

      if (data.session && data.user) {
        await supabase.from("profiles").upsert({ id: data.user.id, full_name: name.trim(), email: data.user.email });
        router.replace("/(relative-tabs)");
      } else {
        notify(
          "Đăng ký thành công",
          "Hãy kiểm tra email để xác nhận tài khoản rồi đăng nhập.",
        );
        router.replace("/(auth)/login");
      }
    } catch (error: any) {
      notify("Đăng ký thất bại", error?.message || "Không thể tạo tài khoản.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <ImageBackground source={bgImage} style={styles.background}>
      <StatusBar style="dark" />
      <SafeAreaView style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.header}>
            <Image source={logo} style={styles.logo} resizeMode="contain" />
            <Text style={styles.title}>Tạo tài khoản mới</Text>
            <Text style={styles.subtitle}>Chỉ cần email và mật khẩu</Text>
          </View>

          <CustomInput
            placeholder="Họ và tên"
            value={name}
            onChangeText={(value) => {
              setName(value);
              setErrors({ ...errors, name: "" });
            }}
            error={errors.name}
          />
          <CustomInput
            placeholder="Email"
            keyboardType="email-address"
            value={email}
            onChangeText={(value) => {
              setEmail(value);
              setErrors({ ...errors, email: "" });
            }}
            error={errors.email}
          />
          <CustomInput
            placeholder="Mật khẩu"
            isPassword
            value={password}
            onChangeText={(value) => {
              setPassword(value);
              setErrors({ ...errors, password: "" });
            }}
            error={errors.password}
          />

          <View style={{ marginTop: 20 }}>
            {loading ? (
              <ActivityIndicator size="large" color={Colors.light.primary} />
            ) : (
              <PrimaryButton title="Đăng ký" onPress={handleRegister} />
            )}
          </View>

          <View style={styles.footer}>
            <Text style={{ color: "#666" }}>Đã có tài khoản? </Text>
            <TouchableOpacity onPress={() => router.back()}>
              <Text style={{ color: Colors.light.primary, fontWeight: "bold" }}>
                Đăng nhập
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  background: { flex: 1 },
  safeArea: { flex: 1 },
  scrollContent: { paddingHorizontal: 20, paddingBottom: 40 },
  header: { alignItems: "center", marginVertical: 30 },
  logo: { width: 100, height: 80, marginBottom: 10 },
  title: { fontSize: 24, fontWeight: "bold", color: Colors.light.primary },
  subtitle: { marginTop: 8, color: "#666" },
  footer: { flexDirection: "row", justifyContent: "center", marginTop: 20 },
});
