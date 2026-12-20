// main.js — SKYWARD II game loop: state machine, collisions, scoring, scene composition.
// SKYWARD II: 8-Airport Sky Atlas — 12 routes, 123 targets, 5 aircraft, 6 weather
// systems, 14 traffic planes, 3 modes, 12 achievements and a 24-hour clock over one
// winding canyon. Service at the airfields, thread the targets, mind fuel and
// airframe, and land on runway 12 to finish.

import {
  canyonCenterAt, clamp, drawBirdFlock, drawCanyonTerrain, drawCloudLayer,
  drawRunwayStrip, drawSkyAndSun, groundHeightAt, makeCamera,
} from './terrain.js';
import {
  AIRCRAFT_TYPES, aircraftTypeById, applyScrapeDamage, createAircraftState,
  drawAircraftShadow, drawChaseAircraft, drawCockpitFrame, updateFlightPhysics,
} from './aircraft.js';
import {
  MISSIONS, TARGET_KIND_INFO, briefingLines, buildTargetCourse, clearedCount,
  drawMissionTargets, evaluateLanding, judgeTargetCrossing, missionById,
  missionScoreBreakdown, nextTarget,
} from './missions.js';
import {
  checkAirportService, clockHourAt, createTraffic, drawAirports, drawTraffic,
  drawWeatherOverlay, nightFactorAt, servicedCount, updateTraffic, weatherAt,
} from './atlas.js';
import { bindKeyboardAndMouse, createInputState, drainInputEvents, readFlightControls } from './input.js';
import {
  createFlightAudio, playMissBuzz, playRingChime, playScrapeClatter, playTouchdownThump,
  playWarningBeep, startAudioOnFirstGesture, toggleMute, updateEngineAndWind,
} from './audio.js';
import {
  drawDebriefOverlay, drawFullHud, drawHeadingTape, drawMissionPanel,
  drawMissionSelectOverlay, drawTargetMarker, drawWarnings,
} from './hud.js';
import {
  MODES, loadProgress, modeById, recordSortie, saveProgress,
} from './progress.js';

const VIEW_WIDTH = 1280;
const VIEW_HEIGHT = 800;
const canvas = document.getElementById('skyward-canvas');
const ctx = canvas.getContext('2d');

const game = {
  state: 'menu',            // menu | flying | debrief
  paused: false,
  view: 'chase',            // chase | cockpit
  missions: MISSIONS,
  mission: MISSIONS[0],
  course: null,
  plane: null,
  camera: null,
  elapsed: 0,
  score: 0,
  banner: '',
  bannerUntil: 0,
  result: null,
  scrapeCooldown: 0,
  warningBeepAt: 0,
  shotMode: null,
  aircraftTypeId: 'kestrel',
  traffic: createTraffic(),
  weather: null,
  clockHour: MISSIONS[0].startHour,
  clockOffset: 0,
  stars: {}, // campaign: missionId -> 1..3 stars (mirrors progress.stars)
  progress: loadProgress(), // stars, best scores, achievements, mode — persisted
  modeId: 'tourist',
  nearMisses: 0,
};
game.modeId = game.progress.modeId || 'tourist';
game.stars = game.progress.stars;

const input = createInputState();
const audio = createFlightAudio();
bindKeyboardAndMouse(input, canvas, () => startAudioOnFirstGesture(audio));

function resetSortie(missionId, state) {
  game.mission = missionById(missionId);
  game.course = buildTargetCourse(game.mission, 0);
  game.plane = createAircraftState(0, game.aircraftTypeId);
  game.traffic = createTraffic();
  game.clockOffset = 0;
  game.clockHour = game.mission.startHour;
  game.weather = weatherAt(game.plane.z, 0);
  game.state = state;
  game.paused = false;
  game.elapsed = 0;
  game.score = 0;
  game.banner = '';
  game.bannerUntil = 0;
  game.result = null;
  game.scrapeCooldown = 0;
  game.nearMisses = 0;
}

function setBanner(text, seconds = 2.6) {
  game.banner = text;
  game.bannerUntil = game.elapsed + seconds;
}

function refreshScore() {
  const raw = clearedCount(game.course) * game.mission.targetPoints
    + game.plane.centreBonusTotal + game.plane.extraBonusTotal;
  game.score = Math.round(raw * modeById(game.modeId).multiplier);
}

