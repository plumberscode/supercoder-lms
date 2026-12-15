import localFont from "next/font/local";

// Font di-host sendiri (subset latin dari Fontsource, lisensi SIL OFL 1.1)
// supaya build tidak bergantung pada unduhan Google Fonts.

export const inter = localFont({
  src: "./inter-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-inter",
});

export const poppins = localFont({
  src: [
    { path: "./poppins-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./poppins-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./poppins-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "./poppins-latin-700-normal.woff2", weight: "700", style: "normal" },
    { path: "./poppins-latin-800-normal.woff2", weight: "800", style: "normal" },
    { path: "./poppins-latin-900-normal.woff2", weight: "900", style: "normal" },
  ],
  display: "swap",
  variable: "--font-poppins",
});

export const outfit = localFont({
  src: "./outfit-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
});
