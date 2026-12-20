// progress.js — campaign layer: 3 difficulty modes, 12 achievements, per-route best
// scores (the local leaderboard) and campaign stars, persisted in localStorage.
// SKYWARD II scale: 12 routes · 123 targets · 5 aircraft · 8 airfields ·
// 6 weather systems · 14 traffic planes · 3 modes · 12 achievements · 36 stars.

export const MODES = [
  { id: 'tourist', name: 'TOURIST', multiplier: 1, blurb: 'Relaxed scoring ×1. Learn the atlas.' },
  { id: 'pilot', name: 'PILOT', multiplier: 1.5, blurb: 'Standard scoring ×1.5. Mind the fuel.' },
  { id: 'ace', name: 'ACE', multiplier: 2, blurb: 'Double scoring ×2. Every gate counts.' },
];

export function modeById(id) {
  return MODES.find((m) => m.id === id) || MODES[0];
}

// Each achievement is judged once, at debrief, from the finished sortie's facts.
export const ACHIEVEMENTS = [
  { id: 'first-landing', name: 'FIRST TOUCHDOWN', desc: 'Land on runway 12 once', test: (f) => f.success },
  { id: 'perfect-route', name: 'PERFECT ROUTE', desc: 'Clear every target and land', test: (f) => f.success && f.cleared === f.targetCount },
  { id: 'three-star', name: 'THREE STARS', desc: 'Earn 3 stars on any route', test: (f) => f.stars === 3 },
  { id: 'atlas-hopper', name: 'ATLAS HOPPER', desc: 'Service 4+ airfields in one sortie', test: (f) => f.serviced >= 4 },
  { id: 'full-atlas', name: 'FULL ATLAS', desc: 'Service all 7 outfields in one sortie', test: (f) => f.serviced >= 7 },
  { id: 'near-miss', name: 'CLOSE SHAVE', desc: 'Collect a traffic near-miss bonus', test: (f) => f.nearMisses >= 1 },
  { id: 'traffic-dancer', name: 'TRAFFIC DANCER', desc: '3 near misses in one sortie', test: (f) => f.nearMisses >= 3 },
  { id: 'greased', name: 'GREASED IT', desc: 'Score 1,250+ landing points', test: (f) => f.landingPoints > 1250 },
  { id: 'fuel-miser', name: 'FUEL MISER', desc: 'Land with 60%+ fuel left', test: (f) => f.success && f.fuelLeft >= 60 },
  { id: 'untouched', name: 'UNTOUCHED', desc: 'Land with zero airframe damage', test: (f) => f.success && f.damage === 0 },
  { id: 'night-owl', name: 'NIGHT OWL', desc: 'Finish the night-mail route', test: (f) => f.success && f.missionId === 'beacon' },
  { id: 'ace-pilot', name: 'ACE PILOT', desc: 'Land any route in ACE mode', test: (f) => f.success && f.modeId === 'ace' },
];

const STORAGE_KEY = 'skyward2-progress-v1';

export function loadProgress() {
  const empty = { stars: {}, best: {}, achievements: [], modeId: 'tourist', sorties: 0, landings: 0 };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    return { ...empty, ...parsed };
  } catch {
    return empty;
  }
}

export function saveProgress(progress) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // Private mode / storage off: the campaign simply does not persist.
  }
}

// Judge a finished sortie: unlock achievements, update stars + best score.
// Returns the list of newly unlocked achievements.
export function recordSortie(progress, facts) {
  progress.sorties += 1;
  if (facts.success) progress.landings += 1;
  if (facts.stars > 0) {
    progress.stars[facts.missionId] = Math.max(progress.stars[facts.missionId] || 0, facts.stars);
  }
  const previousBest = progress.best[facts.missionId] || 0;
  if (facts.score > previousBest) progress.best[facts.missionId] = facts.score;
  const unlocked = [];
  for (const achievement of ACHIEVEMENTS) {
    if (!progress.achievements.includes(achievement.id) && achievement.test(facts)) {
      progress.achievements.push(achievement.id);
      unlocked.push(achievement);
    }
  }
  saveProgress(progress);
  return { unlocked, previousBest, isBest: facts.score > previousBest && previousBest > 0 };
}

export function totalStars(progress) {
  return Object.values(progress.stars).reduce((a, b) => a + b, 0);
}

export function bestTotal(progress) {
  return Object.values(progress.best).reduce((a, b) => a + b, 0);
}
