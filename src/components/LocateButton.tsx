"use client";

import styles from "./AuthSheet.module.css";

export default function LocateButton({
  raised,
  stacked = false,
  onLocate
}: {
  raised: boolean;
  stacked?: boolean;
  onLocate: () => void;
}) {
  return (
    <button
      type="button"
      className={`${styles.trigger} ${styles.locate}`}
      data-raised={raised}
      data-stacked={stacked}
      aria-label="내 위치로 이동"
      title="내 위치로 이동"
      onClick={onLocate}
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="6.5" />
        <circle cx="12" cy="12" r="2" />
        <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" />
      </svg>
    </button>
  );
}
