import styles from "./AuthSheet.module.css";

export default function LocationLabel({ name }: { name: string }) {
  if (!name) return null;
  return (
    <span className={styles.location} title={`접속 위치: ${name}`}>
      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M19 10c0 5.5-7 11.5-7 11.5S5 15.5 5 10a7 7 0 0 1 14 0z" />
        <circle cx="12" cy="10" r="2.5" />
      </svg>
      <span className={styles.srOnly}>접속 위치: </span>
      <span className={styles.locationName}>{name}</span>
    </span>
  );
}
