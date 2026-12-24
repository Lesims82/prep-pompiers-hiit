/**
 * audio.js — Moteur sonore 100 % autonome (Web Audio API + synthèse vocale optionnelle)
 * Aucun fichier MP3 externe requis : fonctionne totalement hors ligne sur le terrain.
 */

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.voiceEnabled = true;
    this.volume = 0.85;
  }

  /** Déverrouille l'AudioContext dès la première interaction tactile/clic */
  unlock() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  setVoiceEnabled(enabled) {
    this.voiceEnabled = Boolean(enabled);
  }

  /** Joue une note synthétisée propre avec enveloppe anti-clic */
  playTone(freq = 880, durationSec = 0.16, type = 'sine', delaySec = 0, gainFactor = 1.0) {
    if (this.muted) return;
    if (!this.unlock() || !this.ctx) return;

    const now = this.ctx.currentTime + delaySec;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    const peak = Math.max(0.01, Math.min(1.0, this.volume * gainFactor));
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  /** Annonce vocale courte en français (optionnelle, non bloquante) */
  speak(text) {
    if (this.muted || !this.voiceEnabled) return;
    if (!('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'fr-FR';
      utter.rate = 1.08;
      utter.pitch = 1.0;
      utter.volume = Math.min(1, this.volume);
      window.speechSynthesis.speak(utter);
    } catch (_) {
      // Silencieux si le navigateur bloque la synthèse vocale hors ligne
    }
  }

  /** Bip officiel d'aller-retour 20 m (Luc Léger) */
  beepNavette() {
    this.playTone(940, 0.22, 'triangle', 0, 0.95);
    this.playTone(1880, 0.18, 'sine', 0, 0.25);
  }

  /** Triple bip montant de changement de palier Luc Léger */
  beepPalier(palierNum) {
    this.playTone(660, 0.13, 'triangle', 0, 0.85);
    this.playTone(880, 0.13, 'triangle', 0.14, 0.9);
    this.playTone(1174.66, 0.24, 'triangle', 0.28, 1.0);
    if (typeof palierNum === 'number') {
      this.speak(`Palier ${palierNum}`);
    }
  }

  /** Compte à rebours 3 - 2 - 1 */
  beepCountdown(sec) {
    this.playTone(540, 0.1, 'sine', 0, 0.7);
    if (typeof sec === 'number' && sec <= 3 && sec >= 1) {
      this.speak(`${sec}`);
    }
  }

  /** Début d'effort (HIIT / Départ test) */
  beepGo(label) {
    this.playTone(880, 0.12, 'square', 0, 0.45);
    this.playTone(1318.5, 0.26, 'triangle', 0.13, 0.95);
    if (label) this.speak(label);
  }

  /** Début de récupération (HIIT / Repos tractions) */
  beepRest(label) {
    this.playTone(660, 0.14, 'sine', 0, 0.75);
    this.playTone(440, 0.24, 'sine', 0.15, 0.8);
    if (label) this.speak(label);
  }

  /** Palier de gainage (30 s, 1 min, 1 min 30...) */
  beepMilestone(seconds) {
    this.playTone(784, 0.12, 'triangle', 0, 0.8);
    this.playTone(1046.5, 0.18, 'triangle', 0.14, 0.9);
    if (seconds) {
      const m = Math.floor(seconds / 60);
      const s = seconds % 60;
      const txt = m > 0 ? (s > 0 ? `${m} minute ${s}` : `${m} minute${m > 1 ? 's' : ''}`) : `${s} secondes`;
      this.speak(txt);
    }
  }

  /** Checkpoint / Tour Parcours ou clic +1 */
  beepLap() {
    this.playTone(1046.5, 0.08, 'triangle', 0, 0.65);
  }

  /** Fin de séance / fin de test */
  beepFinish(label = 'Terminé') {
    this.playTone(523.25, 0.14, 'triangle', 0, 0.8);
    this.playTone(659.25, 0.14, 'triangle', 0.14, 0.85);
    this.playTone(783.99, 0.14, 'triangle', 0.28, 0.9);
    this.playTone(1046.5, 0.34, 'triangle', 0.42, 1.0);
    if (label) this.speak(label);
  }
}

window.AudioEngine = new AudioEngine();
