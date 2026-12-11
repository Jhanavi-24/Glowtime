import type { MetadataRoute } from "next";

// Lets phones and desktops install Glowlog as an app (home-screen icon, full screen).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Glowlog: private skin journal",
    short_name: "Glowlog",
    description: "A private daily skin journal. Your photos are encrypted and only you can see them.",
    start_url: "/today",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#fffbf3",
    theme_color: "#fffbf3",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
