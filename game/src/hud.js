// hud.js — the glass layer: heading tape, speed and altitude tapes, pitch ladder,
// mission panel, minimap, throttle/fuel/damage bars, target marker and warnings.
// Big numerals, high contrast: the HUD must still read when the cover is shrunk.

import { canyonCenterAt, clamp, projectPoint } from './terrain.js';
import { TARGET_KIND_INFO, TOTAL_TARGETS, clearedCount, nextTarget, targetDistanceLabel } from './missions.js';
import { CONTROL_HELP_LINES } from './input.js';
import { formatClock, nextAirport, servicedCount } from './atlas.js';
import { AIRCRAFT_TYPES, aircraftTypeById } from './aircraft.js';
import { ACHIEVEMENTS, MODES, bestTotal, modeById, totalStars } from './progress.js';

const HUD_CYAN = '#8fe3ff';
const HUD_AMBER = '#ffd23e';
const PANEL_FILL = 'rgba(8,22,38,0.62)';
const PANEL_EDGE = 'rgba(140,205,255,0.55)';

function panel(ctx, x, y, w, h, radius = 12) {
  ctx.fillStyle = PANEL_FILL;
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, radius); ctx.fill(); ctx.stroke();
}
function hudText(ctx, text, x, y, size, colour, align = 'left', weight = 800) {
  ctx.fillStyle = colour;
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y);
}

export function drawFullHud(ctx, game, width, height) {
  const { plane, mission, course } = game;
  drawHeadingTape(ctx, plane, width);
  drawSpeedTape(ctx, plane, height);
  drawAltitudeTape(ctx, plane, width, height);
  drawPitchLadderAndFlightPath(ctx, plane, width, height);
  drawMissionPanel(ctx, game);
  drawMinimap(ctx, game, width, height);
  drawThrottleFuelDamage(ctx, plane, height);
  drawTargetMarker(ctx, game, width, height);
  drawWarnings(ctx, game, width, timeNow(game));
  if (game.banner && game.bannerUntil > game.elapsed) drawBanner(ctx, game.banner, width, height);
}

function timeNow(game) { return game.elapsed; }

// --- Top: heading tape with cardinal letters and a course bug ---------------------------------

export function drawHeadingTape(ctx, plane, width) {
  const tapeW = 520, tapeX = width / 2 - tapeW / 2, tapeY = 16;
  panel(ctx, tapeX, tapeY, tapeW, 52, 10);
  const pxPerDeg = tapeW / 90;
  ctx.save();
  ctx.beginPath(); ctx.roundRect(tapeX + 3, tapeY + 3, tapeW - 6, 46, 8); ctx.clip();
  for (let offset = -50; offset <= 50; offset += 5) {
    const heading = ((Math.round(plane.headingDeg / 5) * 5 + offset) % 360 + 360) % 360;
    const x = width / 2 + (heading - plane.headingDeg + (heading - plane.headingDeg > 180 ? -360 : heading - plane.headingDeg < -180 ? 360 : 0)) * pxPerDeg;
    if (x < tapeX || x > tapeX + tapeW) continue;
    const major = heading % 30 === 0;
    ctx.strokeStyle = major ? '#eaf6ff' : 'rgba(190,225,250,0.65)';
    ctx.lineWidth = major ? 2.4 : 1.4;
    ctx.beginPath();
    ctx.moveTo(x, tapeY + 34);
    ctx.lineTo(x, tapeY + (major ? 20 : 27));
    ctx.stroke();
    if (major) {
      const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[heading] || String(heading / 10).padStart(2, '0');
      hudText(ctx, label, x, tapeY + 13, 15, heading % 90 === 0 ? HUD_AMBER : '#eaf6ff', 'center');
    }
  }
  ctx.restore();
  // Centre readout box.
  ctx.fillStyle = '#0a1c30';
  ctx.strokeStyle = HUD_AMBER; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(width / 2 - 40, tapeY + 30, 80, 34, 7); ctx.fill(); ctx.stroke();
  hudText(ctx, `${String(Math.round(plane.headingDeg) % 360).padStart(3, '0')}°`, width / 2, tapeY + 48, 22, '#ffffff', 'center');
  ctx.fillStyle = HUD_AMBER;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 8, tapeY + 30); ctx.lineTo(width / 2 + 8, tapeY + 30); ctx.lineTo(width / 2, tapeY + 20);
  ctx.closePath(); ctx.fill();
}

