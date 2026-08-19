import { useRouter } from "expo-router";
import React, { createContext, useContext, useMemo, useState } from "react";
import VoiceModal from "../components/VoiceModal";
import { executeVoiceAction } from "../services/VoiceAgentExecutor";

type VoiceAssistantContextValue = {
  openVoice: () => void;
};

const VoiceAssistantContext = createContext<VoiceAssistantContextValue | null>(null);

export function VoiceAssistantProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [visible, setVisible] = useState(false);
  const value = useMemo(() => ({ openVoice: () => setVisible(true) }), []);

  return (
    <VoiceAssistantContext.Provider value={value}>
      {children}
      <VoiceModal
        visible={visible}
        mode="command"
        onAction={(action) => executeVoiceAction(router, action)}
        onClose={() => setVisible(false)}
      />
    </VoiceAssistantContext.Provider>
  );
}

export function useVoiceAssistant() {
  const context = useContext(VoiceAssistantContext);
  if (!context) throw new Error("useVoiceAssistant must be used inside VoiceAssistantProvider.");
  return context;
}
