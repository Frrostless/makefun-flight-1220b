// terrain.js — the canyon world: course geometry, camera projection, sky, river, runway.
// Everything is drawn with Canvas 2D polygons projected from a simple 3D world
// (x = lateral, alt = altitude, z = distance down the canyon). No images, no libraries.

export const WORLD = {
  focalLength: 560,          // projection constant: screen = centre + offset * F / distance
  segmentLength: 120,        // one terrain slice every 120 world units
  segmentCount: 72,          // slices drawn ahead of the camera (~8.6k units of view)
  valleyFloorAlt: 0,
};

export function clamp(value, low, high) { return Math.max(low, Math.min(high, value)); }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function hash01(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

// --- Course geometry: one winding canyon the whole game flies through -----------------------

export function canyonCenterAt(z) {
  return Math.sin(z * 0.00042) * 520 + Math.sin(z * 0.00113 + 1.7) * 210;
}
export function valleyHalfWidthAt(z) {
  return 640 + Math.sin(z * 0.00061 + 0.6) * 150 + Math.sin(z * 0.0021) * 60;
}
export function wallHeightAt(z, side) {
  const base = side < 0 ? 980 : 880;
  return base + Math.sin(z * 0.00083 + (side < 0 ? 0.4 : 2.9)) * 260 + Math.sin(z * 0.0027 + side) * 90;
}
export function riverCenterAt(z) {
  return canyonCenterAt(z) + Math.sin(z * 0.0016 + 0.8) * 190;
}
export function groundHeightAt(x, z) {
  const centre = canyonCenterAt(z);
  const half = valleyHalfWidthAt(z);
  const offset = Math.abs(x - centre);
  if (offset <= half * 0.62) return WORLD.valleyFloorAlt + Math.sin(z * 0.004) * 6;
  const side = x < centre ? -1 : 1;
  const t = clamp((offset - half * 0.62) / (half * 0.55), 0, 1);
  return lerp(14, wallHeightAt(z, side), t * t * (3 - 2 * t));
}

// --- Camera projection -----------------------------------------------------------------------

export function makeCamera(aircraft, viewWidth, viewHeight) {
  return {
    x: aircraft.x,
    alt: aircraft.alt + 26,
    z: aircraft.z,
    centreX: viewWidth / 2,
    horizonY: viewHeight * 0.415 + aircraft.pitch * 340,
    focal: WORLD.focalLength,
  };
}
export function projectPoint(camera, x, alt, z) {
  const distance = z - camera.z;
  if (distance < 24) return null;
  const scale = camera.focal / distance;
  return {
    x: camera.centreX + (x - camera.x) * scale,
    y: camera.horizonY + (camera.alt - alt) * scale,
    scale,
    distance,
  };
}

// --- Colour helpers: distance fog is what sells the depth ------------------------------------

const FOG_COLOUR = [206, 224, 238];
export function foggedColour(rgb, distance, strength = 1) {
  const fog = clamp(1 - Math.exp(-distance / 5200), 0, 0.92) * strength;
  const r = Math.round(lerp(rgb[0], FOG_COLOUR[0], fog));
  const g = Math.round(lerp(rgb[1], FOG_COLOUR[1], fog));
  const b = Math.round(lerp(rgb[2], FOG_COLOUR[2], fog));
  return `rgb(${r},${g},${b})`;
}
function fillQuad(ctx, a, b, c, d, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y);
  ctx.closePath(); ctx.fill();
}

// --- Sky, sun, distant ranges, clouds ----------------------------------------------------------

