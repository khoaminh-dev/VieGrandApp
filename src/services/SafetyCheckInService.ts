import { VpsAppService } from "./VpsAppService";

export const SafetyCheckInService = {
  checkIn: (_question?: string, answer = "safe") => VpsAppService.safety.checkIn(answer),
  getHistory: (limitCount = 10) => VpsAppService.safety.history(limitCount),
  getSettings: () => VpsAppService.safety.getSettings(),
  updateSettings: (settings: any) => VpsAppService.safety.updateSettings(settings),
};
