"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { SyntheticEvent } from "react";
import { getAvatarUrl } from "@/lib/supabase/avatar";
import type { MapUser } from "@/lib/supabase/mapUsers";
import { ACTIVITY_LABELS } from "@/lib/supabase/profile";
import { Avatar } from "./AccountPanel";
import { ActivityIcon } from "./ActivityMenu";
import LocationLabel from "./LocationLabel";
import styles from "./AuthSheet.module.css";

export type MapUserAnchor = { handle: string; x: number; top: number; bottom: number };

function stop(event: SyntheticEvent) {
  event.stopPropagation();
}

export default function MapUserCard({
  user,
  anchor,
  locationName,
  onClose
}: {
  user: MapUser;
  anchor: MapUserAnchor;
  locationName: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const margin = 12;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const left = Math.max(margin, Math.min(anchor.x - width / 2, window.innerWidth - width - margin));
    const above = anchor.top - height - 8;
    setPos({ left, top: above >= margin ? above : anchor.bottom + 8 });
  }, [anchor, user.bio, user.activity, user.activity_custom, locationName]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    // The globe handles its own taps; this covers the buttons around it.
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target || ref.current?.contains(target) || target.closest?.("#ilc-globe-host")) return;
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [onClose]);

  const activityType = ACTIVITY_LABELS[user.activity] ? user.activity : "none";
  const customActivity = activityType === "custom" ? user.activity_custom : null;
  const activity = customActivity || ACTIVITY_LABELS[activityType];

  return (
    <div className={styles.root}>
      <div
        ref={ref}
        className={styles.userCard}
        role="dialog"
        aria-label={`${user.handle} 프로필`}
        style={pos ?? { left: 0, top: 0, visibility: "hidden" }}
        onPointerDown={stop}
        onPointerMove={stop}
        onPointerUp={stop}
        onTouchStart={stop}
        onTouchMove={stop}
        onTouchEnd={stop}
        onWheel={stop}
        onClick={stop}
        onDoubleClick={stop}
      >
        <div className={styles.avatarRow}>
          <Avatar src={getAvatarUrl(user.avatar_path)} handle={user.handle} />
          <div className={styles.identity}>
            <strong className={styles.userCardHandle}>{user.handle}</strong>
            {activityType !== "none" && (
              <span className={styles.userCardStatus} aria-hidden="true">
                {activity}
              </span>
            )}
            <LocationLabel name={locationName} />
          </div>
          <span
            className={styles.userCardActivity}
            data-empty={activityType === "none"}
            role="img"
            aria-label={`현재 상황: ${activity}`}
            title={activity}
          >
            <ActivityIcon name={activityType} size={22} />
          </span>
        </div>
        {user.bio && <p className={styles.userCardBio}>{user.bio}</p>}
      </div>
    </div>
  );
}
