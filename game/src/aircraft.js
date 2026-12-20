// aircraft.js — 5 flyable aeroplanes, their flight model, chase view and cockpit.
// KESTREL is balanced, ALBATROSS is a slow fuel-sipping cargo hauler that shrugs off
// scrapes, FALCON is fast and agile but thirsty and stalls early, OSPREY is a tough
// slow bush plane that turns on a coin, COMET is a thirsty jet that outruns weather.
// Q/E swaps in the menu.
// Arcade physics with real decisions: throttle trades speed against fuel, bank trades
// turn rate against sink, and a slow nose-high aeroplane stalls whether you like it or not.

import { canyonCenterAt, clamp, groundHeightAt, lerp, projectPoint } from './terrain.js';

export const AIRCRAFT_TYPES = [
  {
    id: 'kestrel', name: 'KESTREL', role: 'BALANCED TWIN', accent: '#f26722', darkAccent: '#e04e12',
    topSpeedFactor: 1.0, fuelBurnFactor: 1.0, agilityFactor: 1.0, stallKnots: 76,
    scrapeFactor: 1.0, drawScale: 1.0, blurb: 'The all-rounder. No surprises.',
  },
  {
    id: 'albatross', name: 'ALBATROSS', role: 'CARGO HAULER', accent: '#2ca88a', darkAccent: '#1c7a62',
    topSpeedFactor: 0.84, fuelBurnFactor: 0.62, agilityFactor: 0.78, stallKnots: 62,
    scrapeFactor: 0.55, drawScale: 1.13, blurb: 'Slow, sips fuel, shrugs off scrapes.',
  },
  {
    id: 'falcon', name: 'FALCON', role: 'RACER', accent: '#3c78e8', darkAccent: '#2456b8',
    topSpeedFactor: 1.22, fuelBurnFactor: 1.45, agilityFactor: 1.3, stallKnots: 92,
    scrapeFactor: 1.25, drawScale: 0.92, blurb: 'Fast and agile. Thirsty, stalls early.',
  },
  {
    id: 'osprey', name: 'OSPREY', role: 'BUSH PLANE', accent: '#c86dd7', darkAccent: '#9b4fae',
    topSpeedFactor: 0.74, fuelBurnFactor: 0.8, agilityFactor: 1.42, stallKnots: 54,
    scrapeFactor: 0.42, drawScale: 1.06, blurb: 'Slow, turns tight, shrugs off hits.',
  },
  {
    id: 'comet', name: 'COMET', role: 'JET', accent: '#e83c8a', darkAccent: '#b81e66',
    topSpeedFactor: 1.45, fuelBurnFactor: 2.1, agilityFactor: 0.92, stallKnots: 108,
    scrapeFactor: 1.5, drawScale: 0.88, blurb: 'Blistering jet. Drinks fuel, fragile.',
  },
];
export function aircraftTypeById(id) {
  return AIRCRAFT_TYPES.find((t) => t.id === id) || AIRCRAFT_TYPES[0];
}

export function createAircraftState(startZ, typeId = 'kestrel') {
  return {
    x: canyonCenterAt(startZ), alt: 720, z: startZ,
    speedKnots: 168, throttle: 0.62,
    pitch: 0.02, roll: 0, headingRelDeg: 0, headingDeg: 12,
    verticalSpeed: 0, fuel: 100, damage: 0,
    gearDown: false, stalled: false, onGround: false,
    centreBonusTotal: 0, extraBonusTotal: 0, shake: 0, typeId,
  };
}

export function canyonCourseHeadingDeg(z) {
  const slope = (canyonCenterAt(z + 400) - canyonCenterAt(z - 400)) / 800;
  return 12 + Math.atan(slope) * 180 / Math.PI;
}

// Wind shear lives where the canyon narrows: a lateral shove plus a vertical bump,
// strongest in bands the pilot can learn. Returns {lateral, vertical, strength}.
export function windShearAt(z, timeSeconds) {
  const band = Math.sin(z * 0.0011 + 2.2);
  const strength = clamp((band - 0.55) / 0.45, 0, 1);
  return {
    strength,
    lateral: strength * Math.sin(timeSeconds * 1.7 + z * 0.002) * 46,
    vertical: strength * Math.sin(timeSeconds * 2.6 + 1.3) * 55,
  };
}

