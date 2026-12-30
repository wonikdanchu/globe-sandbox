"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_SETTINGS,
  errorText,
  loadProfileAndSettings,
  saveSettings,
  type Profile,
  type SettingKey,
  type UserSettings
} from "@/lib/supabase/profile";

export type ProfileStatus = "idle" | "loading" | "ready" | "error";

type State = {
  userId: string;
  status: ProfileStatus;
  profile: Profile | null;
  settings: UserSettings;
  error: string;
  settingsError: string;
};

const EMPTY: State = { userId: "", status: "idle", profile: null, settings: DEFAULT_SETTINGS, error: "", settingsError: "" };

export function useProfile(userId: string) {
  const [state, setState] = useState<State>(EMPTY);
  const [attempt, setAttempt] = useState(0);
  // Last server-confirmed values and the newest request per toggle.
  const confirmed = useRef<UserSettings>(DEFAULT_SETTINGS);
  const latest = useRef<Partial<Record<SettingKey, number>>>({});
  const queue = useRef<Promise<void>>(Promise.resolve());
  const generation = useRef(0);

  useEffect(() => {
    generation.current += 1;
    latest.current = {};
    queue.current = Promise.resolve();
    confirmed.current = DEFAULT_SETTINGS;
    if (!userId) {
      setState(EMPTY);
      return;
    }
    let active = true;
    setState({ ...EMPTY, userId, status: "loading" });
    loadProfileAndSettings(userId)
      .then(({ profile, settings }) => {
        if (!active) return;
        confirmed.current = settings ?? DEFAULT_SETTINGS;
        setState({ ...EMPTY, userId, status: "ready", profile, settings: confirmed.current });
      })
      .catch((error) => {
        if (!active) return;
        setState({ ...EMPTY, userId, status: "error", error: errorText(error, "프로필을 불러오지 못했어요.") });
      });
    return () => {
      active = false;
      generation.current += 1;
    };
  }, [userId, attempt]);

  const setProfile = useCallback((profile: Profile, settings?: UserSettings) => {
    if (settings) confirmed.current = settings;
    setState((prev) =>
      prev.userId === profile.id ? { ...prev, profile, settings: settings ?? prev.settings } : prev
    );
  }, []);

  const toggleSetting = useCallback(
    (key: SettingKey, value: boolean) => {
      const gen = generation.current;
      const ticket = (latest.current[key] ?? 0) + 1;
      latest.current[key] = ticket;
      setState((prev) => ({ ...prev, settings: { ...prev.settings, [key]: value }, settingsError: "" }));

      // Serialize writes so rapid toggles reach the server in order.
      queue.current = queue.current.then(async () => {
        if (gen !== generation.current) return;
        try {
          const saved = await saveSettings(userId, { [key]: value });
          if (gen !== generation.current) return;
          confirmed.current = { ...confirmed.current, [key]: saved[key] };
        } catch (error) {
          if (gen !== generation.current || latest.current[key] !== ticket) return;
          const previous = confirmed.current[key];
          setState((prev) => ({
            ...prev,
            settings: { ...prev.settings, [key]: previous },
            settingsError: errorText(error, "설정을 저장하지 못했어요.")
          }));
        }
      });
    },
    [userId]
  );

  const reload = useCallback(() => setAttempt((n) => n + 1), []);

  // Hide another user's data during the render before the effect resets state.
  const current: State = !userId ? EMPTY : state.userId === userId ? state : { ...EMPTY, userId, status: "loading" };
  return { ...current, setProfile, toggleSetting, reload };
}