// --- Sides: airspeed tape (left) and altitude tape (right) -----------------------------------

function drawVerticalTape(ctx, x, y, w, h, value, step, label, accent, format) {
  panel(ctx, x, y, w, h, 12);
  hudText(ctx, label, x + w / 2, y + 20, 14, accent, 'center');
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + 3, y + 34, w - 6, h - 70, 8); ctx.clip();
  const centreY = y + h / 2 + 8;
  const pxPerUnit = 44 / step;
  const base = Math.round(value / step) * step;
  for (let v = base - step * 3; v <= base + step * 3; v += step) {
    if (v < 0) continue;
    const tickY = centreY - (v - value) * pxPerUnit;
    ctx.strokeStyle = 'rgba(210,238,255,0.8)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(x + w - 22, tickY); ctx.lineTo(x + w - 9, tickY); ctx.stroke();
    hudText(ctx, format(v), x + w - 28, tickY, 14, 'rgba(230,246,255,0.9)', 'right', 700);
  }
  ctx.restore();
  ctx.fillStyle = '#0a1c30';
  ctx.strokeStyle = accent; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.roundRect(x + 6, centreY - 21, w - 12, 42, 8); ctx.fill(); ctx.stroke();
  hudText(ctx, format(Math.round(value)), x + w / 2, centreY + 1, 25, '#ffffff', 'center');
}

export function drawSpeedTape(ctx, plane, height) {
  const y = height / 2 - 150;
  drawVerticalTape(ctx, 18, y, 104, 300, plane.speedKnots, 20, 'KNOTS', HUD_CYAN, (v) => String(v));
  // Stall band creeping up the tape.
  if (plane.speedKnots < 96) {
    hudText(ctx, plane.stalled ? 'STALL' : 'SLOW', 70, y + 312, 17, plane.stalled ? '#ff5c4d' : HUD_AMBER, 'center');
  }
}
export function drawAltitudeTape(ctx, plane, width, height) {
  const y = height / 2 - 150;
  drawVerticalTape(ctx, width - 122, y, 104, 300, Math.max(0, plane.alt), 200, 'ALT FT', HUD_AMBER,
    (v) => v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v));
  const vs = Math.round(plane.verticalSpeed * 6 / 10) * 10;
  hudText(ctx, `${vs >= 0 ? '▲' : '▼'} ${Math.abs(vs)}`, width - 70, y + 312, 16,
    vs >= 0 ? '#9fe8b1' : '#ffb27f', 'center');
}

// --- Centre: pitch ladder, flight-path marker, bank pointer -----------------------------------

