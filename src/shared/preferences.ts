import { Preferences } from "../contracts/types";

export function defaultPreferences(timeZone: string) {
  return Preferences.parse({
    timezone: timeZone,
    email: null,
    frequency: "instant",
    quietHours: null,
    ghostAfterDays: 30,
    followUpDays: 14,
    weeklyGoal: null,
    notifyClosed: true,
  });
}