function refreshClockAndWeather() {
  game.clockHour = clockHourAt(game.mission.startHour, game.elapsed, game.clockOffset);
  game.weather = weatherAt(game.plane.z, game.elapsed);
}

// --- Screenshot scene presets: real game state, posed at the good moments ----------------------
// ?shot=cover | cockpit | landing | mission renders that scene directly (used for the
// entry screenshots; the same code path a player reaches by flying there).

function applyShotPreset(shot) {
  game.shotMode = shot;
  const { plane, course } = game;
  if (shot === 'mission') {
    poseMidCanyon(2, 1500);
    game.state = 'menu';
    return;
  }
  game.state = 'flying';
  if (shot === 'cockpit') {
    poseMidCanyon(7, 1350);
    game.view = 'cockpit';
    plane.gearDown = false;
    plane.shearStrength = 0.55;
    game.clockOffset = 8.6; // dusk through the windscreen
    course.airports[0].serviced = true;
    course.airports[1].serviced = true;
    plane.extraBonusTotal = 1450;
    game.traffic.forEach((t, i) => {
      t.z = plane.z + 5200 + i * 2600;
      t.x = plane.x + (i % 2 ? 820 : -820);
      t.alt = plane.alt + 300 + i * 60;
    });
    setBanner('', 0);
  } else if (shot === 'landing') {
    course.targets.forEach((t) => { t.state = 'cleared'; });
    plane.z = course.runway.zStart - 760;
    plane.x = course.runway.x + 30;
    plane.alt = 126;
    plane.speedKnots = 99;
    plane.throttle = 0.33;
    plane.pitch = -0.07;
    plane.roll = 0.1;
    plane.headingRelDeg = -3;
    plane.gearDown = true;
    plane.fuel = 31;
    plane.damage = 12;
    plane.centreBonusTotal = 2480;
    plane.extraBonusTotal = 3050;
    course.airports.forEach((a, i) => { if (i < 4) a.serviced = true; });
    game.elapsed = 171;
    game.clockOffset = 10.2; // night arrival, runway + airfield lights lit
    setBanner('', 0);
  } else { // cover: banked chase view, gold ring dead ahead, airfield + traffic in frame
    poseMidCanyon(2, 1120);
    plane.roll = 0.4;
    plane.pitch = 0.07;
    course.airports[0].serviced = true;
    plane.extraBonusTotal = 850;
    game.clockOffset = 6.4; // golden afternoon
    // Pose live traffic ahead-left so the shared sky is visible on the cover.
    const t0 = game.traffic[0];
    t0.z = plane.z + 2600; t0.x = plane.x - 520; t0.alt = plane.alt + 130;
    const t1 = game.traffic[1];
    t1.z = plane.z + 4200; t1.x = plane.x + 640; t1.alt = plane.alt + 320;
    setBanner('', 0);
  }
  refreshScore();
  refreshClockAndWeather();
}

function poseMidCanyon(clearedBefore, distanceToNext) {
  const { plane, course } = game;
  course.targets.forEach((t, i) => { t.state = i < clearedBefore ? 'cleared' : 'pending'; });
  const target = course.targets[clearedBefore];
  plane.z = target.z - distanceToNext;
  plane.x = target.x - 70;
  plane.alt = target.alt + 46;
  plane.speedKnots = 216;
  plane.throttle = 0.79;
  plane.pitch = 0.05;
  plane.roll = 0.3;
  plane.headingRelDeg = 4;
  plane.fuel = 84;
  plane.damage = 6;
  plane.centreBonusTotal = clearedBefore * 310;
  game.elapsed = 38 + clearedBefore * 17;
}

// --- Input events -----------------------------------------------------------------------------

