/**
 * animateur-dessins.js — Pompiers dessinés en SVG et animés pour le mode Animateur.
 * Une pose = 11 points (repère 100 × 100, sol à y = 91) ; un geste = deux poses entre lesquelles on glisse.
 */
window.AnimDessins = (() => {
  'use strict';
  const PEAUX = ['#f2c39b', '#8d5a3a', '#d99b6c', '#5f3b27', '#f6d3b3'];
  const TENUE = '#1b2b5e';
  const BANDE = '#ffd43b';

  // tête, épaule, hanche, coude1, main1, coude2, main2, genou1, pied1, genou2, pied2
  const P = (s) => s.split(' ').map((c) => c.split(',').map(Number));
  const DEBOUT = P('50,22 50,37 50,60 56,48 55,59 44,48 45,59 53,76 53,91 47,76 47,91');
  const monte = (p, dy) => p.map(([x, y]) => [x, y - dy]);
  const GESTES = {
    debout: [DEBOUT, monte(DEBOUT, 0.8)],
    squats: [DEBOUT, P('58,40 53,53 38,71 64,56 75,53 62,57 73,55 59,73 51,91 55,75 45,91')],
    fentes: [DEBOUT, P('50,31 49,46 47,68 58,56 53,65 40,56 45,65 70,70 70,91 43,86 24,90')],
    gainage: [P('86,57 75,63 46,71 74,88 86,89 72,88 84,89 30,80 14,89 31,81 15,90'), P('86,56 75,62 46,69 74,88 86,89 72,88 84,89 30,79 14,89 31,80 15,90')],
    equilibre: [P('50,20 50,34 50,58 64,35 78,31 36,35 22,31 50,75 50,91 65,66 55,77'), P('53,20 52,34 50,58 65,39 79,38 37,31 24,24 50,75 50,91 65,65 56,76')],
    mollets: [DEBOUT, monte(DEBOUT, 7)],
    sauts: [P('54,32 51,46 44,66 60,55 66,62 40,55 36,63 57,76 51,91 53,78 45,91'), monte(P('50,22 50,37 50,60 60,30 66,18 40,30 34,18 54,76 53,91 46,76 45,91'), 12)],
    pompes: [P('86,50 75,56 46,68 76,73 76,90 72,73 72,90 30,78 14,89 31,79 15,90'), P('86,73 75,78 46,82 65,71 76,90 62,72 72,90 30,85 14,89 31,86 15,90')],
    chaise: [P('33,29 32,44 32,70 42,57 53,65 41,58 51,67 59,70 59,91 57,71 56,91'), P('33,30 32,45 32,71 42,58 53,66 41,59 51,68 59,71 59,91 57,72 56,91')],
    tirage: [P('50,33 50,47 50,69 59,30 59,12 41,30 41,12 54,84 47,96 50,85 43,97'), P('50,17 50,30 50,53 67,29 59,12 33,29 41,12 54,68 47,81 50,69 43,82')],
    dips: [P('47,28 45,42 50,61 37,51 34,61 36,51 33,61 70,68 84,90 68,70 82,91'), P('49,42 47,56 54,78 29,49 34,61 28,50 33,61 72,75 84,90 70,77 82,91')],
    cote: [P('24,50 33,59 56,72 34,88 47,89 39,44 42,29 73,80 89,89 73,82 89,91'), P('24,49 33,58 56,69 34,88 47,89 39,43 43,28 73,79 89,89 73,81 89,91')],
    pont: [P('14,85 26,87 52,87 38,90 49,90 38,90 48,90 69,66 76,90 67,67 74,90'), P('14,85 26,86 53,68 38,90 49,90 38,90 48,90 72,66 76,90 70,67 74,90')],
    porter: [P('50,21 50,36 50,59 56,48 57,61 44,48 43,61 60,74 64,90 42,75 32,87'), P('50,20 50,35 50,58 56,47 57,60 44,47 43,60 47,75 43,91 56,74 58,91')],
    step: [P('37,24 38,38 38,61 48,47 53,40 30,48 26,56 57,62 66,75 38,77 36,91'), P('66,8 66,22 66,45 74,33 72,43 58,33 60,43 68,60 69,75 63,60 63,75')],
    tuyau: [P('36,32 41,46 33,67 54,51 67,54 52,53 64,57 49,76 46,91 27,80 17,91'), P('30,34 35,48 29,68 45,57 53,57 43,59 50,60 47,76 46,91 24,81 17,91')],
    accroupi: [P('57,45 51,58 38,74 60,64 68,58 45,66 40,74 59,74 54,91 45,87 27,91'), P('59,45 53,58 40,74 58,67 52,74 60,63 69,60 53,82 40,91 60,74 63,91')],
    sac: [P('67,47 57,56 38,62 63,69 68,79 61,70 65,80 54,75 46,91 51,77 42,91'), P('49,22 50,37 50,60 58,48 67,51 56,50 65,53 53,76 52,91 47,76 46,91')],
    etirement: [P('42,50 41,65 31,84 53,71 65,76 52,72 63,78 56,82 82,88 55,84 81,90'), P('56,57 51,69 31,84 64,76 78,83 63,77 76,85 56,83 82,88 55,85 81,90')],
    assis: [P('42,50 40,65 34,84 48,74 56,70 46,75 54,72 56,68 64,90 53,70 60,91'), P('42,51 40,66 34,84 48,75 56,70 46,76 54,72 56,68 64,90 53,70 60,91')]
  };
  const NOMS = {
    '10 squats': 'squats', '8 fentes par jambe': 'fentes', '20 s de gainage': 'gainage', '20 s d’équilibre par pied': 'equilibre',
    '10 montées de mollets': 'mollets', '5 petits sauts, réception souple': 'sauts',
    'Pompes': 'pompes', 'Chaise contre le mur': 'chaise', 'Tirage élastique ou tractions': 'tirage', 'Fentes': 'fentes', 'Dips sur banc': 'dips', 'Gainage': 'gainage',
    'Gainage avant': 'gainage', 'Montées de mollets': 'mollets', 'Gainage côté': 'cote', 'Appuis rapides sur lattes': 'course', 'Pont fessier': 'pont', 'Équilibre sur un pied': 'equilibre',
    'Porter deux charges en marchant': 'porter', 'Montées sur un step': 'step', 'Tirer un tuyau ou une charge': 'tuyau', 'Marche accroupie': 'accroupi', 'Soulever un sac au sol': 'sac'
  };

  const va = (o, a, l) => [o[0] + Math.sin(a) * l, o[1] + Math.cos(a) * l];
  function course(f) {
    const saut = Math.abs(Math.sin(f)) * 3;
    const S = [54, 38 - saut]; const H = [48, 60 - saut];
    const jambe = (d) => {
      const a = 0.2 + 0.85 * Math.sin(f + d);
      const g = va(H, a, 17);
      return [g, va(g, a - 0.3 - 0.95 * Math.max(0, Math.cos(f + d)), 17)];
    };
    const bras = (d) => { const a = -0.1 + 0.9 * Math.sin(f + d); const c = va(S, a, 12); return [c, va(c, a + 1.5, 11)]; };
    const [g1, p1] = jambe(0); const [g2, p2] = jambe(Math.PI);
    const [c1, m1] = bras(Math.PI); const [c2, m2] = bras(0);
    return [[58, 23 - saut], S, H, c1, m1, c2, m2, g1, p1, g2, p2];
  }
  function points(geste, f) {
    if (geste === 'course') return course(f);
    const [a, b] = GESTES[geste] || GESTES.debout;
    const k = (1 - Math.cos(f * 0.5)) / 2;
    return a.map((p, i) => [p[0] + (b[i][0] - p[0]) * k, p[1] + (b[i][1] - p[1]) * k]);
  }

  const n = (v) => v.toFixed(1);
  const trait = (pts, c, w, cap = 'round') => `<polyline points="${pts.map((p) => `${n(p[0])},${n(p[1])}`).join(' ')}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="${cap}" stroke-linejoin="round"/>`;
  const entre = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

  function casque(x, y, angle, c) {
    return `<g transform="translate(${n(x)} ${n(y)}) rotate(${n(angle)})"><path d="M-12 1C-13-15 12-16 12 0L16 3H-14Z" fill="${c}"/><path d="M-3-12C1-14 5-13 7-10L6-2H-2Z" fill="#fff" opacity=".45"/><rect x="4" y="1" width="9" height="5" rx="2.5" fill="#0d1633" opacity=".75"/></g>`;
  }
  /** Contenu SVG d'un pompier, dans un repère 100 × 100 */
  function pompier(geste, f, { casque: c = '#e3262e', peau = 0 } = {}) {
    const [t, s, h, c1, m1, c2, m2, g1, p1, g2, p2] = points(geste, f);
    const pc = PEAUX[peau % PEAUX.length];
    const membre = (a, b, d, fonce) => trait([a, b, d], fonce ? '#121d44' : TENUE, 9) + trait([entre(b, d, 0.45), entre(b, d, 0.68)], BANDE, 9, 'butt');
    const botte = (g, p) => { const a = Math.atan2(p[0] - g[0], p[1] - g[1]); return trait([p, [p[0] + 6 * Math.cos(a), p[1] - 6 * Math.sin(a)]], '#0b1020', 7); };
    const main = (m) => `<circle cx="${n(m[0])}" cy="${n(m[1])}" r="4.4" fill="${pc}"/>`;
    const angle = (Math.atan2(t[0] - s[0], s[1] - t[1]) * 180) / Math.PI;
    return membre(s, c2, m2, true) + main(m2) + membre(h, g2, p2, true) + botte(g2, p2) +
      membre(h, g1, p1) + botte(g1, p1) +
      trait([s, h], TENUE, 17) + trait([entre(s, h, 0.5), entre(s, h, 0.68)], BANDE, 17, 'butt') +
      `<circle cx="${n(t[0])}" cy="${n(t[1])}" r="9" fill="${pc}"/>` + casque(t[0], t[1] - 2, angle * 0.8, c) +
      membre(s, c1, m1) + main(m1);
  }
  function decor(geste, f) {
    const m = points(geste, f);
    const sol = '<ellipse cx="50" cy="94" rx="40" ry="3.5" fill="#0d1633" opacity=".12"/>';
    const bidon = (p) => `<rect x="${n(p[0] - 6)}" y="${n(p[1] + 2)}" width="12" height="15" rx="3" fill="#e3262e"/>`;
    return sol + ({
      chaise: '<rect x="12" y="14" width="9" height="78" rx="2" fill="#9aa7c7"/>',
      tirage: '<path d="M18 12H82M22 12V6M78 12V6" stroke="#7c89aa" stroke-width="5" stroke-linecap="round"/>',
      dips: '<path d="M12 64H40M17 64V91M35 64V91" stroke="#b0762f" stroke-width="6" stroke-linecap="round"/>',
      step: '<rect x="55" y="78" width="30" height="14" rx="3" fill="#ffb300"/>',
      tuyau: `<path d="M${n(m[4][0])} ${n(m[4][1])}Q80 58 88 90" stroke="#ffc61a" stroke-width="7" fill="none" stroke-linecap="round"/>`,
      porter: bidon(m[4]) + bidon(m[6]),
      sac: `<rect x="${n(m[4][0] - 8)}" y="${n(m[4][1] - 4)}" width="24" height="15" rx="6" fill="#b0762f"/>`
    }[geste] || '');
  }
  const DEVANT = new Set(['porter', 'sac', 'tuyau']);
  /** SVG animé : `data-geste` est redessiné par animer() */
  function vignette(geste, options = {}) {
    return `<svg class="anim-vignette" viewBox="-4 -10 108 108" aria-hidden="true" data-geste="${geste}" data-casque="${options.casque || '#e3262e'}" data-peau="${options.peau || 0}">${dessin(geste, 0, options)}</svg>`;
  }
  function dessin(geste, f, options) {
    return DEVANT.has(geste) ? pompier(geste, f, options) + decor(geste, f) : decor(geste, f) + pompier(geste, f, options);
  }
  function animer(racine, sec) {
    racine.querySelectorAll('svg[data-geste]').forEach((el, i) => {
      const f = el.dataset.geste === 'course' ? sec * 9 + i : sec * 6 + i * 0.4;
      el.innerHTML = dessin(el.dataset.geste, f, { casque: el.dataset.casque, peau: Number(el.dataset.peau) });
    });
  }
  const casqueSeul = (c) => `<svg class="anim-casque" viewBox="-17 -17 36 26" aria-hidden="true">${casque(0, 0, 0, c)}</svg>`;

  return { pompier, vignette, animer, casqueSeul, gesteDe: (nom) => NOMS[nom] || 'debout', gestes: [...Object.keys(GESTES), 'course'] };
})();
