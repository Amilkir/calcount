import type { DailyLog } from "@/generated/prisma/client";
import type { DailyLogData } from "@/lib/daily-log";
import { decodeDoseIds } from "@/lib/supplements";
import { decodeSportsDone } from "@/lib/sports";

export function dailyLogToData(log: DailyLog): DailyLogData {
  return {
    date: log.date,
    waterMl: log.waterMl,
    waterGoalMl: log.waterGoalMl,
    supplementsPlanned: decodeDoseIds(log.supplementsPlanned),
    supplementsTaken: decodeDoseIds(log.supplementsTaken),
    sportsDone: decodeSportsDone(log.sportsDone),
    goalCalories: log.goalCalories,
    proteinG: log.proteinG,
    carbsG: log.carbsG,
    fatG: log.fatG,
  };
}
