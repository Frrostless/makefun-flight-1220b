// atlas.js — the SKY ATLAS layer: 8 named airfields, 6 weather systems, live traffic,
// and a 24-hour clock. This is what turns one canyon run into a small flight world:
// every route crosses the same eight airfields (low pass = refuel + repair), the weather
// changes by zone and pushes the aeroplane around, other traffic shares the sky, and
// the sun moves — dawn, noon, dusk and night routes all fly differently.

import { canyonCenterAt, clamp, foggedColour, hash01, projectPoint } from './terrain.js';

// --- 8 airfields ---------------------------------------------------------------------------
// Placed as fractions of each route's length so all eight are reachable on every route.
// The last one is home: runway 12 itself. A low, slow pass over any of the other seven
// services the aeroplane once per sortie (fuel + airframe + points).

export const AIRPORT_DEFS = [
  { code: 'DFD', name: 'DAWN FIELD', fraction: 0.06, side: -1 },
  { code: 'FRL', name: 'FROSTLINE', fraction: 0.18, side: 1 },
  { code: 'RVB', name: 'RIVERBEND', fraction: 0.30, side: -1 },
  { code: 'PNC', name: 'PINECREST', fraction: 0.42, side: 1 },
  { code: 'SLT', name: 'SALTFLAT', fraction: 0.54, side: -1 },
  { code: 'EMB', name: 'EMBER FLATS', fraction: 0.66, side: 1 },
  { code: 'CLD', name: 'CLOUDGATE', fraction: 0.80, side: -1 },
  { code: 'RWY12', name: 'RUNWAY 12 HOME', fraction: 1.0, side: 0 },
];

export function buildAirports(courseEndZ, runway) {
  return AIRPORT_DEFS.map((def, i) => {
    if (i === AIRPORT_DEFS.length - 1) {
      return { ...def, index: i, x: runway.x, z: (runway.zStart + runway.zEnd) / 2, alt: runway.alt, serviced: false, home: true };
    }
    const z = courseEndZ * def.fraction;
    return {
      ...def, index: i, z,
      x: canyonCenterAt(z) + def.side * 430,
      alt: 8, serviced: false, home: false,
    };
  });
}

export function nextAirport(airports, planeZ) {
  return airports.find((a) => !a.home && !a.serviced && a.z > planeZ - 900) || null;
}
export function servicedCount(airports) {
  return airports.filter((a) => a.serviced).length;
}

// A service pass: low (<300 ft), slow (<230 kt), over the field. Returns the airport
// serviced this frame, or null. Each field services once per sortie.
export function checkAirportService(airports, plane) {
  for (const airport of airports) {
    if (airport.home || airport.serviced) continue;
    if (Math.abs(plane.z - airport.z) < 750
      && Math.abs(plane.x - airport.x) < 460
      && plane.alt < 300 && plane.speedKnots < 230) {
      airport.serviced = true;
      return airport;
    }
  }
  return null;
}

export function drawAirports(ctx, camera, airports, timeSeconds, nightFactor) {
  const ordered = [...airports].sort((a, b) => b.z - a.z);
  for (const airport of ordered) {
    if (airport.home) continue; // runway strip itself is drawn by terrain.js
    const distance = airport.z - camera.z;
    if (distance < -600 || distance > 15000) continue;
    drawSingleAirport(ctx, camera, airport, timeSeconds, nightFactor);
  }
}

