import { requireClient, type ActivityType } from "./profile";

export type MapUser = {
  handle: string;
  bio: string | null;
  avatar_path: string | null;
  activity: ActivityType;
  activity_custom: string | null;
  lat: number;
  lng: number;
  country_code: string | null;
  city: string | null;
  is_self: boolean;
};

export async function listMapUsers(): Promise<MapUser[]> {
  const { data, error } = await requireClient().rpc("list_map_users");
  if (error) throw error;
  return (data as MapUser[] | null) ?? [];
}

export async function touchMapPresence(lat: number, lng: number, countryCode: string, city: string): Promise<void> {
  const { error } = await requireClient().rpc("touch_map_presence", {
    p_lat: lat,
    p_lng: lng,
    p_country_code: countryCode || null,
    p_city: city || null
  });
  if (error) throw error;
}

export async function leaveMapPresence(): Promise<void> {
  const { error } = await requireClient().rpc("leave_map_presence");
  if (error) throw error;
}
