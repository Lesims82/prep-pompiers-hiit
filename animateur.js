/**
 * animateur.js — Mode Animateur : séance de groupe guidée, plots par palier,
 * test Luc Léger collectif et suivi. Données gardées sur l'appareil uniquement.
 */
(() => {
  'use strict';

  const KEY = 'prep_pompiers_animateur_v1';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const audio = window.AudioEngine;
  const D = window.AnimDessins;
  const COULEURS = ['#e3262e', '#ffc61a', '#1f8fff', '#2fbf71', '#ff7a1a', '#b05cff'];
  const GROUPE_COUL = ['#2fbf71', '#1f8fff', '#e3262e'];
  const PHASES = { accueil: 'Accueil', echauffement: 'Chauffe', course: 'Course', circuit: 'Circuit', jeu: 'Jeu', calme: 'Calme' };
  const APPELS = {
    feu: { mot: 'FEU !', dire: 'Feu !', geste: 'course' },
    eau: { mot: 'EAU !', dire: 'Eau !', geste: 'pompes' },
    fumee: { mot: 'FUMÉE !', dire: 'Fumée !', geste: 'accroupi' }
  };
  const EQUIPES = [
    { nom: 'Fourgon', coul: '#e3262e', texte: '#fff', casque: '#ffc61a' },
    { nom: 'Échelle', coul: '#ffc61a', texte: '#14213d', casque: '#e3262e' },
    { nom: 'Bateau', coul: '#0b63c7', texte: '#fff', casque: '#ffc61a' },
    { nom: 'Hélico', coul: '#ffffff', texte: '#14213d', casque: '#1f8fff' }
  ];

  let cfg = null;
  let paliers = [];
  let data = { participants: [], faites: {}, metres: {}, live: null };
  let live = null;   // séance en cours
  let test = null;   // test en cours
  let bilan = null;  // écran de fin de mission
  let ticker = null;
  let wakeLock = null;
  let toastTimer = null;

  /* ---------- Persistance ---------- */
  function cleanParticipant(p) {
    const val = (v) => (typeof v === 'number' && v >= 0 && v <= 21 ? v : null);
    return {
      id: String(p.id || Math.random().toString(36).slice(2, 10)).replace(/[^\w-]/g, ''),
      nom: String(p.nom || '').trim().slice(0, 24),
      vague: p.vague === 2 ? 2 : 1,
      test: p.test !== false,
      s2: val(p.s2),
      s12: val(p.s12)
    };
  }

  function cleanData(d) {
    if (!d || !Array.isArray(d.participants)) throw new Error('format');
    return {
      participants: d.participants.map(cleanParticipant).filter((p) => p.nom),
      faites: d.faites && typeof d.faites === 'object' ? d.faites : {},
      metres: Object.fromEntries(Object.entries(d.metres || {}).filter(([, v]) => typeof v === 'number' && v >= 0)),
      live: d.live && Number.isInteger(d.live.semaine) ? d.live : null
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) data = cleanData(JSON.parse(raw));
    } catch (_) { /* données illisibles : on repart à vide */ }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) { toast('Stockage plein : résultat non sauvegardé.'); }
  }

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  /** Question oui / non affichée dans la page */
  function demander(question) {
    return new Promise((ok) => {
      const fond = $('animModal');
      $('animQuestion').textContent = question;
      fond.hidden = false;
      $('animOui').focus();
      const finir = (rep) => { fond.hidden = true; $('animOui').onclick = null; $('animNon').onclick = null; ok(rep); };
      $('animOui').onclick = () => finir(true);
      $('animNon').onclick = () => finir(false);
    });
  }

  /* ---------- Règles ---------- */
  const palierDe = (p) => (p.s2 != null ? p.s2 : null);
  const groupeDe = (p) => {
    const v = palierDe(p);
    return v == null ? null : [...cfg.groupes].reverse().find((g) => v >= g.min);
  };
  const plotDe = (p, ajustement = 0) => (palierDe(p) == null ? null : Math.floor(palierDe(p)) + cfg.regle.metresAjoutes + ajustement);
  const label = (v) => {
    if (v == null) return '–';
    const f = Math.floor(v);
    return `${f}P${String(Math.min(45, Math.floor((v - f) * 4 + 0.001) * 15)).padStart(2, '0')}`;
  };
  const clock = (s) => {
    const t = Math.max(0, Math.ceil(s - 0.001));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };

  /* ---------- Sons ---------- */
  function sifflet() {
    audio.playTone(2350, 0.32, 'square', 0, 0.55);
    audio.playTone(2480, 0.32, 'square', 0.02, 0.45);
  }
  /** Deux-tons des pompiers */
  function deuxTons() {
    for (let i = 0; i < 4; i += 1) audio.playTone(i % 2 ? 580 : 435, 0.42, 'triangle', i * 0.42, 0.8);
  }
  function jouer(ev) {
    if (ev.son === 'sifflet') sifflet();
    else if (ev.son === 'palier') audio.beepPalier(ev.palier);
    else if (ev.son === 'navette') audio.beepNavette();
    else if (ev.son === 'decompte') audio.beepCountdown(ev.sec);
    else if (ev.appel) sifflet();
    if (ev.dire) audio.speak(ev.dire);
  }

  /* ---------- Bande-son Luc Léger ---------- */
  function horaireLuc(maxSec = Infinity) {
    const events = [];
    const debuts = [];
    let t = 0;
    for (let i = 0; i < paliers.length; i += 1) {
      if (t >= maxSec) break;
      debuts.push(t);
      for (let n = 0; n < paliers[i].nbNavettes; n += 1) {
        const at = t + n * paliers[i].tempsNavetteSec;
        if (at < maxSec) events.push(n === 0 ? { t: at, son: 'palier', palier: i } : { t: at, son: 'navette' });
      }
      t += paliers[i].nbNavettes * paliers[i].tempsNavetteSec;
    }
    return { events, debuts, fin: Math.min(t, maxSec) };
  }
  function stadeLuc(debuts, t) {
    let i = 0;
    while (i + 1 < debuts.length && debuts[i + 1] <= t) i += 1;
    return i;
  }
  /** Même convention que le test individuel : palier en cours + quarts de minute écoulés */
  function valeurLuc(debuts, t) {
    const i = stadeLuc(debuts, t);
    return i + Math.min(0.75, Math.floor((t - debuts[i]) / 15) * 0.25);
  }

  /* ---------- Construction d'une séance ---------- */
  function etapesCourse(c) {
    const out = [];
    const adj = c.ajustement || 0;
    if (c.installation) out.push({ phase: 'course', titre: 'Mise en place', scene: 'couloirs', dur: c.installation * 60, consigne: 'Chacun se place à son plot et repère sa vague.', plots: adj });
    for (let s = 1; s <= c.series; s += 1) {
      const dur = c.min * 60;
      const ev = [];
      const base = {
        phase: 'course', scene: 'couloirs', dur, effort: true, plots: c.plotLibre ? 'libre' : adj, type: c.type,
        titre: c.type === 'facile' ? 'Course facile' : `Série ${s} sur ${c.series}`
      };
      if (c.type === 'facile') {
        base.plots = null;
        base.consigne = 'Course continue. On doit pouvoir parler.';
      } else {
        for (let t = 0; t < dur; t += 15) {
          const e = { t, son: 'sifflet' };
          if (c.type === '15/15') e.dire = (t / 15) % 2 === 0 ? 'Vague 1' : 'Vague 2';
          if (c.type === '30/30' && t % 30 === 0) e.dire = (t / 30) % 2 === 0 ? 'Vague 1' : 'Vague 2';
          ev.push(e);
        }
        base.consigne = {
          'continu': 'Tout le monde court. Un aller-retour à chaque coup de sifflet.',
          '15/15': 'Un aller-retour en 15 s, puis 15 s de repos. Les vagues alternent.',
          '30/30': 'Deux allers-retours en 30 s, puis 30 s de marche. Les vagues alternent.'
        }[c.type];
      }
      if (c.vert) {
        base.vert = { part: s > c.vert.series ? 0 : Math.min(1, c.vert.min / c.min) };
        if (s > c.vert.series) ev.push({ t: 1.5, dire: 'Groupe vert, récupération', vert: true });
        else if (c.vert.min < c.min) ev.push({ t: c.vert.min * 60 + 1.5, dire: 'Groupe vert, récupération', vert: true });
      }
      base.events = ev.sort((a, b) => a.t - b.t);
      out.push(base);
      if (c.repos && (s < c.series || c.bandeSonMin)) out.push({ phase: 'course', titre: 'Récupération', scene: 'couloirs', dur: c.repos * 60, consigne: 'On marche et on boit une gorgée.', plots: c.plotLibre ? 'libre' : adj });
    }
    if (c.bandeSonMin) {
      const h = horaireLuc(c.bandeSonMin * 60);
      out.push({ phase: 'course', titre: 'Bande-son Luc Léger', scene: 'couloirs', dur: c.bandeSonMin * 60, effort: true, consigne: 'Plots à 20 m. Chacun s’arrête deux paliers avant son résultat de la semaine 2.', events: h.events, debuts: h.debuts, plots: 'arret' });
    }
    return out;
  }

  function etapesCircuit(id, tours) {
    const c = cfg.circuits[id];
    const out = [{ phase: 'circuit', titre: c.nom, scene: 'ateliers', dur: 120, consigne: 'Deux personnes par atelier. Montre chaque geste.', liste: c.ateliers }];
    for (let t = 1; t <= tours; t += 1) {
      c.ateliers.forEach((_, i) => {
        out.push({ phase: 'circuit', titre: `Travail ${i + 1} sur ${c.ateliers.length}`, scene: 'ateliers', rang: i, dur: 30, effort: true, consigne: `Tour ${t} sur ${tours}. Gestes propres avant tout.`, liste: c.ateliers, dire: 'Travail' });
        out.push({ phase: 'circuit', titre: 'On change d’atelier', scene: 'ateliers', rang: (i + 1) % 6, dur: 15, consigne: 'Atelier suivant.', liste: c.ateliers, dire: 'Changez' });
      });
      if (t < tours) out.push({ phase: 'circuit', titre: 'Repos', scene: 'pause', dur: 60, consigne: 'On souffle avant le deuxième tour.', liste: c.ateliers });
    }
    return out;
  }

  function etapesJeu(id, longue) {
    const j = cfg.jeux[id];
    const secu = ' Ni contact ni plongeon.';
    const manche = (n) => ({ phase: 'jeu', titre: longue ? j.nom : `${j.nom}, manche ${n}`, scene: 'equipes', dur: 240, effort: true, consigne: j.consigne + secu });
    const out = [{ phase: 'jeu', titre: `${j.nom} : équipes`, scene: 'equipes', dur: 60, consigne: j.consigne + secu }, manche(1)];
    out.push({ phase: 'jeu', titre: 'Récupération', scene: 'equipes', dur: 60, consigne: 'Marche et eau.' });
    if (!longue) out.push(manche(2));
    return out;
  }

  /** Appels au hasard, toutes les 9 à 14 s, jamais trois fois le même de suite */
  function appels(dur) {
    const ids = Object.keys(APPELS);
    const out = [];
    for (let t = 10; t < dur - 6; t += 9 + Math.random() * 5) {
      const n = out.length;
      const choix = n > 1 && out[n - 1].appel === out[n - 2].appel ? ids.filter((x) => x !== out[n - 1].appel) : ids;
      const appel = choix[Math.floor(Math.random() * choix.length)];
      out.push({ t, appel, dire: APPELS[appel].dire });
    }
    return out;
  }

  function construire(s) {
    const debut = [
      { phase: 'accueil', titre: 'Prise en compte du groupe', scene: 'accueil', dur: 240, consigne: 'Douleurs, fatigue, traitement ? Arrêt immédiat si douleur dans la poitrine, malaise ou essoufflement anormal.' },
      { phase: 'echauffement', titre: 'Feu / Eau / Fumée', scene: 'appels', events: appels(240), dur: 240, consigne: 'Feu : accélère jusqu’à la ligne, pas jusqu’au mur. Eau : au sol puis debout. Fumée : accroupi.' },
      { phase: 'echauffement', titre: 'Routine anti-blessure', scene: 'routine', dur: 300, consigne: 'Toujours la même, à chaque séance.', liste: ['10 squats', '8 fentes par jambe', '20 s de gainage', '20 s d’équilibre par pied', '10 montées de mollets', '5 petits sauts, réception souple'] },
      { phase: 'echauffement', titre: 'Demi-tours', scene: 'couloirs', effort: true, type: 'demi', dur: 180, consigne: '6 demi-tours propres en alternant le pied, puis 3 accélérations progressives.' }
    ];
    const fin = [
      { phase: 'calme', titre: 'Marche et respiration', scene: 'accueil', dur: 180, consigne: 'Eau. Demande à chacun son effort sur 10.' },
      { phase: 'calme', titre: 'Mobilité', scene: 'calme', dur: 300, consigne: 'Mollets, cuisses, fessiers, dos. 20 à 30 s par position.' }
    ];
    return [...debut, ...etapesCourse(s.course), ...etapesCircuit(s.circuit, s.tours), ...etapesJeu(s.jeu, s.longue), ...fin];
  }

  /* ---------- Écran allumé & horloge ---------- */
  async function garderAllume() {
    if (!('wakeLock' in navigator) || wakeLock) return;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (_) { /* refusé : non bloquant */ }
  }
  const actif = () => Boolean((live && !live.pause) || (test && !test.pause && !test.fini));
  function horloge() {
    if (actif()) {
      garderAllume();
      if (!ticker) ticker = setInterval(tick, 100);
    } else {
      clearInterval(ticker);
      ticker = null;
      if (wakeLock) wakeLock.release().catch(() => {});
    }
  }
  function tick() {
    const now = performance.now();
    if (live && !live.pause) avancerSeance(now);
    if (test && !test.pause && !test.fini) avancerTest(now);
  }
  /** Joue les signaux passés ; après une mise en veille, seul le dernier est joué */
  function signaux(o, events) {
    let dernier = null;
    while (o.ev < events.length && events[o.ev].t <= o.t) { dernier = events[o.ev]; o.ev += 1; }
    if (dernier && o.t - dernier.t < 1.2) jouer(dernier);
  }

  /* ---------- Séance guidée ---------- */
  function lancerSeance(semaine, reprise = null) {
    if (test && !test.fini) { toast('Termine d’abord le test en cours.'); return; }
    const s = seance(semaine);
    if (!s || s.test) return;
    audio.unlock();
    const etapes = construire(s);
    const idx = reprise ? Math.min(Math.max(0, reprise.idx | 0), etapes.length - 1) : 0;
    const t = reprise ? Math.min(Math.max(0, Number(reprise.t) || 0), etapes[idx].dur - 1) : 0;
    live = { s, etapes, idx, t, ev: 0, pause: Boolean(reprise), last: performance.now(), sauve: 0, metres: reprise ? Number(reprise.metres) || 0 : 0, equipes: null };
    live.ev = (etapes[idx].events || []).filter((e) => e.t < t).length;
    if (!reprise) { deuxTons(); audio.speak(`Mission ${semaine}. C’est parti !`); }
    memoriser();
    horloge();
    rendre();
  }
  function memoriser() {
    data.live = live ? { semaine: live.s.semaine, idx: live.idx, t: live.t, metres: Math.round(live.metres) } : null;
    save();
  }
  function annoncer() {
    const e = live.etapes[live.idx];
    if (e.events && e.events[0] && e.events[0].t === 0) return; // la série a ses propres signaux
    if (e.effort) audio.beepGo(e.dire || e.titre);
    else audio.beepRest(e.dire || e.titre);
  }
  function allerA(idx) {
    if (idx < 0) return;
    if (idx > live.idx) live.metres += metresEtape(live.etapes[live.idx], live.t / live.etapes[live.idx].dur);
    if (idx >= live.etapes.length) { finirSeance(); return; }
    live.idx = idx;
    live.t = 0;
    live.ev = 0;
    live.last = performance.now();
    annoncer();
    memoriser();
    rendreSeance();
  }
  function avancerSeance(now) {
    const avant = live.etapes[live.idx].dur - live.t;
    live.t += Math.max(0, (now - live.last) / 1000);
    live.last = now;
    let change = false;
    while (live.t >= live.etapes[live.idx].dur) {
      const reste = live.t - live.etapes[live.idx].dur;
      live.metres += metresEtape(live.etapes[live.idx], 1);
      if (live.idx + 1 >= live.etapes.length) { finirSeance(); return; }
      live.idx += 1;
      live.t = reste;
      live.ev = 0;
      change = true;
    }
    const e = live.etapes[live.idx];
    if (change) { annoncer(); memoriser(); rendreSeance(); }
    signaux(live, e.events || []);
    if (!change && e.dur > 15) {
      const a = Math.ceil(avant);
      const b = Math.ceil(e.dur - live.t);
      if (b < a && b >= 1 && b <= 3) audio.beepCountdown(0);
    }
    if (now - live.sauve > 5000) { live.sauve = now; memoriser(); }
    majSeance();
  }
  function pauseSeance() {
    live.pause = !live.pause;
    live.last = performance.now();
    if (!live.pause) audio.unlock();
    memoriser();
    horloge();
    majSeance();
  }
  function finirSeance() {
    const { semaine } = live.s;
    data.faites[semaine] = jour();
    data.metres[semaine] = Math.round(live.metres);
    bilan = { semaine, metres: data.metres[semaine] };
    live = null;
    memoriser();
    horloge();
    deuxTons();
    audio.speak('Mission accomplie. Bravo à tous !');
    rendre();
  }

  /** Estimation des mètres courus par toute l'équipe pendant une étape */
  function metresEtape(e, part) {
    if (e.phase !== 'course' || !e.effort) return 0;
    const gens = data.participants.length ? data.participants : Array.from({ length: 12 }, () => ({ s2: null }));
    return part * gens.reduce((total, p) => {
      if (e.type === 'facile') return total + e.dur * 2.4;
      if (e.debuts) return total + 800;
      const vert = e.vert && groupeDe(p) && groupeDe(p).id === 'vert' ? e.vert.part : 1;
      const plot = (e.plots === 'libre' ? 17 : plotDe(p, e.plots)) || 20;
      return total + 2 * plot * (e.dur / 15) * (e.type === 'continu' ? 1 : 0.5) * vert;
    }, 0);
  }
  const km = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.round(m)} m`);

  /* ---------- Équipes et binômes ---------- */
  function tirerEquipes() {
    const nb = live.s.jeu === 'relais' ? 3 : 4;
    const eq = EQUIPES.slice(0, nb).map((e) => ({ ...e, gens: [], score: 0 }));
    // on mélange les niveaux : tri par palier avec un peu de hasard, puis distribution en serpent
    [...data.participants]
      .map((p) => ({ p, cle: (palierDe(p) ?? 6.5) + Math.random() * 1.5 }))
      .sort((a, b) => b.cle - a.cle)
      .forEach(({ p }, i) => { const tour = Math.floor(i / nb); eq[tour % 2 ? nb - 1 - (i % nb) : i % nb].gens.push(p.nom); });
    live.equipes = eq;
  }
  function binomes() {
    const g = data.participants.map((p) => p.nom);
    return Array.from({ length: 6 }, (_, i) => (g.length ? g.filter((__, k) => k % 6 === i).join(' + ') : `Binôme ${i + 1}`));
  }

  /* ---------- Scènes ---------- */
  function cartes(noms, equipe) {
    return `<div class="anim-ateliers">${noms.map((nom, i) => `<figure>${D.vignette(D.gesteDe(nom), { casque: COULEURS[i % COULEURS.length], peau: i })}<figcaption>${esc(nom)}${equipe ? `<small>${esc(equipe[i] || 'libre')}</small>` : ''}</figcaption></figure>`).join('')}</div>`;
  }
  const trio = (g) => `<div class="anim-trio">${[0, 1, 2].map((i) => D.vignette(g, { casque: COULEURS[i], peau: i + 1 })).join('')}</div>`;

  const X0 = 40;
  const ECH = 11;
  function couloirs(e) {
    const adj = typeof e.plots === 'number' ? e.plots : 0;
    const bouts = e.plots === 'libre' ? [14, 17, 20] : e.debuts ? [20, 20, 20] : [20 + adj, 23 + adj, 27 + adj];
    const noms = e.plots === 'libre' ? ['14 m', '17 m', '20 m'] : ['Vert', 'Bleu', 'Rouge'];
    return `<svg class="anim-couloirs" viewBox="0 0 400 216" role="img" aria-label="Pompiers qui courent entre les plots">
      ${[0, 1, 2].map((i) => {
        const y = 8 + i * 68;
        const x = X0 + bouts[i] * ECH;
        return `<rect x="6" y="${y}" width="388" height="62" rx="14" fill="#fff" opacity=".17"/><path d="M${X0} ${y + 6}V${y + 56}" stroke="#fff" stroke-width="4" stroke-dasharray="7 5"/>
        <path d="M${x - 9} ${y + 56}L${x} ${y + 26}L${x + 9} ${y + 56}Z" fill="${GROUPE_COUL[i]}" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/><path d="M${x - 14} ${y + 57}H${x + 14}" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
        <text x="${Math.min(x + 18, 392)}" y="${y + 20}" text-anchor="${x > 330 ? 'end' : 'start'}" class="anim-lbl">${noms[i]}</text>`;
      }).join('')}
      ${[0, 1, 2].map((i) => `<g data-coureur="${i}" data-bout="${bouts[i]}"></g>`).join('')}</svg>`;
  }
  function positionLuc(events, t) {
    let k = -1;
    for (const ev of events) { if (ev.t > t) break; if (ev.son === 'palier' || ev.son === 'navette') k += 1; }
    if (k < 0) return { u: 0, retour: false };
    const signauxNav = events.filter((x) => x.son === 'palier' || x.son === 'navette');
    const d = signauxNav[k].t;
    const f = signauxNav[k + 1] ? signauxNav[k + 1].t : d + 9;
    const v = Math.min(1, (t - d) / (f - d));
    return { u: k % 2 ? 1 - v : v, retour: k % 2 === 1 };
  }
  function dessinerCoureurs(racine, e, t) {
    const luc = e.debuts ? positionLuc(e.events, t) : null;
    const tour = e.type === 'facile' ? 24 : 15;
    const v = (t % tour) / tour;
    const pos = luc || { u: v < 0.5 ? v * 2 : 2 - v * 2, retour: v >= 0.5 };
    racine.querySelectorAll('[data-coureur]').forEach((g) => {
      const i = Number(g.dataset.coureur);
      const vertStop = i === 0 && (e.events || []).some((x) => x.vert && x.t <= t);
      const court = e.effort && !vertStop;
      const x = X0 + (court ? pos.u * Number(g.dataset.bout) * ECH : 0);
      const sens = court && pos.retour ? -1 : 1;
      g.setAttribute('transform', `translate(${x.toFixed(1)} ${64 + i * 68}) scale(${0.6 * sens} 0.6) translate(-50 -91)`);
      g.innerHTML = D.pompier(court ? 'course' : (vertStop ? 'assis' : 'debout'), court ? t * 9 + i : t * 5 + i, { casque: GROUPE_COUL[i], peau: i + 1 });
    });
  }

  const SCENES = {
    accueil: () => trio('debout'),
    appels: () => `<div class="anim-appel" id="animAppel"><strong id="animMot">Course libre</strong><div id="animAppelFig">${trio('course')}</div></div>`,
    routine: (e) => cartes(e.liste),
    couloirs,
    ateliers: (e) => cartes(e.liste, binomes().map((_, i, b) => b[(i - (e.rang || 0) + 6) % 6])),
    pause: () => trio('assis'),
    calme: () => trio('etirement'),
    equipes: () => {
      if (!live.equipes) tirerEquipes();
      const vide = !data.participants.length;
      return `<div class="anim-equipes">${live.equipes.map((q, i) => `<article style="--q:${q.coul};--qt:${q.texte}">${D.casqueSeul(q.casque)}<h3>${q.nom}</h3><p>${vide ? 'Compte à voix haute pour répartir' : q.gens.map(esc).join('<br>') || 'à compléter'}</p>
        <div><button type="button" data-score="${i}" data-pas="-1" aria-label="Retirer un point à ${q.nom}">−</button><output>${q.score}</output><button type="button" data-score="${i}" data-pas="1" aria-label="Ajouter un point à ${q.nom}">+</button></div></article>`).join('')}</div>
        <button class="anim-btn clair" type="button" data-act="melanger">Retirer les équipes au sort</button>`;
    }
  };

  function listePlots(e) {
    if (e.plots == null) return '';
    if (e.plots === 'libre') return '<p class="anim-aide">Chacun choisit : 14 m pour reprendre, 17 m si on est régulier, 20 m si on est sportif.</p>';
    if (!data.participants.length) return '<p class="anim-aide">Ajoute ton équipe pour voir le plot de chacun.</p>';
    const arret = e.plots === 'arret';
    return `<ul class="anim-plots">${[...data.participants].sort((a, b) => (palierDe(a) ?? 99) - (palierDe(b) ?? 99)).map((p) => {
      const g = groupeDe(p);
      const v = palierDe(p);
      const plot = plotDe(p, arret ? 0 : e.plots);
      const val = v == null ? '?' : arret ? `stop P${Math.max(1, Math.floor(v) - 2)}` : `${plot} m`;
      return `<li>${D.casqueSeul(g ? g.coul : '#9aa7c7')}<span>${esc(p.nom)}<small>vague ${p.vague}${!arret && plot > cfg.regle.plotMaxMetres ? ', en diagonale' : ''}</small></span><strong>${val}</strong></li>`;
    }).join('')}</ul>`;
  }

  function rendreSeance() {
    const e = live.etapes[live.idx];
    const suite = live.etapes[live.idx + 1];
    const phases = [...new Set(live.etapes.map((x) => x.phase))];
    const ici = phases.indexOf(e.phase);
    $('animLive').innerHTML = `<div class="anim-live ph-${e.phase}">
      <header><ol class="anim-pas" aria-label="Avancement de la mission">${phases.map((p, i) => `<li class="${i < ici ? 'fait' : i === ici ? 'ici' : ''}"><span>${PHASES[p]}</span></li>`).join('')}</ol><span id="animTotal"></span></header>
      <div class="anim-scene">${SCENES[e.scene](e)}</div>
      <div class="anim-panneau">
        <h2>${esc(e.titre)}</h2>
        <div class="anim-clock" id="animClock" role="timer"></div>
        <div class="anim-vague" id="animVague"></div>
        <div class="anim-cmd"><button type="button" data-act="prec" aria-label="Étape précédente">◀</button><button type="button" class="go" data-act="pause" id="animPause"></button><button type="button" data-act="suiv" aria-label="Étape suivante">▶▶</button></div>
        <p class="anim-consigne">${esc(e.consigne)}</p>
        ${listePlots(e)}
        <p class="anim-suite">Ensuite : ${suite ? esc(suite.titre) : 'mission accomplie'}</p>
        <button class="anim-lien" type="button" data-act="quitter">Quitter la mission</button>
      </div></div>`;
    majSeance();
    dessiner(true);
  }
  function vagueEnCours(e, t) {
    if (e.debuts) { const i = stadeLuc(e.debuts, t); return `Palier ${i}, ${String(paliers[i].vitesseKmh).replace('.', ',')} km/h`; }
    if (!e.effort || (e.type !== '15/15' && e.type !== '30/30')) return '';
    return Math.floor(t / (e.type === '15/15' ? 15 : 30)) % 2 === 0 ? 'Vague 1, à toi !' : 'Vague 2, à toi !';
  }
  function majSeance() {
    if (!live || !$('animClock')) return;
    const e = live.etapes[live.idx];
    const somme = (l) => l.reduce((a, x) => a + x.dur, 0);
    const vertArret = (e.events || []).some((x) => x.vert && x.t <= live.t);
    $('animClock').textContent = clock(e.dur - live.t);
    $('animVague').textContent = [vagueEnCours(e, live.t), vertArret ? 'Vert récupère' : ''].filter(Boolean).join(' · ');
    $('animTotal').textContent = audio.muted ? 'Son coupé !' : `encore ${Math.ceil((somme(live.etapes) - somme(live.etapes.slice(0, live.idx)) - live.t) / 60)} min`;
    $('animPause').textContent = live.pause ? 'Reprendre' : 'Pause';
    const zone = $('animAppel');
    if (zone) {
      const dernier = e.events.filter((x) => x.t <= live.t).pop();
      const appel = dernier && live.t - dernier.t < 5 ? dernier.appel : '';
      if (zone.dataset.appel !== appel) {
        zone.dataset.appel = appel;
        const a = APPELS[appel] || { mot: 'Course libre', geste: 'course' };
        $('animMot').textContent = a.mot;
        $('animAppelFig').innerHTML = trio(a.geste);
      }
    }
  }

  /* ---------- Test collectif ---------- */
  async function lancerTest(cle, vague) {
    if (live) { toast('Termine d’abord la mission en cours.'); return; }
    const ids = data.participants.filter((p) => p.test && p.vague === vague).map((p) => p.id);
    if (!ids.length) { toast('Personne dans cette vague.'); return; }
    if (data.participants.some((p) => ids.includes(p.id) && p[cle] != null) &&
        !await demander('Des résultats existent déjà pour cette vague. Les remplacer au fur et à mesure ?')) return;
    if (test) return;
    audio.unlock();
    const h = horaireLuc();
    const events = [{ t: -3, son: 'decompte', sec: 3 }, { t: -2, son: 'decompte', sec: 2 }, { t: -1, son: 'decompte', sec: 1 }, ...h.events];
    test = { cle, vague, ids, arrets: {}, anciens: {}, events, debuts: h.debuts, fin: h.fin, t: -3.05, ev: 0, pause: false, fini: false, last: performance.now() };
    horloge();
    rendre();
  }
  function avancerTest(now) {
    test.t += Math.max(0, (now - test.last) / 1000);
    test.last = now;
    signaux(test, test.events);
    if (test.t >= test.fin) test.ids.filter((id) => test.arrets[id] == null).forEach((id) => noter(id, test.fin - 0.01));
    majTest();
  }
  function noter(id, t = test.t) {
    if (t < 0) return;
    const p = data.participants.find((x) => x.id === id);
    test.anciens[id] = p[test.cle];
    test.arrets[id] = valeurLuc(test.debuts, t);
    p[test.cle] = test.arrets[id];
    save();
    if (test.ids.every((x) => test.arrets[x] != null)) {
      test.fini = true;
      horloge();
      deuxTons();
      audio.speak('Test terminé. Bravo à tous !');
    }
    rendreTestLive();
  }
  function basculer(id) {
    if (test.arrets[id] == null) { if (!test.pause) noter(id); return; }
    if (test.fini) return;
    const p = data.participants.find((x) => x.id === id);
    p[test.cle] = test.anciens[id];
    delete test.arrets[id];
    save();
    rendreTestLive();
  }
  function rendreTestLive() {
    $('animLive').innerHTML = `<div class="anim-live is-test" id="animTest">
      <header><span>Test semaine ${test.cle === 's2' ? 2 : 12}, vague ${test.vague}</span><span id="animTotal"></span></header>
      <div class="anim-panneau">
        <div class="anim-clock is-palier" id="animClock"></div>
        <div class="anim-vague" id="animVague"></div>
        <p class="anim-consigne">${test.fini ? 'Tout est enregistré. Bravo à tous !' : 'Touche un pompier quand il s’arrête. Touche encore pour annuler.'}</p>
        <div class="anim-cmd deux">${test.fini ? '<button type="button" class="go" data-act="fermerTest">Voir les progrès</button>' : '<button type="button" class="go" data-act="pauseTest" id="animPause"></button><button type="button" data-act="stopTest">Arrêter</button>'}</div>
      </div>
      <div class="anim-scene"><div class="anim-tuiles">${test.ids.map((id, i) => {
        const p = data.participants.find((x) => x.id === id);
        const v = test.arrets[id];
        return `<button type="button" class="${v != null ? 'stop' : ''}" data-stop="${esc(id)}" aria-pressed="${v != null}">${D.vignette(v != null ? 'assis' : 'course', { casque: COULEURS[i % COULEURS.length], peau: i })}<b>${esc(p.nom)}</b><small>${v != null ? `palier ${label(v)}` : 'en course'}</small></button>`;
      }).join('')}</div></div></div>`;
    majTest();
    dessiner(true);
  }
  function majTest() {
    if (!test || !$('animClock')) return;
    if (test.t < 0) {
      $('animClock').textContent = `${Math.min(3, Math.ceil(-test.t))}`;
      $('animVague').textContent = 'Préparez-vous';
    } else {
      const i = stadeLuc(test.debuts, test.t);
      $('animClock').textContent = `Palier ${i}`;
      $('animVague').textContent = `${String(paliers[i].vitesseKmh).replace('.', ',')} km/h`;
      $('animTotal').textContent = audio.muted ? 'Son coupé !' : clock(test.t);
      $('animTest').dataset.chaleur = i < 4 ? 'froid' : i < 8 ? 'chaud' : 'brulant';
    }
    if ($('animPause')) $('animPause').textContent = test.pause ? 'Reprendre' : 'Pause';
  }

  /* ---------- Animation ---------- */
  const calme = window.matchMedia('(prefers-reduced-motion: reduce)');
  let phaseAnim = 0;
  let dernierDessin = 0;
  function dessiner(force = false) {
    if (!$('view-animateur').classList.contains('active')) return;
    if (!force && calme.matches) { if (live && $('animLive').querySelector('[data-coureur]')) dessinerCoureurs($('animLive'), live.etapes[live.idx], live.t); return; }
    const racine = live || test || bilan ? $('animLive') : $('animHome');
    const enPause = (live && live.pause) || (test && (test.pause || test.t < 0));
    if (enPause && !force) return;
    D.animer(racine, phaseAnim);
    if (live && racine.querySelector('[data-coureur]')) dessinerCoureurs(racine, live.etapes[live.idx], live.t);
  }
  function boucle(ms) {
    if (ms - dernierDessin > 45) { phaseAnim += Math.min(0.1, (ms - dernierDessin) / 1000); dernierDessin = ms; dessiner(); }
    requestAnimationFrame(boucle);
  }

  /* ---------- Vues ---------- */
  let onglet = 'missions';
  function rendre() {
    const plein = Boolean(live || test || bilan);
    $('animHome').hidden = plein;
    $('animLive').hidden = !plein;
    if (plein) window.scrollTo({ top: 0, behavior: 'instant' });
    if (live) { rendreSeance(); return; }
    if (test) { rendreTestLive(); return; }
    if (bilan) { rendreBilan(); return; }
    document.querySelectorAll('[data-anim-tab]').forEach((b) => {
      const on = b.dataset.animTab === onglet;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $('animBody').innerHTML = { missions: vueMissions, equipe: vueEquipe, test: vueTest, progres: vueProgres }[onglet]();
    if (onglet === 'missions') placerCarte();
    dessiner(true);
  }

  function rendreBilan() {
    const tours = Math.round(bilan.metres / 400);
    $('animLive').innerHTML = `<div class="anim-live is-bilan">
      <div class="anim-gouttes" aria-hidden="true">${Array.from({ length: 26 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-delay:${(i % 9) * 0.23}s;background:${COULEURS[i % 4]}"></i>`).join('')}</div>
      <div class="anim-scene">${trio('sauts')}</div>
      <div class="anim-panneau"><h2>Mission ${bilan.semaine} accomplie !</h2>
        ${bilan.metres ? `<div class="anim-clock is-palier">${km(bilan.metres)}</div><p class="anim-consigne">courus par toute l’équipe, soit environ ${tours} tours de stade. C’est une estimation d’après les plots.</p>` : '<p class="anim-consigne">Bravo à toute l’équipe.</p>'}
        <div class="anim-cmd un"><button type="button" class="go" data-act="fermerBilan">Retour au parcours</button></div></div></div>`;
    dessiner(true);
  }

  const seance = (n) => cfg.seances.find((x) => x.semaine === n);
  const prochaine = () => cfg.seances.find((s) => !data.faites[s.semaine]) || null;
  const minutes = (s) => Math.round(construire(s).reduce((a, e) => a + e.dur, 0) / 60);
  function detail(s) {
    if (s.test) return ['Deux vagues', 'Plots à 20 m', 'Circuit léger après'];
    const c = s.course;
    const adj = c.ajustement ? `, plot ${c.ajustement > 0 ? '+' : '−'}${Math.abs(c.ajustement)} m` : '';
    return [`${minutes(s)} min`, `${c.series > 1 ? `${c.series} × ` : ''}${c.min} min de course${adj}`, cfg.circuits[s.circuit].nom, cfg.jeux[s.jeu].nom];
  }
  const boutonMission = (s, txt) => (s.test ? '<button class="anim-btn" type="button" data-act="ouvrirTest">Préparer le test</button>' : `<button class="anim-btn" type="button" data-seance="${s.semaine}">${txt}</button>`);

  function vueMissions() {
    const s = prochaine();
    const reprise = data.live && seance(data.live.semaine) && !seance(data.live.semaine).test ? data.live.semaine : null;
    const affiche = reprise
      ? `<div><p>Mission ${reprise}</p><h2>On reprend ?</h2><button class="anim-btn" type="button" data-act="reprendre">Reprendre</button><button class="anim-lien" type="button" data-act="oublier">Abandonner cette mission</button></div>`
      : s ? `<div><p>Mission ${s.semaine}</p><h2>${esc(s.nom)}</h2><ul>${detail(s).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${boutonMission(s, 'C’est parti !')}</div>`
        : '<div><p>12 missions sur 12</p><h2>Feu éteint, bravo !</h2></div>';
    return `<section class="anim-affiche">${affiche}${D.vignette(s && s.test ? 'sauts' : 'course', { casque: '#ffc61a', peau: 2 })}</section>
      <section class="anim-carte" id="animCarte" aria-label="Parcours des 12 missions"><svg aria-hidden="true"></svg>
      ${cfg.seances.map((m) => {
        const fait = Boolean(data.faites[m.semaine]);
        const suivante = s && s.semaine === m.semaine;
        return `<button type="button" data-mission="${m.semaine}" class="${fait ? 'fait' : ''} ${suivante ? 'suivante' : ''} ${m.test ? 'epreuve' : ''}"><i>${m.semaine}</i><span>${esc(m.nom)}${fait ? '<small>faite</small>' : ''}</span></button>`;
      }).join('')}</section>`;
  }
  /** Dispose les missions en serpentin et trace le tuyau qui les relie */
  function placerCarte() {
    const carte = $('animCarte');
    if (!carte || !carte.clientWidth) return;
    const cols = carte.clientWidth >= 640 ? 6 : 3;
    const btns = [...carte.querySelectorAll('button')];
    carte.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    btns.forEach((b, i) => {
      const r = Math.floor(i / cols);
      b.style.gridRow = r + 1;
      b.style.gridColumn = (r % 2 ? cols - 1 - (i % cols) : i % cols) + 1;
    });
    const o = carte.getBoundingClientRect();
    const pts = btns.map((b) => { const q = b.firstElementChild.getBoundingClientRect(); return [q.left - o.left + q.width / 2, q.top - o.top + q.height / 2]; });
    const chemin = (l) => l.map(([x, y], i) => {
      if (!i) return `M${x} ${y}`;
      const [a, b] = l[i - 1];
      if (Math.abs(y - b) < 4) return `L${x} ${y}`;
      const sens = x > o.width / 2 ? 1 : -1;
      const large = Math.min(58, (sens > 0 ? o.width - x : x) + 4);
      return `C${a + sens * large} ${b} ${x + sens * large} ${y} ${x} ${y}`;
    }).join('');
    let faits = 0;
    while (faits < 12 && data.faites[faits + 1]) faits += 1;
    const svg = carte.querySelector('svg');
    svg.setAttribute('viewBox', `0 0 ${o.width} ${o.height}`);
    svg.innerHTML = `<path d="${chemin(pts)}" class="tuyau"/><path d="${chemin(pts)}" class="trame"/>${faits ? `<path d="${chemin(pts.slice(0, Math.min(12, faits + 1)))}" class="eau"/>` : ''}`;
  }
  function ficheMission(n) {
    const s = seance(n);
    ouvrirFiche(`<p>Mission ${n}</p><h2>${esc(s.nom)}</h2><ul>${detail(s).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${boutonMission(s, data.faites[n] ? 'Refaire la mission' : 'C’est parti !')}
      ${data.faites[n] ? `<button class="anim-lien" type="button" data-defaire="${n}">Marquer comme non faite</button>` : ''}`);
  }

  function vueEquipe() {
    return `<section class="anim-bloc"><h2>${data.participants.length ? `${data.participants.length} dans l’équipe` : 'Forme ton équipe'}</h2>
      <form class="anim-ajout"><label for="animNoms">Prénoms, séparés par des virgules</label><div><input id="animNoms" type="text" autocomplete="off" placeholder="Léa, Marc, Samir" /><button class="anim-btn" type="submit">Ajouter</button></div></form></section>
      <section class="anim-vestiaire">${data.participants.map((p) => {
        const g = groupeDe(p);
        return `<button type="button" data-pers="${esc(p.id)}">${D.casqueSeul(g ? g.coul : '#9aa7c7')}<b>${esc(p.nom)}</b><strong>${g ? `${plotDe(p)} m` : 'palier ?'}</strong><small>${g ? `palier ${label(p.s2)}` : 'touche pour régler'}</small></button>`;
      }).join('')}</section>
      <section class="anim-bloc discret"><p>Le plot se place à palier + ${cfg.regle.metresAjoutes} m. Tout reste sur cet appareil : exporte ton équipe pour changer de téléphone.</p>
      <div class="anim-ligne"><button class="anim-btn clair" type="button" data-act="exporter">Exporter</button><label class="anim-btn clair">Importer<input type="file" id="animImport" accept="application/json,.json" /></label></div></section>`;
  }
  function fichePers(id) {
    const p = data.participants.find((x) => x.id === id);
    if (!p) return;
    const pas = (cle, titre) => `<div class="anim-regle"><span>${titre}</span><button type="button" data-pas-palier="-0.5" data-cle="${cle}" aria-label="Baisser">−</button><input type="number" inputmode="decimal" min="0" max="21" step="0.25" data-champ="${cle}" value="${p[cle] ?? ''}" placeholder="?" aria-label="${titre}" /><button type="button" data-pas-palier="0.5" data-cle="${cle}" aria-label="Monter">+</button></div>`;
    ouvrirFiche(`<div class="anim-tete">${D.casqueSeul(groupeDe(p) ? groupeDe(p).coul : '#9aa7c7')}<h2>${esc(p.nom)}</h2></div>
      ${pas('s2', 'Palier semaine 2')}${pas('s12', 'Palier semaine 12')}
      <div class="anim-regle"><span>Vague</span>${[1, 2].map((v) => `<button type="button" data-vague-pers="${v}" aria-pressed="${p.vague === v}">${v}</button>`).join('')}</div>
      <label class="anim-regle"><span>Fait le test</span><input type="checkbox" data-champ="test" ${p.test ? 'checked' : ''} /></label>
      <p class="anim-aide">${groupeDe(p) ? `Groupe ${groupeDe(p).label}, plot à ${plotDe(p)} m.` : 'Règle le palier après le premier test.'}</p>
      <button class="anim-lien" type="button" data-suppr="${esc(id)}">Retirer de l’équipe</button>`, id);
  }

  function vueTest() {
    const noms = (v) => data.participants.filter((p) => p.test && p.vague === v).map((p) => esc(p.nom)).join(', ') || 'personne pour l’instant';
    const bloc = (cle, sem, titre) => `<section class="anim-epreuve"><p>Semaine ${sem}</p><h2>${titre}</h2><div class="anim-ligne"><button class="anim-btn" type="button" data-test="${cle}" data-vague="1">Vague 1</button><button class="anim-btn" type="button" data-test="${cle}" data-vague="2">Vague 2</button></div></section>`;
    return `${bloc('s2', 2, 'Le premier test')}${bloc('s12', 12, 'La revanche')}
      <section class="anim-bloc"><h2>Avant le départ</h2><ul class="anim-check"><li>Aptitudes médicales à jour</li><li>Échauffement fait</li><li>Plots à 20 m</li><li>Son au maximum, sur une enceinte si possible</li></ul>
      <p><b>Vague 1 :</b> ${noms(1)}</p><p><b>Vague 2 :</b> ${noms(2)}</p></section>`;
  }

  function vueProgres() {
    const total = Object.values(data.metres).reduce((a, b) => a + b, 0);
    const nb = Object.keys(data.faites).length;
    const deux = data.participants.filter((p) => p.s2 != null && p.s12 != null);
    const signe = (d) => `${d > 0 ? '+' : d < 0 ? '−' : ''}${String(Math.abs(d)).replace('.', ',')}`;
    const moy = deux.length ? Math.round((deux.reduce((a, p) => a + p.s12 - p.s2, 0) / deux.length) * 100) / 100 : null;
    const medailles = [
      ['1', 'Première mission', nb >= 1], ['6', 'Mi-parcours', nb >= 6], ['12', 'Feu éteint', nb >= 12],
      ['50', '50 km en équipe', total >= 50000], ['100', '100 km en équipe', total >= 100000], ['+', 'L’équipe a progressé', moy > 0]
    ];
    const larg = (v) => Math.min(100, (v / 14) * 100);
    return `<section class="anim-score"><p>Ensemble, vous avez couru</p><strong>${km(total)}</strong><p>en ${nb} mission${nb > 1 ? 's' : ''}, estimation d’après les plots</p></section>
      <section class="anim-medailles">${medailles.map(([ico, t, ok]) => `<div class="${ok ? 'ok' : ''}"><i>${ico}</i><span>${t}<small>${ok ? 'gagnée' : 'à gagner'}</small></span></div>`).join('')}</section>
      <section class="anim-bloc"><h2>${moy == null ? 'Les progrès de chacun' : `${signe(moy)} palier en moyenne`}</h2>
      ${data.participants.length ? data.participants.map((p) => {
        const d = p.s2 != null && p.s12 != null ? p.s12 - p.s2 : null;
        return `<div class="anim-barre"><b>${esc(p.nom)}</b><div><i style="width:${larg(Math.max(p.s2 ?? 0, p.s12 ?? 0))}%" class="apres"></i><i style="width:${larg(p.s2 ?? 0)}%"></i></div><span>${label(p.s2)}${d == null ? '' : ` <strong>${signe(d)}</strong>`}</span></div>`;
      }).join('') + '<p class="anim-aide">Jaune : semaine 2. Bleu : ce qui a été gagné en semaine 12. Compare chacun à lui-même et demande l’accord avant de montrer cet écran.</p>' : '<p>Ajoute ton équipe pour suivre les progrès.</p>'}</section>`;
  }

  /* ---------- Fiche ---------- */
  let fichePour = null;
  function ouvrirFiche(html, pour = null) {
    fichePour = pour;
    $('animFicheCorps').innerHTML = html;
    if ($('animFiche').hidden) { $('animFiche').hidden = false; $('animFermer').focus(); }
  }
  function fermerFiche() { $('animFiche').hidden = true; fichePour = null; }

  /* ---------- Événements ---------- */
  const jour = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  function exporter() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `equipe-luc-leger-${jour()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function regler(p, cle, v) {
    if (v != null && !(v >= 0 && v <= 21)) { toast('Le palier doit être entre 0 et 21.'); } else { p[cle] = v; save(); }
    rendre();
    fichePers(p.id);
  }
  const actions = {
    prec: () => allerA(live.t > 3 ? live.idx : Math.max(0, live.idx - 1)),
    suiv: () => allerA(live.idx + 1),
    pause: pauseSeance,
    melanger: () => { tirerEquipes(); rendreSeance(); },
    quitter: async () => { if (await demander('Quitter la mission ? Tu pourras la reprendre.') && live) { memoriser(); live = null; horloge(); rendre(); } },
    reprendre: () => lancerSeance(data.live.semaine, data.live),
    oublier: () => { data.live = null; save(); rendre(); },
    ouvrirTest: () => { fermerFiche(); onglet = 'test'; rendre(); },
    pauseTest: () => { test.pause = !test.pause; test.last = performance.now(); if (!test.pause) audio.unlock(); horloge(); majTest(); },
    stopTest: async () => {
      if (!await demander('Arrêter le test ? Ceux qui courent encore n’auront pas de résultat.') || !test || test.fini) return;
      test = null; horloge(); onglet = 'progres'; rendre();
    },
    fermerTest: () => { data.faites[test.cle === 's2' ? 2 : 12] = jour(); save(); test = null; onglet = 'progres'; rendre(); },
    fermerBilan: () => { bilan = null; onglet = 'missions'; rendre(); },
    fermerFiche,
    exporter
  };

  function brancher() {
    const vue = $('view-animateur');
    vue.addEventListener('click', async (ev) => {
      if (ev.target.id === 'animFiche') { fermerFiche(); return; }
      const b = ev.target.closest('button');
      if (!b) return;
      const d = b.dataset;
      const pers = data.participants.find((x) => x.id === fichePour);
      if (d.act) actions[d.act]();
      else if (d.animTab) { onglet = d.animTab; rendre(); }
      else if (d.mission) ficheMission(Number(d.mission));
      else if (d.seance) {
        fermerFiche();
        if (!data.live || await demander('Une mission est en pause. En lancer une autre l’effacera.')) lancerSeance(Number(d.seance));
      } else if (d.defaire) { delete data.faites[d.defaire]; delete data.metres[d.defaire]; save(); fermerFiche(); rendre(); }
      else if (d.test) lancerTest(d.test, Number(d.vague));
      else if (d.stop) basculer(d.stop);
      else if (d.pers) fichePers(d.pers);
      else if (d.score) {
        const q = live.equipes[Number(d.score)];
        q.score = Math.max(0, q.score + Number(d.pas));
        b.parentElement.querySelector('output').textContent = q.score;
        if (d.pas === '1') audio.beepLap();
      } else if (d.pasPalier && pers) regler(pers, d.cle, pers[d.cle] == null ? 6 : Math.min(21, Math.max(0, pers[d.cle] + Number(d.pasPalier))));
      else if (d.vaguePers && pers) { pers.vague = Number(d.vaguePers); save(); fichePers(pers.id); }
      else if (d.suppr && pers && await demander(`Retirer ${pers.nom} et ses résultats ?`)) {
        data.participants = data.participants.filter((x) => x !== pers);
        save(); fermerFiche(); rendre();
      }
    });
    vue.addEventListener('submit', (ev) => {
      ev.preventDefault();
      $('animNoms').value.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean)
        .forEach((nom) => data.participants.push(cleanParticipant({ nom, vague: (data.participants.length % 2) + 1 })));
      save();
      rendre();
    });
    vue.addEventListener('change', (ev) => {
      const el = ev.target;
      if (el.id === 'animImport') { importer(el); return; }
      const pers = data.participants.find((x) => x.id === fichePour);
      if (!pers || !el.dataset.champ) return;
      if (el.dataset.champ === 'test') { pers.test = el.checked; save(); } else regler(pers, el.dataset.champ, el.value === '' ? null : Number(el.value));
    });
    document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && $('animModal').hidden) fermerFiche(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && actif()) garderAllume(); });
    new ResizeObserver(() => { if (!$('animHome').hidden) placerCarte(); }).observe($('animHome'));
    if (document.fonts) document.fonts.ready.then(placerCarte);
    requestAnimationFrame(boucle);
  }
  async function importer(el) {
    try {
      const d = cleanData(JSON.parse(await el.files[0].text()));
      if (data.participants.length && !await demander('Remplacer l’équipe actuelle par ce fichier ?')) return;
      data = d;
      save();
      toast('Équipe importée.');
    } catch (_) { toast('Fichier non reconnu.'); }
    rendre();
  }

  async function init() {
    load();
    try {
      const [a, e] = await Promise.all(['animateur', 'epreuves'].map((f) => fetch(`./data/${f}.json`).then((r) => r.json())));
      cfg = a;
      cfg.groupes.forEach((g, i) => { g.coul = GROUPE_COUL[i]; });
      paliers = e.lucLeger.paliers;
    } catch (err) {
      console.error('Mode Animateur indisponible :', err);
      $('animBody').textContent = 'Mode Animateur indisponible. Recharge la page avec du réseau.';
      return;
    }
    brancher();
    rendre();
  }
  document.addEventListener('DOMContentLoaded', init);
})();