function handleInputEvents() {
  for (const event of drainInputEvents(input)) {
    if (event.startsWith('mission:')) {
      const mission = MISSIONS[Number(event.slice('mission:'.length)) - 1];
      if (mission) resetSortie(mission.id, game.state === 'menu' ? 'menu' : 'flying');
      if (game.state === 'flying') setBanner(mission.title);
    } else if (event === 'confirm') {
      if (game.state === 'menu') { resetSortie(game.mission.id, 'flying'); setBanner(briefingLines(game.mission)[0]); }
      else if (game.state === 'debrief') resetSortie(game.mission.id, 'flying');
    } else if (event === 'restart' && game.state !== 'menu') {
      resetSortie(game.mission.id, 'flying');
    } else if (event === 'gear' && game.state === 'flying') {
      game.plane.gearDown = !game.plane.gearDown;
      setBanner(game.plane.gearDown ? 'GEAR DOWN — THREE GREEN' : 'GEAR UP', 1.8);
    } else if (event === 'camera') {
      game.view = game.view === 'chase' ? 'cockpit' : 'chase';
    } else if (event === 'pause' && game.state === 'flying') {
      game.paused = !game.paused;
    } else if (event === 'aircraft:next' || event === 'aircraft:prev') {
      const step = event === 'aircraft:next' ? 1 : -1;
      const index = AIRCRAFT_TYPES.findIndex((t) => t.id === game.aircraftTypeId);
      const type = AIRCRAFT_TYPES[(index + step + AIRCRAFT_TYPES.length) % AIRCRAFT_TYPES.length];
      game.aircraftTypeId = type.id;
      if (game.state === 'menu') resetSortie(game.mission.id, 'menu');
      else { game.plane.typeId = type.id; setBanner(`${type.name} — ${type.role}`, 1.8); }
    } else if (event === 'mode:next') {
      const index = MODES.findIndex((m) => m.id === game.modeId);
      const mode = MODES[(index + 1) % MODES.length];
      game.modeId = mode.id;
      game.progress.modeId = mode.id;
      saveProgress(game.progress);
      if (game.course && game.plane) refreshScore();
      setBanner(`MODE ${mode.name} — SCORING ×${mode.multiplier}`, 1.8);
    } else if (event === 'time:jump') {
      game.clockOffset += 2;
      refreshClockAndWeather();
      setBanner(`CLOCK +2H — ${Math.floor(game.clockHour)}:00`, 1.6);
    } else if (event === 'mute') {
      setBanner(toggleMute(audio) ? 'SOUND OFF' : 'SOUND ON', 1.4);
    }
  }
}

// --- Flying update: physics, targets, ground, finish ------------------------------------------

function updateFlying(dt) {
  const plane = game.plane;
  const previousZ = plane.z;
  const controls = readFlightControls(input);
  updateFlightPhysics(plane, controls, dt, game.elapsed);
  game.elapsed += dt;
  refreshClockAndWeather();
  // Weather is physics: crosswind shoves, rain drags/shakes, thermals lift low flight.
  const weather = game.weather;
  plane.x += weather.lateral * dt;
  if (weather.id === 'thermal' && plane.alt < 1150) plane.alt += weather.vertical * dt;
  else plane.alt += weather.vertical * dt * 0.4;
  if (weather.dragKnots) plane.speedKnots = Math.max(58, plane.speedKnots - weather.dragKnots * dt);
  if (weather.shake) plane.shake = Math.max(plane.shake, weather.shake * 0.55);
  // Airfield service pass + live traffic.
  const serviced = checkAirportService(game.course.airports, plane);
  if (serviced) {
    plane.fuel = Math.min(100, plane.fuel + 45);
    plane.damage = Math.max(0, plane.damage - 35);
    plane.extraBonusTotal += 600;
    playRingChime(audio, 400);
    setBanner(`${serviced.code} ${serviced.name} — REFUELLED + REPAIRED +600`);
    refreshScore();
  }
  for (const event of updateTraffic(game.traffic, plane, dt)) {
    if (event.type === 'near-miss') {
      game.nearMisses += 1;
      plane.extraBonusTotal += 250;
      setBanner('TRAFFIC NEAR MISS +250', 1.8);
      refreshScore();
    } else if (event.type === 'collision') {
      const destroyed = applyScrapeDamage(plane, 20);
      playScrapeClatter(audio);
      setBanner(destroyed ? 'MID-AIR COLLISION — AIRFRAME GONE' : 'MID-AIR COLLISION!', 2.2);
      if (destroyed) { finishSortie(false, 'MID-AIR COLLISION', 0); return; }
    }
  }
  game.scrapeCooldown = Math.max(0, game.scrapeCooldown - dt);

  // Soft world bounds: the canyon walls of the sky.
  const centre = canyonCenterAt(plane.z);
  plane.x = clamp(plane.x, centre - 2700, centre + 2700);
  plane.alt = clamp(plane.alt, 0, 2600);

  judgeTargetIfCrossed(previousZ);
  handleGroundContact(dt);

  if (game.state === 'flying' && plane.z > game.course.courseEndZ) {
    finishSortie(false, 'FLEW PAST RUNWAY 12', 0);
  }
  if ((plane.stalled || (plane.shearStrength || 0) > 0.45) && game.elapsed > game.warningBeepAt) {
    playWarningBeep(audio);
    game.warningBeepAt = game.elapsed + 1.7;
  }
  updateEngineAndWind(audio, plane.throttle, plane.speedKnots, plane.stalled);
}