export function drawPitchLadderAndFlightPath(ctx, plane, width, height) {
  const cx = width / 2, cy = height * 0.44;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.roll * 0.85);
  ctx.strokeStyle = 'rgba(160,230,255,0.85)';
  ctx.lineWidth = 2.2;
  for (const stepDeg of [-20, -10, 10, 20]) {
    const y = (stepDeg * 4.4) + plane.pitch * 250;
    if (Math.abs(y) > 150) continue;
    const half = stepDeg % 20 === 0 ? 58 : 42;
    ctx.beginPath();
    ctx.moveTo(-half, y); ctx.lineTo(-half * 0.42, y); ctx.lineTo(-half * 0.42, y + (stepDeg > 0 ? 9 : -9));
    ctx.moveTo(half, y); ctx.lineTo(half * 0.42, y); ctx.lineTo(half * 0.42, y + (stepDeg > 0 ? 9 : -9));
    ctx.stroke();
    hudText(ctx, String(Math.abs(stepDeg)), -half - 20, y, 13, 'rgba(190,235,255,0.9)', 'center', 700);
    hudText(ctx, String(Math.abs(stepDeg)), half + 20, y, 13, 'rgba(190,235,255,0.9)', 'center', 700);
  }
  // Horizon bar.
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2.6;
  const horizonY = plane.pitch * 250;
  ctx.beginPath();
  ctx.moveTo(-112, horizonY); ctx.lineTo(-40, horizonY);
  ctx.moveTo(40, horizonY); ctx.lineTo(112, horizonY);
  ctx.stroke();
  ctx.restore();
  // Flight-path marker: where the aeroplane is actually going.
  const fpmY = cy - plane.verticalSpeed * 0.16;
  ctx.strokeStyle = HUD_AMBER; ctx.lineWidth = 3; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(cx, fpmY, 13, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx - 30, fpmY); ctx.lineTo(cx - 13, fpmY);
  ctx.moveTo(cx + 13, fpmY); ctx.lineTo(cx + 30, fpmY);
  ctx.moveTo(cx, fpmY - 13); ctx.lineTo(cx, fpmY - 24);
  ctx.stroke();
  // Bank pointer under the heading tape.
  const bankY = 92;
  ctx.strokeStyle = 'rgba(210,240,255,0.85)'; ctx.lineWidth = 2;
  for (const bankDeg of [-60, -30, 0, 30, 60]) {
    const a = (bankDeg - 90) * Math.PI / 180;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 44, bankY + 44 + Math.sin(a) * 44);
    ctx.lineTo(cx + Math.cos(a) * 54, bankY + 44 + Math.sin(a) * 54);
    ctx.stroke();
  }
  const pointerAngle = (-90 + plane.roll * 180 / Math.PI) * Math.PI / 180;
  ctx.fillStyle = HUD_AMBER;
  ctx.beginPath();
  ctx.moveTo(cx + Math.cos(pointerAngle) * 40, bankY + 44 + Math.sin(pointerAngle) * 40);
  ctx.lineTo(cx + Math.cos(pointerAngle + 0.16) * 54, bankY + 44 + Math.sin(pointerAngle + 0.16) * 54);
  ctx.lineTo(cx + Math.cos(pointerAngle - 0.16) * 54, bankY + 44 + Math.sin(pointerAngle - 0.16) * 54);
  ctx.closePath(); ctx.fill();
}

// --- Mission panel, minimap, systems bars -------------------------------------------------------

export function drawMissionPanel(ctx, game) {
  const { mission, course, plane } = game;
  panel(ctx, 18, 16, 356, 158);
  hudText(ctx, 'SKYWARD II', 36, 40, 24, '#ffffff');
  hudText(ctx, 'SKY ATLAS', 196, 40, 15, HUD_AMBER);
  const type = aircraftTypeById(plane.typeId);
  hudText(ctx, type.name, 356, 40, 15, type.accent, 'right');
  hudText(ctx, mission.title, 36, 66, 16, mission.accent);
  const done = clearedCount(course);
  const goalWord = TARGET_KIND_INFO[mission.targetKind].goal;
  hudText(ctx, `${goalWord}  ${done}/${mission.targetCount}`, 36, 94, 21, '#eaf6ff');
  course.targets.forEach((target, i) => {
    const x = 178 + i * 12.4, y = 94;
    ctx.fillStyle = target.state === 'cleared' ? '#57e389'
      : target.state === 'missed' ? '#5a6a7a'
      : target === nextTarget(course) ? mission.accent : 'rgba(190,225,250,0.4)';
    ctx.beginPath(); ctx.arc(x, y, 4.4, 0, Math.PI * 2); ctx.fill();
  });
  const minutes = Math.floor(game.elapsed / 60), seconds = Math.floor(game.elapsed % 60);
  hudText(ctx, `TIME ${minutes}:${String(seconds).padStart(2, '0')}`, 36, 120, 15, 'rgba(205,232,250,0.92)', 'left', 700);
  hudText(ctx, `SCORE ${game.score.toLocaleString('en-US')}`, 356, 120, 16, HUD_AMBER, 'right');
  // Atlas line: clock + weather + next airfield — the scale, always on screen.
  const hour = game.clockHour ?? mission.startHour;
  const weather = game.weather;
  const airport = course.airports ? nextAirport(course.airports, plane.z) : null;
  const airportText = airport
    ? `${airport.code} ${Math.max(0, (airport.z - plane.z) / 3280).toFixed(1)}km`
    : 'RWY12 HOME';
  const serviced = course.airports ? servicedCount(course.airports) : 0;
  hudText(ctx, formatClock(hour), 36, 148, 15, '#eaf6ff', 'left', 700);
  if (weather) hudText(ctx, `${weather.icon} ${weather.name}`, 102, 148, 13.5, weather.colour, 'left', 700);
  hudText(ctx, `✈ ${airportText} · ${serviced}/7`, 356, 148, 13.5, '#9fe8b1', 'right', 700);
  if (plane.gearDown) hudText(ctx, 'GEAR ▼', 356, 66, 15, '#9fe8b1', 'right');
}

