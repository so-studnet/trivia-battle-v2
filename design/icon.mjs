// アプリのアイコンの元データ（SVG）。三枚のカード（◯・？・✕）。
//   kind = "rounded": 角を丸めた背景（タブのアイコン・インストール用）
//   kind = "square":  背景を端まで塗り、絵を少し小さくしたもの（iPhone のホーム画面・maskable 用）
export function iconSvg(kind = "rounded") {
  const full = kind === "square";
  const scale = full ? 0.8 : 1; // maskable は中心80%の円に収める
  const t = `translate(256 256) scale(${scale}) translate(-256 -256)`;
  // dx: 記号をカードの中心から横にずらす量（真ん中のカードに隠れないように外側へ）
  const card = (cx, cy, deg, fill, inner, w = 156, h = 216, dx = 0) => `
    <g transform="rotate(${deg} ${cx} ${cy})" filter="url(#sh)">
      <rect x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" rx="28" fill="${fill}"/>
      <rect x="${cx - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}" rx="28" fill="url(#gloss)"/>
      <g transform="translate(${cx + dx} ${cy})">${inner}</g>
    </g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#8b5cf6"/>
      <stop offset="1" stop-color="#4c1d95"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.3" cy="0.2" r="0.8">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.28"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="gloss" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.22"/>
      <stop offset="0.5" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <filter id="sh" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#1e1033" flood-opacity="0.35"/>
    </filter>
  </defs>
  <rect width="512" height="512" rx="${full ? 0 : 112}" fill="url(#bg)"/>
  <rect width="512" height="512" rx="${full ? 0 : 112}" fill="url(#glow)"/>
  <g transform="${t}">
    ${card(126, 286, -20, "#10b981", `<circle r="34" fill="none" stroke="#fff" stroke-width="18"/>`, 156, 216, -26)}
    ${card(386, 286, 20, "#f43f5e", `<path d="M-28 -28 L28 28 M28 -28 L-28 28" stroke="#fff" stroke-width="18" stroke-linecap="round"/>`, 156, 216, 26)}
    ${card(256, 252, 0, "#ffffff", `
      <path d="M-34 -34 C-34 -80 34 -80 34 -34 C34 -4 0 -2 0 26" fill="none" stroke="#6d28d9" stroke-width="24" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="0" cy="66" r="15" fill="#6d28d9"/>`, 144, 216)}
  </g>
</svg>
`;
}
