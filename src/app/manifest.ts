import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "Arbix Pro — آربیتراژ والکس و نوبیتکس",
    short_name: "Arbix Pro",
    description:
      "اپلیکیشن هوشمند رصد و اجرای آربیتراژ مثلثی و دوطرفه والکس و نوبیتکس متصل به ربات تلگرام",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#060A12",
    theme_color: "#060A12",
    dir: "rtl",
    lang: "fa",
    icons: [
      {
        src: "/api/pwa-icon?size=192",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/api/pwa-icon?size=512",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