function drawSingleAirport(ctx, camera, airport, timeSeconds, nightFactor) {
  const halfW = 62, halfL = 780;
  const corner = (dx, dz, alt = airport.alt) => projectPoint(camera, airport.x + dx, alt, airport.z + dz);
  const nearL = corner(-halfW, -halfL), nearR = corner(halfW, -halfL);
  const farL = corner(-halfW, halfL), farR = corner(halfW, halfL);
  if (!nearL || !farL) return;
  const distance = airport.z - camera.z;
  const quad = (a, b, c, d, colour) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
    ctx.closePath(); ctx.fill();
  };
  // Apron, strip, centreline dashes, threshold bars.
  const apronL = corner(-halfW - 150, -halfL - 90, airport.alt - 2);
  const apronR = corner(halfW + 150, -halfL - 90, airport.alt - 2);
  const apronFL = corner(-halfW - 150, halfL + 90, airport.alt - 2);
  const apronFR = corner(halfW + 150, halfL + 90, airport.alt - 2);
  if (apronL && apronFL) quad(apronL, apronFL, apronFR, apronR, foggedColour([112, 150, 84], distance));
  quad(nearL, farL, farR, nearR, foggedColour([58, 62, 70], distance, 0.55));
  for (let dz = -halfL + 160; dz < halfL - 120; dz += 240) {
    const a = corner(-5, dz, airport.alt + 1), b = corner(-5, dz + 110, airport.alt + 1);
    const c = corner(5, dz + 110, airport.alt + 1), d = corner(5, dz, airport.alt + 1);
    if (a && b && c && d) quad(a, b, c, d, 'rgba(245,248,250,0.85)');
  }
  // Edge lights: amber, brighter after dark — the fields read as a chain at night.
  const blink = 0.6 + 0.4 * Math.sin(timeSeconds * 5 + airport.index * 1.7);
  for (let dz = -halfL; dz <= halfL; dz += 260) {
    for (const side of [-1, 1]) {
      const p = corner(side * (halfW + 12), dz, airport.alt + 5);
      if (!p) continue;
      const r = clamp(6 * p.scale, 1.2, 6);
      ctx.fillStyle = `rgba(255,196,86,${(0.35 + nightFactor * 0.6) * blink})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Hangars + tower beside the strip: simple projected boxes with lit roofs.
  const hangarSide = airport.side || 1;
  for (let k = 0; k < 3; k++) {
    const hz = -halfL + 260 + k * 520;
    const base = corner(hangarSide * (halfW + 95), hz);
    const top = corner(hangarSide * (halfW + 95), hz, airport.alt + 64);
    if (!base || !top) continue;
    const w = clamp(120 * base.scale, 3, 90);
    const h = Math.max(2, base.y - top.y);
    ctx.fillStyle = foggedColour([196, 120, 74], distance, 0.7);
    ctx.fillRect(base.x - w / 2, base.y - h, w, h);
    ctx.fillStyle = foggedColour([120, 66, 44], distance, 0.7);
    ctx.beginPath();
    ctx.moveTo(base.x - w / 2 - 2, base.y - h);
    ctx.lineTo(base.x, base.y - h - h * 0.42);
    ctx.lineTo(base.x + w / 2 + 2, base.y - h);
    ctx.closePath(); ctx.fill();
    if (nightFactor > 0.25) {
      ctx.fillStyle = `rgba(255,214,120,${nightFactor * 0.9})`;
      ctx.fillRect(base.x - w * 0.3, base.y - h * 0.55, w * 0.6, Math.max(1.5, h * 0.22));
    }
  }
  const towerBase = corner(-hangarSide * (halfW + 80), 120);
  const towerTop = corner(-hangarSide * (halfW + 80), 120, airport.alt + 150);
  if (towerBase && towerTop) {
    const w = clamp(34 * towerBase.scale, 2, 26);
    ctx.fillStyle = foggedColour([226, 232, 238], distance, 0.7);
    ctx.fillRect(towerBase.x - w / 2, towerTop.y, w, towerBase.y - towerTop.y);
    ctx.fillStyle = '#2c4a66';
    ctx.fillRect(towerBase.x - w * 0.75, towerTop.y - w * 0.5, w * 1.5, w * 0.55);
    // Rotating beacon: green-white flash every field shares.
    const flash = Math.sin(timeSeconds * 3.4 + airport.index * 2.1) > 0.55;
    if (flash) {
      ctx.fillStyle = airport.serviced ? 'rgba(87,227,137,0.95)' : 'rgba(140,255,190,0.95)';
      ctx.beginPath(); ctx.arc(towerBase.x, towerTop.y - w * 0.8, clamp(9 * towerBase.scale, 2, 9), 0, Math.PI * 2); ctx.fill();
    }
  }
  // Service ring + name: the gameplay promise, readable from the air.
  const centre = projectPoint(camera, airport.x, 300, airport.z);
  if (centre && centre.scale > 0.03 && distance < 9000) {
    const rx = clamp(460 * centre.scale, 8, 300);
    ctx.strokeStyle = airport.serviced ? 'rgba(87,227,137,0.75)' : 'rgba(255,210,62,0.8)';
    ctx.lineWidth = clamp(5 * centre.scale, 1.4, 5);
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.ellipse(centre.x, centre.y, rx, rx * 0.3, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  const label = projectPoint(camera, airport.x, 430, airport.z);
  if (label && label.scale > 0.045 && distance < 8500) {
    const size = clamp(54 * label.scale, 11, 30);
    ctx.font = `800 ${size}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const text = airport.serviced ? `${airport.code} ✓ SERVICED` : `${airport.code} ${airport.name}`;
    const w = ctx.measureText(text).width + 22;
    ctx.fillStyle = 'rgba(8,22,38,0.66)';
    ctx.beginPath(); ctx.roundRect(label.x - w / 2, label.y - size * 0.85, w, size * 1.7, 8); ctx.fill();
    ctx.fillStyle = airport.serviced ? '#9fe8b1' : '#ffd23e';
    ctx.fillText(text, label.x, label.y);
  }
}

