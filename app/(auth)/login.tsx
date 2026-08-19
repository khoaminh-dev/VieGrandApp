// app/(auth)/login.tsx
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  ImageBackground,
  KeyboardAvoidingView,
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
import { Colors } from "../../src/constants/Colors";
import { supabase } from "../../src/config/supabase";

const bgImage = require("../../assets/images/onboarding_bg.png");
const logo = require("../../assets/images/logo_viegrand.png");

export default function LoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  // Hàm thông báo dùng chung cho cả Web và Mobile
  const notify = (title: string, message: string) => {
    if (Platform.OS === "web") {
      window.alert(`${title}: ${message}`);
    } else {
      Alert.alert(title, message);
    }
  };

  const handleLogin = async () => {
    console.log(">>> Đang thử đăng nhập với:", email);

    if (!email || !password) {
      notify("Thông báo", "Vui lòng nhập email và mật khẩu");
      return;
    }

    setLoading(true); // Bật xoay xoay
    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) throw error;

      const user = data.user;
      if (user) {
        void supabase.from("profiles").upsert({
          id: user.id,
          full_name: user.user_metadata?.full_name || email.trim().split("@")[0],
          email: user.email,
        });
      }
      void AsyncStorage.multiSet([
        ["isLoggedIn", "true"],
        ["userRole", user?.user_metadata?.role || "user"],
        [
          "userName",
          user?.user_metadata?.full_name || email.trim().split("@")[0],
        ],
        ["userEmail", user?.email || email.trim().toLowerCase()],
      ]);

        router.replace((user?.user_metadata?.app_mode === "elder" ? "/(elder-tabs)" : "/(relative-tabs)") as any);
    } catch (error: any) {
      await supabase.auth.signOut();
      console.error(">>> Lỗi Supabase:", error.message);
      notify("Đăng nhập thất bại", "Kiểm tra lại email, mật khẩu hoặc kết nối.");
    } finally {
      setLoading(false); // Tắt xoay xoay
    }
  };

  return (
    <ImageBackground
      source={bgImage}
      style={styles.background}
      resizeMode="cover"
    >
      <StatusBar style="dark" />
      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1 }}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.header}>
              <Image source={logo} style={styles.logo} resizeMode="contain" />
              <Text style={styles.title}>Chào mừng trở lại!</Text>
              <Text style={styles.subtitle}>Đăng nhập để tiếp tục</Text>
            </View>

            <View style={styles.form}>
              <CustomInput
                placeholder="Email"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
              />
              <CustomInput
                placeholder="Mật khẩu"
                value={password}
                onChangeText={setPassword}
                isPassword={true}
              />

              <TouchableOpacity
                onPress={() => router.push("/(auth)/forgot-password")}
                style={styles.forgotPass}
              >
                <Text style={styles.forgotPassText}>Quên mật khẩu?</Text>
              </TouchableOpacity>

              <View style={{ marginTop: 20, alignItems: "center" }}>
                {loading ? (
                  <ActivityIndicator
                    size="large"
                    color={Colors.light.primary}
                  />
                ) : (
                  <PrimaryButton title="Đăng nhập" onPress={handleLogin} />
                )}
              </View>
            </View>

            <View style={styles.footer}>
              <Text style={styles.footerText}>Chưa có tài khoản? </Text>
              <TouchableOpacity onPress={() => router.push("/(auth)/register")}>
                <Text style={styles.registerText}>Đăng ký ngay</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </ImageBackground>
  );
}

const styles = StyleSheet.create({
  background: { flex: 1 },
  safeArea: { flex: 1 },
  scrollContent: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 20,
  },
  header: { alignItems: "center", marginBottom: 40 },
  logo: { width: 150, height: 120, marginBottom: 10 },
  title: {
    fontSize: 24,
    fontWeight: "bold",
    color: Colors.light.primary,
    marginBottom: 10,
  },
  subtitle: { fontSize: 16, color: Colors.light.textGray },
  form: { marginBottom: 30 },
  forgotPass: { alignSelf: "flex-end", marginTop: 10 },
  forgotPassText: { color: Colors.light.primary, fontWeight: "600" },
  footer: { flexDirection: "row", justifyContent: "center", marginBottom: 20 },
  footerText: { color: Colors.light.textGray, fontSize: 15 },
  registerText: {
    color: Colors.light.primary,
    fontWeight: "bold",
    fontSize: 15,
  },
});
