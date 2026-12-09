import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import "./ui-polish.css";
import "./gtm-premium.css";
import "./command-palette.css";
import "./data-surface.css";
import "./gtm-table.css";
import "./share-view.css";
import "./presentation.css";
import { GtmCommandPalette } from "@/components/GtmCommandPalette";
import { UsageTracker } from "@/components/UsageTracker";
import { MotionConfig } from "motion/react";

// Variable fonts from google/fonts at 1179807583d55291a13604e30b6affd988d08bb4.
// Keep full character coverage and the original 9pt DM Sans optical size.
const dmSans = localFont({
  src: "./fonts/dm-sans.woff2",
  variable: "--font-dm-sans",
  weight: "400 700",
  display: "swap",
});

const manrope = localFont({
  src: "./fonts/manrope.woff2",
  variable: "--font-manrope",
  weight: "600 800",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "SDR Command Center",
  description: "Live HubSpot SDR performance, attribution, data quality, and pipeline intelligence.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${dmSans.variable} ${manrope.variable}`}>
      <body>
        <MotionConfig reducedMotion="user">
          {children}
          <GtmCommandPalette/>
        </MotionConfig>
        <UsageTracker/>
      </body>
    </html>
  );
}
