import { VpsFeatureUnavailableError } from "./VpsAdminService";

export const HealthAlertService = {
  analyzeAndNotify: async (_elderId: string, _latestData: any) => {
    throw new VpsFeatureUnavailableError("cảnh báo sức khỏe và gửi thông báo");
  },
  sendBasicNotification: async (_elderId: string, _data: any) => {
    throw new VpsFeatureUnavailableError("thông báo sức khỏe");
  },
  sendToRelatives: async (_elderId: string, _message: string, _alertType: string) => {
    throw new VpsFeatureUnavailableError("gửi cảnh báo cho người thân");
  },
};