// --- 6 weather systems, zoned along the route ----------------------------------------------
// Zone changes every ~6.5k units: clear -> crosswind -> rain squall -> thermal lift.
// Weather is physics, not wallpaper: crosswind shoves, rain drags and shakes,
// thermals lift a low aeroplane for free.

export const WEATHER_SYSTEMS = [
  { id: 'clear', name: 'CLEAR SKIES', icon: '☀', colour: '#9fe8b1' },
  { id: 'crosswind', name: 'CROSSWIND PASS', icon: '≋', colour: '#ffd23e' },
  { id: 'rain', name: 'RAIN SQUALL', icon: '☂', colour: '#8fe3ff' },
  { id: 'thermal', name: 'THERMAL LIFT', icon: '↟', colour: '#ffb27f' },
  { id: 'fog', name: 'FOG BANK', icon: '≅', colour: '#dfe9f2' },
  { id: 'hail', name: 'HAIL CELL', icon: '⁂', colour: '#bfe9ff' },
];
const WEATHER_ZONE_LENGTH = 6500;

export function weatherAt(z, timeSeconds) {
  const zone = Math.abs(Math.floor(z / WEATHER_ZONE_LENGTH)) % WEATHER_SYSTEMS.length;
  const system = WEATHER_SYSTEMS[zone];
  const gust = Math.sin(timeSeconds * 1.9 + z * 0.0016) * 0.5 + Math.sin(timeSeconds * 4.7) * 0.5;
  switch (system.id) {
    case 'crosswind':
      return { ...system, lateral: 95 + gust * 70, vertical: gust * 26, dragKnots: 0, shake: 0.25 };
    case 'rain':
      return { ...system, lateral: gust * 34, vertical: -22 + gust * 30, dragKnots: 16, shake: 0.55 };
    case 'thermal':
      return { ...system, lateral: gust * 14, vertical: 88, dragKnots: 0, shake: 0.12 };
    case 'fog':
      return { ...system, lateral: gust * 10, vertical: -8, dragKnots: 6, shake: 0.15 };
    case 'hail':
      return { ...system, lateral: gust * 46, vertical: -34 + gust * 36, dragKnots: 24, shake: 0.85 };
    default:
      return { ...system, lateral: gust * 7, vertical: 0, dragKnots: 0, shake: 0 };
  }
}