function judgeTargetIfCrossed(previousZ) {
  const target = nextTarget(game.course);
  if (!target || previousZ >= target.z || game.plane.z < target.z) return;
  const verdict = judgeTargetCrossing(target, game.plane);
  const noun = TARGET_KIND_INFO[game.mission.targetKind].noun;
  if (verdict.cleared) {
    target.state = 'cleared';
    game.plane.centreBonusTotal += verdict.points;
    playRingChime(audio, verdict.points);
    const remaining = game.mission.targetCount - clearedCount(game.course);
    setBanner(remaining > 0
      ? `${noun} ${target.index + 1} ✓  +${(game.mission.targetPoints + verdict.points).toLocaleString('en-US')}`
      : 'ALL TARGETS DONE — LAND ON RUNWAY 12');
  } else {
    target.state = 'missed';
    playMissBuzz(audio);
    setBanner(`${noun} ${target.index + 1} MISSED — KEEP FLYING`);
  }
  refreshScore();
}

function handleGroundContact(dt) {
  const plane = game.plane;
  const runway = game.course.runway;
  const groundAlt = groundHeightAt(plane.x, plane.z);
  const overRunway = plane.z >= runway.zStart - 60 && plane.z <= runway.zEnd
    && Math.abs(plane.x - runway.x) < 150;
  const floorAlt = overRunway ? runway.alt : groundAlt;
  if (plane.alt > floorAlt + 17) return;

  const sinkRate = -plane.verticalSpeed;
  if (overRunway && plane.speedKnots < 168) {
    const landing = evaluateLanding(plane, runway);
    playTouchdownThump(audio, clamp(sinkRate / 420, 0, 1));
    if (landing.survivable) {
      plane.alt = runway.alt + 16;
      plane.onGround = true;
      finishSortie(true, `LANDED — ${landing.grade}`, landing.points);
    } else {
      finishSortie(false, 'HARD ARRIVAL ON RUNWAY 12', 0);
    }
    return;
  }
  // Terrain scrape: bounce, bleed speed, take damage proportional to the insult.
  plane.alt = floorAlt + 17;
  if (game.scrapeCooldown <= 0) {
    const severity = clamp(6 + sinkRate * 0.045 + Math.max(0, plane.speedKnots - 170) * 0.05, 6, 34);
    const destroyed = applyScrapeDamage(plane, severity);
    playScrapeClatter(audio);
    game.scrapeCooldown = 0.85;
    setBanner(destroyed ? 'AIRFRAME GONE' : 'TERRAIN STRIKE — CLIMB!', 2.0);
    if (destroyed) { finishSortie(false, 'CRASHED IN THE CANYON', 0); return; }
  }
  plane.pitch = Math.max(plane.pitch, 0.12);
  void dt;
}

function finishSortie(success, headline, landingPoints) {
  const breakdown = missionScoreBreakdown(game.mission, game.course, game.plane, game.elapsed);
  const mode = modeById(game.modeId);
  game.score = Math.round(
    (breakdown.total + landingPoints + game.plane.extraBonusTotal) * mode.multiplier);
  // Campaign stars: land with most targets for 3, half for 2, any landing for 1.
  let stars = 0;
  if (success) {
    const ratio = breakdown.cleared / game.mission.targetCount;
    stars = ratio >= 0.85 ? 3 : ratio >= 0.5 ? 2 : 1;
  }
  // Campaign record: stars, per-route best (local leaderboard), achievements.
  const serviced = servicedCount(game.course.airports);
  const record = recordSortie(game.progress, {
    success, stars, score: game.score, missionId: game.mission.id, modeId: game.modeId,
    cleared: breakdown.cleared, targetCount: game.mission.targetCount,
    serviced, nearMisses: game.nearMisses, landingPoints,
    fuelLeft: game.plane.fuel, damage: game.plane.damage,
  });
  game.stars = game.progress.stars;
  const minutes = Math.floor(game.elapsed / 60), seconds = Math.floor(game.elapsed % 60);
  game.result = {
    success,
    headline,
    lines: [
      `Targets  ${breakdown.cleared}/${game.mission.targetCount}   ·   target points ${breakdown.targetScore.toLocaleString('en-US')}`,
      `Landing  ${landingPoints.toLocaleString('en-US')}   ·   time bonus ${breakdown.timeBonus.toLocaleString('en-US')}  (${minutes}:${String(seconds).padStart(2, '0')})`,
      `Fuel left ${Math.round(game.plane.fuel)}%  (+${breakdown.fuelBonus})   ·   airframe ${Math.round(100 - game.plane.damage)}%  (+${breakdown.hullBonus})`,
      `Airfields serviced ${serviced}/7   ·   atlas bonuses +${game.plane.extraBonusTotal.toLocaleString('en-US')}`
        + (stars ? `   ·   campaign ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}` : ''),
      `Mode ${mode.name} ×${mode.multiplier}   ·   route best ${(game.progress.best[game.mission.id] || 0).toLocaleString('en-US')}`
        + (record.isBest ? '  ★ NEW BEST' : '')
        + `   ·   achievements ${game.progress.achievements.length}/12`,
      ...(record.unlocked.length
        ? [`🏆 Unlocked: ${record.unlocked.map((a) => a.name).join(' · ')}`]
        : []),
    ],
  };
  game.state = 'debrief';
}

