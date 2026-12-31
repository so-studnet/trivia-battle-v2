import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "雑学カードバトル",
    short_name: "雑学バトル",
    description: "本当？ウソ？友だちと雑学で対戦する2人用オンラインカードゲーム",
    start_url: "/",
    display: "standalone",
    background_color: "#f5f3ff",
    theme_color: "#6d28d9",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      // 端まで塗った版（Android などが円や角丸に切り抜いても絵が欠けない）
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