export function drawWeatherOverlay(ctx, weather, timeSeconds, width, height) {
  if (weather.id === 'rain') {
    ctx.strokeStyle = 'rgba(190,225,255,0.4)';
    ctx.lineWidth = 1.6; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i < 90; i++) {
      const seed = i * 61.7;
      const x = (hash01(seed) * width + timeSeconds * 260) % (width + 60) - 30;
      const y = (hash01(seed + 1) * height + timeSeconds * 880) % (height + 60) - 30;
      ctx.moveTo(x, y);
      ctx.lineTo(x - 7, y + 26);
    }
    ctx.stroke();
    ctx.fillStyle = 'rgba(70,100,140,0.13)';
    ctx.fillRect(0, 0, width, height);
  } else if (weather.id === 'crosswind') {
    ctx.strokeStyle = 'rgba(255,240,200,0.28)';
    ctx.lineWidth = 2.2; ctx.lineCap = 'round';
    for (let i = 0; i < 14; i++) {
      const y = 90 + hash01(i * 3.3) * (height - 240);
      const x = ((hash01(i * 7.9) * width + timeSeconds * 620) % (width + 320)) - 160;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 70, y - 9, x + 150, y);
      ctx.stroke();
    }
  } else if (weather.id === 'fog') {
    // Layered fog bands drift across the view; the canyon fades to white-grey.
    ctx.fillStyle = 'rgba(225,235,244,0.34)';
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < 7; i++) {
      const y = ((hash01(i * 4.7) * height + timeSeconds * 22 * (i % 3 + 1)) % (height + 160)) - 80;
      ctx.fillStyle = `rgba(240,246,250,${0.10 + (i % 3) * 0.05})`;
      ctx.beginPath();
      ctx.ellipse(width / 2 + Math.sin(timeSeconds * 0.3 + i) * 160, y, width * 0.62, 54 + i * 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (weather.id === 'hail') {
    // Hard white pellets slanting past, faster and denser than rain.
    ctx.fillStyle = 'rgba(235,248,255,0.85)';
    for (let i = 0; i < 150; i++) {
      const seed = i * 47.3;
      const x = (hash01(seed) * width + timeSeconds * 430) % (width + 40) - 20;
      const y = (hash01(seed + 1) * height + timeSeconds * 1150) % (height + 40) - 20;
      ctx.beginPath(); ctx.arc(x, y, 2.4, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(90,120,160,0.16)';
    ctx.fillRect(0, 0, width, height);
  } else if (weather.id === 'thermal') {
    // Rising dust motes in the lift.
    ctx.fillStyle = 'rgba(255,210,140,0.4)';
    for (let i = 0; i < 34; i++) {
      const x = hash01(i * 5.1) * width + Math.sin(timeSeconds * 1.4 + i) * 16;
      const y = height - ((hash01(i * 9.7) * height + timeSeconds * 120) % height);
      ctx.beginPath(); ctx.arc(x, y, 2.1, 0, Math.PI * 2); ctx.fill();
    }
  }
}

// --- Live traffic: 14 other aeroplanes share the sky ----------------------------------------
// Half fly the canyon the other way, half are slower same-direction traffic to overtake.
// A close pass that is not a collision pays a near-miss bonus; touching one hurts.

export const TRAFFIC_COUNT = 14;
const TRAFFIC_LIVERIES = ['#e84a3c', '#3c78e8', '#f2a03c', '#7a4ae8', '#2ca88a', '#e83c8a', '#4a5a6a', '#c8b03c', '#53e0c8', '#c86dd7', '#8fe3ff', '#ff8a5c', '#b8f26d', '#ffe28a'];

export function createTraffic() {
  const traffic = [];
  for (let i = 0; i < TRAFFIC_COUNT; i++) {
    traffic.push({
      index: i,
      dir: i % 2 === 0 ? -1 : 1,
      z: 5200 + i * 2900,
      x: 0, alt: 620 + (i % 4) * 190,
      speed: i % 2 === 0 ? 300 : 215,
      colour: TRAFFIC_LIVERIES[i],
      counted: false, respawn: 0, prevRelZ: null,
    });
  }
  for (const t of traffic) t.x = canyonCenterAt(t.z) + (t.dir < 0 ? 260 : -240);
  return traffic;
}

export function updateTraffic(traffic, plane, dt) {
  const events = [];
  for (const t of traffic) {
    // Compare against last frame's relative z: the plane has already moved this
    // frame, so a same-frame "previous" would miss fast head-on crossings.
    const previousRelZ = t.prevRelZ;
    t.z += t.dir * t.speed * dt;
    // Traffic holds its lane beside the canyon centreline, gently weaving.
    const lane = t.dir < 0 ? 260 : -240;
    t.x += clamp(canyonCenterAt(t.z) + lane + Math.sin(t.z * 0.001 + t.index) * 60 - t.x, -dt * 90, dt * 90);
    const relZ = t.z - plane.z;
    // Crossing the player's plane: judge the pass once.
    if (!t.counted && previousRelZ !== null && previousRelZ !== 0
      && Math.sign(previousRelZ) !== Math.sign(relZ) && Math.abs(relZ) < 900) {
      t.counted = true;
      const miss = Math.hypot(plane.x - t.x, plane.alt - t.alt);
      if (miss < 78) events.push({ type: 'collision', traffic: t, miss });
      else if (miss < 300) events.push({ type: 'near-miss', traffic: t, miss });
    }
    // Recycle far traffic back into the sky ahead so the canyon never empties.
    if (relZ < -2600 || relZ > 24000) {
      t.respawn += 1;
      t.z = plane.z + 8200 + hash01(t.index * 31 + t.respawn * 7.3) * 9000;
      t.alt = 560 + hash01(t.index * 17 + t.respawn * 3.1) * 760;
      t.x = canyonCenterAt(t.z) + (t.dir < 0 ? 260 : -240);
      t.counted = false;
      t.prevRelZ = null;
    } else {
      t.prevRelZ = relZ;
    }
  }
  return events;
}

export function drawTraffic(ctx, camera, traffic, timeSeconds) {
  const ordered = [...traffic].sort((a, b) => b.z - a.z);
  for (const t of ordered) {
    const p = projectPoint(camera, t.x, t.alt, t.z);
    if (!p || p.distance > 14000) continue;
    const s = clamp(120 * p.scale, 2, 64);
    if (s < 3.5) continue;
    // Contrail first, then a readable little aeroplane: wings, fuselage, tail, beacon.
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = Math.max(1, s * 0.07); ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(p.x - s * 0.5, p.y + s * 0.16);
    ctx.lineTo(p.x - s * 2.3, p.y + s * 0.42);
    ctx.moveTo(p.x + s * 0.5, p.y + s * 0.16);
    ctx.lineTo(p.x + s * 2.3, p.y + s * 0.42);
    ctx.stroke();
    ctx.fillStyle = t.colour;
    ctx.beginPath(); // main wing
    ctx.moveTo(p.x - s, p.y + s * 0.1);
    ctx.lineTo(p.x - s * 0.18, p.y - s * 0.1);
    ctx.lineTo(p.x + s * 0.18, p.y - s * 0.1);
    ctx.lineTo(p.x + s, p.y + s * 0.1);
    ctx.lineTo(p.x + s * 0.86, p.y + s * 0.3);
    ctx.lineTo(p.x - s * 0.86, p.y + s * 0.3);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f4f6f8'; // fuselage
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, s * 0.2, s * 0.52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2c4a66'; // canopy
    ctx.beginPath();
    ctx.ellipse(p.x, p.y - s * 0.18, s * 0.13, s * 0.24, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = t.colour; // tailplane
    ctx.beginPath();
    ctx.moveTo(p.x - s * 0.44, p.y + s * 0.5);
    ctx.lineTo(p.x + s * 0.44, p.y + s * 0.5);
    ctx.lineTo(p.x + s * 0.3, p.y + s * 0.66);
    ctx.lineTo(p.x - s * 0.3, p.y + s * 0.66);
    ctx.closePath(); ctx.fill();
    if (Math.sin(timeSeconds * 6 + t.index * 2) > 0.2) {
      ctx.fillStyle = '#ff5c4d';
      ctx.beginPath(); ctx.arc(p.x, p.y + s * 0.34, Math.max(1.2, s * 0.07), 0, Math.PI * 2); ctx.fill();
    }
  }
}

// --- 24-hour clock ---------------------------------------------------------------------------
// Routes start at different hours and time flows in flight (about 40 game-minutes per
// real minute), so a dawn departure lands in morning and a dusk run lands at night.
// T jumps the clock two hours. nightFactor drives stars, lights and the dark overlay.

export function clockHourAt(startHour, elapsedSeconds, offsetHours) {
  return ((startHour + elapsedSeconds / 90 + offsetHours) % 24 + 24) % 24;
}
export function formatClock(hour) {
  const h = Math.floor(hour), m = Math.floor((hour - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
export function nightFactorAt(hour) {
  // 0 in full day, 1 in full night, smooth through dawn (5-7) and dusk (18-20).
  if (hour >= 7 && hour <= 18) return 0;
  if (hour >= 20 || hour <= 5) return 1;
  if (hour > 18) return (hour - 18) / 2;
  return 1 - (hour - 5) / 2;
}
export function daypartName(hour) {
  if (hour < 5) return 'NIGHT';
  if (hour < 7.5) return 'DAWN';
  if (hour < 11) return 'MORNING';
  if (hour < 15) return 'MIDDAY';
  if (hour < 18) return 'AFTERNOON';
  if (hour < 20) return 'DUSK';
  return 'NIGHT';
}