export function updateFlightPhysics(plane, controls, dt, timeSeconds) {
  const type = aircraftTypeById(plane.typeId);
  // Throttle is a lever, not a switch: it travels, and the engine spools behind it.
  plane.throttle = clamp(plane.throttle + controls.throttleCommand * dt * 0.55, 0, 1);
  const fuelLeft = plane.fuel > 0;
  const effectiveThrottle = fuelLeft ? plane.throttle : 0;
  plane.fuel = Math.max(0, plane.fuel - dt * (0.16 + effectiveThrottle * effectiveThrottle * 0.82) * type.fuelBurnFactor);

  // Attitude chases the controls; a stalled wing stops answering and drops the nose.
  const rollTarget = controls.rollCommand * 1.08;
  const pitchTarget = plane.stalled ? -0.34 : controls.pitchCommand * 0.44;
  plane.roll += clamp(rollTarget - plane.roll, -dt * 2.6 * type.agilityFactor, dt * 2.6 * type.agilityFactor);
  plane.pitch += clamp(pitchTarget - plane.pitch, -dt * 1.9 * type.agilityFactor, dt * 1.9 * type.agilityFactor);

  // Airspeed: thrust against drag, gravity helping downhill and taxing every climb.
  const targetSpeed = 52 + effectiveThrottle * 272 * type.topSpeedFactor - plane.pitch * 128
    - Math.abs(plane.roll) * 16 - (controls.airBrake ? 68 : 0) - (plane.gearDown ? 14 : 0);
  plane.speedKnots += clamp(targetSpeed - plane.speedKnots, -dt * 34, dt * 26);
  plane.speedKnots = clamp(plane.speedKnots, 34, 348 * type.topSpeedFactor + 20);

  plane.stalled = plane.speedKnots < type.stallKnots || (plane.speedKnots < type.stallKnots + 18 && plane.pitch > 0.2);
  plane.shake = plane.stalled ? 1 : Math.max(0, plane.shake - dt * 2);

  // Bank turns the aeroplane; slow flight turns tighter but sinks harder.
  const turnRate = Math.sin(plane.roll) * 26 * clamp(150 / plane.speedKnots, 0.55, 1.5);
  plane.headingRelDeg = clamp(plane.headingRelDeg + turnRate * dt, -58, 58);
  if (Math.abs(controls.rollCommand) < 0.05) {
    plane.headingRelDeg += clamp(-plane.headingRelDeg * 0.35 * dt, -8 * dt, 8 * dt);
  }
  plane.headingDeg = (canyonCourseHeadingDeg(plane.z) + plane.headingRelDeg + 360) % 360;

  // Vertical: pitch climbs, low speed and steep bank sink, shear bumps both ways.
  const shear = windShearAt(plane.z, timeSeconds);
  const bankSink = Math.max(0, Math.abs(plane.roll) - 0.45) * 68;
  const slowSink = plane.speedKnots < 118 ? (118 - plane.speedKnots) * 1.9 : 0;
  plane.verticalSpeed = Math.sin(plane.pitch) * plane.speedKnots * 1.72
    - bankSink - slowSink + shear.vertical;
  plane.alt += plane.verticalSpeed * dt;

  // Forward motion along the (clamped) heading, plus the shear shove.
  const relRad = plane.headingRelDeg * Math.PI / 180;
  const groundSpeed = plane.speedKnots * 1.58;
  plane.z += Math.cos(relRad) * groundSpeed * dt;
  plane.x += (Math.sin(relRad) * groundSpeed + shear.lateral) * dt;
  plane.shearStrength = shear.strength;
  return plane;
}

export function applyScrapeDamage(plane, severity) {
  severity *= aircraftTypeById(plane.typeId).scrapeFactor;
  plane.damage = clamp(plane.damage + severity, 0, 100);
  plane.shake = 1;
  plane.speedKnots = Math.max(58, plane.speedKnots - severity * 1.6);
  return plane.damage >= 100;
}

// --- Chase view: the aeroplane the cover screenshot is judged on ------------------------------