// Sky palettes by hour: night -> dawn -> day -> dusk -> night, interpolated so the
// 24-hour clock is visible in every frame. Sun rides an arc; at night the moon and
// stars take over and the airfield lights (atlas.js) become the landmarks.
const SKY_STOPS = [
  { hour: 0, top: [8, 16, 38], mid: [16, 32, 64], low: [30, 48, 84], glow: [44, 58, 96] },
  { hour: 5, top: [14, 26, 58], mid: [44, 62, 108], low: [120, 96, 110], glow: [214, 138, 96] },
  { hour: 7, top: [36, 84, 150], mid: [96, 150, 198], low: [196, 208, 220], glow: [250, 196, 128] },
  { hour: 10, top: [29, 78, 137], mid: [74, 144, 196], low: [168, 207, 232], glow: [249, 196, 137] },
  { hour: 16, top: [32, 82, 142], mid: [82, 146, 196], low: [176, 208, 230], glow: [250, 200, 132] },
  { hour: 18.6, top: [38, 62, 118], mid: [110, 108, 158], low: [232, 164, 116], glow: [252, 160, 84] },
  { hour: 20, top: [12, 22, 52], mid: [34, 48, 92], low: [84, 72, 104], glow: [150, 96, 84] },
  { hour: 24, top: [8, 16, 38], mid: [16, 32, 64], low: [30, 48, 84], glow: [44, 58, 96] },
];
function skyPaletteAt(hour) {
  let a = SKY_STOPS[0], b = SKY_STOPS[SKY_STOPS.length - 1];
  for (let i = 0; i < SKY_STOPS.length - 1; i++) {
    if (hour >= SKY_STOPS[i].hour && hour <= SKY_STOPS[i + 1].hour) { a = SKY_STOPS[i]; b = SKY_STOPS[i + 1]; break; }
  }
  const t = b.hour === a.hour ? 0 : (hour - a.hour) / (b.hour - a.hour);
  const mix = (key) => a[key].map((v, i) => Math.round(lerp(v, b[key][i], t)));
  const css = (rgb) => `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  return { top: css(mix('top')), mid: css(mix('mid')), low: css(mix('low')), glow: css(mix('glow')) };
}

export function drawSkyAndSun(ctx, width, height, camera, timeSeconds, hour = 10) {
  const palette = skyPaletteAt(hour);
  const sky = ctx.createLinearGradient(0, 0, 0, camera.horizonY + 190);
  sky.addColorStop(0, palette.top);
  sky.addColorStop(0.42, palette.mid);
  sky.addColorStop(0.74, palette.low);
  sky.addColorStop(0.93, palette.glow);
  sky.addColorStop(1, palette.glow);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  const dayFraction = clamp((hour - 6) / 12.5, 0, 1); // sunrise 06:00, sunset ~18:30
  const isDay = hour > 5.6 && hour < 19.2;
  if (isDay) {
    const sunX = width * (0.16 + dayFraction * 0.68);
    const sunY = camera.horizonY - 40 - Math.sin(dayFraction * Math.PI) * 210;
    const halo = ctx.createRadialGradient(sunX, sunY, 4, sunX, sunY, 230);
    halo.addColorStop(0, 'rgba(255,244,205,0.95)');
    halo.addColorStop(0.18, 'rgba(255,214,140,0.55)');
    halo.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(sunX - 240, sunY - 240, 480, 480);
    ctx.fillStyle = '#fff6d8';
    ctx.beginPath(); ctx.arc(sunX, sunY, 30, 0, Math.PI * 2); ctx.fill();
  } else {
    // Stars + moon.
    for (let i = 0; i < 130; i++) {
      const x = hash01(i * 3.7) * width;
      const y = hash01(i * 9.1) * camera.horizonY * 0.92;
      const twinkle = 0.45 + 0.55 * Math.abs(Math.sin(timeSeconds * 1.6 + i * 1.3));
      ctx.fillStyle = `rgba(235,244,255,${0.75 * twinkle})`;
      ctx.beginPath(); ctx.arc(x, y, hash01(i * 5.3) < 0.12 ? 2.1 : 1.2, 0, Math.PI * 2); ctx.fill();
    }
    const moonX = width * 0.8, moonY = camera.horizonY - 215;
    const halo = ctx.createRadialGradient(moonX, moonY, 4, moonX, moonY, 130);
    halo.addColorStop(0, 'rgba(220,232,255,0.5)');
    halo.addColorStop(1, 'rgba(220,232,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(moonX - 140, moonY - 140, 280, 280);
    ctx.fillStyle = '#eef3fb';
    ctx.beginPath(); ctx.arc(moonX, moonY, 24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = palette.top;
    ctx.beginPath(); ctx.arc(moonX + 11, moonY - 6, 20, 0, Math.PI * 2); ctx.fill();
  }

  // Cirrus streaks drifting slowly overhead (dimmer after dark).
  ctx.fillStyle = isDay ? 'rgba(255,255,255,0.18)' : 'rgba(200,215,240,0.08)';
  for (let i = 0; i < 7; i++) {
    const y = 36 + i * 30 + Math.sin(timeSeconds * 0.05 + i) * 3;
    const x = ((hash01(i * 7.3) * width + timeSeconds * (4 + i)) % (width + 420)) - 210;
    ctx.beginPath();
    ctx.ellipse(x, y, 150 + hash01(i) * 130, 7 + hash01(i * 3) * 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  drawDistantMountainRange(ctx, width, camera, 0.55, isDay ? '#7d9cc0' : '#2c4066', 88, 41);
  drawDistantMountainRange(ctx, width, camera, 0.8, isDay ? '#5f83ab' : '#22345a', 64, 97);
}

function drawDistantMountainRange(ctx, width, camera, parallax, colour, peakHeight, seed) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(-40, camera.horizonY + 26);
  const drift = -camera.x * 0.02 * parallax - camera.z * 0.004 * parallax;
  for (let x = -40; x <= width + 40; x += 46) {
    const n = hash01(seed + Math.floor((x - drift) / 46));
    const peak = camera.horizonY + 8 - peakHeight * (0.35 + n * 0.85);
    ctx.lineTo(x + 23, peak);
    ctx.lineTo(x + 46, camera.horizonY + 8 - peakHeight * 0.22 * hash01(seed + x));
  }
  ctx.lineTo(width + 40, camera.horizonY + 26);
  ctx.closePath(); ctx.fill();
  // Snow caps on the tallest silhouettes.
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let x = -40; x <= width + 40; x += 46) {
    const n = hash01(seed + Math.floor((x - drift) / 46));
    if (n < 0.84) continue;
    const peak = camera.horizonY + 8 - peakHeight * (0.35 + n * 0.85);
    ctx.beginPath();
    ctx.moveTo(x + 13, peak + 20); ctx.lineTo(x + 23, peak); ctx.lineTo(x + 33, peak + 20);
    ctx.lineTo(x + 27, peak + 14); ctx.lineTo(x + 23, peak + 19); ctx.lineTo(x + 18, peak + 14);
    ctx.closePath(); ctx.fill();
  }
}

export function drawCloudLayer(ctx, camera, timeSeconds) {
  // Puffball clouds parked beside the course; projected like everything else in the world.
  const firstChunk = Math.floor(camera.z / 1500);
  for (let chunk = firstChunk + 6; chunk >= firstChunk; chunk--) {
    for (let k = 0; k < 3; k++) {
      const seed = chunk * 13.7 + k * 5.1;
      const z = chunk * 1500 + hash01(seed) * 1400 + 500;
      const side = hash01(seed + 1) < 0.5 ? -1 : 1;
      const x = canyonCenterAt(z) + side * (900 + hash01(seed + 2) * 1500);
      const alt = 1250 + hash01(seed + 3) * 650;
      const p = projectPoint(camera, x, alt, z);
      if (!p) continue;
      const w = Math.min(430, 300 * p.scale * 2.0);
      if (w < 26 || p.x < -w || p.x > 1280 + w) continue;
      drawCloudPuff(ctx, p.x + Math.sin(timeSeconds * 0.1 + seed) * 6, p.y, w, clamp(p.scale * 1.25, 0.2, 0.78));
    }
  }
}
function drawCloudPuff(ctx, x, y, width, alpha) {
  ctx.fillStyle = `rgba(255,252,248,${alpha})`;
  const puffs = [[0, 0, 0.5], [-0.34, 0.08, 0.36], [0.34, 0.07, 0.38], [-0.14, -0.14, 0.34], [0.16, -0.12, 0.3]];
  for (const [dx, dy, r] of puffs) {
    ctx.beginPath();
    ctx.ellipse(x + dx * width, y + dy * width * 0.4, r * width, r * width * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = `rgba(190,205,228,${alpha * 0.5})`;
  ctx.beginPath();
  ctx.ellipse(x, y + width * 0.1, width * 0.46, width * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();
}

// --- The canyon itself: terraced walls, green floor, turquoise river -------------------------

const WALL_STRATA = [[176, 96, 58], [198, 122, 70], [222, 152, 92], [150, 82, 54]];
const FLOOR_GREENS = [[86, 138, 72], [104, 156, 80], [74, 124, 66], [122, 168, 88]];

function terrainSlice(camera, z) {
  const centre = canyonCenterAt(z);
  const half = valleyHalfWidthAt(z);
  const river = riverCenterAt(z);
  const point = (x, alt) => projectPoint(camera, x, alt, z);
  return {
    z, centre, half,
    outerL: point(centre - half - 1150, wallHeightAt(z, -1) + 340),
    rimL: point(centre - half, wallHeightAt(z, -1)),
    shoulderL: point(centre - half * 0.8, wallHeightAt(z, -1) * 0.52),
    floorL: point(centre - half * 0.62, 16),
    riverL: point(river - 62, 2),
    riverR: point(river + 62, 2),
    floorR: point(centre + half * 0.62, 16),
    shoulderR: point(centre + half * 0.8, wallHeightAt(z, 1) * 0.52),
    rimR: point(centre + half, wallHeightAt(z, 1)),
    outerR: point(centre + half + 1150, wallHeightAt(z, 1) + 340),
  };
}

export function drawCanyonTerrain(ctx, camera, timeSeconds) {
  const startZ = Math.floor(camera.z / WORLD.segmentLength) * WORLD.segmentLength;
  const slices = [];
  for (let i = 0; i <= WORLD.segmentCount; i++) {
    slices.push(terrainSlice(camera, startZ + (i + 1) * WORLD.segmentLength));
  }
  // Painter's order: farthest slice first so nearer walls overlap correctly.
  for (let i = slices.length - 2; i >= 0; i--) {
    const near = slices[i], far = slices[i + 1];
    if (!near.rimL || !far.rimL) continue;
    const distance = near.z - camera.z;
    const band = Math.floor(near.z / WORLD.segmentLength) % 2;
    const shade = band ? 0.985 : 1.02;
    const tint = (rgb) => foggedColour(rgb.map((v) => clamp(v * shade, 0, 255)), distance);

    // Outer slopes falling away behind the rims.
    fillQuad(ctx, near.outerL, far.outerL, far.rimL, near.rimL, tint([138, 112, 92]));
    fillQuad(ctx, near.rimR, far.rimR, far.outerR, near.outerR, tint([128, 104, 86]));
    // Inner walls as horizontal rock strata: four altitude bands per side, colours fixed
    // by height so the layers run along the canyon like real sedimentary rock.
    drawStrataWall(ctx, near.rimL, far.rimL, near.floorL, far.floorL, tint, 1);
    drawStrataWall(ctx, near.rimR, far.rimR, near.floorR, far.floorR, tint, 0.92);
    // Valley floor: patchwork fields either side of the river.
    const fieldIndex = Math.abs(Math.floor(near.z / (WORLD.segmentLength * 3))) % FLOOR_GREENS.length;
    fillQuad(ctx, near.floorL, far.floorL, far.riverL, near.riverL, tint(FLOOR_GREENS[fieldIndex]));
    fillQuad(ctx, near.riverR, far.riverR, far.floorR, near.floorR, tint(FLOOR_GREENS[(fieldIndex + 2) % 4]));
    // River: turquoise with a moving sparkle band.
    const sparkle = 0.5 + 0.5 * Math.sin(timeSeconds * 2.2 + near.z * 0.01);
    fillQuad(ctx, near.riverL, far.riverL, far.riverR, near.riverR,
      foggedColour([38 + sparkle * 40, 148 + sparkle * 42, 178], distance, 0.8));
    drawPineTreesOnSlice(ctx, camera, near, distance);
  }
}

function drawStrataWall(ctx, nearRim, farRim, nearFloor, farFloor, tint, sideShade) {
  const bands = 4;
  const mixPoint = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });
  for (let band = 0; band < bands; band++) {
    const t0 = band / bands, t1 = (band + 1) / bands;
    const colour = WALL_STRATA[band].map((v) => clamp(v * sideShade, 0, 255));
    fillQuad(ctx,
      mixPoint(nearRim, nearFloor, t0), mixPoint(farRim, farFloor, t0),
      mixPoint(farRim, farFloor, t1), mixPoint(nearRim, nearFloor, t1),
      tint(colour));
  }
}

function drawPineTreesOnSlice(ctx, camera, slice, distance) {
  if (distance > 3400) return;
  const seedBase = Math.floor(slice.z / WORLD.segmentLength);
  for (let k = 0; k < 5; k++) {
    const seed = seedBase * 9.31 + k * 2.77;
    const side = hash01(seed) < 0.5 ? -1 : 1;
    const x = slice.centre + side * slice.half * (0.5 + hash01(seed + 1) * 0.24);
    const alt = groundHeightAt(x, slice.z) + 4;
    const p = projectPoint(camera, x, alt, slice.z);
    if (!p) continue;
    const h = clamp(46 * p.scale, 2, 64);
    if (h < 4) continue;
    ctx.fillStyle = foggedColour([34, 84, 48], distance);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - h);
    ctx.lineTo(p.x - h * 0.3, p.y);
    ctx.lineTo(p.x + h * 0.3, p.y);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = foggedColour([52, 110, 60], distance);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - h * 0.78);
    ctx.lineTo(p.x - h * 0.22, p.y - h * 0.3);
    ctx.lineTo(p.x + h * 0.22, p.y - h * 0.3);
    ctx.closePath(); ctx.fill();
  }
}

// --- Runway: the landing goal at the end of every sortie --------------------------------------

export function drawRunwayStrip(ctx, camera, runway, timeSeconds) {
  const halfWidth = 95;
  const corners = {
    nearL: projectPoint(camera, runway.x - halfWidth, runway.alt, runway.zStart),
    nearR: projectPoint(camera, runway.x + halfWidth, runway.alt, runway.zStart),
    farL: projectPoint(camera, runway.x - halfWidth, runway.alt, runway.zEnd),
    farR: projectPoint(camera, runway.x + halfWidth, runway.alt, runway.zEnd),
  };
  if (!corners.nearL || !corners.farL) return;
  // Grass apron, then asphalt.
  const apron = (dx, dz) => projectPoint(camera, runway.x + dx, runway.alt - 2, dz);
  const aL = apron(-halfWidth - 130, runway.zStart - 160), aR = apron(halfWidth + 130, runway.zStart - 160);
  const bL = apron(-halfWidth - 130, runway.zEnd + 160), bR = apron(halfWidth + 130, runway.zEnd + 160);
  if (aL && bL) fillQuad(ctx, aL, bL, bR, aR, foggedColour([96, 146, 78], runway.zStart - camera.z));
  fillQuad(ctx, corners.nearL, corners.farL, corners.farR, corners.nearR,
    foggedColour([52, 56, 64], runway.zStart - camera.z, 0.55));

  const stripe = (x0, x1, z0, z1, colour) => {
    const p1 = projectPoint(camera, runway.x + x0, runway.alt + 1, z0);
    const p2 = projectPoint(camera, runway.x + x0, runway.alt + 1, z1);
    const p3 = projectPoint(camera, runway.x + x1, runway.alt + 1, z1);
    const p4 = projectPoint(camera, runway.x + x1, runway.alt + 1, z0);
    if (p1 && p2 && p3 && p4) fillQuad(ctx, p1, p2, p3, p4, colour);
  };
  const white = 'rgba(245,248,250,0.92)';
  stripe(-halfWidth + 4, -halfWidth + 13, runway.zStart, runway.zEnd, white);
  stripe(halfWidth - 13, halfWidth - 4, runway.zStart, runway.zEnd, white);
  // Threshold piano keys + touchdown bars.
  for (let k = -3; k <= 3; k++) stripe(k * 24 - 6, k * 24 + 6, runway.zStart + 30, runway.zStart + 210, white);
  stripe(-52, -30, runway.zStart + 420, runway.zStart + 640, white);
  stripe(30, 52, runway.zStart + 420, runway.zStart + 640, white);
  // Centreline dashes.
  for (let z = runway.zStart + 300; z < runway.zEnd - 200; z += 260) {
    stripe(-5, 5, z, z + 130, white);
  }
  // Edge lights and approach strobes, blinking in sequence toward the threshold.
  for (let z = runway.zStart - 900; z <= runway.zEnd; z += 220) {
    const onRunway = z >= runway.zStart;
    const blink = 0.55 + 0.45 * Math.sin(timeSeconds * 6 - (z - runway.zStart) * 0.004);
    for (const side of [-1, 1]) {
      if (!onRunway && side > 0) continue; // single centreline of approach lights
      const p = projectPoint(camera, runway.x + side * (onRunway ? halfWidth + 14 : 0), runway.alt + 6, z);
      if (!p) continue;
      const r = clamp(7 * p.scale, 1.4, 7);
      ctx.fillStyle = onRunway ? `rgba(255,214,120,${blink})` : `rgba(255,255,255,${blink})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,220,150,0.22)';
      ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.6, 0, Math.PI * 2); ctx.fill();
    }
  }
  // Runway designator painted beyond the threshold.
  const labelAt = projectPoint(camera, runway.x, runway.alt + 2, runway.zStart + 330);
  if (labelAt && labelAt.scale > 0.12) {
    ctx.save();
    ctx.translate(labelAt.x, labelAt.y);
    ctx.scale(1, 0.42);
    ctx.fillStyle = 'rgba(245,248,250,0.9)';
    ctx.font = `700 ${clamp(120 * labelAt.scale, 10, 64)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('12', 0, 0);
    ctx.restore();
  }
}

export function drawBirdFlock(ctx, camera, timeSeconds) {
  // A small V of birds crossing the valley — life in the scene, cheap to draw.
  const cycle = (timeSeconds * 55) % 5200;
  const z = camera.z + 2600 - cycle * 0.4;
  const x = canyonCenterAt(z) - 700 + cycle * 0.55;
  for (let i = 0; i < 7; i++) {
    const row = Math.ceil(i / 2), side = i === 0 ? 0 : (i % 2 ? -1 : 1);
    const p = projectPoint(camera, x + side * row * 42, 980 + row * 14, z + row * 55);
    if (!p) continue;
    const flap = Math.sin(timeSeconds * 9 + i) * 5 * p.scale;
    const w = clamp(26 * p.scale, 3, 20);
    ctx.strokeStyle = 'rgba(30,42,60,0.8)';
    ctx.lineWidth = Math.max(1.2, 2.4 * p.scale);
    ctx.beginPath();
    ctx.moveTo(p.x - w, p.y - flap);
    ctx.quadraticCurveTo(p.x - w * 0.4, p.y + w * 0.28, p.x, p.y);
    ctx.quadraticCurveTo(p.x + w * 0.4, p.y + w * 0.28, p.x + w, p.y - flap);
    ctx.stroke();
  }
}
