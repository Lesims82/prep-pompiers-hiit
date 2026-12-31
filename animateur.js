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

  let cfg = null;
  let paliers = [];
  let data = { participants: [], faites: {}, live: null };
  let live = null;   // séance en cours
  let test = null;   // test en cours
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
  function jouer(ev) {
    if (ev.son === 'sifflet') sifflet();
    else if (ev.son === 'palier') audio.beepPalier(ev.palier);
    else if (ev.son === 'navette') audio.beepNavette();
    else if (ev.son === 'decompte') audio.beepCountdown(ev.sec);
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
    if (c.installation) out.push({ phase: 'Course', titre: 'Mise en place', dur: c.installation * 60, consigne: 'Chacun se place à son plot et repère sa vague.', plots: adj });
    for (let s = 1; s <= c.series; s += 1) {
      const dur = c.min * 60;
      const ev = [];
      const base = {
        phase: 'Course', dur, effort: true, plots: c.plotLibre ? 'libre' : adj, type: c.type,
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
        if (s > c.vert.series) ev.push({ t: 1.5, dire: 'Groupe vert, récupération', vert: true });
        else if (c.vert.min < c.min) ev.push({ t: c.vert.min * 60 + 1.5, dire: 'Groupe vert, récupération', vert: true });
      }
      base.events = ev.sort((a, b) => a.t - b.t);
      out.push(base);
      if (c.repos && (s < c.series || c.bandeSonMin)) out.push({ phase: 'Course', titre: 'Récupération', dur: c.repos * 60, consigne: 'On marche et on boit une gorgée.', plots: c.plotLibre ? 'libre' : adj });
    }
    if (c.bandeSonMin) {
      const h = horaireLuc(c.bandeSonMin * 60);
      out.push({ phase: 'Course', titre: 'Bande-son Luc Léger', dur: c.bandeSonMin * 60, effort: true, consigne: 'Plots à 20 m. Chacun s’arrête deux paliers avant son résultat de la semaine 2.', events: h.events, debuts: h.debuts, plots: 'arret' });
    }
    return out;
  }

  function etapesCircuit(id, tours) {
    const c = cfg.circuits[id];
    const out = [{ phase: 'Circuit', titre: c.nom, dur: 120, consigne: 'Deux personnes par atelier. Montre chaque geste.', liste: c.ateliers }];
    for (let t = 1; t <= tours; t += 1) {
      c.ateliers.forEach((_, i) => {
        out.push({ phase: 'Circuit', titre: `Travail ${i + 1} sur ${c.ateliers.length}`, dur: 30, effort: true, consigne: `Tour ${t} sur ${tours}. Gestes propres avant tout.`, liste: c.ateliers, dire: 'Travail' });
        out.push({ phase: 'Circuit', titre: 'On change d’atelier', dur: 15, consigne: 'Atelier suivant.', liste: c.ateliers, dire: 'Changez' });
      });
      if (t < tours) out.push({ phase: 'Circuit', titre: 'Repos', dur: 60, consigne: 'On souffle avant le deuxième tour.', liste: c.ateliers });
    }
    return out;
  }

  function etapesJeu(id, longue) {
    const j = cfg.jeux[id];
    const secu = ' Ni contact ni plongeon.';
    const manche = (n) => ({ phase: 'Jeu', titre: longue ? j.nom : `${j.nom}, manche ${n}`, dur: 240, effort: true, consigne: j.consigne + secu });
    const out = [{ phase: 'Jeu', titre: `${j.nom} : équipes`, dur: 60, consigne: j.consigne + secu }, manche(1)];
    out.push({ phase: 'Jeu', titre: 'Récupération', dur: 60, consigne: 'Marche et eau.' });
    if (!longue) out.push(manche(2));
    return out;
  }

  function construire(s) {
    const debut = [
      { phase: 'Accueil', titre: 'Prise en compte du groupe', dur: 240, consigne: 'Douleurs, fatigue, traitement ? Arrêt immédiat si douleur dans la poitrine, malaise ou essoufflement anormal.' },
      { phase: 'Échauffement', titre: 'Feu / Eau / Fumée', dur: 240, consigne: 'Feu : accélère jusqu’à la ligne, pas jusqu’au mur. Eau : au sol puis debout. Fumée : accroupi.' },
      { phase: 'Échauffement', titre: 'Routine anti-blessure', dur: 300, consigne: 'Toujours la même, à chaque séance.', liste: ['10 squats', '8 fentes par jambe', '20 s de gainage', '20 s d’équilibre par pied', '10 montées de mollets', '5 petits sauts, réception souple'] },
      { phase: 'Échauffement', titre: 'Demi-tours', dur: 180, consigne: '6 demi-tours propres en alternant le pied, puis 3 accélérations progressives.' }
    ];
    const fin = [
      { phase: 'Retour au calme', titre: 'Marche et respiration', dur: 180, consigne: 'Eau. Demande à chacun son effort sur 10.' },
      { phase: 'Retour au calme', titre: 'Mobilité', dur: 300, consigne: 'Mollets, cuisses, fessiers, dos. 20 à 30 s par position.' }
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
    const s = cfg.seances.find((x) => x.semaine === semaine);
    if (!s || s.test) return;
    audio.unlock();
    const etapes = construire(s);
    const idx = reprise ? Math.min(Math.max(0, reprise.idx | 0), etapes.length - 1) : 0;
    const t = reprise ? Math.min(Math.max(0, Number(reprise.t) || 0), etapes[idx].dur - 1) : 0;
    live = { s, etapes, idx, t, ev: 0, pause: Boolean(reprise), last: performance.now(), sauve: 0 };
    live.ev = (etapes[idx].events || []).filter((e) => e.t < t).length;
    if (!reprise) annoncer();
    memoriser();
    horloge();
    rendre();
  }
  function memoriser() {
    data.live = live ? { semaine: live.s.semaine, idx: live.idx, t: live.t } : null;
    save();
  }
  function annoncer() {
    const e = live.etapes[live.idx];
    if (e.events && e.events.length) return; // la série a ses propres signaux
    if (e.effort) audio.beepGo(e.dire || e.titre);
    else audio.beepRest(e.dire || e.titre);
  }
  function allerA(idx) {
    if (idx < 0) return;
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
    while (live && live.t >= live.etapes[live.idx].dur) {
      const reste = live.t - live.etapes[live.idx].dur;
      if (live.idx + 1 >= live.etapes.length) { finirSeance(); return; }
      live.idx += 1;
      live.t = reste;
      live.ev = 0;
      change = true;
    }
    const e = live.etapes[live.idx];
    if (change) { annoncer(); memoriser(); rendreSeance(); }
    signaux(live, e.events || []);
    const reste = e.dur - live.t;
    if (!change && e.dur > 15) {
      const a = Math.ceil(avant);
      const b = Math.ceil(reste);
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
    data.faites[live.s.semaine] = new Date().toISOString().slice(0, 10);
    live = null;
    memoriser();
    horloge();
    audio.beepFinish('Séance terminée');
    toast('Séance terminée et cochée.');
    rendre();
  }

  function listePlots(e) {
    if (e.plots == null || e.plots === undefined) return '';
    if (e.plots === 'libre') return '<p class="anim-note">Plots au choix : <strong>14 m</strong> reprise, <strong>17 m</strong> régulier, <strong>20 m</strong> sportif.</p>';
    if (!data.participants.length) return '<p class="anim-note">Ajoute ton groupe pour voir le plot de chacun.</p>';
    const arret = e.plots === 'arret';
    const items = [...data.participants].sort((a, b) => (palierDe(a) ?? -1) - (palierDe(b) ?? -1)).map((p) => {
      const g = groupeDe(p);
      const v = palierDe(p);
      let val = '?';
      if (v != null) val = arret ? `arrêt P${Math.max(1, Math.floor(v) - 2)}` : `${plotDe(p, e.plots)} m`;
      const loin = !arret && v != null && plotDe(p, e.plots) > cfg.regle.plotMaxMetres;
      return `<li class="anim-plot ${g ? `g-${g.id}` : ''}"><span>${esc(p.nom)}<small>V${p.vague}${g ? ` · ${g.label}` : ''}${loin ? ' · en diagonale' : ''}</small></span><strong>${val}</strong></li>`;
    }).join('');
    return `<ul class="anim-plots">${items}</ul>`;
  }

  function rendreSeance() {
    const e = live.etapes[live.idx];
    const suite = live.etapes[live.idx + 1];
    $('animLive').innerHTML = `
      <div class="card anim-stage ${e.effort ? 'is-effort' : ''}">
        <div class="anim-row"><span class="badge badge-red">${esc(e.phase)}</span><span class="muted" id="animTotal"></span></div>
        <h2 class="anim-titre">${esc(e.titre)}</h2>
        <div class="anim-clock" id="animClock"></div>
        <div class="anim-vague" id="animVague"></div>
        <div class="progress-track"><div class="progress-fill" id="animBar"></div></div>
        <div class="anim-cmd">
          <button class="btn btn-secondary" type="button" data-act="prec" aria-label="Étape précédente">⏮</button>
          <button class="btn btn-primary" type="button" data-act="pause" id="animPause"></button>
          <button class="btn btn-secondary" type="button" data-act="suiv">Passer</button>
        </div>
        <p class="anim-consigne">${esc(e.consigne)}</p>
        ${e.liste ? `<ol class="anim-liste">${e.liste.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}
        ${listePlots(e)}
        <p class="muted">Ensuite : ${suite ? esc(suite.titre) : 'fin de séance'}</p>
      </div>
      <button class="btn btn-ghost" type="button" data-act="quitter">Quitter la séance</button>`;
    majSeance();
  }
  function vagueEnCours(e, t) {
    if (e.debuts) { const i = stadeLuc(e.debuts, t); return `Palier ${i} · ${paliers[i].vitesseKmh} km/h`; }
    if (!e.effort || (e.type !== '15/15' && e.type !== '30/30')) return '';
    const n = e.type === '15/15' ? 15 : 30;
    return Math.floor(t / n) % 2 === 0 ? 'Vague 1 court' : 'Vague 2 court';
  }
  function majSeance() {
    if (!live || !$('animClock')) return;
    const e = live.etapes[live.idx];
    const total = live.etapes.reduce((a, x) => a + x.dur, 0);
    const fait = live.etapes.slice(0, live.idx).reduce((a, x) => a + x.dur, 0) + live.t;
    const vertArret = (e.events || []).some((x) => x.vert && x.t <= live.t);
    $('animClock').textContent = clock(e.dur - live.t);
    $('animVague').textContent = vagueEnCours(e, live.t) + (vertArret ? ' · Vert récupère' : '');
    $('animTotal').textContent = `Reste ${clock(total - fait)}`;
    $('animBar').style.width = `${Math.min(100, (live.t / e.dur) * 100).toFixed(1)}%`;
    $('animPause').textContent = live.pause ? '▶ Reprendre' : '⏸ Pause';
  }

  /* ---------- Test collectif ---------- */
  async function lancerTest(cle, vague) {
    if (live) { toast('Termine d’abord la séance en cours.'); return; }
    const ids = data.participants.filter((p) => p.test && p.vague === vague).map((p) => p.id);
    if (!ids.length) { toast('Personne dans cette vague.'); return; }
    if (data.participants.some((p) => ids.includes(p.id) && p[cle] != null) &&
        !await demander('Des résultats existent déjà pour cette vague. Les remplacer au fur et à mesure ?')) return;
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
    if (test.t >= test.fin) { test.ids.filter((id) => test.arrets[id] == null).forEach((id) => noter(id, test.fin - 0.01)); }
    if (test) majTest();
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
      audio.beepFinish('Test terminé');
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
    $('animLive').innerHTML = `
      <div class="card anim-stage is-effort">
        <div class="anim-row"><span class="badge badge-red">Vague ${test.vague}</span><span class="muted">Test semaine ${test.cle === 's2' ? 2 : 12}</span></div>
        <div class="anim-clock is-palier" id="animClock"></div>
        <div class="anim-vague" id="animVague"></div>
        <p class="anim-consigne">${test.fini ? 'Test terminé, résultats enregistrés.' : 'Touche un prénom quand la personne s’arrête. Touche encore pour annuler.'}</p>
        <div class="anim-tuiles">${test.ids.map((id) => {
          const p = data.participants.find((x) => x.id === id);
          const v = test.arrets[id];
          return `<button type="button" class="anim-tuile ${v != null ? 'stop' : ''}" data-stop="${esc(id)}" aria-pressed="${v != null}">${esc(p.nom)}<small>${v != null ? `Palier ${label(v)}` : 'court'}</small></button>`;
        }).join('')}</div>
      </div>
      <div class="touch-actions-row">
        ${test.fini ? '<button class="btn btn-success btn-lg" type="button" data-act="fermerTest">Voir les résultats</button>' : `
        <button class="btn btn-secondary btn-lg" type="button" data-act="pauseTest" id="animPause"></button>
        <button class="btn btn-danger btn-lg" type="button" data-act="stopTest">Arrêter le test</button>`}
      </div>`;
    majTest();
  }
  function majTest() {
    if (!test || !$('animClock')) return;
    if (test.t < 0) {
      $('animClock').textContent = `${Math.min(3, Math.ceil(-test.t))}`;
      $('animVague').textContent = 'Préparez-vous';
    } else {
      const i = stadeLuc(test.debuts, test.t);
      $('animClock').textContent = `Palier ${i}`;
      $('animVague').textContent = `${paliers[i].vitesseKmh} km/h · ${clock(test.t)}`;
    }
    if ($('animPause')) $('animPause').textContent = test.pause ? '▶ Reprendre' : '⏸ Pause';
  }

  /* ---------- Vues ---------- */
  let onglet = 'seances';
  function rendre() {
    const plein = Boolean(live || test);
    $('animHome').hidden = plein;
    $('animLive').hidden = !plein;
    if (plein) window.scrollTo({ top: 0, behavior: 'instant' });
    if (live) { rendreSeance(); return; }
    if (test) { rendreTestLive(); return; }
    document.querySelectorAll('[data-anim-tab]').forEach((b) => {
      const on = b.dataset.animTab === onglet;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    $('animBody').innerHTML = { seances: vueSeances, groupe: vueGroupe, test: vueTest, progres: vueProgres }[onglet]();
  }

  function resumeCourse(c) {
    const a = c.ajustement ? `, plot ${c.ajustement > 0 ? '+' : '−'}${Math.abs(c.ajustement)} m` : '';
    return `${c.series > 1 ? `${c.series} × ` : ''}${c.min} min${a}`;
  }
  function vueSeances() {
    const rep = data.live && cfg.seances.some((s) => s.semaine === data.live.semaine && !s.test)
      ? `<div class="card anim-reprise"><strong>Séance ${data.live.semaine} interrompue</strong><div class="touch-actions-row"><button class="btn btn-primary" type="button" data-act="reprendre">Reprendre</button><button class="btn btn-ghost" type="button" data-act="oublier">Oublier</button></div></div>` : '';
    return rep + cfg.seances.map((s) => {
      const fait = data.faites[s.semaine];
      let detail = 'Deux vagues, puis circuit B sans forcer';
      if (!s.test) {
        const min = Math.round(construire(s).reduce((a, e) => a + e.dur, 0) / 60);
        detail = `${min} min · ${resumeCourse(s.course)} · Circuit ${s.circuit} · ${cfg.jeux[s.jeu].nom}`;
      }
      return `<article class="card anim-seance"><div><strong>${s.semaine}. ${esc(s.nom)}</strong>${fait ? ' <span class="badge badge-emerald">Faite</span>' : ''}<p class="muted">${esc(detail)}</p></div>
        <button class="btn ${s.test ? 'btn-secondary' : 'btn-primary'}" type="button" ${s.test ? 'data-act="ouvrirTest"' : `data-seance="${s.semaine}"`} aria-label="${s.test ? 'Ouvrir' : 'Lancer'} la séance ${s.semaine}">${s.test ? 'Ouvrir' : '▶ Lancer'}</button></article>`;
    }).join('');
  }

  const champPalier = (p, cle) => `<input type="number" inputmode="decimal" min="0" max="21" step="0.25" data-champ="${cle}" value="${p[cle] ?? ''}" aria-label="Palier semaine ${cle === 's2' ? 2 : 12} de ${esc(p.nom)}" placeholder="–" />`;
  function vueGroupe() {
    return `<div class="card">
        <form id="animAjout" class="anim-ajout"><label class="field"><span>Prénoms, séparés par des virgules</span><input id="animNoms" type="text" autocomplete="off" placeholder="Léa, Marc, Samir" /></label><button class="btn btn-primary" type="submit">Ajouter</button></form>
        <p class="muted">${data.participants.length} personne(s). Plot = palier + ${cfg.regle.metresAjoutes} m. Écris 6.5 pour 6 paliers et demi.</p>
      </div>
      ${data.participants.map((p) => {
        const g = groupeDe(p);
        return `<article class="card anim-pers ${g ? `g-${g.id}` : ''}" data-id="${esc(p.id)}">
          <div class="anim-row"><strong>${esc(p.nom)}</strong><span>${g ? `${g.label} · <strong>${plotDe(p)} m</strong>` : 'Palier inconnu'}</span></div>
          <div class="anim-champs">
            <label>Palier ${champPalier(p, 's2')}</label>
            <label>Vague <select data-champ="vague"><option value="1" ${p.vague === 1 ? 'selected' : ''}>1</option><option value="2" ${p.vague === 2 ? 'selected' : ''}>2</option></select></label>
            <label class="anim-coche"><input type="checkbox" data-champ="test" ${p.test ? 'checked' : ''} /> Fait le test</label>
            <button class="btn btn-sm btn-danger" type="button" data-suppr="${esc(p.id)}" aria-label="Retirer ${esc(p.nom)}">✕</button>
          </div></article>`;
      }).join('')}
      <div class="card"><strong>Sauvegarde</strong><p class="muted">Les données restent sur cet appareil. Exporte-les pour changer de téléphone.</p>
        <div class="touch-actions-row"><button class="btn btn-secondary" type="button" data-act="exporter">⬇️ Exporter</button><label class="btn btn-secondary">⬆️ Importer<input type="file" id="animImport" accept="application/json,.json" hidden /></label></div></div>`;
  }

  function vueTest() {
    const noms = (v) => data.participants.filter((p) => p.test && p.vague === v).map((p) => esc(p.nom)).join(', ') || 'personne';
    const bloc = (cle, sem) => `<div class="card"><h3>Test semaine ${sem}</h3><div class="touch-actions-row">
      <button class="btn btn-primary btn-lg" type="button" data-test="${cle}" data-vague="1">▶ Vague 1</button>
      <button class="btn btn-primary btn-lg" type="button" data-test="${cle}" data-vague="2">▶ Vague 2</button></div></div>`;
    return `<div class="card"><strong>Avant de lancer</strong><p class="muted">Aptitude médicale à jour, échauffement fait, plots à 20 m, son au maximum. Une enceinte Bluetooth aide beaucoup.</p>
      <p><strong>Vague 1 :</strong> ${noms(1)}<br><strong>Vague 2 :</strong> ${noms(2)}</p></div>${bloc('s2', 2)}${bloc('s12', 12)}`;
  }

  function vueProgres() {
    if (!data.participants.length) return '<div class="card"><p class="muted">Ajoute ton groupe pour suivre les progrès.</p></div>';
    const deux = data.participants.filter((p) => p.s2 != null && p.s12 != null);
    const moy = deux.length ? deux.reduce((a, p) => a + p.s12 - p.s2, 0) / deux.length : null;
    const signe = (d) => `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(2).replace(/\.?0+$/, '').replace('.', ',') || '0'}`;
    return `<div class="card"><p>${moy == null ? 'Les progrès s’afficheront après le test de la semaine 12.' : `Progrès moyen : <strong>${signe(moy)} palier</strong>, sur ${deux.length} personne(s).`}</p>
      <div class="table-wrap"><table class="data-table"><thead><tr><th>Prénom</th><th>Sem. 2</th><th>Sem. 12</th><th>Écart</th></tr></thead><tbody>
      ${data.participants.map((p) => `<tr><td>${esc(p.nom)}</td><td>${label(p.s2)}</td><td>${label(p.s12)}</td><td>${p.s2 != null && p.s12 != null ? signe(p.s12 - p.s2) : '–'}</td></tr>`).join('')}
      </tbody></table></div><p class="muted">Compare chacun à lui-même. Ne montre pas ce tableau au groupe sans accord.</p></div>`;
  }

  /* ---------- Événements ---------- */
  function exporter() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `groupe-luc-leger-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const actions = {
    prec: () => allerA(live.t > 3 ? live.idx : Math.max(0, live.idx - 1)),
    suiv: () => allerA(live.idx + 1),
    pause: pauseSeance,
    quitter: async () => { if (await demander('Quitter la séance ? Tu pourras la reprendre.') && live) { memoriser(); live = null; horloge(); rendre(); } },
    reprendre: () => lancerSeance(data.live.semaine, data.live),
    oublier: () => { data.live = null; save(); rendre(); },
    ouvrirTest: () => { onglet = 'test'; rendre(); },
    pauseTest: () => { test.pause = !test.pause; test.last = performance.now(); horloge(); majTest(); },
    stopTest: async () => {
      if (!await demander('Arrêter le test ? Ceux qui courent encore n’auront pas de résultat.') || !test || test.fini) return;
      test = null; horloge(); onglet = 'progres'; rendre();
    },
    fermerTest: () => { data.faites[test.cle === 's2' ? 2 : 12] = new Date().toISOString().slice(0, 10); save(); test = null; onglet = 'progres'; rendre(); },
    exporter
  };

  function brancher() {
    const vue = $('view-animateur');
    vue.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      const d = b.dataset;
      if (d.act) actions[d.act]();
      else if (d.animTab) { onglet = d.animTab; rendre(); }
      else if (d.seance) {
        if (!data.live || await demander('Une séance est interrompue. En lancer une autre l’effacera.')) lancerSeance(Number(d.seance));
      } else if (d.test) lancerTest(d.test, Number(d.vague));
      else if (d.stop) basculer(d.stop);
      else if (d.suppr) {
        const p = data.participants.find((x) => x.id === d.suppr);
        if (await demander(`Retirer ${p.nom} et ses résultats ?`)) { data.participants = data.participants.filter((x) => x !== p); save(); rendre(); }
      }
    });
    vue.addEventListener('submit', (ev) => {
      ev.preventDefault();
      const noms = $('animNoms').value.split(/[,;\n]/).map((n) => n.trim()).filter(Boolean);
      noms.forEach((nom) => data.participants.push(cleanParticipant({ nom, vague: (data.participants.length % 2) + 1 })));
      save();
      rendre();
    });
    vue.addEventListener('change', (ev) => {
      const el = ev.target;
      if (el.id === 'animImport') { importer(el); return; }
      const carte = el.closest('[data-id]');
      if (!carte || !el.dataset.champ) return;
      const p = data.participants.find((x) => x.id === carte.dataset.id);
      const c = el.dataset.champ;
      if (c === 'vague') p.vague = Number(el.value);
      else if (c === 'test') p.test = el.checked;
      else {
        const v = el.value === '' ? null : Number(el.value);
        if (v != null && !(v >= 0 && v <= 21)) { toast('Le palier doit être entre 0 et 21.'); rendre(); return; }
        p[c] = v;
      }
      save();
      rendre();
    });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && actif()) garderAllume(); });
  }
  async function importer(el) {
    try {
      const d = cleanData(JSON.parse(await el.files[0].text()));
      if (data.participants.length && !await demander('Remplacer le groupe actuel par ce fichier ?')) return;
      data = d;
      save();
      toast('Groupe importé.');
    } catch (_) { toast('Fichier non reconnu.'); }
    rendre();
  }

  async function init() {
    load();
    try {
      const [a, e] = await Promise.all(['animateur', 'epreuves'].map((f) => fetch(`./data/${f}.json`).then((r) => r.json())));
      cfg = a;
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
