"use client";

import type { ReactNode } from "react";
import type { ActivityType } from "@/lib/supabase/profile";

type IconName = ActivityType | "menu" | "save" | "hide";

const ICONS: Record<IconName, ReactNode> = {
  menu: <path d="M3 12h4l2.5-7 5 14 2.5-7h4" />,
  none: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 12h7" />
    </>
  ),
  workout: <path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />,
  work: (
    <>
      <rect x="3.5" y="7.5" width="17" height="12" rx="2" />
      <path d="M9 7.5V6a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 6v1.5M3.5 13h17" />
    </>
  ),
  hobby: (
    <>
      <path d="M9 17.5V6l10-2v11.5M9 10l10-2" />
      <circle cx="6.5" cy="17.5" r="2.5" />
      <circle cx="16.5" cy="15.5" r="2.5" />
    </>
  ),
  rest: <path d="M4.5 9.5h12v5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5zM16.5 11h1.5a2.5 2.5 0 0 1 0 5h-1.7M8.5 3.5v2.5M12.5 3.5v2.5" />,
  custom: <path d="M15.5 4.5l4 4L9 19l-5 1 1-5zM13 7l4 4M13 20h7" />,
  save: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  hide: (
    <path d="M10 5.7A9.6 9.6 0 0 1 12 5.5c5.5 0 9 6.5 9 6.5a16 16 0 0 1-2.6 3.4M6.6 7.1A15.5 15.5 0 0 0 3 12s3.5 6.5 9 6.5a9 9 0 0 0 4.6-1.3M10 10a2.8 2.8 0 0 0 4 4M4 4l16 16" />
  )
};

export function ActivityIcon({ name, size }: { name: IconName; size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name]}
    </svg>
  );
}