export function drawMinimap(ctx, game, width, height) {
  const mapW = 196, mapH = 212, x0 = width - mapW - 18, y0 = height - mapH - 18;
  panel(ctx, x0, y0, mapW, mapH);
  hudText(ctx, 'SKY ATLAS · 8 FIELDS', x0 + 14, y0 + 20, 13, HUD_CYAN);
  const { plane, course, mission } = game;
  const zSpan = 26000;
  const mapPoint = (x, z) => ({
    x: x0 + mapW / 2 + clamp((x - plane.x) * 0.052, -mapW / 2 + 12, mapW / 2 - 12),
    y: y0 + mapH - 34 - clamp((z - (plane.z - 2600)) / zSpan, 0, 1) * (mapH - 92),
  });
  // River-canyon ribbon.
  ctx.strokeStyle = 'rgba(64,160,110,0.85)'; ctx.lineWidth = 17; ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i <= 16; i++) {
    const z = plane.z - 2600 + (i / 16) * zSpan;
    const p = mapPoint(canyonCenterAt(z), z);
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(70,190,225,0.9)'; ctx.lineWidth = 3.4;
  ctx.stroke();
  // Targets and runway.
  for (const target of course.targets) {
    const p = mapPoint(target.x, target.z);
    ctx.fillStyle = target.state === 'cleared' ? '#57e389'
      : target.state === 'missed' ? '#5a6a7a'
      : target === nextTarget(course) ? mission.accent : '#8fe3ff';
    ctx.beginPath(); ctx.arc(p.x, p.y, target === nextTarget(course) ? 6 : 4, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(6,18,30,0.8)'; ctx.lineWidth = 1.4; ctx.stroke();
  }
  const runwayP = mapPoint(course.runway.x, (course.runway.zStart + course.runway.zEnd) / 2);
  ctx.save();
  ctx.translate(runwayP.x, runwayP.y); ctx.rotate(0.24);
  ctx.fillStyle = '#e8eef4';
  ctx.fillRect(-4, -17, 8, 34);
  ctx.fillStyle = '#33475e';
  ctx.fillRect(-1.2, -17, 2.4, 34);
  ctx.restore();
  hudText(ctx, 'RWY 12', runwayP.x + 12, runwayP.y, 11, '#ffffff', 'left', 700);
  // The 6 airfields: amber squares (green once serviced), home is the runway below.
  if (course.airports) {
    for (const airport of course.airports) {
      if (airport.home) continue;
      const p = mapPoint(airport.x, airport.z);
      ctx.fillStyle = airport.serviced ? '#57e389' : '#ffd23e';
      ctx.strokeStyle = 'rgba(6,18,30,0.85)'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.roundRect(p.x - 5, p.y - 5, 10, 10, 2.5); ctx.fill(); ctx.stroke();
      if (p.y > y0 + 34 && p.y < y0 + mapH - 26) hudText(ctx, airport.code, p.x + 8, p.y, 9.5, airport.serviced ? '#9fe8b1' : '#ffe28a', 'left', 700);
    }
  }
  // Live traffic as white dots with a heading tick.
  if (game.traffic) {
    for (const t of game.traffic) {
      const p = mapPoint(t.x, t.z);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x, p.y + (t.dir > 0 ? -7 : 7));
      ctx.stroke();
    }
  }
  // Own ship.
  const own = mapPoint(plane.x, plane.z);
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#f26722'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(own.x, own.y - 11); ctx.lineTo(own.x + 8, own.y + 8);
  ctx.lineTo(own.x, own.y + 3.6); ctx.lineTo(own.x - 8, own.y + 8);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  hudText(ctx, 'N ↑', x0 + mapW - 14, y0 + 20, 13, HUD_AMBER, 'right');
}