// Menu backdrop: the aeroplane cruises the canyon on autopilot behind the cards.
function updateMenuBackdrop(dt) {
  const plane = game.plane;
  game.elapsed += dt;
  refreshClockAndWeather();
  updateTraffic(game.traffic, plane, dt);
  plane.z += 235 * dt;
  if (plane.z > 21000) resetSortie(game.mission.id, 'menu');
  const target = nextTarget(game.course);
  const aimX = target ? target.x : canyonCenterAt(plane.z);
  plane.x += clamp(aimX - 90 - plane.x, -dt * 130, dt * 130);
  plane.alt += clamp(690 + Math.sin(game.elapsed * 0.5) * 70 - plane.alt, -dt * 90, dt * 90);
  plane.roll = Math.sin(game.elapsed * 0.45) * 0.34;
  plane.pitch = Math.sin(game.elapsed * 0.6) * 0.05;
  plane.speedKnots = 208;
  plane.throttle = 0.76;
  if (target && plane.z > target.z) target.state = 'cleared';
}

// --- Rendering ----------------------------------------------------------------------------------

function renderFrame() {
  const plane = game.plane;
  const camera = makeCamera(plane, VIEW_WIDTH, VIEW_HEIGHT);
  game.camera = camera;
  const time = game.elapsed;

  // World layer rolls against the bank so the horizon tilts like flight, not like a poster.
  ctx.save();
  ctx.translate(VIEW_WIDTH / 2, VIEW_HEIGHT / 2);
  ctx.rotate(-plane.roll * (game.view === 'cockpit' ? 0.88 : 0.5));
  ctx.scale(1.09, 1.09);
  ctx.translate(-VIEW_WIDTH / 2, -VIEW_HEIGHT / 2);
  drawSkyAndSun(ctx, VIEW_WIDTH, VIEW_HEIGHT, camera, time, game.clockHour);
  drawCloudLayer(ctx, camera, time);
  drawCanyonTerrain(ctx, camera, time);
  drawRunwayStrip(ctx, camera, game.course.runway, time);
  drawAirports(ctx, camera, game.course.airports, time, nightFactorAt(game.clockHour));
  drawMissionTargets(ctx, camera, game.course, game.mission, time);
  drawTraffic(ctx, camera, game.traffic, time);
  drawBirdFlock(ctx, camera, time);
  if (game.view === 'chase') drawAircraftShadow(ctx, camera, plane);
  ctx.restore();

  drawSpeedStreaks(plane, time);
  if (game.weather) drawWeatherOverlay(ctx, game.weather, time, VIEW_WIDTH, VIEW_HEIGHT);
  // Night falls over the whole scene; HUD and lights stay readable on top.
  const night = nightFactorAt(game.clockHour);
  if (night > 0.02) {
    ctx.fillStyle = `rgba(6,12,30,${night * 0.44})`;
    ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  }
  if (game.view === 'chase') {
    drawChaseAircraft(ctx, plane, VIEW_WIDTH / 2, VIEW_HEIGHT * 0.685,
      1.02 * aircraftTypeById(plane.typeId).drawScale, time);
  } else {
    drawCockpitFrame(ctx, plane, VIEW_WIDTH, VIEW_HEIGHT, time);
  }
  drawDamageVignette(plane, time);

  if (game.state === 'menu') {
    drawMissionSelectOverlay(ctx, game, VIEW_WIDTH, VIEW_HEIGHT);
  } else if (game.view === 'cockpit') {
    drawHeadingTape(ctx, plane, VIEW_WIDTH);
    drawMissionPanel(ctx, game);
    drawTargetMarker(ctx, game, VIEW_WIDTH, VIEW_HEIGHT);
    drawWarnings(ctx, game, VIEW_WIDTH, time);
    if (game.banner && game.bannerUntil > game.elapsed) drawBannerText(game.banner);
  } else {
    drawFullHud(ctx, game, VIEW_WIDTH, VIEW_HEIGHT);
  }
  if (game.state === 'debrief') drawDebriefOverlay(ctx, game, VIEW_WIDTH, VIEW_HEIGHT);
  if (game.paused) drawPausedOverlay();
}

