import { VpsAppService } from "./VpsAppService";

export const MedicineService = {
  list: (elderId?: string) => VpsAppService.medicines.list(elderId),
  addMedicine: (_elderlyUid: string, data: any) => VpsAppService.medicines.add(data),
  deleteMedicine: (_elderlyUid: string, medicineId: string) => VpsAppService.medicines.deactivate(medicineId),
  log: (scheduleId: string, medicationId: string, status: "taken" | "missed" | "skipped") => VpsAppService.medicines.log(scheduleId, medicationId, status),
};
