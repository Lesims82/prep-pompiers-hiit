/**
 * app.js — Application complète Prépa Pompiers & HIIT (PWA 100 % hors ligne)
 * ES6+ Vanilla JS, stockage localStorage, graphiques SVG natifs, timers haute précision.
 */

(() => {
  'use strict';

  const STORAGE_KEY = 'prep_pompiers_hiit_state_v1';

  const DB = {
    epreuves: null,
    hiit: null,
    programmes: null
  };

  let state = null;
  let toastTimer = null;

  // États des modules temps réel
  const luc = {
    mode: 'officiel',
    running: false,
    paused: false,
    rafId: null,
    stageIdx: 0,
    shuttleIdx: 0,
    totalElapsedSec: 0,
    stageElapsedSec: 0,
    shuttleElapsedSec: 0,
    lastTickMs: 0,
    countdownActive: false,
    countdownSec: 3,
    autoStopStage: null,
    paceMode: 'progressif'
  };

  const trac = {
    currentReps: 0,
    sets: [],
    restTimerId: null,
    restRemainingSec: 0
  };

  const gain = {
    running: false,
    rafId: null,
    startMs: 0,
    elapsedSec: 0,
    lastMilestone: 0,
    pendingSaveSec: null
  };

  const parc = {
    running: false,
    rafId: null,
    startMs: 0,
    elapsedSec: 0,
    presetId: 'spp_robustesse',
    ateliers: [],
    splits: [],
    penalties: []
  };

  const hiit = {
    generatedWorkout: null,
    activeWorkout: null,
    running: false,
    paused: false,
    timerId: null,
    phase: 'prep', // prep | work | rest | done
    roundIdx: 0,
    exIdx: 0,
    phaseDurationSec: 5,
    remainingSec: 5,
    lastTickMs: 0,
    variantChoice: {}, // exId -> 'facile' | 'standard' | 'difficile'
    lastCountdownSpoken: null
  };

  const rpeCtx = {
    selected: 6,
    onConfirm: null
  };

  /* ==================== UTILITAIRES ==================== */
  const $ = (id) => document.getElementById(id);
  const esc = (str) => String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  function uid(prefix = 'id') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function formatClock(sec, showTenths = false) {
    const safe = Math.max(0, Number(sec) || 0);
    const m = Math.floor(safe / 60);
    const s = Math.floor(safe % 60);
    const base = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    if (!showTenths) return base;
    const tenths = Math.floor((safe - Math.floor(safe)) * 10);
    return `${base}.${tenths}`;
  }

  function formatDateShort(iso) {
    try {
      return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
    } catch {
      return '';
    }
  }

  function formatPalierLabel(val) {
    const p = Math.floor(val);
    const frac = Math.round((val - p) * 60);
    const q = Math.floor(frac / 15) * 15;
    return `${p}P${String(q).padStart(2, '0')}`;
  }

  function showToast(message) {
    const el = $('toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  function getActiveProfile() {
    if (!state.profiles.length) return null;
    return state.profiles.find((p) => p.id === state.activeProfileId) || state.profiles[0];
  }

  /* ==================== PERSISTANCE LOCALSTORAGE ==================== */
  function createDefaultProfile() {
    return {
      id: uid('prof'),
      name: 'Prépa',
      age: 25,
      sex: 'H',
      level: 'intermediaire',
      status: 'spp',
      examDate: '',
      targets: {
        luc: 12,
        tractions: 12,
        gainage: 180,
        parcours: 240
      },
      records: {
        luc: null,
        tractions: null,
        gainage: null,
        parcours: null
      },
      history: [],
      weeklyPlan: {
        weekStart: new Date().toISOString().slice(0, 10),
        completed: {}
      },
      customHiits: []
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
          state = parsed;
          let migrated = false;
          if (!state.version || state.version === '1.0.0') {
            state.profiles.forEach((p) => {
              if (p.name === 'Candidat SPP') {
                p.name = 'Prépa';
                migrated = true;
              }
            });
            if (!state.themeUserChosen) {
              state.theme = 'light';
              migrated = true;
            }
            state.version = '1.1.0';
            migrated = true;
          }
          if (migrated) saveState();
          return;
        }
      }
    } catch (e) {
      console.warn('Reset état local suite à lecture impossible', e);
    }
    const def = createDefaultProfile();
    state = {
      version: '1.1.0',
      theme: 'light',
      themeUserChosen: false,
      muted: false,
      voiceEnabled: true,
      activeProfileId: def.id,
      profiles: [def]
    };
    saveState();
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      showToast('Attention : espace de stockage local plein.');
    }
  }

  function addHistoryEntry(profile, entry) {
    profile.history.unshift({
      id: uid('hist'),
      date: new Date().toISOString(),
      ...entry
    });
    if (profile.history.length > 300) {
      profile.history = profile.history.slice(0, 300);
    }
    recomputeRecords(profile);
    saveState();
  }

  function recomputeRecords(profile) {
    const lucs = profile.history.filter((h) => h.type === 'luc_leger').map((h) => h.value);
    const tracs = profile.history.filter((h) => h.type === 'tractions').map((h) => h.maxSet ?? h.value);
    const gains = profile.history.filter((h) => h.type === 'gainage').map((h) => h.value);
    const parcs = profile.history.filter((h) => h.type === 'parcours').map((h) => h.netSec ?? h.value);

    if (lucs.length) profile.records.luc = Math.max(...lucs);
    if (tracs.length) profile.records.tractions = Math.max(...tracs);
    if (gains.length) profile.records.gainage = Math.max(...gains);
    if (parcs.length) profile.records.parcours = Math.min(...parcs);
  }

  /* ==================== CALCULS SCIENTIFIQUES (LIVRES) ==================== */
  function estimateLucMetrics(stageDecimal, age = 25, sex = 'H') {
    const paliers = DB.epreuves.lucLeger.paliers;
    const clamped = Math.max(0, Math.min(20, stageDecimal));
    const baseIdx = Math.min(paliers.length - 1, Math.floor(clamped));
    const speed = 8.0 + clamped * 0.5;
    const vmaPiste = +(speed + 1.0).toFixed(1);
    // Formule Léger & coll. (1982) pour jeunes (<18 ans) et formule adulte standard
    let vo2;
    if (age < 18) {
      vo2 = 31.025 + 3.238 * speed - 3.248 * age + 0.1536 * speed * age;
    } else {
      vo2 = 6 * speed - 27.4;
    }
    vo2 = Math.max(20, Math.round(vo2 * 10) / 10);

    // Note officielle SPP sur 20
    let noteSPP = 0;
    const field = sex === 'F' ? 'femmeVal' : 'hommeVal';
    for (const row of DB.epreuves.lucLeger.baremeSPP) {
      if (clamped >= row[field]) {
        noteSPP = row.note;
        break;
      }
    }
    return {
      palier: Math.floor(clamped),
      exactLabel: formatPalierLabel(clamped),
      speed: +speed.toFixed(1),
      vmaPiste,
      vo2,
      noteSPP,
      eliminatoire: noteSPP < DB.epreuves.lucLeger.noteEliminatoireSPP,
      stageInfo: paliers[baseIdx]
    };
  }

  /* ==================== NAVIGATION & THÈME ==================== */
  function navigateTo(viewName, subTab = null) {
    document.querySelectorAll('.view').forEach((v) => {
      v.classList.toggle('active', v.dataset.view === viewName);
    });
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.nav === viewName);
    });

    if (viewName === 'epreuves' && subTab) {
      switchEpreuveTab(subTab);
    }

    if (viewName === 'dashboard') renderDashboard();
    if (viewName === 'profils') renderProfilesView();
    if (viewName === 'epreuves') {
      renderTractionsMeta();
      renderGainageMeta();
      renderParcoursMeta();
    }
    if (viewName === 'hiit') renderHiitCatalog();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function switchEpreuveTab(tab) {
    document.querySelectorAll('.subnav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.epreuveTab === tab);
    });
    document.querySelectorAll('.epreuve-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `panel-${tab}`);
    });
  }

  function applySettingsUI() {
    document.documentElement.setAttribute('data-theme', state.theme || 'light');
    $('btnThemeToggle').textContent = (state.theme || 'light') === 'light' ? '☀️' : '🌙';
    window.AudioEngine.setMuted(state.muted);
    window.AudioEngine.setVoiceEnabled(state.voiceEnabled);
    $('btnAudioToggle').textContent = state.muted ? '🔇' : '🔊';
    $('btnAudioToggle').classList.toggle('is-off', state.muted);
    $('btnVoiceToggle').classList.toggle('is-off', !state.voiceEnabled || state.muted);

    const profile = getActiveProfile();
    if (profile) {
      $('headerProfileName').textContent = profile.name;
    }
  }

  function updateOnlineStatus() {
    const badge = $('offlineBadge');
    if (navigator.onLine) {
      badge.textContent = 'Prêt hors ligne';
      badge.classList.remove('offline');
    } else {
      badge.textContent = 'Mode hors ligne actif';
      badge.classList.add('offline');
    }
  }

  /* ==================== TABLEAU DE BORD & GRAPHIQUES SVG ==================== */
  function renderDashboard() {
    const profile = getActiveProfile();
    if (!profile) return;

    const lvl = DB.programmes.niveaux[profile.level] || DB.programmes.niveaux.intermediaire;
    const stat = DB.programmes.statuts[profile.status] || DB.programmes.statuts.grand_public;

    $('dashStatusBadge').textContent = stat.label;
    $('dashLevelBadge').textContent = lvl.label;
    $('dashGreeting').textContent = `Prêt pour l'entraînement, ${profile.name} ?`;
    $('dashAdvice').textContent = `${stat.conseil} (${lvl.resume})`;

    // Compte à rebours épreuve
    const cdEl = $('dashCountdown');
    if (profile.examDate) {
      const diffDays = Math.ceil((new Date(profile.examDate) - new Date()) / (1000 * 60 * 60 * 24));
      cdEl.hidden = false;
      cdEl.textContent = diffDays > 0 ? `Épreuve : J-${diffDays}` : (diffDays === 0 ? "Jour J !" : `Épreuve passée (J+${Math.abs(diffDays)})`);
    } else {
      cdEl.hidden = true;
    }

    // KPIs
    const rec = profile.records;
    const tgt = profile.targets;

    $('kpiLucVal').textContent = rec.luc != null ? formatPalierLabel(rec.luc) : '--';
    $('kpiLucMeta').textContent = `Cible : Palier ${tgt.luc}`;
    $('kpiLucBar').style.width = `${rec.luc != null ? Math.min(100, Math.round((rec.luc / tgt.luc) * 100)) : 0}%`;

    $('kpiTracVal').textContent = rec.tractions != null ? `${rec.tractions} reps` : '--';
    $('kpiTracMeta').textContent = `Cible : ${tgt.tractions} reps`;
    $('kpiTracBar').style.width = `${rec.tractions != null ? Math.min(100, Math.round((rec.tractions / tgt.tractions) * 100)) : 0}%`;

    $('kpiGainVal').textContent = rec.gainage != null ? formatClock(rec.gainage) : '--';
    $('kpiGainMeta').textContent = `Cible : ${formatClock(tgt.gainage)}`;
    $('kpiGainBar').style.width = `${rec.gainage != null ? Math.min(100, Math.round((rec.gainage / tgt.gainage) * 100)) : 0}%`;

    $('kpiParcVal').textContent = rec.parcours != null ? formatClock(rec.parcours) : '--';
    $('kpiParcMeta').textContent = `Cible : ≤ ${formatClock(tgt.parcours)}`;
    const parcPct = rec.parcours != null ? Math.min(100, Math.round((tgt.parcours / Math.max(1, rec.parcours)) * 100)) : 0;
    $('kpiParcBar').style.width = `${parcPct}%`;

    renderWeeklyPlan(profile);
    renderAllCharts(profile);
    renderHistoryList(profile);
  }

  function renderWeeklyPlan(profile) {
    const plan = DB.programmes.plansHebdomadaires[profile.level] || DB.programmes.plansHebdomadaires.intermediaire;
    const completed = profile.weeklyPlan?.completed || {};
    const listEl = $('weeklyPlanList');
    const lvl = DB.programmes.niveaux[profile.level];

    $('planWeekSubtitle').textContent = `${lvl.label} • RPE cible ${lvl.rpeCible} • Progression max +${lvl.progressionVolumeMaxPct} % / sem.`;

    let doneCount = 0;
    let rpeSum = 0;
    let rpeCount = 0;

    listEl.innerHTML = plan.map((day, idx) => {
      const doneInfo = completed[idx];
      if (doneInfo) {
        doneCount++;
        if (doneInfo.rpe) {
          rpeSum += doneInfo.rpe;
          rpeCount++;
        }
      }
      return `
        <div class="plan-day-row ${doneInfo ? 'is-done' : ''}">
          <div class="plan-day-left">
            <button class="plan-check-btn" type="button" data-plan-idx="${idx}" aria-label="Valider ${esc(day.jour)}">
              ${doneInfo ? '✓' : ''}
            </button>
            <div>
              <div class="plan-day-title">${esc(day.jour)} — ${esc(day.titre)} ${day.dureeMin ? `<span class="muted">(${day.dureeMin} min)</span>` : ''}</div>
              <div class="plan-day-desc">${esc(day.details)}</div>
              ${doneInfo ? `<div class="history-sub">Validé • RPE ${doneInfo.rpe}/10 ${doneInfo.note ? `— ${esc(doneInfo.note)}` : ''}</div>` : ''}
            </div>
          </div>
          <div class="plan-day-actions">
            ${day.module !== 'dashboard' ? `<button class="btn btn-sm btn-secondary" type="button" data-plan-launch="${esc(day.module)}">Ouvrir</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    $('weekDoneText').textContent = `${doneCount} / ${plan.length} jours validés`;
    $('weekRpeAvg').textContent = rpeCount ? `RPE moyen : ${(rpeSum / rpeCount).toFixed(1)} / 10` : 'RPE moyen : --';

    listEl.querySelectorAll('[data-plan-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.planIdx);
        if (profile.weeklyPlan.completed[idx]) {
          delete profile.weeklyPlan.completed[idx];
          saveState();
          renderWeeklyPlan(profile);
          showToast('Séance décochée.');
        } else {
          const day = plan[idx];
          openRpeModal(`${day.jour} — ${day.titre}`, (rpe, note) => {
            profile.weeklyPlan.completed[idx] = {
              date: new Date().toISOString(),
              rpe,
              note
            };
            saveState();
            renderWeeklyPlan(profile);
            showToast(`Séance validée (RPE ${rpe}/10) !`);
          });
        }
      });
    });

    listEl.querySelectorAll('[data-plan-launch]').forEach((btn) => {
      btn.addEventListener('click', () => navigateTo(btn.dataset.planLaunch));
    });
  }

  function renderSvgChart(containerId, points, options = {}) {
    const el = $(containerId);
    if (!points.length) {
      el.innerHTML = `<div class="chart-empty">Aucune donnée enregistrée.<br>Effectuez un test pour voir votre courbe.</div>`;
      return;
    }

    const w = 360;
    const h = 155;
    const padL = 38;
    const padR = 16;
    const padT = 16;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const vals = points.map((p) => p.y);
    if (options.target != null) vals.push(options.target);
    let minY = Math.min(...vals);
    let maxY = Math.max(...vals);
    if (minY === maxY) {
      minY = Math.max(0, minY - 2);
      maxY = maxY + 2;
    } else {
      const margin = (maxY - minY) * 0.14;
      minY = Math.max(0, minY - margin);
      maxY = maxY + margin;
    }

    const mapX = (i) => points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
    const mapY = (val) => padT + plotH - ((val - minY) / (maxY - minY)) * plotH;

    const coords = points.map((p, i) => ({ x: mapX(i), y: mapY(p.y), raw: p }));
    const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

    const color = options.color || '#e63946';
    const gradId = `grad_${containerId}`;
    const targetY = options.target != null ? mapY(options.target) : null;
    const fmt = options.format || ((v) => String(Math.round(v * 10) / 10));
    const isLight = (state.theme || 'light') === 'light';
    const axisStroke = isLight ? '#cbd5e1' : '#334155';
    const labelFill = isLight ? '#475569' : '#94a3b8';
    const targetColor = isLight ? '#b45309' : '#fbbf24';
    const dotStroke = isLight ? '#ffffff' : '#0b0f17';

    el.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(options.label || 'Graphique progression')}">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${color}" stop-opacity="0.35"/>
            <stop offset="100%" stop-color="${color}" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="${axisStroke}" stroke-width="1"/>
        <line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="${axisStroke}" stroke-width="1"/>
        <text x="${padL - 6}" y="${padT + 4}" text-anchor="end" font-size="10" fill="${labelFill}">${esc(fmt(maxY))}</text>
        <text x="${padL - 6}" y="${padT + plotH}" text-anchor="end" font-size="10" fill="${labelFill}">${esc(fmt(minY))}</text>
        ${targetY != null ? `
          <line x1="${padL}" y1="${targetY.toFixed(1)}" x2="${w - padR}" y2="${targetY.toFixed(1)}" stroke="${targetColor}" stroke-width="1.3" stroke-dasharray="4 4"/>
          <text x="${w - padR}" y="${Math.max(11, targetY - 4).toFixed(1)}" text-anchor="end" font-size="9.5" fill="${targetColor}">Cible ${esc(fmt(options.target))}</text>
        ` : ''}
        ${coords.length > 1 ? `<path d="${areaPath}" fill="url(#${gradId})"/>` : ''}
        ${coords.length > 1 ? `<path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
        ${coords.map((c) => `
          <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.3" fill="${color}" stroke="${dotStroke}" stroke-width="1.5">
            <title>${esc(c.raw.label)} : ${esc(fmt(c.raw.y))}</title>
          </circle>
        `).join('')}
        ${coords.filter((_, i) => i === 0 || i === coords.length - 1 || coords.length <= 5).map((c) => `
          <text x="${c.x.toFixed(1)}" y="${h - 7}" text-anchor="middle" font-size="9.5" fill="${labelFill}">${esc(c.raw.label)}</text>
        `).join('')}
      </svg>
    `;
  }

  function renderAllCharts(profile) {
    const getSeries = (type, extractor) => profile.history
      .filter((h) => h.type === type)
      .slice(0, 14)
      .reverse()
      .map((h) => ({ y: extractor(h), label: formatDateShort(h.date) }));

    const lucPts = getSeries('luc_leger', (h) => h.value);
    const tracPts = getSeries('tractions', (h) => h.maxSet ?? h.value);
    const gainPts = getSeries('gainage', (h) => h.value);
    const parcPts = getSeries('parcours', (h) => h.netSec ?? h.value);

    $('chartLucBest').textContent = profile.records.luc != null ? `PR : ${formatPalierLabel(profile.records.luc)}` : '--';
    $('chartTracBest').textContent = profile.records.tractions != null ? `RM : ${profile.records.tractions}` : '--';
    $('chartGainBest').textContent = profile.records.gainage != null ? `PR : ${formatClock(profile.records.gainage)}` : '--';
    $('chartParcBest').textContent = profile.records.parcours != null ? `PR : ${formatClock(profile.records.parcours)}` : '--';

    renderSvgChart('chartLuc', lucPts, { color: '#e63946', target: profile.targets.luc, format: (v) => `P${v.toFixed(1)}` });
    renderSvgChart('chartTrac', tracPts, { color: '#f59e0b', target: profile.targets.tractions, format: (v) => `${Math.round(v)}` });
    renderSvgChart('chartGain', gainPts, { color: '#10b981', target: profile.targets.gainage, format: (v) => `${Math.round(v)}s` });
    renderSvgChart('chartParc', parcPts, { color: '#06b6d4', target: profile.targets.parcours, format: (v) => formatClock(v) });
  }

  function renderHistoryList(profile) {
    const filter = $('historyFilter').value;
    const items = profile.history.filter((h) => filter === 'all' || h.type === filter).slice(0, 20);
    const el = $('recentHistoryList');
    if (!items.length) {
      el.innerHTML = `<p class="muted">Aucune performance enregistrée dans cette catégorie.</p>`;
      return;
    }

    const icons = { luc_leger: '🏃', tractions: '💪', gainage: '🛡️', parcours: '⏱️', hiit: '⚡' };
    el.innerHTML = items.map((item) => `
      <div class="history-row">
        <div>
          <div class="history-main">${icons[item.type] || '📌'} ${esc(item.title)}</div>
          <div class="history-sub">${formatDateShort(item.date)} • ${esc(item.summary || '')}</div>
        </div>
        <button class="btn btn-sm btn-ghost" type="button" data-del-hist="${esc(item.id)}" aria-label="Supprimer">✕</button>
      </div>
    `).join('');

    el.querySelectorAll('[data-del-hist]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delHist;
        profile.history = profile.history.filter((h) => h.id !== id);
        recomputeRecords(profile);
        saveState();
        renderDashboard();
        showToast('Entrée supprimée.');
      });
    });
  }

  /* ==================== MODULE LUC LÉGER ==================== */
  function initLucLegerUI() {
    const ll = DB.epreuves.lucLeger;
    const startSel = $('lucStartStage');
    const stopSel = $('lucAutoStopStage');

    startSel.innerHTML = ll.paliers.map((p) =>
      `<option value="${p.palier}">Palier ${p.palier} (${p.vitesseKmh.toFixed(1)} km/h)</option>`
    ).join('');

    stopSel.innerHTML = `<option value="none">Manuel (jusqu'à arrêt)</option>` + ll.paliers.slice(1).map((p) =>
      `<option value="${p.palier}">Arrêt fin Palier ${p.palier}</option>`
    ).join('');

    $('lucRulesList').innerHTML = ll.reglesOfficielles.map((r) => `<li>${esc(r)}</li>`).join('');
    $('lucVmaNote').textContent = ll.noteVmaPiste;

    const tbody = $('lucBaremeTable').querySelector('tbody');
    tbody.innerHTML = ll.baremeSPP.map((row) => `
      <tr>
        <td><strong>${row.note} / 20</strong></td>
        <td>${esc(row.hommeLabel)}</td>
        <td>${esc(row.femmeLabel)}</td>
        <td>${row.note < 5 ? '<span class="badge badge-red">Éliminatoire</span>' : (row.note >= 14 ? '<span class="badge badge-emerald">Excellent</span>' : '<span class="badge badge-amber">Validé</span>')}</td>
      </tr>
    `).join('');

    document.querySelectorAll('[data-luc-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (luc.running) return;
        luc.mode = btn.dataset.lucMode;
        document.querySelectorAll('[data-luc-mode]').forEach((b) => b.classList.toggle('active', b === btn));
        $('lucDiscoveryControls').hidden = luc.mode !== 'decouverte';
        resetLucLeger();
      });
    });

    startSel.addEventListener('change', () => { if (!luc.running) resetLucLeger(); });
    $('btnLucStart').addEventListener('click', startLucLeger);
    $('btnLucPause').addEventListener('click', togglePauseLucLeger);
    $('btnLucStopSave').addEventListener('click', stopAndSaveLucLeger);
    $('btnLucReset').addEventListener('click', resetLucLeger);

    $('formLucManual').addEventListener('submit', (e) => {
      e.preventDefault();
      const st = Number($('lucManualStage').value) || 0;
      const sc = Number($('lucManualSec').value) || 0;
      const val = +(st + sc / 60).toFixed(2);
      saveLucResult(val, 'Saisie manuelle');
    });

    resetLucLeger();
  }

  function getLucStageObj(idx) {
    const list = DB.epreuves.lucLeger.paliers;
    return list[Math.max(0, Math.min(list.length - 1, idx))];
  }

  function resetLucLeger() {
    cancelAnimationFrame(luc.rafId);
    luc.running = false;
    luc.paused = false;
    luc.countdownActive = false;
    luc.stageIdx = luc.mode === 'decouverte' ? Number($('lucStartStage').value) || 0 : 0;
    luc.shuttleIdx = 0;
    luc.totalElapsedSec = 0;
    luc.stageElapsedSec = 0;
    luc.shuttleElapsedSec = 0;
    luc.paceMode = $('lucPaceMode').value;
    luc.autoStopStage = $('lucAutoStopStage').value === 'none' ? null : Number($('lucAutoStopStage').value);

    $('btnLucStart').hidden = false;
    $('btnLucStart').textContent = '▶ Démarrer';
    $('btnLucPause').hidden = true;
    $('btnLucStopSave').disabled = true;
    $('lucResultBanner').hidden = true;
    updateLucDisplay();
  }

  function flashLucBox() {
    const box = $('lucGiantBox');
    box.classList.add('flash-beep');
    setTimeout(() => box.classList.remove('flash-beep'), 260);
  }

  function startLucLeger() {
    window.AudioEngine.unlock();
    if (luc.running && luc.paused) {
      togglePauseLucLeger();
      return;
    }
    resetLucLeger();
    luc.running = true;
    luc.countdownActive = true;
    luc.countdownSec = 3;
    luc.lastTickMs = performance.now();

    $('btnLucStart').hidden = true;
    $('btnLucPause').hidden = false;
    $('btnLucPause').textContent = '⏸ Pause';
    $('btnLucStopSave').disabled = false;

    window.AudioEngine.beepCountdown(3);
    $('lucDirectionBadge').textContent = 'PRÉPAREZ-VOUS : 3';
    luc.rafId = requestAnimationFrame(tickLucLeger);
  }

  function togglePauseLucLeger() {
    if (!luc.running) return;
    luc.paused = !luc.paused;
    $('btnLucPause').textContent = luc.paused ? '▶ Reprendre' : '⏸ Pause';
    if (!luc.paused) {
      luc.lastTickMs = performance.now();
      luc.rafId = requestAnimationFrame(tickLucLeger);
    } else {
      cancelAnimationFrame(luc.rafId);
    }
  }

  function tickLucLeger(nowMs) {
    if (!luc.running || luc.paused) return;
    const dt = Math.min(0.25, (nowMs - luc.lastTickMs) / 1000);
    luc.lastTickMs = nowMs;

    if (luc.countdownActive) {
      const prevCeil = Math.ceil(luc.countdownSec);
      luc.countdownSec -= dt;
      const newCeil = Math.ceil(luc.countdownSec);
      if (newCeil < prevCeil && newCeil > 0) {
        window.AudioEngine.beepCountdown(newCeil);
        $('lucDirectionBadge').textContent = `PRÉPAREZ-VOUS : ${newCeil}`;
      }
      if (luc.countdownSec <= 0) {
        luc.countdownActive = false;
        luc.shuttleIdx = 1;
        window.AudioEngine.beepPalier(luc.stageIdx);
        flashLucBox();
      }
      luc.rafId = requestAnimationFrame(tickLucLeger);
      return;
    }

    const stageObj = getLucStageObj(luc.stageIdx);
    luc.totalElapsedSec += dt;
    luc.stageElapsedSec += dt;
    luc.shuttleElapsedSec += dt;

    if (luc.shuttleElapsedSec >= stageObj.tempsNavetteSec) {
      luc.shuttleElapsedSec -= stageObj.tempsNavetteSec;
      luc.shuttleIdx += 1;

      if (luc.shuttleIdx > stageObj.nbNavettes) {
        if (luc.mode === 'decouverte' && luc.autoStopStage !== null && luc.stageIdx >= luc.autoStopStage) {
          stopAndSaveLucLeger();
          return;
        }
        if (luc.mode === 'decouverte' && luc.paceMode === 'fixe') {
          luc.shuttleIdx = 1;
          luc.stageElapsedSec = 0;
          window.AudioEngine.beepPalier(luc.stageIdx);
        } else if (luc.stageIdx < DB.epreuves.lucLeger.paliers.length - 1) {
          luc.stageIdx += 1;
          luc.shuttleIdx = 1;
          luc.stageElapsedSec = 0;
          window.AudioEngine.beepPalier(luc.stageIdx);
        } else {
          stopAndSaveLucLeger();
          return;
        }
      } else {
        window.AudioEngine.beepNavette();
      }
      flashLucBox();
    }

    updateLucDisplay();
    luc.rafId = requestAnimationFrame(tickLucLeger);
  }

  function updateLucDisplay() {
    const stageObj = getLucStageObj(luc.stageIdx);
    const rem = Math.max(0, stageObj.tempsNavetteSec - luc.shuttleElapsedSec);
    const pct = Math.min(100, (luc.shuttleElapsedSec / stageObj.tempsNavetteSec) * 100);
    const exactDec = luc.stageIdx + Math.min(0.99, luc.stageElapsedSec / 60);

    $('lucStageDisplay').textContent = stageObj.palier;
    $('lucSpeedDisplay').textContent = stageObj.vitesseKmh.toFixed(1);
    $('lucShuttleMeta').textContent = `Navette ${luc.shuttleIdx} / ${stageObj.nbNavettes}`;
    $('lucNextBeepSec').textContent = `${rem.toFixed(1)} s`;
    $('lucBeepProgress').style.width = `${pct.toFixed(1)}%`;
    $('lucTotalClock').textContent = formatClock(luc.totalElapsedSec);
    $('lucExactLabel').textContent = formatPalierLabel(exactDec);
    $('lucVmaLive').textContent = `${stageObj.vmaPisteKmh.toFixed(1)} km/h`;

    if (luc.running && !luc.countdownActive) {
      const isAller = luc.shuttleIdx % 2 === 1;
      $('lucDirectionBadge').textContent = isAller ? 'ALLER → 20 M' : '← RETOUR 20 M';
    } else if (!luc.running) {
      $('lucDirectionBadge').textContent = 'PRÊT — 20 M';
    }
  }

  function stopAndSaveLucLeger() {
    cancelAnimationFrame(luc.rafId);
    const exactVal = +(luc.stageIdx + Math.min(0.75, Math.floor(luc.stageElapsedSec / 15) * 0.25)).toFixed(2);
    luc.running = false;
    luc.paused = false;
    $('btnLucStart').hidden = false;
    $('btnLucPause').hidden = true;
    $('btnLucStopSave').disabled = true;
    window.AudioEngine.beepFinish('Test terminé');
    saveLucResult(exactVal, luc.mode === 'decouverte' ? 'Mode découverte' : 'Test officiel');
  }

  function saveLucResult(exactVal, sourceLabel) {
    const profile = getActiveProfile();
    const m = estimateLucMetrics(exactVal, profile.age, profile.sex);

    addHistoryEntry(profile, {
      type: 'luc_leger',
      value: exactVal,
      title: `Luc Léger — Palier ${m.exactLabel}`,
      summary: `${m.speed} km/h • VMA piste est. ${m.vmaPiste} km/h • Note SPP (${profile.sex}) : ${m.noteSPP}/20 (${sourceLabel})`
    });

    const banner = $('lucResultBanner');
    banner.hidden = false;
    banner.classList.toggle('is-warn', m.eliminatoire);
    banner.innerHTML = `
      Résultat enregistré : <strong>Palier ${esc(m.exactLabel)}</strong> (${m.speed} km/h) •
      VMA piste est. <strong>${m.vmaPiste} km/h</strong> • VO2max est. <strong>${m.vo2} ml/min/kg</strong> •
      Barème SPP (${esc(profile.sex)}) : <strong>${m.noteSPP} / 20</strong>
      ${m.eliminatoire ? ' — ⚠️ Sous le seuil éliminatoire (5/20)' : ' — ✅ Validé'}
    `;
    showToast(`Luc Léger ${m.exactLabel} enregistré !`);
  }

  /* ==================== MODULE TRACTIONS ==================== */
  function initTractionsUI() {
    const tData = DB.epreuves.tractions;
    const sel = $('tracVariantSelect');
    sel.innerHTML = tData.variantes.map((v) =>
      `<option value="${esc(v.id)}">${esc(v.nom)}</option>`
    ).join('');

    $('tracMethodsList').innerHTML = tData.methodes.map((m) => `
      <div class="callout-info"><strong>${esc(m.nom)} :</strong> ${esc(m.description)}</div>
    `).join('');

    const updateVariantInfo = () => {
      const v = tData.variantes.find((x) => x.id === sel.value) || tData.variantes[0];
      $('tracVariantCue').innerHTML = `<strong>Consigne :</strong> ${esc(v.consigne)}<br><span class="muted">Progression : ${esc(v.progression)}</span>`;
      $('tracWeightField').hidden = v.id !== 'lestees';
      $('tracCounterLabel').textContent = v.unite === 'sec' ? 'SÉRIE EN COURS (SECONDES)' : 'SÉRIE EN COURS (RÉPÉTITIONS)';
    };

    sel.addEventListener('change', updateVariantInfo);
    updateVariantInfo();

    $('btnTracPlus').addEventListener('click', () => {
      window.AudioEngine.unlock();
      window.AudioEngine.beepLap();
      trac.currentReps += 1;
      $('tracCurrentReps').textContent = trac.currentReps;
    });

    $('btnTracMinus').addEventListener('click', () => {
      if (trac.currentReps > 0) {
        trac.currentReps -= 1;
        $('tracCurrentReps').textContent = trac.currentReps;
      }
    });

    $('btnTracFinishSet').addEventListener('click', () => {
      if (trac.currentReps <= 0) {
        showToast('Ajoutez au moins 1 répétition avant de valider la série.');
        return;
      }
      const v = tData.variantes.find((x) => x.id === sel.value) || tData.variantes[0];
      const weight = v.id === 'lestees' ? Number($('tracWeightKg').value) || 0 : 0;
      trac.sets.push({ reps: trac.currentReps, variant: v.nom, weight });
      trac.currentReps = 0;
      $('tracCurrentReps').textContent = '0';
      $('btnTracSaveSession').disabled = false;
      renderTracSets();
      startTracRestTimer(Number($('tracRestDuration').value) || 90);
    });

    $('btnTracRestAdd').addEventListener('click', () => {
      trac.restRemainingSec += 15;
      $('tracRestClock').textContent = formatClock(trac.restRemainingSec);
    });

    $('btnTracRestSkip').addEventListener('click', stopTracRestTimer);

    $('btnTracSaveSession').addEventListener('click', () => {
      if (!trac.sets.length) return;
      const profile = getActiveProfile();
      const total = trac.sets.reduce((acc, s) => acc + s.reps, 0);
      const maxSet = Math.max(...trac.sets.map((s) => s.reps));
      const v = tData.variantes.find((x) => x.id === sel.value) || tData.variantes[0];
      const weight = v.id === 'lestees' ? Number($('tracWeightKg').value) || 0 : 0;

      addHistoryEntry(profile, {
        type: 'tractions',
        value: total,
        maxSet,
        sets: [...trac.sets],
        variant: v.id,
        title: `Tractions (${v.nom}${weight ? ` +${weight} kg` : ''})`,
        summary: `${trac.sets.length} séries • Max : ${maxSet} • Volume total : ${total}`
      });

      trac.sets = [];
      $('btnTracSaveSession').disabled = true;
      stopTracRestTimer();
      renderTracSets();
      renderTractionsMeta();
      showToast(`Séance tractions enregistrée (Max ${maxSet}, Volume ${total}) !`);
    });
  }

  function renderTracSets() {
    $('tracSetsList').innerHTML = trac.sets.map((s, i) =>
      `<span class="set-chip">Série ${i + 1} : <strong>${s.reps}</strong>${s.weight ? ` (+${s.weight}kg)` : ''}</span>`
    ).join('');
  }

  function startTracRestTimer(seconds) {
    stopTracRestTimer();
    window.AudioEngine.beepRest('Repos');
    trac.restRemainingSec = seconds;
    $('tracRestBanner').hidden = false;
    $('tracRestClock').textContent = formatClock(trac.restRemainingSec);

    trac.restTimerId = setInterval(() => {
      trac.restRemainingSec -= 1;
      $('tracRestClock').textContent = formatClock(Math.max(0, trac.restRemainingSec));
      if (trac.restRemainingSec <= 3 && trac.restRemainingSec > 0) {
        window.AudioEngine.beepCountdown(trac.restRemainingSec);
      }
      if (trac.restRemainingSec <= 0) {
        stopTracRestTimer();
        window.AudioEngine.beepGo('Série suivante');
        showToast('Fin du repos — prêt pour la série suivante !');
      }
    }, 1000);
  }

  function stopTracRestTimer() {
    clearInterval(trac.restTimerId);
    trac.restTimerId = null;
    $('tracRestBanner').hidden = true;
  }

  function renderTractionsMeta() {
    const profile = getActiveProfile();
    if (!profile) return;
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const vol7 = profile.history
      .filter((h) => h.type === 'tractions' && new Date(h.date).getTime() >= weekAgo)
      .reduce((sum, h) => sum + (h.value || 0), 0);

    $('tracStatsSummary').textContent = `RM : ${profile.records.tractions ?? '--'} | Volume 7 j : ${vol7}`;
    $('tracLevelTag').textContent = DB.programmes.niveaux[profile.level]?.label || profile.level;
  }

  /* ==================== MODULE GAINAGE ==================== */
  function initGainageUI() {
    const gData = DB.epreuves.gainage;
    const sel = $('gainVariantSelect');
    sel.innerHTML = gData.variantes.map((v) =>
      `<option value="${esc(v.id)}">${esc(v.nom)}</option>`
    ).join('');

    $('gainPostureChecks').innerHTML = gData.criteresPosture.map((c, idx) => `
      <label class="check-item">
        <input type="checkbox" checked data-posture-idx="${idx}" />
        <span>${esc(c)}</span>
      </label>
    `).join('');

    const updateCue = () => {
      const v = gData.variantes.find((x) => x.id === sel.value) || gData.variantes[0];
      $('gainVariantCue').innerHTML = `<strong>Posture :</strong> ${esc(v.consigne)}`;
      $('gainTargetTag').textContent = `Cible : ${formatClock(v.cibleSec)}`;
    };
    sel.addEventListener('change', updateCue);
    updateCue();

    $('btnGainStart').addEventListener('click', startGainage);
    $('btnGainStop').addEventListener('click', stopGainage);
    $('btnGainReset').addEventListener('click', resetGainage);
    $('btnGainConfirmSave').addEventListener('click', confirmSaveGainage);
  }

  function startGainage() {
    window.AudioEngine.unlock();
    if (gain.running) return;
    gain.running = true;
    gain.pendingSaveSec = null;
    gain.startMs = performance.now() - gain.elapsedSec * 1000;
    $('btnGainStart').disabled = true;
    $('btnGainStop').disabled = false;
    $('btnGainConfirmSave').hidden = true;
    window.AudioEngine.beepGo('Top gainage');
    gain.rafId = requestAnimationFrame(tickGainage);
  }

  function tickGainage(nowMs) {
    if (!gain.running) return;
    gain.elapsedSec = (nowMs - gain.startMs) / 1000;
    const interval = Number($('gainBeepInterval').value) || 0;
    const profile = getActiveProfile();
    const target = profile?.targets?.gainage || 120;

    $('gainClockDisplay').textContent = formatClock(gain.elapsedSec, true);
    $('gainProgressBar').style.width = `${Math.min(100, (gain.elapsedSec / target) * 100).toFixed(1)}%`;

    if (interval > 0) {
      const currentBucket = Math.floor(gain.elapsedSec / interval) * interval;
      if (currentBucket > 0 && currentBucket > gain.lastMilestone) {
        gain.lastMilestone = currentBucket;
        window.AudioEngine.beepMilestone(currentBucket);
      }
      const nextBucket = (Math.floor(gain.elapsedSec / interval) + 1) * interval;
      $('gainMilestoneInfo').textContent = `Prochain bip palier : ${formatClock(nextBucket)}`;
    } else {
      $('gainMilestoneInfo').textContent = 'Bips intermédiaires désactivés';
    }

    gain.rafId = requestAnimationFrame(tickGainage);
  }

  function stopGainage() {
    if (!gain.running) return;
    cancelAnimationFrame(gain.rafId);
    gain.running = false;
    gain.pendingSaveSec = Math.round(gain.elapsedSec);
    $('btnGainStart').disabled = false;
    $('btnGainStop').disabled = true;
    $('btnGainConfirmSave').hidden = false;
    window.AudioEngine.beepFinish('Gainage validé');
    showToast('Vérifiez votre posture ci-dessous puis cliquez sur Enregistrer.');
  }

  function confirmSaveGainage() {
    if (gain.pendingSaveSec == null || gain.pendingSaveSec <= 0) return;
    const profile = getActiveProfile();
    const v = DB.epreuves.gainage.variantes.find((x) => x.id === $('gainVariantSelect').value);
    const checks = Array.from(document.querySelectorAll('[data-posture-idx]'));
    const postureScore = checks.filter((c) => c.checked).length;

    addHistoryEntry(profile, {
      type: 'gainage',
      value: gain.pendingSaveSec,
      postureScore: `${postureScore}/${checks.length}`,
      title: `Gainage — ${v ? v.nom : 'Planche'}`,
      summary: `Durée : ${formatClock(gain.pendingSaveSec)} • Qualité posture : ${postureScore}/${checks.length}`
    });

    showToast(`Gainage ${formatClock(gain.pendingSaveSec)} enregistré !`);
    resetGainage();
    renderGainageMeta();
  }

  function resetGainage() {
    cancelAnimationFrame(gain.rafId);
    gain.running = false;
    gain.elapsedSec = 0;
    gain.lastMilestone = 0;
    gain.pendingSaveSec = null;
    $('gainClockDisplay').textContent = '00:00.0';
    $('gainProgressBar').style.width = '0%';
    $('btnGainStart').disabled = false;
    $('btnGainStop').disabled = true;
    $('btnGainConfirmSave').hidden = true;
    const interval = Number($('gainBeepInterval').value) || 30;
    $('gainMilestoneInfo').textContent = interval ? `Prochain bip palier : ${formatClock(interval)}` : 'Bips désactivés';
  }

  function renderGainageMeta() {
    const profile = getActiveProfile();
    if (!profile) return;
    $('gainStatsSummary').textContent = `Record personnel : ${profile.records.gainage != null ? formatClock(profile.records.gainage) : '--'}`;
  }

  /* ==================== MODULE PARCOURS D'HABILETÉ / ROBUSTESSE ==================== */
  function initParcoursUI() {
    const pData = DB.epreuves.parcours;
    const sel = $('parcPresetSelect');
    sel.innerHTML = pData.presets.map((p) =>
      `<option value="${esc(p.id)}">${esc(p.nom)}</option>`
    ).join('');

    $('parcPenaltyButtons').innerHTML = pData.penalitesTypes.map((pen) => `
      <button type="button" class="penalty-btn" data-pen-id="${esc(pen.id)}">
        +${pen.secondes} s • ${esc(pen.label)}
      </button>
    `).join('');

    $('parcPenaltyButtons').querySelectorAll('[data-pen-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pen = pData.penalitesTypes.find((x) => x.id === btn.dataset.penId);
        if (!pen) return;
        parc.penalties.push({ ...pen });
        window.AudioEngine.beepRest();
        updateParcoursDisplay();
      });
    });

    $('btnParcUndoPenalty').addEventListener('click', () => {
      parc.penalties.pop();
      updateParcoursDisplay();
    });

    sel.addEventListener('change', () => {
      if (parc.running) return;
      loadParcoursPreset(sel.value);
    });

    $('formAddAtelier').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = $('inputNewAtelier').value.trim();
      if (!name) return;
      parc.ateliers.push(name);
      $('inputNewAtelier').value = '';
      renderParcoursAteliers();
    });

    $('btnParcStart').addEventListener('click', startParcours);
    $('btnParcLap').addEventListener('click', recordParcoursLap);
    $('btnParcFinish').addEventListener('click', finishParcours);
    $('btnParcReset').addEventListener('click', resetParcours);

    loadParcoursPreset(pData.presets[0].id);
  }

  function loadParcoursPreset(presetId) {
    const preset = DB.epreuves.parcours.presets.find((p) => p.id === presetId) || DB.epreuves.parcours.presets[0];
    parc.presetId = preset.id;
    parc.ateliers = [...preset.ateliers];
    $('parcPresetDesc').textContent = preset.description;
    $('parcSppScoreRow').hidden = preset.id !== 'spp_robustesse';
    resetParcours();
  }

  function startParcours() {
    window.AudioEngine.unlock();
    if (parc.running) return;
    parc.running = true;
    parc.startMs = performance.now() - parc.elapsedSec * 1000;
    $('btnParcStart').disabled = true;
    $('btnParcLap').disabled = false;
    $('btnParcFinish').disabled = false;
    window.AudioEngine.beepGo('Départ parcours');
    parc.rafId = requestAnimationFrame(tickParcours);
    renderParcoursAteliers();
  }

  function tickParcours(nowMs) {
    if (!parc.running) return;
    parc.elapsedSec = (nowMs - parc.startMs) / 1000;
    updateParcoursDisplay();
    parc.rafId = requestAnimationFrame(tickParcours);
  }

  function recordParcoursLap() {
    if (!parc.running) return;
    const prevCumul = parc.splits.length ? parc.splits[parc.splits.length - 1].cumulSec : 0;
    const idx = parc.splits.length;
    const atelierName = parc.ateliers[idx] || `Checkpoint ${idx + 1}`;
    parc.splits.push({
      atelier: atelierName,
      cumulSec: parc.elapsedSec,
      lapSec: parc.elapsedSec - prevCumul
    });
    window.AudioEngine.beepLap();
    renderParcoursAteliers();
    updateParcoursDisplay();
  }

  function finishParcours() {
    if (!parc.running) return;
    cancelAnimationFrame(parc.rafId);
    parc.running = false;
    const rawSec = Math.round(parc.elapsedSec * 10) / 10;
    const penSec = parc.penalties.reduce((sum, p) => sum + p.secondes, 0);
    const netSec = Math.round((rawSec + penSec) * 10) / 10;
    const profile = getActiveProfile();
    const prevBest = profile.records.parcours;
    const preset = DB.epreuves.parcours.presets.find((p) => p.id === parc.presetId);

    let sppNoteTxt = '';
    if (parc.presetId === 'spp_robustesse') {
      const steps15 = Math.min(5, Math.max(parc.splits.length, 5));
      const laps6 = Math.max(0, Math.min(15, Number($('parcSppLaps6').value) || 0));
      sppNoteTxt = ` • Score SPP : ${Math.min(20, steps15 + laps6)}/20`;
    }

    const prDelta = prevBest != null ? ` (vs PR : ${netSec <= prevBest ? '' : '+'}${(netSec - prevBest).toFixed(1)} s)` : ' (Nouveau PR !)';

    addHistoryEntry(profile, {
      type: 'parcours',
      value: netSec,
      rawSec,
      penaltySec: penSec,
      netSec,
      splits: [...parc.splits],
      title: `Parcours — ${preset ? preset.nom : 'Personnalisé'}`,
      summary: `Brut ${formatClock(rawSec, true)} + Pén. ${penSec}s = Net ${formatClock(netSec, true)}${sppNoteTxt}${prDelta}`
    });

    window.AudioEngine.beepFinish('Parcours terminé');
    showToast(`Parcours net ${formatClock(netSec, true)} enregistré !`);
    $('btnParcStart').disabled = false;
    $('btnParcLap').disabled = true;
    $('btnParcFinish').disabled = true;
    renderParcoursMeta();
  }

  function resetParcours() {
    cancelAnimationFrame(parc.rafId);
    parc.running = false;
    parc.elapsedSec = 0;
    parc.splits = [];
    parc.penalties = [];
    $('btnParcStart').disabled = false;
    $('btnParcLap').disabled = true;
    $('btnParcFinish').disabled = true;
    updateParcoursDisplay();
    renderParcoursAteliers();
  }

  function updateParcoursDisplay() {
    const penSec = parc.penalties.reduce((sum, p) => sum + p.secondes, 0);
    const netSec = parc.elapsedSec + penSec;
    $('parcClockDisplay').textContent = formatClock(parc.elapsedSec, true);
    $('parcNetDisplay').textContent = formatClock(netSec, true);
    $('parcPenaltyBadge').textContent = `Pénalités : +${penSec} s (${parc.penalties.length})`;
    $('btnParcUndoPenalty').disabled = parc.penalties.length === 0;
    const curStep = Math.min(parc.ateliers.length, parc.splits.length + 1);
    $('parcCurrentStepBadge').textContent = `Atelier ${curStep} / ${Math.max(1, parc.ateliers.length)}`;
  }

  function renderParcoursAteliers() {
    const el = $('parcAteliersList');
    el.innerHTML = parc.ateliers.map((name, idx) => {
      const split = parc.splits[idx];
      const isCurrent = parc.running && idx === parc.splits.length;
      return `
        <div class="atelier-row ${split ? 'is-done' : ''} ${isCurrent ? 'is-current' : ''}">
          <span><strong>${idx + 1}.</strong> ${esc(name)}</span>
          <div class="row-gap">
            ${split ? `<span class="split-time">+${formatClock(split.lapSec, true)} (${formatClock(split.cumulSec, true)})</span>` : ''}
            ${!parc.running ? `<button class="btn btn-sm btn-ghost" type="button" data-del-atelier="${idx}" aria-label="Retirer atelier">✕</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    el.querySelectorAll('[data-del-atelier]').forEach((btn) => {
      btn.addEventListener('click', () => {
        parc.ateliers.splice(Number(btn.dataset.delAtelier), 1);
        renderParcoursAteliers();
      });
    });
  }

  function renderParcoursMeta() {
    const profile = getActiveProfile();
    if (!profile) return;
    $('parcStatsSummary').textContent = `Meilleur temps net : ${profile.records.parcours != null ? formatClock(profile.records.parcours, true) : '--'}`;
  }

  /* ==================== MODULE HIIT MULTI-NIVEAUX ==================== */
  function initHiitUI() {
    const hData = DB.hiit;
    $('hiitFilterFormat').innerHTML = hData.formats.map((f) =>
      `<option value="${esc(f.id)}">${esc(f.nom)}</option>`
    ).join('');

    $('cardioEquivTable').querySelector('tbody').innerHTML = hData.equivalencesCardio.map((r) => `
      <tr>
        <td><strong>${esc(r.base)}</strong></td>
        <td>${esc(r.rameur)}</td>
        <td>${esc(r.velo)}</td>
        <td>${esc(r.sansMateriel)}</td>
      </tr>
    `).join('');

    $('customExercisePicker').innerHTML = hData.exercices.map((ex) => `
      <label class="picker-chip">
        <input type="checkbox" value="${esc(ex.id)}" />
        <span>${esc(ex.nom)} ${ex.impact === 'faible' ? '🟢' : ''}</span>
      </label>
    `).join('');

    ['hiitFilterLevel', 'hiitFilterEquip', 'hiitFilterGoal', 'hiitNoJumpOnly'].forEach((id) => {
      $(id).addEventListener('change', renderHiitCatalog);
    });

    $('btnGenerateHiit').addEventListener('click', generateHiitWorkout);
    $('btnLaunchGeneratedHiit').addEventListener('click', () => {
      if (hiit.generatedWorkout) launchHiitTimer(hiit.generatedWorkout);
    });
    $('btnSaveGeneratedHiit').addEventListener('click', () => {
      if (!hiit.generatedWorkout) return;
      const profile = getActiveProfile();
      profile.customHiits.unshift({ ...hiit.generatedWorkout, id: uid('wod'), isCustom: true });
      saveState();
      renderHiitCatalog();
      showToast('Séance HIIT ajoutée à vos séances personnalisées !');
    });

    $('btnToggleCustomBuilder').addEventListener('click', () => {
      $('hiitCustomBuilderCard').hidden = !$('hiitCustomBuilderCard').hidden;
    });
    $('btnCloseCustomBuilder').addEventListener('click', () => {
      $('hiitCustomBuilderCard').hidden = true;
    });

    $('formCustomHiit').addEventListener('submit', (e) => {
      e.preventDefault();
      const selectedIds = Array.from($('customExercisePicker').querySelectorAll('input:checked')).map((i) => i.value);
      if (!selectedIds.length) {
        showToast('Sélectionnez au moins 1 exercice.');
        return;
      }
      const work = Number($('customHiitWork').value) || 40;
      const rest = Number($('customHiitRest').value) || 20;
      const rounds = Number($('customHiitRounds').value) || 4;
      const dureeMin = Math.max(1, Math.round((selectedIds.length * (work + rest) * rounds) / 60));

      const wod = {
        id: uid('wod'),
        isCustom: true,
        nom: $('customHiitName').value.trim(),
        niveau: getActiveProfile()?.level || 'intermediaire',
        dureeMin,
        formatId: 'custom',
        materiel: ['poids_corps'],
        impact: selectedIds.every((id) => getExerciseById(id)?.impact === 'faible') ? 'faible' : 'modere',
        objectif: 'remise_en_forme',
        tours: rounds,
        travailSec: work,
        reposSec: rest,
        exercicesIds: selectedIds,
        description: `Séance personnalisée : ${rounds} tours × ${selectedIds.length} exercices (${work}s / ${rest}s).`
      };

      const profile = getActiveProfile();
      profile.customHiits.unshift(wod);
      saveState();
      $('formCustomHiit').reset();
      $('hiitCustomBuilderCard').hidden = true;
      renderHiitCatalog();
      showToast(`Séance « ${wod.nom} » sauvegardée !`);
    });

    // Contrôles du Timer HIIT
    $('btnHiitPlayPause').addEventListener('click', toggleHiitPause);
    $('btnHiitSkip').addEventListener('click', skipHiitStep);
    $('btnHiitStop').addEventListener('click', stopHiitTimer);

    $('hiitLiveVariants').querySelectorAll('.var-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!hiit.activeWorkout) return;
        const exId = hiit.activeWorkout.exercicesIds[hiit.exIdx];
        hiit.variantChoice[exId] = btn.dataset.var;
        updateHiitTimerUI();
      });
    });

    renderHiitCatalog();
  }

  function getExerciseById(id) {
    return DB.hiit.exercices.find((e) => e.id === id);
  }

  function generateHiitWorkout() {
    const level = $('hiitFilterLevel').value === 'all' ? (getActiveProfile()?.level || 'intermediaire') : $('hiitFilterLevel').value;
    const durationMin = Number($('hiitFilterDuration').value) || 20;
    const formatId = $('hiitFilterFormat').value;
    const equip = $('hiitFilterEquip').value;
    const goal = $('hiitFilterGoal').value;
    const noJump = $('hiitNoJumpOnly').checked;

    const fmt = DB.hiit.formats.find((f) => f.id === formatId) || DB.hiit.formats[1];

    const allowedEquip = equip === 'poids_corps'
      ? ['poids_corps']
      : equip === 'barre'
        ? ['poids_corps', 'barre']
        : ['poids_corps', 'barre', 'caserne'];

    let pool = DB.hiit.exercices.filter((ex) => {
      const okImpact = !noJump || ex.impact === 'faible';
      const okEquip = ex.materiel.some((m) => allowedEquip.includes(m));
      const okLevel = ex.niveaux.includes(level);
      const okGoal = goal === 'all' || ex.objectifs.includes(goal);
      return okImpact && okEquip && okLevel && okGoal;
    });

    // Fallback progressif si les filtres combinés sont trop restrictifs
    if (pool.length < 4) {
      pool = DB.hiit.exercices.filter((ex) => {
        const okImpact = !noJump || ex.impact === 'faible';
        const okEquip = ex.materiel.some((m) => allowedEquip.includes(m));
        return okImpact && okEquip;
      });
    }

    // Mélange équilibré par catégories pour alterner les groupes musculaires
    const shuffled = [...pool].sort(() => Math.random() - 0.5);
    const exCount = durationMin <= 12 ? 4 : durationMin <= 22 ? 5 : 6;
    const chosen = shuffled.slice(0, Math.min(exCount, shuffled.length));

    const cycleSec = Math.max(20, fmt.travailSec + fmt.reposSec);
    const totalTargetSec = durationMin * 60;
    const rounds = Math.max(2, Math.min(10, Math.round(totalTargetSec / (chosen.length * cycleSec))));

    const levelLabel = DB.programmes.niveaux[level]?.label || level;
    hiit.generatedWorkout = {
      id: uid('gen'),
      nom: `HIIT ${fmt.nom} — ${levelLabel}`,
      niveau: level,
      dureeMin: Math.round((chosen.length * cycleSec * rounds) / 60),
      formatId: fmt.id,
      materiel: allowedEquip,
      impact: noJump ? 'faible' : 'modere',
      objectif: goal,
      tours: rounds,
      travailSec: fmt.travailSec,
      reposSec: fmt.reposSec,
      exercicesIds: chosen.map((e) => e.id),
      description: `${rounds} tours × ${chosen.length} exercices (${fmt.travailSec}s effort / ${fmt.reposSec}s repos)${noJump ? ' • 100 % sans sauts' : ''}.`
    };

    renderHiitPreview(hiit.generatedWorkout);
  }

  function renderHiitPreview(wod) {
    $('hiitPreviewCard').hidden = false;
    $('hiitPreviewTitle').textContent = wod.nom;
    $('hiitPreviewMeta').textContent = `${wod.dureeMin} min • ${wod.description}`;

    const listEl = $('hiitPreviewExercises');
    listEl.innerHTML = wod.exercicesIds.map((id, idx) => {
      const ex = getExerciseById(id);
      if (!ex) return '';
      const mode = hiit.variantChoice[id] || 'standard';
      const activeText = mode === 'facile' ? ex.varianteFacile : (mode === 'difficile' ? ex.varianteDifficile : ex.consigne);
      return `
        <div class="hiit-ex-card">
          <div class="hiit-ex-head">
            <strong>${idx + 1}. ${esc(ex.nom)}</strong>
            <div class="variant-switcher">
              <button type="button" class="var-btn ${mode === 'facile' ? 'active' : ''}" data-prev-ex="${esc(id)}" data-prev-var="facile">− Facile</button>
              <button type="button" class="var-btn ${mode === 'standard' ? 'active' : ''}" data-prev-ex="${esc(id)}" data-prev-var="standard">Standard</button>
              <button type="button" class="var-btn ${mode === 'difficile' ? 'active' : ''}" data-prev-ex="${esc(id)}" data-prev-var="difficile">+ Difficile</button>
            </div>
          </div>
          <p class="muted">${esc(activeText)}</p>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-prev-ex]').forEach((btn) => {
      btn.addEventListener('click', () => {
        hiit.variantChoice[btn.dataset.prevEx] = btn.dataset.prevVar;
        renderHiitPreview(wod);
      });
    });
  }

  function renderHiitCatalog() {
    const profile = getActiveProfile();
    const level = $('hiitFilterLevel').value;
    const equip = $('hiitFilterEquip').value;
    const goal = $('hiitFilterGoal').value;
    const noJump = $('hiitNoJumpOnly').checked;

    const allWods = [...(profile?.customHiits || []), ...DB.hiit.seancesPredefinies];
    const filtered = allWods.filter((w) => {
      if (w.isCustom) return true;
      if (level !== 'all' && w.niveau !== level) return false;
      if (noJump && w.impact !== 'faible') return false;
      if (goal !== 'all' && w.objectif !== goal) return false;
      if (equip === 'poids_corps' && w.materiel.some((m) => m !== 'poids_corps')) return false;
      if (equip === 'barre' && w.materiel.includes('caserne')) return false;
      return true;
    });

    $('hiitCatalogCount').textContent = `${filtered.length} séance(s)`;
    const grid = $('hiitCatalogGrid');
    if (!filtered.length) {
      grid.innerHTML = `<p class="muted">Aucune séance prédéfinie ne correspond exactement. Utilisez le bouton « Générer une séance sur mesure » ci-dessus !</p>`;
      return;
    }

    grid.innerHTML = filtered.map((w) => `
      <article class="wod-card">
        <div>
          <div class="wod-meta-row">
            ${w.isCustom ? '<span class="badge badge-cyan">Perso</span>' : ''}
            <span class="badge badge-amber">${esc(w.niveau)}</span>
            <span class="badge badge-red">${w.dureeMin} min</span>
            ${w.impact === 'faible' ? '<span class="badge badge-emerald">Sans sauts</span>' : ''}
          </div>
          <h4 style="margin-top:8px;">${esc(w.nom)}</h4>
          <p class="muted">${esc(w.description)}</p>
        </div>
        <div class="row-gap">
          <button type="button" class="btn btn-sm btn-primary" data-launch-wod="${esc(w.id)}">▶ Lancer</button>
          <button type="button" class="btn btn-sm btn-secondary" data-preview-wod="${esc(w.id)}">👁️ Détails</button>
          ${w.isCustom ? `<button type="button" class="btn btn-sm btn-ghost" data-del-wod="${esc(w.id)}">✕</button>` : ''}
        </div>
      </article>
    `).join('');

    grid.querySelectorAll('[data-launch-wod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const wod = allWods.find((x) => x.id === btn.dataset.launchWod);
        if (wod) launchHiitTimer(wod);
      });
    });

    grid.querySelectorAll('[data-preview-wod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const wod = allWods.find((x) => x.id === btn.dataset.previewWod);
        if (wod) {
          hiit.generatedWorkout = wod;
          renderHiitPreview(wod);
          $('hiitPreviewCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });

    grid.querySelectorAll('[data-del-wod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        profile.customHiits = profile.customHiits.filter((w) => w.id !== btn.dataset.delWod);
        saveState();
        renderHiitCatalog();
        showToast('Séance personnalisée supprimée.');
      });
    });
  }

  function launchHiitTimer(wod) {
    window.AudioEngine.unlock();
    clearInterval(hiit.timerId);
    hiit.activeWorkout = wod;
    hiit.running = true;
    hiit.paused = false;
    hiit.phase = 'prep';
    hiit.roundIdx = 0;
    hiit.exIdx = 0;
    hiit.phaseDurationSec = 5;
    hiit.remainingSec = 5;
    hiit.lastTickMs = performance.now();
    hiit.lastCountdownSpoken = null;

    $('hiitTimerCard').hidden = false;
    $('btnHiitPlayPause').textContent = '⏸ Pause';
    $('hiitTimerCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    updateHiitTimerUI();
    window.AudioEngine.beepCountdown(3);

    hiit.timerId = setInterval(tickHiitTimer, 100);
  }

  function tickHiitTimer() {
    if (!hiit.running || hiit.paused) return;
    const now = performance.now();
    const dt = (now - hiit.lastTickMs) / 1000;
    hiit.lastTickMs = now;
    hiit.remainingSec -= dt;

    const ceilSec = Math.ceil(hiit.remainingSec);
    if (ceilSec <= 3 && ceilSec >= 1 && ceilSec !== hiit.lastCountdownSpoken) {
      hiit.lastCountdownSpoken = ceilSec;
      window.AudioEngine.beepCountdown(ceilSec);
    }

    if (hiit.remainingSec <= 0) {
      advanceHiitPhase();
    } else {
      updateHiitTimerUI();
    }
  }

  function advanceHiitPhase() {
    const wod = hiit.activeWorkout;
    hiit.lastCountdownSpoken = null;

    if (hiit.phase === 'prep') {
      hiit.phase = 'work';
      hiit.phaseDurationSec = wod.travailSec;
      hiit.remainingSec = wod.travailSec;
      const ex = getExerciseById(wod.exercicesIds[hiit.exIdx]);
      window.AudioEngine.beepGo(ex ? ex.nom : 'Effort');
    } else if (hiit.phase === 'work') {
      const isLastEx = hiit.exIdx >= wod.exercicesIds.length - 1;
      const isLastRound = hiit.roundIdx >= wod.tours - 1;
      if (isLastEx && isLastRound) {
        completeHiitWorkout();
        return;
      }
      if (wod.reposSec > 0) {
        hiit.phase = 'rest';
        hiit.phaseDurationSec = wod.reposSec;
        hiit.remainingSec = wod.reposSec;
        window.AudioEngine.beepRest('Repos');
      } else {
        moveToNextHiitExercise();
      }
    } else if (hiit.phase === 'rest') {
      moveToNextHiitExercise();
    }
    updateHiitTimerUI();
  }

  function moveToNextHiitExercise() {
    const wod = hiit.activeWorkout;
    hiit.exIdx += 1;
    if (hiit.exIdx >= wod.exercicesIds.length) {
      hiit.exIdx = 0;
      hiit.roundIdx += 1;
    }
    if (hiit.roundIdx >= wod.tours) {
      completeHiitWorkout();
      return;
    }
    hiit.phase = 'work';
    hiit.phaseDurationSec = wod.travailSec;
    hiit.remainingSec = wod.travailSec;
    const ex = getExerciseById(wod.exercicesIds[hiit.exIdx]);
    window.AudioEngine.beepGo(ex ? ex.nom : 'Effort');
  }

  function updateHiitTimerUI() {
    const wod = hiit.activeWorkout;
    if (!wod) return;
    const exId = wod.exercicesIds[hiit.exIdx];
    const ex = getExerciseById(exId);
    const mode = hiit.variantChoice[exId] || 'standard';

    $('hiitActiveTitle').textContent = wod.nom;
    $('hiitRoundIndicator').textContent = `Tour ${hiit.roundIdx + 1} / ${wod.tours} • Exo ${hiit.exIdx + 1}/${wod.exercicesIds.length}`;
    $('hiitClock').textContent = formatClock(Math.ceil(hiit.remainingSec));

    const pct = Math.max(0, Math.min(100, ((hiit.phaseDurationSec - hiit.remainingSec) / Math.max(1, hiit.phaseDurationSec)) * 100));
    $('hiitProgressBar').style.width = `${pct.toFixed(1)}%`;

    const badge = $('hiitPhaseBadge');
    const box = $('hiitGiantBox');
    box.classList.remove('phase-work', 'phase-rest');

    if (hiit.phase === 'prep') {
      badge.className = 'badge badge-amber';
      badge.textContent = 'PRÉPARATION';
    } else if (hiit.phase === 'work') {
      badge.className = 'badge badge-red';
      badge.textContent = 'EFFORT';
      box.classList.add('phase-work');
    } else {
      badge.className = 'badge badge-emerald';
      badge.textContent = 'RÉCUPÉRATION';
      box.classList.add('phase-rest');
    }

    if (ex) {
      $('hiitCurrentExName').textContent = hiit.phase === 'rest' ? 'Récupération active / souffle' : ex.nom;
      const cue = mode === 'facile' ? `Version facile : ${ex.varianteFacile}` : (mode === 'difficile' ? `Version avancée : ${ex.varianteDifficile}` : ex.consigne);
      $('hiitCurrentExCue').textContent = cue;
    }

    $('hiitLiveVariants').querySelectorAll('.var-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.var === mode);
    });

    // Prévisualisation suivant
    let nextExIdx = hiit.exIdx + 1;
    let nextRound = hiit.roundIdx;
    if (hiit.phase === 'prep') {
      nextExIdx = hiit.exIdx;
    } else if (nextExIdx >= wod.exercicesIds.length) {
      nextExIdx = 0;
      nextRound += 1;
    }
    if (nextRound >= wod.tours) {
      $('hiitNextUp').textContent = 'Dernier effort avant la fin de la séance !';
    } else {
      const nextEx = getExerciseById(wod.exercicesIds[nextExIdx]);
      $('hiitNextUp').textContent = `Suivant : ${nextEx ? nextEx.nom : '--'}`;
    }
  }

  function toggleHiitPause() {
    if (!hiit.running) return;
    hiit.paused = !hiit.paused;
    hiit.lastTickMs = performance.now();
    $('btnHiitPlayPause').textContent = hiit.paused ? '▶ Reprendre' : '⏸ Pause';
  }

  function skipHiitStep() {
    if (!hiit.running) return;
    advanceHiitPhase();
  }

  function stopHiitTimer() {
    clearInterval(hiit.timerId);
    hiit.running = false;
    hiit.activeWorkout = null;
    $('hiitTimerCard').hidden = true;
  }

  function completeHiitWorkout() {
    const wod = hiit.activeWorkout;
    stopHiitTimer();
    window.AudioEngine.beepFinish('Séance HIIT terminée, bravo !');
    openRpeModal(`Séance HIIT terminée : ${wod.nom}`, (rpe, note) => {
      const profile = getActiveProfile();
      addHistoryEntry(profile, {
        type: 'hiit',
        value: wod.dureeMin,
        rpe,
        title: `HIIT — ${wod.nom}`,
        summary: `${wod.dureeMin} min • ${wod.tours} tours • RPE ${rpe}/10${note ? ` • ${note}` : ''}`
      });
      showToast(`Séance HIIT enregistrée (RPE ${rpe}/10) !`);
    });
  }

  /* ==================== GUIDES & PRÉVENTION ==================== */
  function renderGuides() {
    const pr = DB.programmes;
    $('guidesWarmupList').innerHTML = pr.echauffements.map((w) => `
      <div class="guide-item">
        <h4>${esc(w.nom)}</h4>
        <ul class="bullet-list">${w.etapes.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
      </div>
    `).join('');

    $('guidesCooldownList').innerHTML = pr.retoursAuCalme.map((c) => `
      <div class="guide-item">
        <h4>${esc(c.nom)}</h4>
        <ul class="bullet-list">${c.etapes.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
      </div>
    `).join('');

    $('guidesPreventionList').innerHTML = pr.preventionBlessures.map((p) => `
      <div class="guide-item">
        <h4>${esc(p.titre)}</h4>
        <p class="muted" style="color:var(--text);">${esc(p.texte)}</p>
      </div>
    `).join('');

    const nat = DB.epreuves.natation;
    $('guidesNatationCard').innerHTML = `
      <h3>🏊 ${esc(nat.nom)}</h3>
      <p style="margin:8px 0 4px;">Seuil officiel SPP : <strong>≤ ${nat.seuilHommeSec} s (Homme)</strong> / <strong>≤ ${nat.seuilFemmeSec} s (Femme)</strong> — <span class="badge badge-red">Éliminatoire</span></p>
      <p class="muted">${esc(nat.conseil)}</p>
    `;
  }

  /* ==================== PROFILS & IMPORT / EXPORT JSON ==================== */
  function initProfilesUI() {
    $('btnNewProfile').addEventListener('click', () => openProfileForm(null));
    $('btnCancelProfile').addEventListener('click', () => { $('profileFormCard').hidden = true; });

    $('formProfile').addEventListener('submit', (e) => {
      e.preventDefault();
      const editId = $('profId').value;
      const existing = editId ? state.profiles.find((p) => p.id === editId) : null;
      const prof = existing || createDefaultProfile();

      prof.name = $('profName').value.trim() || 'Sportif';
      prof.age = Number($('profAge').value) || 25;
      prof.sex = $('profSex').value;
      prof.level = $('profLevel').value;
      prof.status = $('profStatus').value;
      prof.examDate = $('profExamDate').value || '';
      prof.targets = {
        luc: Number($('profTargetLuc').value) || 10,
        tractions: Number($('profTargetTrac').value) || 10,
        gainage: Number($('profTargetGain').value) || 120,
        parcours: Number($('profTargetParc').value) || 240
      };

      const initLuc = $('profInitLuc').value !== '' ? Number($('profInitLuc').value) : null;
      const initTrac = $('profInitTrac').value !== '' ? Number($('profInitTrac').value) : null;
      const initGain = $('profInitGain').value !== '' ? Number($('profInitGain').value) : null;
      const initParc = $('profInitParc').value !== '' ? Number($('profInitParc').value) : null;

      if (initLuc != null) prof.records.luc = initLuc;
      if (initTrac != null) prof.records.tractions = initTrac;
      if (initGain != null) prof.records.gainage = initGain;
      if (initParc != null) prof.records.parcours = initParc;

      if (!existing) {
        state.profiles.push(prof);
      }
      state.activeProfileId = prof.id;
      saveState();
      applySettingsUI();
      $('profileFormCard').hidden = true;
      renderProfilesView();
      renderDashboard();
      showToast(`Profil « ${prof.name} » enregistré !`);
    });

    $('btnExportJson').addEventListener('click', exportJsonBackup);
    $('inputImportJson').addEventListener('change', importJsonBackup);
  }

  function openProfileForm(prof) {
    $('profileFormCard').hidden = false;
    $('profileFormTitle').textContent = prof ? `Modifier ${prof.name}` : 'Créer un nouveau profil';
    $('profId').value = prof ? prof.id : '';
    $('profName').value = prof ? prof.name : '';
    $('profAge').value = prof ? prof.age : 25;
    $('profSex').value = prof ? prof.sex : 'H';
    $('profLevel').value = prof ? prof.level : 'debutant';
    $('profStatus').value = prof ? prof.status : 'grand_public';
    $('profExamDate').value = prof ? (prof.examDate || '') : '';
    $('profTargetLuc').value = prof ? prof.targets.luc : 10;
    $('profTargetTrac').value = prof ? prof.targets.tractions : 10;
    $('profTargetGain').value = prof ? prof.targets.gainage : 120;
    $('profTargetParc').value = prof ? prof.targets.parcours : 240;
    $('profInitLuc').value = prof && prof.records.luc != null ? prof.records.luc : '';
    $('profInitTrac').value = prof && prof.records.tractions != null ? prof.records.tractions : '';
    $('profInitGain').value = prof && prof.records.gainage != null ? prof.records.gainage : '';
    $('profInitParc').value = prof && prof.records.parcours != null ? prof.records.parcours : '';
    $('profileFormCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function renderProfilesView() {
    const el = $('profilesList');
    el.innerHTML = state.profiles.map((p) => {
      const isActive = p.id === state.activeProfileId;
      const lvl = DB.programmes.niveaux[p.level]?.label || p.level;
      const stat = DB.programmes.statuts[p.status]?.label || p.status;
      return `
        <div class="profile-card ${isActive ? 'is-active' : ''}">
          <div class="wod-meta-row" style="margin-bottom:6px;">
            ${isActive ? '<span class="badge badge-emerald">Actif</span>' : ''}
            <span class="badge badge-amber">${esc(lvl)}</span>
            <span class="badge badge-red">${esc(stat)}</span>
          </div>
          <h4>${esc(p.name)} (${p.age} ans • ${esc(p.sex)})</h4>
          <p class="muted" style="margin-bottom:10px;">
            ${p.history.length} perf(s) • Luc Léger : ${p.records.luc != null ? formatPalierLabel(p.records.luc) : '--'} • Tractions : ${p.records.tractions ?? '--'}
          </p>
          <div class="row-gap">
            ${!isActive ? `<button type="button" class="btn btn-sm btn-primary" data-sel-prof="${esc(p.id)}">Activer</button>` : ''}
            <button type="button" class="btn btn-sm btn-secondary" data-edit-prof="${esc(p.id)}">Modifier</button>
            ${state.profiles.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" data-del-prof="${esc(p.id)}">Supprimer</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    el.querySelectorAll('[data-sel-prof]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.activeProfileId = btn.dataset.selProf;
        saveState();
        applySettingsUI();
        renderProfilesView();
        renderDashboard();
        showToast('Profil activé.');
      });
    });

    el.querySelectorAll('[data-edit-prof]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = state.profiles.find((x) => x.id === btn.dataset.editProf);
        if (p) openProfileForm(p);
      });
    });

    el.querySelectorAll('[data-del-prof]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (state.profiles.length <= 1) return;
        const id = btn.dataset.delProf;
        state.profiles = state.profiles.filter((x) => x.id !== id);
        if (state.activeProfileId === id) {
          state.activeProfileId = state.profiles[0].id;
        }
        saveState();
        applySettingsUI();
        renderProfilesView();
        showToast('Profil supprimé.');
      });
    });
  }

  function exportJsonBackup() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prep-pompiers-hiit-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Sauvegarde JSON téléchargée.');
  }

  function importJsonBackup(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = JSON.parse(reader.result);
        if (!imported || !Array.isArray(imported.profiles) || !imported.profiles.length) {
          throw new Error('Format JSON invalide');
        }
        state = imported;
        if (!state.profiles.some((p) => p.id === state.activeProfileId)) {
          state.activeProfileId = state.profiles[0].id;
        }
        saveState();
        applySettingsUI();
        renderProfilesView();
        renderDashboard();
        showToast('Données importées avec succès !');
      } catch (err) {
        showToast('Erreur d’import : fichier JSON non reconnu.');
      }
      event.target.value = '';
    };
    reader.readAsText(file);
  }

  /* ==================== MODALE RPE ==================== */
  function initRpeModal() {
    const grid = $('rpeButtonsGrid');
    grid.innerHTML = DB.programmes.rpeEchelle.map((r) => `
      <button type="button" class="rpe-btn" data-rpe="${r.score}">${r.score}</button>
    `).join('');

    const selectRpe = (score) => {
      rpeCtx.selected = score;
      grid.querySelectorAll('.rpe-btn').forEach((b) => b.classList.toggle('selected', Number(b.dataset.rpe) === score));
      const info = DB.programmes.rpeEchelle.find((x) => x.score === score);
      $('rpeSelectedDesc').textContent = info ? `${info.score}/10 — ${info.label} (${info.conseil})` : '';
    };

    grid.querySelectorAll('.rpe-btn').forEach((b) => {
      b.addEventListener('click', () => selectRpe(Number(b.dataset.rpe)));
    });

    $('btnRpeConfirm').addEventListener('click', () => {
      $('rpeModal').hidden = true;
      if (typeof rpeCtx.onConfirm === 'function') {
        rpeCtx.onConfirm(rpeCtx.selected, $('rpeNoteInput').value.trim());
      }
    });

    $('btnRpeCancel').addEventListener('click', () => {
      $('rpeModal').hidden = true;
    });

    selectRpe(6);
  }

  function openRpeModal(title, onConfirm) {
    $('rpeModalTitle').textContent = title;
    $('rpeNoteInput').value = '';
    rpeCtx.onConfirm = onConfirm;
    $('rpeModal').hidden = false;
  }

  /* ==================== BOOTSTRAP ==================== */
  async function loadKnowledgeBases() {
    const [epreuves, hiitData, programmes] = await Promise.all([
      fetch('./data/epreuves.json').then((r) => r.json()),
      fetch('./data/hiit.json').then((r) => r.json()),
      fetch('./data/programmes.json').then((r) => r.json())
    ]);
    DB.epreuves = epreuves;
    DB.hiit = hiitData;
    DB.programmes = programmes;
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service Worker non enregistré :', err);
      });
    }
  }

  function bindGlobalEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => navigateTo(btn.dataset.nav));
    });

    document.querySelectorAll('.kpi-card[data-jump]').forEach((card) => {
      card.addEventListener('click', () => navigateTo(card.dataset.jump, card.dataset.sub || null));
    });

    document.querySelectorAll('.subnav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchEpreuveTab(btn.dataset.epreuveTab));
    });

    $('btnProfileQuick').addEventListener('click', () => navigateTo('profils'));

    $('btnAudioToggle').addEventListener('click', () => {
      state.muted = !state.muted;
      saveState();
      applySettingsUI();
      if (!state.muted) window.AudioEngine.beepLap();
    });

    $('btnVoiceToggle').addEventListener('click', () => {
      state.voiceEnabled = !state.voiceEnabled;
      saveState();
      applySettingsUI();
      showToast(state.voiceEnabled ? 'Annonces vocales activées' : 'Annonces vocales coupées (bips seuls)');
    });

    $('btnThemeToggle').addEventListener('click', () => {
      state.theme = (state.theme || 'light') === 'dark' ? 'light' : 'dark';
      state.themeUserChosen = true;
      saveState();
      applySettingsUI();
      renderAllCharts(getActiveProfile());
    });

    $('historyFilter').addEventListener('change', () => renderHistoryList(getActiveProfile()));

    $('btnResetWeek').addEventListener('click', () => {
      const profile = getActiveProfile();
      profile.weeklyPlan = {
        weekStart: new Date().toISOString().slice(0, 10),
        completed: {}
      };
      saveState();
      renderWeeklyPlan(profile);
      showToast('Nouvelle semaine initialisée !');
    });

    window.addEventListener('online', updateOnlineStatus);
    window.addEventListener('offline', updateOnlineStatus);
  }

  async function init() {
    loadState();
    applySettingsUI();
    updateOnlineStatus();
    registerServiceWorker();

    try {
      await loadKnowledgeBases();
    } catch (e) {
      showToast('Erreur de chargement des fichiers JSON (lancez via HTTP ou GitHub Pages).');
      console.error(e);
      return;
    }

    bindGlobalEvents();
    initRpeModal();
    initLucLegerUI();
    initTractionsUI();
    initGainageUI();
    initParcoursUI();
    initHiitUI();
    initProfilesUI();
    renderGuides();
    renderDashboard();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
