import Image from "next/image";
import { Trophy } from "lucide-react";
import styles from "./HeroVisual.module.css";

export default function HeroVisual() {
  return (
    <div className={styles.stage}>
      <div className={styles.frame} aria-hidden="true" />

      <div className={styles.photo}>
        <Image
          src="/images/hero/riffat-hero.webp"
          alt="Nararya Riffat, siswa Supercoder, presentasi sebagai finalis M-One Telkomsel Coding Competition 2026"
          fill
          // Elemen LCP di mobile: unduh segera dengan prioritas tinggi
          loading="eager"
          fetchPriority="high"
          sizes="(min-width: 1024px) 340px, (min-width: 640px) 320px, 62vw"
          className="object-cover"
        />
      </div>

      <div className={`${styles.card} ${styles.award}`}>
        <span className={styles.awardIcon}>
          <Trophy className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className={`${styles.title} font-poppins font-semibold`}>Finalis</p>
          <p className={styles.sub}>M-One Telkomsel Coding Competition 2026</p>
        </div>
      </div>

      <div className={`${styles.card} ${styles.name}`}>
        <p className={`${styles.title} font-poppins font-bold`}>Nararya Riffat</p>
        <p className={styles.sub}>SMPIT Al-Firdaus Samarinda</p>
        <p className={styles.accent}>Siswa Supercoder</p>
      </div>
    </div>
  );
}
