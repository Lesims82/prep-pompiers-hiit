# 🔥 Prépa Pompiers & HIIT — PWA Hors Ligne Multi-Niveaux

Application Web Progressive (**PWA**) 100 % hors ligne, mobile-first et sans backend, conçue pour accompagner **tous les profils** : de la reprise sportive / débutant complet jusqu'aux profils confirmés, experts et candidats aux concours des sapeurs-pompiers (**JSP, SPV, SPP**).

---

## ✨ Fonctionnalités principales

- **Multi-profils & tous niveaux** (`Reprise / Débutant`, `Intermédiaire`, `Confirmé`, `Expert`) avec statuts optionnels (`Grand public`, `JSP`, `SPV`, `SPP`), objectifs cibles, date d'épreuve (compte à rebours `J-XX`) et **import/export JSON**.
- **Simulateur Luc Léger & Fractionné VMA (Web Audio API + Wake Lock)** : bips synthétisés hors ligne (zéro MP3 externe), annonces vocales optionnelles, mode **Test officiel** (paliers 0→20, 20 m, zone de tolérance 1 m), **Découverte / Ciblé** et **Fractionné VMA** (`15/15`, `30/30`, `30/15`, `20/10` avec calcul automatique de la distance terrain). Calcul exact de la **VMA estimée**, du **VO2max (Léger & Lambert)** et de la **note officielle SPP /20 (Homme/Femme)**.
- **Épreuves complémentaires** :
  - **Tractions / Tirages** : 6 variantes progressives (suspension, australiennes, élastique, excentriques, strictes, lestées), compteur tactile géant `+1`, minuteur de repos intégré, calibrage automatique GTG/EMOM, filtre de courbe par variante & volume sur 7 jours.
  - **Gainage & Chaise (Killy)** : chronomètre anti-veille avec bips paliers (15 s / 30 s / 60 s), variantes (genoux, classique, latéral, Killy 90°, Bird-Dog McGill, Sorensen, Shirado, lesté) et auto-évaluation posturale.
  - **Parcours d'habileté / Parcours de Robustesse SPP** : chronomètre grand format avec bouton **Tours / Checkpoints (laps)**, ateliers personnalisables, pénalités rapides (`+5 s`, `+10 s`, `+15 s`), alerte temps limite (4 min H / 5 min 30 F), score officiel /20 et comparaison au PR.
  - **Natation 50 m nage libre** : chronomètre et saisie manuelle avec validation immédiate contre le seuil éliminatoire SPP (`≤ 50 s H` / `≤ 60 s F`).
- **Générateur & Timer HIIT multi-niveaux** : filtres par niveau, durée (10–45 min), matériel, objectif et option **Sans sauts / Faible impact**. Alternance musculaire intelligente, vrais modes **AMRAP** (`+1 Tour`), **EMOM** (`Reps terminées → repos restant`), **Tabata / Circuits**, variantes **Plus facile / Standard / Plus difficile** modifiables à la volée, et créateur personnalisé respectant l'ordre de sélection.
- **Mode Animateur** : séances de groupe guidées sur 12 semaines (`data/animateur.json`) avec sifflet toutes les 15 s, plot de chacun (`palier + 17 m`), test Luc Léger collectif par vagues et suivi des progrès. Données gardées sur l'appareil.
- **Tableau de bord & Planification** : zones FC **Gellish**, périodisation automatique selon `J-XX` (*Fondation → Développement → Spécifique → Affûtage*), adaptation automatique **JSP / < 18 ans**, validation **RPE (1 à 10)**, **4 graphiques SVG natifs** (100 % hors ligne) et raccourcis d'échauffement terrain.

---

## 📚 Sources scientifiques & techniques intégrées

Les fichiers structurés dans `data/` synthétisent les protocoles issus de :
- *Réussite Concours Sapeur-pompier caporal 2023-2024* (Arrêté du 30 novembre 2020 — Barème officiel Luc Léger, Parcours de Robustesse 6 étapes, Natation 50 m).
- *La Nouvelle Bible de la Préparation Physique* (Didier Reiss & Dr Pascal Prévost — Intermittent 15/15 & 30/30, ratios 2:1 / 3:1, HIIT/Tabata/Gibala, Big 3 de McGill, tests Sorensen & Shirado, règle des +11 %, PTMPR).
- *100+ AMRAP Workouts* (Aaron Huisman), *Bodyweight WOD Bible*, *Cross Training WOD Bible 2.0* & *Rowing WOD Bible* (P. Selter — formats WOD, scaling systématique, équivalences cardio).
- *Anatomie de la course à pied* (Joe Puleo & Patrick Milroy — gammes ABC Gérard Mach, prévention Achille/ischios).
- *Préparation physique du jeune sportif* (Sébastien Ratel — adaptations JSP / croissance / prévention ostéochondroses).

---

## 🚀 Activer GitHub Pages (en 30 secondes)

1. Ouvrez le dépôt sur GitHub : **Settings** → **Pages**.
2. Dans **Build and deployment** → **Source**, choisissez **Deploy from a branch**.
3. Sélectionnez la branche **`main`** et le dossier **`/ (root)`**, puis cliquez sur **Save**.
4. Après ~1 minute, votre PWA est en ligne à l'adresse :
   `https://<votre-utilisateur>.github.io/prep-pompiers-hiit/`
5. Sur smartphone (Android Chrome ou iOS Safari), ouvrez l'URL puis choisissez **« Ajouter à l'écran d'accueil »** pour l'utiliser **100 % hors ligne** sur le terrain.

---

## 🛠️ Ajouter ou modifier des épreuves / séances

Toutes les connaissances sont découplées dans le dossier `data/` (JSON pur, sans build step) :

- **`data/epreuves.json`** : ajoutez un modèle de parcours dans `parcours.presets`, une pénalité dans `parcours.penalitesTypes`, ou une variante dans `tractions.variantes` / `gainage.variantes`.
- **`data/hiit.json`** : ajoutez un exercice dans `exercices` (avec `consigne`, `varianteFacile`, `varianteDifficile` et `impact: "faible" | "modere" | "eleve"`) ou une séance prête à l'emploi dans `seancesPredefinies`.
- **`data/programmes.json`** : ajustez les plans types dans `plansHebdomadaires` (`debutant`, `intermediaire`, `confirme`, `expert`) ou ajoutez des conseils dans `echauffements` et `preventionBlessures`.

> **Astuce PWA :** après une mise à jour des fichiers statiques ou JSON, incrémentez `CACHE_NAME` dans [`sw.js`](./sw.js) (ex. `v1.0.1`) afin que les appareils mettent leur cache hors ligne à jour automatiquement.

---

## 📂 Arborescence du projet

```text
prep-pompiers-hiit/
├── index.html          # Interface PWA mobile-first (mode sombre par défaut)
├── styles.css          # CSS3 moderne haute lisibilité terrain (zéro CDN)
├── audio.js            # Moteur sonore Web Audio API + synthèse vocale FR
├── app.js              # Logique complète, timers, localStorage & graphiques SVG
├── manifest.json       # Manifeste PWA installable
├── sw.js               # Service Worker hors ligne (cache-first)
├── icons/              # Icônes PWA SVG & PNG (192x192, 512x512)
├── data/
│   ├── epreuves.json   # Luc Léger, barèmes SPP, tractions, gainage, parcours
│   ├── hiit.json       # Formats HIIT, exercices avec scalings, WODs, équivalences
│   └── programmes.json # Plans hebdo, échauffements, prévention, échelle RPE
└── README.md
```