function drawSpeedStreaks(plane, time) {
  const strength = clamp((plane.speedKnots - 235) / 115, 0, 1);
  if (strength <= 0.03) return;
  ctx.strokeStyle = `rgba(255,255,255,${0.28 * strength})`;
  ctx.lineWidth = 2.4; ctx.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const seed = i * 37.7 + Math.floor(time * 9) * 13.1;
    const angle = (seed % 360) * Math.PI / 180;
    const radius = 330 + (seed * 7) % 260;
    const x = VIEW_WIDTH / 2 + Math.cos(angle) * radius;
    const y = VIEW_HEIGHT / 2 + Math.sin(angle) * radius * 0.72;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(angle) * 46, y + Math.sin(angle) * 33);
    ctx.stroke();
  }
}

function drawDamageVignette(plane, time) {
  const hurt = clamp(plane.damage / 100, 0, 1) * (0.16 + 0.07 * Math.sin(time * 5));
  const edge = ctx.createRadialGradient(
    VIEW_WIDTH / 2, VIEW_HEIGHT / 2, VIEW_HEIGHT * 0.42,
    VIEW_WIDTH / 2, VIEW_HEIGHT / 2, VIEW_HEIGHT * 0.86,
  );
  edge.addColorStop(0, 'rgba(0,0,0,0)');
  edge.addColorStop(1, hurt > 0.03 ? `rgba(150,18,10,${hurt + 0.12})` : 'rgba(4,12,24,0.20)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
}

function drawBannerText(text) {
  ctx.fillStyle = 'rgba(8,22,38,0.68)';
  ctx.strokeStyle = 'rgba(140,205,255,0.6)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.roundRect(VIEW_WIDTH / 2 - 300, VIEW_HEIGHT * 0.6, 600, 58, 14);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 27px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, VIEW_WIDTH / 2, VIEW_HEIGHT * 0.6 + 30);
}

function drawPausedOverlay() {
  ctx.fillStyle = 'rgba(6,16,30,0.45)';
  ctx.fillRect(0, 0, VIEW_WIDTH, VIEW_HEIGHT);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 54px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('PAUSED', VIEW_WIDTH / 2, VIEW_HEIGHT / 2 - 24);
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillText('P to resume · R restart · F cockpit / chase', VIEW_WIDTH / 2, VIEW_HEIGHT / 2 + 28);
}

// --- Boot and main loop ---------------------------------------------------------------------------

resetSortie('rings', 'menu');
const shotParam = new URLSearchParams(window.location.search).get('shot');
if (shotParam) applyShotPreset(shotParam);
else poseMidCanyon(2, 1700), game.state = 'menu', refreshScore(), refreshClockAndWeather();

let lastTimestamp = performance.now();
function gameLoop(timestamp) {
  const dt = clamp((timestamp - lastTimestamp) / 1000, 0, 0.05);
  lastTimestamp = timestamp;
  handleInputEvents();
  if (!game.paused && !game.shotMode) {
    if (game.state === 'flying') updateFlying(dt);
    else if (game.state === 'menu') updateMenuBackdrop(dt);
    else game.elapsed += dt;
  } else if (game.shotMode) {
    game.elapsed += dt; // props spin and rings pulse; the posed scene holds still
    if (game.bannerUntil > 900) game.bannerUntil = game.elapsed + 999;
  }
  renderFrame();
  requestAnimationFrame(gameLoop);
}
requestAnimationFrame(gameLoop);
