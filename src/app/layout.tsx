import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/vazirmatn";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: "#060A12",
};

export const metadata: Metadata = {
  title: "Arbix Pro | اپلیکیشن آربیتراژ والکس و نوبیتکس + تلگرام",
  description:
    "سامانه هوشمند رصد و اجرای آربیتراژ مثلثی و دوطرفه بین صرافی والکس و نوبیتکس متصل به ربات تلگرام — نسخه سازگار با موبایل اندروید و دسکتاپ",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Arbix Pro",
  },
  icons: {
    icon: "/api/pwa-icon?size=192",
    apple: "/api/pwa-icon?size=192",
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="fa"
      dir="rtl"
      className="dark"
    >
      <body className="min-h-screen bg-[#060A12] font-sans text-slate-100 antialiased selection:bg-emerald-500/30 selection:text-emerald-200">
        {children}
      </body>
    </html>
  );
}
