// Banderas en SVG (los emojis de bandera no se ven en Windows).
let seq = 0;

const FLAGS = {
  it: () => ({
    box: '0 0 3 2',
    body: '<rect width="3" height="2" fill="#fff"/><rect width="1" height="2" fill="#009246"/><rect x="2" width="1" height="2" fill="#ce2b37"/>',
  }),
  es: () => ({
    box: '0 0 3 2',
    body: '<rect width="3" height="2" fill="#aa151b"/><rect y="0.5" width="3" height="1" fill="#f1bf00"/>',
  }),
  en: () => {
    const a = `fl${++seq}`, b = `fl${++seq}`;
    return {
      box: '0 0 60 30',
      body: `<clipPath id="${a}"><path d="M0,0 v30 h60 v-30 z"/></clipPath>
        <clipPath id="${b}"><path d="M30,15 h30 v15 z v15 h-30 z h-30 v-15 z v-15 h30 z"/></clipPath>
        <g clip-path="url(#${a})">
          <path d="M0,0 v30 h60 v-30 z" fill="#012169"/>
          <path d="M0,0 L60,30 M60,0 L0,30" stroke="#fff" stroke-width="6"/>
          <path d="M0,0 L60,30 M60,0 L0,30" clip-path="url(#${b})" stroke="#C8102E" stroke-width="4"/>
          <path d="M30,0 v30 M0,15 h60" stroke="#fff" stroke-width="10"/>
          <path d="M30,0 v30 M0,15 h60" stroke="#C8102E" stroke-width="6"/>
        </g>`,
    };
  },
};

export function flag(code, size = '') {
  const f = FLAGS[code]?.();
  const inner = f
    ? `<svg viewBox="${f.box}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${f.body}</svg>`
    : `<span class="flag-code">${code.toUpperCase()}</span>`;
  return `<span class="flag${size ? ' ' + size : ''}" aria-hidden="true">${inner}</span>`;
}