export function drawThrottleFuelDamage(ctx, plane, height) {
  const x = 18, y = height - 168;
  panel(ctx, x, y, 248, 150);
  const bar = (label, value, colour, rowY, suffix) => {
    hudText(ctx, label, x + 16, rowY, 14, 'rgba(215,238,252,0.95)', 'left', 700);
    ctx.fillStyle = 'rgba(120,160,200,0.28)';
    ctx.beginPath(); ctx.roundRect(x + 16, rowY + 12, 168, 13, 6); ctx.fill();
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.roundRect(x + 16, rowY + 12, Math.max(4, 168 * clamp(value, 0, 1)), 13, 6); ctx.fill();
    hudText(ctx, suffix, x + 232, rowY + 18, 15, '#ffffff', 'right');
  };
  bar('THROTTLE', plane.throttle, '#f26722', y + 24, `${Math.round(plane.throttle * 100)}%`);
  bar('FUEL', plane.fuel / 100, plane.fuel < 22 ? '#ff5c4d' : '#39b6d8', y + 72, `${Math.round(plane.fuel)}%`);
  bar('AIRFRAME', 1 - plane.damage / 100, plane.damage > 55 ? '#ff5c4d' : '#57e389', y + 120,
    `${Math.round(100 - plane.damage)}%`);
}

// --- Target marker, warnings, banner ------------------------------------------------------------