export function drawChaseAircraft(ctx, plane, centreX, centreY, scale, timeSeconds) {
  const shakeX = plane.shake * Math.sin(timeSeconds * 47) * 3.2;
  const shakeY = plane.shake * Math.cos(timeSeconds * 53) * 2.6;
  ctx.save();
  ctx.translate(centreX + shakeX, centreY + shakeY - plane.pitch * 46);
  ctx.rotate(plane.roll * 0.92);
  ctx.scale(scale, scale * (1 - Math.abs(plane.pitch) * 0.16));

  drawVapourTrails(ctx, plane, timeSeconds);
  drawTailplane(ctx, plane);
  drawMainWing(ctx, plane, timeSeconds);
  drawFuselageAndCanopy(ctx, plane);
  drawVerticalFin(ctx, plane);
  drawPropellerDiscs(ctx, plane, timeSeconds);
  if (plane.gearDown) drawLandingGear(ctx);
  drawNavigationLights(ctx, timeSeconds);
  ctx.restore();
}

function drawVapourTrails(ctx, plane, timeSeconds) {
  const strength = clamp((plane.speedKnots - 150) / 170, 0, 1) * (0.45 + Math.abs(plane.roll) * 0.8);
  if (strength <= 0.04) return;
  for (const side of [-1, 1]) {
    ctx.strokeStyle = `rgba(255,255,255,${0.34 * strength})`;
    ctx.lineCap = 'round';
    for (let pass = 0; pass < 3; pass++) {
      ctx.lineWidth = 3 + pass * 5;
      ctx.globalAlpha = 1 - pass * 0.3;
      ctx.beginPath();
      ctx.moveTo(side * 238, 26);
      ctx.bezierCurveTo(
        side * 252, 96 + Math.sin(timeSeconds * 3 + side) * 7,
        side * (206 + plane.roll * -side * 60), 196,
        side * (150 + plane.roll * -side * 120), 318,
      );
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

function accentOf(plane) { return aircraftTypeById(plane && plane.typeId).accent; }
function wingGradient(ctx, y0, y1) {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, '#fdfdf8');
  g.addColorStop(0.55, '#e8edf2');
  g.addColorStop(1, '#b9c6d4');
  return g;
}

function drawMainWing(ctx, plane, timeSeconds) {
  for (const side of [-1, 1]) {
    // Swept tapered wing with an orange tip and a darker aileron along the trailing edge.
    ctx.fillStyle = wingGradient(ctx, -6, 58);
    ctx.beginPath();
    ctx.moveTo(side * 26, -16);
    ctx.lineTo(side * 242, 8);           // leading edge to the tip
    ctx.lineTo(side * 248, 30);          // tip chord
    ctx.lineTo(side * 30, 52);           // trailing edge back to the root
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(70,90,115,0.55)'; ctx.lineWidth = 2; ctx.stroke();
    // Livery tip cap.
    ctx.fillStyle = accentOf(plane);
    ctx.beginPath();
    ctx.moveTo(side * 206, 2); ctx.lineTo(side * 242, 8); ctx.lineTo(side * 248, 30); ctx.lineTo(side * 210, 33);
    ctx.closePath(); ctx.fill();
    // Aileron hinge line + flap, deflected with the roll input.
    const deflect = plane.roll * side * 7;
    ctx.fillStyle = '#cdd9e6';
    ctx.beginPath();
    ctx.moveTo(side * 128, 34); ctx.lineTo(side * 238, 27);
    ctx.lineTo(side * 242, 40 + deflect); ctx.lineTo(side * 130, 49 + deflect * 0.4);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(70,90,115,0.5)'; ctx.lineWidth = 1.6; ctx.stroke();
    // Engine nacelle under each wing.
    const nacelle = ctx.createLinearGradient(0, 2, 0, 66);
    nacelle.addColorStop(0, '#f4f6f8'); nacelle.addColorStop(1, '#93a7ba');
    ctx.fillStyle = nacelle;
    ctx.beginPath();
    ctx.ellipse(side * 108, 34, 25, 38, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#2c3e52';
    ctx.beginPath(); ctx.ellipse(side * 108, 64, 15, 8, 0, 0, Math.PI * 2); ctx.fill();
    // Exhaust shimmer behind the nacelle.
    ctx.fillStyle = `rgba(255,190,110,${0.1 + plane.throttle * 0.16})`;
    ctx.beginPath();
    ctx.ellipse(side * 108, 92 + Math.sin(timeSeconds * 22 + side) * 3, 11, 26 + plane.throttle * 22, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFuselageAndCanopy(ctx, plane) {
  // Tapered fuselage seen from behind-above: wide shoulders, narrow tail cone.
  const body = ctx.createLinearGradient(-46, 0, 46, 0);
  body.addColorStop(0, '#9fb4c8');
  body.addColorStop(0.32, '#ffffff');
  body.addColorStop(0.62, '#eef3f8');
  body.addColorStop(1, '#8ba2b8');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(0, -118);                                   // nose
  ctx.bezierCurveTo(34, -96, 47, -48, 45, 6);
  ctx.bezierCurveTo(43, 62, 26, 118, 10, 152);
  ctx.lineTo(-10, 152);
  ctx.bezierCurveTo(-26, 118, -43, 62, -45, 6);
  ctx.bezierCurveTo(-47, -48, -34, -96, 0, -118);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(70,90,115,0.6)'; ctx.lineWidth = 2; ctx.stroke();
  // Livery cheatline sweeping to the tail.
  ctx.strokeStyle = accentOf(plane); ctx.lineWidth = 9; ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * 40, -34);
    ctx.bezierCurveTo(side * 43, 30, side * 28, 104, side * 11, 146);
    ctx.stroke();
  }
  // Bubble canopy with a glass highlight and two headrest silhouettes.
  const glass = ctx.createLinearGradient(-30, -92, 30, -18);
  glass.addColorStop(0, '#bfe6ff');
  glass.addColorStop(0.45, '#3d7ab8');
  glass.addColorStop(1, '#173d63');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.moveTo(0, -96);
  ctx.bezierCurveTo(27, -88, 34, -52, 30, -20);
  ctx.bezierCurveTo(18, -4, -18, -4, -30, -20);
  ctx.bezierCurveTo(-34, -52, -27, -88, 0, -96);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(20,44,70,0.8)'; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath(); ctx.ellipse(-13, -68, 7, 24, 0.32, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(16,34,54,0.85)';
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.ellipse(side * 13, -26, 8.5, 11, 0, 0, Math.PI * 2); ctx.fill();
  }
  // Dorsal spine antenna + tail cone light.
  ctx.fillStyle = '#33475e';
  ctx.beginPath();
  ctx.moveTo(-3, 44); ctx.lineTo(0, 22); ctx.lineTo(3, 44); ctx.closePath(); ctx.fill();
}

function drawTailplane(ctx, plane) {
  // Horizontal stabilisers with orange tips, elevator deflected with pitch.
  for (const side of [-1, 1]) {
    ctx.fillStyle = wingGradient(ctx, 118, 158);
    ctx.beginPath();
    ctx.moveTo(side * 8, 122);
    ctx.lineTo(side * 104, 136);
    ctx.lineTo(side * 108, 152);
    ctx.lineTo(side * 10, 152);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(70,90,115,0.55)'; ctx.lineWidth = 1.8; ctx.stroke();
    ctx.fillStyle = accentOf(plane);
    ctx.beginPath();
    ctx.moveTo(side * 84, 132); ctx.lineTo(side * 104, 136); ctx.lineTo(side * 108, 152); ctx.lineTo(side * 86, 150);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c3d2e0';
    const lift = -plane.pitch * 16;
    ctx.beginPath();
    ctx.moveTo(side * 14, 148); ctx.lineTo(side * 100, 149);
    ctx.lineTo(side * 102, 158 + lift); ctx.lineTo(side * 14, 158 + lift * 0.5);
    ctx.closePath(); ctx.fill();
  }
}

function drawVerticalFin(ctx, plane) {
  // Tall fin in SKYWARD orange with a white sun disc and the number 12, painted over
  // the tail cone so the livery reads from the chase camera.
  const type = aircraftTypeById(plane && plane.typeId);
  const fin = ctx.createLinearGradient(0, 40, 0, 156);
  fin.addColorStop(0, type.accent); fin.addColorStop(1, type.darkAccent);
  ctx.fillStyle = fin;
  ctx.beginPath();
  ctx.moveTo(-17, 154);
  ctx.lineTo(-15, 80);
  ctx.quadraticCurveTo(-13, 50, 4, 42);
  ctx.quadraticCurveTo(19, 62, 18, 104);
  ctx.lineTo(15, 154);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(120,44,8,0.7)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#fff7ea';
  ctx.beginPath(); ctx.arc(1, 84, 14, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = type.darkAccent;
  ctx.font = '800 16px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('12', 1, 85);
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = '700 9.5px system-ui, sans-serif';
  ctx.fillText(type.name, 1, 120);
}

function drawPropellerDiscs(ctx, plane, timeSeconds) {
  for (const side of [-1, 1]) {
    const cx = side * 108, cy = 6;
    // Translucent blur disc — the classic read of a spinning prop from behind.
    ctx.fillStyle = 'rgba(30,42,60,0.16)';
    ctx.beginPath(); ctx.ellipse(cx, cy, 58, 17, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(30,42,60,0.35)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(cx, cy, 58, 17, 0, 0, Math.PI * 2); ctx.stroke();
    // Three blades caught mid-rotation, yellow tips.
    const baseAngle = timeSeconds * (14 + plane.throttle * 30) * side;
    for (let b = 0; b < 3; b++) {
      const a = baseAngle + b * Math.PI * 2 / 3;
      const tipX = cx + Math.cos(a) * 56, tipY = cy + Math.sin(a) * 16;
      ctx.strokeStyle = 'rgba(24,34,50,0.75)';
      ctx.lineWidth = 6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(tipX, tipY); ctx.stroke();
      ctx.strokeStyle = '#ffd23e'; ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * 46, cy + Math.sin(a) * 13.4);
      ctx.lineTo(tipX, tipY); ctx.stroke();
    }
    // Spinner cone.
    const spinner = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, 13);
    spinner.addColorStop(0, '#ffffff'); spinner.addColorStop(1, '#7e95ad');
    ctx.fillStyle = spinner;
    ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.fill();
  }
}

function drawLandingGear(ctx) {
  ctx.strokeStyle = '#42586e'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(side * 96, 52); ctx.lineTo(side * 104, 96); ctx.stroke();
    ctx.fillStyle = '#1c2733';
    ctx.beginPath(); ctx.ellipse(side * 106, 104, 11, 15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#aebfd0';
    ctx.beginPath(); ctx.arc(side * 106, 104, 5, 0, Math.PI * 2); ctx.fill();
  }
  ctx.beginPath(); ctx.moveTo(0, -58); ctx.lineTo(0, -22); ctx.stroke();
  ctx.fillStyle = '#1c2733';
  ctx.beginPath(); ctx.ellipse(0, -14, 8, 12, 0, 0, Math.PI * 2); ctx.fill();
}

function drawNavigationLights(ctx, timeSeconds) {
  const strobe = (timeSeconds % 1.1) < 0.07;
  const lights = [
    { x: -248, y: 20, colour: '#ff3b30' },   // port red
    { x: 248, y: 20, colour: '#2ee66b' },    // starboard green
    { x: 0, y: 154, colour: '#ffffff' },     // tail white
  ];
  for (const light of lights) {
    ctx.fillStyle = light.colour;
    ctx.beginPath(); ctx.arc(light.x, light.y, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = light.colour + '44';
    ctx.beginPath(); ctx.arc(light.x, light.y, 12, 0, Math.PI * 2); ctx.fill();
  }
  if (strobe) {
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    for (const side of [-1, 1]) {
      ctx.beginPath(); ctx.arc(side * 248, 20, 8, 0, Math.PI * 2); ctx.fill();
    }
  }
}

export function drawAircraftShadow(ctx, camera, plane) {
  const groundAlt = groundHeightAt(plane.x, plane.z + 260);
  const p = projectPoint(camera, plane.x, groundAlt + 3, plane.z + 260);
  if (!p) return;
  const heightAboveGround = Math.max(0, plane.alt - groundAlt);
  const alpha = clamp(0.42 - heightAboveGround / 2600, 0.05, 0.42);
  const w = clamp(300 * p.scale, 26, 330);
  ctx.fillStyle = `rgba(18,32,28,${alpha})`;
  ctx.beginPath(); ctx.ellipse(p.x, p.y, w, w * 0.16, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(p.x, p.y, w * 0.22, w * 0.3, 0, 0, Math.PI * 2); ctx.fill();
}

// --- Cockpit: lit steam gauges, a moving map, yoke and throttle quadrant ---------------------

export function drawCockpitFrame(ctx, plane, width, height, timeSeconds) {
  const dashTop = height * 0.665;
  // Windshield pillars and header.
  ctx.fillStyle = '#141e2a';
  ctx.beginPath();
  ctx.moveTo(0, 0); ctx.lineTo(width * 0.085, 0); ctx.lineTo(width * 0.155, dashTop); ctx.lineTo(0, height * 0.78);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(width, 0); ctx.lineTo(width * 0.915, 0); ctx.lineTo(width * 0.845, dashTop); ctx.lineTo(width, height * 0.78);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(0, 0, width, 34);
  ctx.fillStyle = 'rgba(255,255,255,0.10)';
  ctx.beginPath();
  ctx.moveTo(width * 0.3, 34); ctx.lineTo(width * 0.46, 34); ctx.lineTo(width * 0.3, dashTop); ctx.lineTo(width * 0.2, dashTop);
  ctx.closePath(); ctx.fill(); // glass reflection streak

  // Glareshield and instrument panel.
  const panel = ctx.createLinearGradient(0, dashTop, 0, height);
  panel.addColorStop(0, '#26344a'); panel.addColorStop(0.16, '#1a2637'); panel.addColorStop(1, '#0d1521');
  ctx.fillStyle = panel;
  ctx.beginPath();
  ctx.moveTo(0, height);
  ctx.lineTo(0, dashTop + 44);
  ctx.quadraticCurveTo(width / 2, dashTop - 52, width, dashTop + 44);
  ctx.lineTo(width, height);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(140,180,225,0.35)'; ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, dashTop + 44);
  ctx.quadraticCurveTo(width / 2, dashTop - 52, width, dashTop + 44);
  ctx.stroke();

  drawAnnunciatorLights(ctx, plane, width, dashTop, timeSeconds);
  // Six-pack of steam gauges, centre moving map, right-side engine cluster.
  drawRoundGauge(ctx, 252, dashTop + 108, 62, 'KNOTS', plane.speedKnots, 0, 360, '#7fd4ff');
  drawAttitudeGauge(ctx, 392, dashTop + 108, 62, plane);
  drawRoundGauge(ctx, 532, dashTop + 108, 62, 'ALT FT', plane.alt, 0, 3000, '#ffd23e');
  drawMovingMapScreen(ctx, 672, dashTop + 108, 128, 118, plane, timeSeconds);
  drawRoundGauge(ctx, 852, dashTop + 108, 62, 'HDG', plane.headingDeg, 0, 360, '#9fe8b1');
  drawRoundGauge(ctx, 992, dashTop + 108, 62, 'RPM %', plane.throttle * 100, 0, 110, '#ffb27f');
  drawRoundGauge(ctx, 1132, dashTop + 108, 62, 'FUEL', plane.fuel, 0, 100, plane.fuel < 22 ? '#ff5c4d' : '#7fd4ff');
  drawYokeAndThrottle(ctx, plane, width, height);
}

function drawAnnunciatorLights(ctx, plane, width, dashTop, timeSeconds) {
  const lamps = [
    { label: 'STALL', on: plane.stalled, colour: '#ff3b30', blink: true },
    { label: 'GEAR', on: plane.gearDown, colour: '#2ee66b', blink: false },
    { label: 'FUEL LO', on: plane.fuel < 22, colour: '#ffb02e', blink: true },
    { label: 'SHEAR', on: (plane.shearStrength || 0) > 0.25, colour: '#ffb02e', blink: true },
    { label: 'DAMAGE', on: plane.damage > 35, colour: '#ff3b30', blink: false },
  ];
  const startX = width / 2 - lamps.length * 62;
  lamps.forEach((lamp, i) => {
    const lit = lamp.on && (!lamp.blink || Math.sin(timeSeconds * 7) > -0.2);
    const x = startX + i * 124, y = dashTop + 6;
    ctx.fillStyle = lit ? lamp.colour : '#232f40';
    ctx.strokeStyle = 'rgba(160,195,235,0.4)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(x, y, 112, 30, 6); ctx.fill(); ctx.stroke();
    ctx.fillStyle = lit ? '#10161f' : 'rgba(190,215,240,0.55)';
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(lamp.label, x + 56, y + 16);
  });
}

function drawRoundGauge(ctx, cx, cy, radius, label, value, min, max, accent) {
  ctx.fillStyle = '#0a111c';
  ctx.beginPath(); ctx.arc(cx, cy, radius, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#5d7b9c'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(cx, cy, radius - 2, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(150,200,245,0.25)'; ctx.lineWidth = 9;
  ctx.beginPath(); ctx.arc(cx, cy, radius - 9, 0, Math.PI * 2); ctx.stroke();
  const angleFor = (v) => Math.PI * 0.75 + clamp((v - min) / (max - min), 0, 1) * Math.PI * 1.5;
  ctx.fillStyle = '#dcebf8';
  ctx.font = `700 ${Math.round(radius * 0.21)}px system-ui, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (let i = 0; i <= 10; i++) {
    const v = min + (max - min) * i / 10;
    const a = angleFor(v);
    const inner = radius * (i % 5 === 0 ? 0.68 : 0.78);
    ctx.strokeStyle = '#cfe2f2'; ctx.lineWidth = i % 5 === 0 ? 3 : 1.6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * radius * 0.88, cy + Math.sin(a) * radius * 0.88);
    ctx.stroke();
    if (i % 2 === 0 && i !== 0 && i !== 10) {
      const shown = max > 400 ? Math.round(v / 100) : Math.round(v);
      ctx.fillText(String(shown), cx + Math.cos(a) * radius * 0.54, cy + Math.sin(a) * radius * 0.54);
    }
  }
  const needle = angleFor(value);
  ctx.strokeStyle = accent; ctx.lineWidth = 4.5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(needle) * radius * 0.18, cy - Math.sin(needle) * radius * 0.18);
  ctx.lineTo(cx + Math.cos(needle) * radius * 0.8, cy + Math.sin(needle) * radius * 0.8);
  ctx.stroke();
  ctx.fillStyle = '#e8f2fa';
  ctx.beginPath(); ctx.arc(cx, cy, radius * 0.11, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(205,228,248,0.9)';
  ctx.font = `800 ${Math.round(radius * 0.2)}px system-ui, sans-serif`;
  ctx.fillText(label, cx, cy + radius * 0.36);
  ctx.fillStyle = accent;
  ctx.font = `800 ${Math.round(radius * 0.27)}px system-ui, sans-serif`;
  ctx.fillText(String(Math.round(value)), cx, cy + radius * 0.62);
}

function drawAttitudeGauge(ctx, cx, cy, radius, plane) {
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, radius - 4, 0, Math.PI * 2); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.roll);
  const pitchOffset = plane.pitch * radius * 1.15;
  ctx.fillStyle = '#4a90c4';
  ctx.fillRect(-radius * 1.6, -radius * 1.6 + pitchOffset, radius * 3.2, radius * 1.6);
  ctx.fillStyle = '#8a5a34';
  ctx.fillRect(-radius * 1.6, pitchOffset, radius * 3.2, radius * 1.6);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-radius * 1.6, pitchOffset - 1.5, radius * 3.2, 3);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2;
  for (const step of [-0.5, -0.25, 0.25, 0.5]) {
    const w = radius * (Math.abs(step) > 0.3 ? 0.34 : 0.52);
    ctx.beginPath();
    ctx.moveTo(-w, pitchOffset + step * radius * 1.15);
    ctx.lineTo(w, pitchOffset + step * radius * 1.15);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = '#5d7b9c'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(cx, cy, radius - 2, 0, Math.PI * 2); ctx.stroke();
  // Fixed miniature aeroplane symbol.
  ctx.strokeStyle = '#ffd23e'; ctx.lineWidth = 5; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.58, cy); ctx.lineTo(cx - radius * 0.2, cy);
  ctx.lineTo(cx - radius * 0.2, cy + radius * 0.14);
  ctx.moveTo(cx + radius * 0.58, cy); ctx.lineTo(cx + radius * 0.2, cy);
  ctx.lineTo(cx + radius * 0.2, cy + radius * 0.14);
  ctx.stroke();
  ctx.fillStyle = '#ffd23e';
  ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(205,228,248,0.95)';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', cx, cy + radius * 0.62);
}

function drawMovingMapScreen(ctx, cx, cy, w, h, plane, timeSeconds) {
  const x0 = cx - w / 2, y0 = cy - h / 2;
  ctx.fillStyle = '#07182b';
  ctx.strokeStyle = '#5d7b9c'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.roundRect(x0, y0, w, h, 10); ctx.fill(); ctx.stroke();
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x0 + 4, y0 + 4, w - 8, h - 8, 8); ctx.clip();
  // Canyon ribbon scrolling under the aircraft symbol.
  ctx.strokeStyle = '#2e7d5b'; ctx.lineWidth = 30; ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i <= 12; i++) {
    const z = plane.z + (i - 3) * 900;
    const mx = cx + (canyonCenterAt(z) - plane.x) * 0.045;
    const my = y0 + h - (i / 12) * h;
    if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
  }
  ctx.stroke();
  ctx.strokeStyle = '#39b6d8'; ctx.lineWidth = 4;
  ctx.stroke();
  // Aircraft triangle, pulsing.
  ctx.fillStyle = '#ffd23e';
  const pulse = 1 + Math.sin(timeSeconds * 5) * 0.12;
  ctx.save(); ctx.translate(cx, y0 + h * 0.68); ctx.scale(pulse, pulse);
  ctx.beginPath();
  ctx.moveTo(0, -13); ctx.lineTo(10, 10); ctx.lineTo(0, 5); ctx.lineTo(-10, 10);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.restore();
  ctx.fillStyle = 'rgba(160,220,255,0.95)';
  ctx.font = '800 12px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CANYON MAP', cx, y0 + 16);
}

function drawYokeAndThrottle(ctx, plane, width, height) {
  // Yoke low centre, turned with the roll input.
  const yokeX = width / 2, yokeY = height - 62;
  ctx.save();
  ctx.translate(yokeX, yokeY);
  ctx.rotate(plane.roll * 0.75);
  ctx.strokeStyle = '#0c1420'; ctx.lineWidth = 17; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-96, -34); ctx.quadraticCurveTo(0, 22, 96, -34); ctx.stroke();
  ctx.strokeStyle = '#31465e'; ctx.lineWidth = 11;
  ctx.beginPath(); ctx.moveTo(-96, -34); ctx.quadraticCurveTo(0, 22, 96, -34); ctx.stroke();
  ctx.fillStyle = '#1d2c40';
  ctx.beginPath(); ctx.roundRect(-34, -26, 68, 40, 10); ctx.fill();
  ctx.strokeStyle = 'rgba(150,190,230,0.5)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#ffd23e';
  ctx.font = '800 13px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('SKY', 0, -5);
  ctx.restore();
  // Throttle quadrant right of the yoke: lever position is the throttle.
  const quadX = width / 2 + 196, quadY = height - 136;
  ctx.fillStyle = '#101a28';
  ctx.strokeStyle = 'rgba(150,190,230,0.45)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.roundRect(quadX, quadY, 54, 88, 9); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = '#7fa6c9'; ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(quadX + 27, quadY + 12); ctx.lineTo(quadX + 27, quadY + 76); ctx.stroke();
  const leverY = quadY + 76 - plane.throttle * 64;
  ctx.fillStyle = '#f26722';
  ctx.beginPath(); ctx.roundRect(quadX + 8, leverY - 9, 38, 18, 8); ctx.fill();
  ctx.fillStyle = 'rgba(205,228,248,0.9)';
  ctx.font = '800 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('THR', quadX + 27, quadY + 102);
  void lerp;
}
