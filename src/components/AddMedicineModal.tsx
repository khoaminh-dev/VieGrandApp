import { Ionicons } from "@expo/vector-icons";
import React, { useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";

interface AddMedicineModalProps {
  visible: boolean;
  onClose: () => void;
  onSave: (data: any) => void;
}

const emptyForm = { name: "", dosage: "", frequency: "", times: "", duration: "", note: "" };

export default function AddMedicineModal({ visible, onClose, onSave }: AddMedicineModalProps) {
  const [form, setForm] = useState(emptyForm);

  const update = (key: keyof typeof emptyForm, value: string) => setForm((current) => ({ ...current, [key]: value }));

  const handleSave = () => {
    if (!form.name.trim() || !form.dosage.trim() || !form.frequency.trim()) {
      alert("Vui lòng nhập tên thuốc, liều lượng và tần suất dùng");
      return;
    }
    const frequency = form.frequency.toLowerCase();
    const defaultTimes = frequency.includes("3") ? "08:00, 13:00, 20:00" : frequency.includes("2") ? "08:00, 20:00" : "08:00";
    onSave({
      ...form,
      name: form.name.trim(),
      dosage: form.dosage.trim(),
      times: form.times.trim() || defaultTimes,
      note: [form.note.trim(), form.duration.trim() ? `Thời gian dùng: ${form.duration.trim()}` : ""].filter(Boolean).join("\n"),
    });
    setForm(emptyForm);
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.overlay}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.content}>
          <View style={styles.header}><Text style={styles.title}>Thêm thuốc mới</Text><TouchableOpacity onPress={onClose}><Ionicons name="close" size={24} color="#333" /></TouchableOpacity></View>
          <ScrollView showsVerticalScrollIndicator={false}>
            <InputLabel label="Tên thuốc *" value={form.name} onChange={(value) => update("name", value)} placeholder="Nhập tên thuốc" />
            <InputLabel label="Liều lượng *" value={form.dosage} onChange={(value) => update("dosage", value)} placeholder="VD: 100mg, 1 viên" />
            <InputLabel label="Tần suất *" value={form.frequency} onChange={(value) => update("frequency", value)} placeholder="VD: 1 lần/ngày, 2 lần/ngày" />
            <InputLabel label="Giờ uống" value={form.times} onChange={(value) => update("times", value)} placeholder="VD: 08:00, 20:00 (cách nhau bằng dấu phẩy)" />
            <InputLabel label="Thời gian dùng" value={form.duration} onChange={(value) => update("duration", value)} placeholder="VD: 30 ngày, Lâu dài" />
            <InputLabel label="Ghi chú" value={form.note} onChange={(value) => update("note", value)} placeholder="Ghi chú về cách uống thuốc" isMultiline />
          </ScrollView>
          <View style={styles.footer}><TouchableOpacity style={styles.cancelBtn} onPress={onClose}><Text style={styles.cancelText}>Hủy</Text></TouchableOpacity><TouchableOpacity style={styles.saveBtn} onPress={handleSave}><Text style={styles.saveText}>Lưu</Text></TouchableOpacity></View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

function InputLabel({ label, value, onChange, placeholder, isMultiline }: { label: string; value: string; onChange: (text: string) => void; placeholder: string; isMultiline?: boolean }) {
  return <View style={styles.inputGroup}><Text style={styles.label}>{label}</Text><TextInput style={[styles.input, isMultiline && styles.multiline]} value={value} onChangeText={onChange} placeholder={placeholder} multiline={isMultiline} /></View>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  content: { backgroundColor: "white", borderTopLeftRadius: 25, borderTopRightRadius: 25, padding: 25, maxHeight: "90%" },
  header: { flexDirection: "row", justifyContent: "space-between", marginBottom: 20, alignItems: "center" }, title: { fontSize: 22, fontWeight: "bold", color: "#1A1A1A" },
  inputGroup: { marginBottom: 15 }, label: { fontSize: 14, fontWeight: "bold", marginBottom: 8, color: "#333" }, input: { borderWidth: 1, borderColor: "#EEE", borderRadius: 12, padding: 15, fontSize: 16, backgroundColor: "#FAFAFA" }, multiline: { height: 80, textAlignVertical: "top" },
  footer: { flexDirection: "row", gap: 15, marginTop: 10, paddingBottom: Platform.OS === "ios" ? 30 : 20 }, cancelBtn: { flex: 1, padding: 16, borderRadius: 15, backgroundColor: "#F5F5F5", alignItems: "center" }, saveBtn: { flex: 1, padding: 16, borderRadius: 15, backgroundColor: "#007AFF", alignItems: "center" }, cancelText: { fontWeight: "bold", color: "#666", fontSize: 16 }, saveText: { fontWeight: "bold", color: "white", fontSize: 16 },
});