export function drawTargetMarker(ctx, game, width, height) {
  const { plane, course, mission, camera } = game;
  const target = nextTarget(course);
  const aim = target || { x: course.runway.x, alt: 120, z: course.runway.zStart + 500 };
  const p = projectPoint(camera, aim.x, aim.alt, aim.z);
  const label = target
    ? `${TARGET_KIND_INFO[mission.targetKind].glyph} ${target.index + 1} · ${targetDistanceLabel(target, plane)}`
    : `RUNWAY 12 · ${targetDistanceLabel(null, plane) === 'RUNWAY 12' ? Math.max(0, Math.round((course.runway.zStart - plane.z) / 3280 * 10) / 10) + ' km' : ''}`;
  if (!p) return;
  const mx = clamp(p.x, 90, width - 90);
  const my = clamp(p.y, 120, height - 190);
  const offScreen = mx !== p.x || my !== p.y;
  ctx.strokeStyle = mission.accent; ctx.lineWidth = 3;
  ctx.save();
  ctx.translate(mx, my); ctx.rotate(Math.PI / 4);
  ctx.strokeRect(-15, -15, 30, 30);
  ctx.restore();
  ctx.fillStyle = mission.accent;
  ctx.beginPath(); ctx.arc(mx, my, 3.4, 0, Math.PI * 2); ctx.fill();
  if (offScreen) {
    const angle = Math.atan2(p.y - my, p.x - mx);
    ctx.save();
    ctx.translate(mx + Math.cos(angle) * 34, my + Math.sin(angle) * 34);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(11, 0); ctx.lineTo(-7, -8); ctx.lineTo(-7, 8);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  panel(ctx, mx - 92, my + 26, 184, 34, 9);
  hudText(ctx, label, mx, my + 44, 15, '#ffffff', 'center');
}

export function drawWarnings(ctx, game, width, timeSeconds) {
  const { plane } = game;
  const warnings = [];
  if (plane.stalled) warnings.push({ text: '⚠ STALL — NOSE DOWN, POWER UP', colour: '#ff5c4d' });
  else if ((plane.shearStrength || 0) > 0.3) warnings.push({ text: '⚠ WIND SHEAR IN THE NARROWS', colour: HUD_AMBER });
  if (plane.fuel <= 0) warnings.push({ text: '⚠ FUEL EXHAUSTED — GLIDE TO RUNWAY 12', colour: '#ff5c4d' });
  else if (plane.fuel < 18) warnings.push({ text: '⚠ FUEL LOW', colour: HUD_AMBER });
  if (plane.damage > 70) warnings.push({ text: '⚠ AIRFRAME CRITICAL', colour: '#ff5c4d' });
  if (game.weather && game.weather.id === 'rain') warnings.push({ text: '☂ RAIN SQUALL — DRAG + TURBULENCE', colour: '#8fe3ff' });
  else if (game.weather && game.weather.id === 'crosswind') warnings.push({ text: '≋ CROSSWIND — HOLD YOUR LINE', colour: HUD_AMBER });
  else if (game.weather && game.weather.id === 'thermal') warnings.push({ text: '↟ THERMAL LIFT — FREE CLIMB LOW DOWN', colour: '#ffb27f' });
  warnings.slice(0, 2).forEach((warning, i) => {
    if (Math.sin(timeSeconds * 6.5) < -0.55 && i === 0) return; // blink the top warning
    const y = 152 + i * 42;
    ctx.fillStyle = 'rgba(40,10,8,0.72)';
    ctx.strokeStyle = warning.colour; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.roundRect(width / 2 - 238, y, 476, 36, 9); ctx.fill(); ctx.stroke();
    hudText(ctx, warning.text, width / 2, y + 19, 17, warning.colour, 'center');
  });
}

export function drawBanner(ctx, text, width, height) {
  panel(ctx, width / 2 - 300, height * 0.6, 600, 58, 14);
  hudText(ctx, text, width / 2, height * 0.6 + 30, 27, '#ffffff', 'center');
}

// --- Menu and debrief overlays (drawn over the live scene, never instead of it) ----------------

export function drawMissionSelectOverlay(ctx, game, width, height) {
  ctx.fillStyle = 'rgba(6,16,30,0.46)';
  ctx.fillRect(0, 0, width, height);
  // Title block: the countable scale is the headline, not a footnote.
  hudText(ctx, 'SKYWARD II', width / 2, 44, 54, '#ffffff', 'center');
  hudText(ctx, '8-AIRPORT SKY ATLAS', width / 2, 82, 24, HUD_AMBER, 'center');
  const progress = game.progress || { stars: {}, best: {}, achievements: [], sorties: 0, landings: 0 };
  const starsTotal = totalStars(progress);
  hudText(ctx,
    `12 ROUTES · ${TOTAL_TARGETS} TARGETS · 5 AIRCRAFT · 8 AIRFIELDS · 6 WEATHERS · 14 TRAFFIC · 24H CLOCK`,
    width / 2, 108, 16.5, 'rgba(225,242,255,0.97)', 'center', 700);
  hudText(ctx,
    `3 MODES (V) · 12 ACHIEVEMENTS · CAMPAIGN ★ ${starsTotal}/36 · 🏆 ${progress.achievements.length}/${ACHIEVEMENTS.length}`
    + (bestTotal(progress) > 0 ? ` · BEST TOTAL ${bestTotal(progress).toLocaleString('en-US')}` : '')
    + ` · MODE ${modeById(game.modeId).name} ×${modeById(game.modeId).multiplier}`,
    width / 2, 128, 14.5, HUD_AMBER, 'center', 700);
  // 12 route cards, 4x3.
  const cardW = 272, cardH = 100, gap = 14;
  const gridX = width / 2 - (cardW * 4 + gap * 3) / 2;
  game.missions.forEach((mission, i) => {
    const x = gridX + (i % 4) * (cardW + gap);
    const y = 142 + Math.floor(i / 4) * (cardH + 10);
    const selected = mission.id === game.mission.id;
    ctx.fillStyle = selected ? 'rgba(16,44,72,0.94)' : 'rgba(8,22,38,0.84)';
    ctx.strokeStyle = selected ? mission.accent : PANEL_EDGE;
    ctx.lineWidth = selected ? 3.4 : 1.8;
    ctx.beginPath(); ctx.roundRect(x, y, cardW, cardH, 14); ctx.fill(); ctx.stroke();
    const stars = game.stars && game.stars[mission.id] ? '★'.repeat(game.stars[mission.id]) : '';
    hudText(ctx, `PRESS ${mission.key} · ${mission.tag}`, x + 14, y + 17, 11.5, mission.accent);
    if (stars) hudText(ctx, stars, x + cardW - 14, y + 17, 14, HUD_AMBER, 'right');
    hudText(ctx, mission.title, x + 14, y + 40, 17.5, '#ffffff');
    wrapText(ctx, mission.brief, x + 14, y + 57, cardW - 28, 14, 12, 'rgba(222,240,252,0.95)');
    const best = progress.best[mission.id];
    hudText(ctx, `${mission.targetCount} targets · ${mission.targetPoints.toLocaleString('en-US')} pts · ${formatClock(mission.startHour)}`
      + (best ? ` · BEST ${best.toLocaleString('en-US')}` : ''),
      x + 14, y + cardH - 10, 12, mission.accent, 'left', 700);
  });
  // Aircraft row: 5 types, Q/E swaps, stats are real flight-model differences.
  const rowY = 142 + 3 * (cardH + 10) + 2;
  const airW = (cardW * 4 + gap * 3 - gap * 4) / 5;
  AIRCRAFT_TYPES.forEach((type, i) => {
    const x = gridX + i * (airW + gap);
    const selected = type.id === (game.aircraftTypeId || 'kestrel');
    ctx.fillStyle = selected ? 'rgba(16,44,72,0.94)' : 'rgba(8,22,38,0.84)';
    ctx.strokeStyle = selected ? type.accent : PANEL_EDGE;
    ctx.lineWidth = selected ? 3.2 : 1.8;
    ctx.beginPath(); ctx.roundRect(x, rowY, airW, 56, 12); ctx.fill(); ctx.stroke();
    ctx.fillStyle = type.accent;
    ctx.beginPath(); ctx.arc(x + 22, rowY + 28, 12, 0, Math.PI * 2); ctx.fill();
    hudText(ctx, '✈', x + 22, rowY + 29, 15, '#ffffff', 'center');
    hudText(ctx, type.name, x + 42, rowY + 18, 15.5, '#ffffff');
    hudText(ctx, type.role, x + 42, rowY + 38, 11.5, type.accent, 'left', 700);
  });
  // Mode strip + rules: how the world works, on the first screen.
  const rulesY = rowY + 66;
  panel(ctx, gridX, rulesY, cardW * 4 + gap * 3, 118, 16);
  hudText(ctx, MODES.map((m) => `${m.id === game.modeId ? '▶ ' : ''}${m.name} ×${m.multiplier}`).join('    ·    ')
    + '      (press V to switch mode)',
    width / 2, rulesY + 18, 15, HUD_AMBER, 'center');
  hudText(ctx, 'LOW PASS <300 FT OVER ANY OF 7 OUTFIELDS = REFUEL + REPAIR +600 · NEAR-MISS TRAFFIC +250 · LAND ON RUNWAY 12 TO FINISH',
    width / 2, rulesY + 42, 14.5, '#eaf6ff', 'center');
  CONTROL_HELP_LINES.forEach((line, i) => {
    hudText(ctx, line, width / 2, rulesY + 64 + i * 18, 14, 'rgba(222,240,252,0.95)', 'center', 600);
  });
  hudText(ctx, 'Press ENTER (or tap) to take off', width / 2, rulesY + 140, 23, HUD_AMBER, 'center');
}

export function drawDebriefOverlay(ctx, game, width, height) {
  ctx.fillStyle = 'rgba(6,16,30,0.52)';
  ctx.fillRect(0, 0, width, height);
  const result = game.result;
  panel(ctx, width / 2 - 340, 150, 680, 470, 20);
  hudText(ctx, result.headline, width / 2, 208, 44, result.success ? '#9fe8b1' : '#ff8a7a', 'center');
  hudText(ctx, game.mission.title, width / 2, 248, 19, game.mission.accent, 'center');
  result.lines.forEach((line, i) => {
    hudText(ctx, line, width / 2, 302 + i * 36, 21, '#eaf6ff', 'center', 650);
  });
  hudText(ctx, `FINAL SCORE  ${game.score.toLocaleString('en-US')}`, width / 2, 302 + result.lines.length * 36 + 22, 30, HUD_AMBER, 'center');
  hudText(ctx, 'R fly it again · 1–9,0,−,= change route · Q/E aircraft · V mode', width / 2, 578, 18, 'rgba(222,240,252,0.95)', 'center', 600);
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, size, colour) {
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  const words = text.split(' ');
  let line = '', lineY = y;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      hudText(ctx, line, x, lineY, size, colour, 'left', 600);
      line = word; lineY += lineHeight;
    } else line = trial;
  }
  if (line) hudText(ctx, line, x, lineY, size, colour, 'left', 600);
}
