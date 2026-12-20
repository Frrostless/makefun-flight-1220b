// missions.js — 12 routes, 123 targets, one course engine, scoring and landing judgement.
// Rings, cargo, rescue, photo survey, slalom, night beacons, storm gates, a grand tour,
// a 16-ring endurance, a hailstorm run and a 14-stop continental tour: every route crosses
// the 8-airport Sky Atlas and ends the same way — land on runway 12.

import { canyonCenterAt, clamp, lerp, projectPoint } from './terrain.js';
import { buildAirports } from './atlas.js';

export const MISSIONS = [
  {
    id: 'rings', key: '1', title: '12-RING CANYON RUN', targetCount: 12, targetKind: 'ring',
    brief: 'Thread all 12 glowing rings down the canyon, then land on runway 12.',
    targetPoints: 1000, accent: '#ffd23e', startHour: 9.5, tag: 'MORNING · CLASSIC',
  },
  {
    id: 'cargo', key: '2', title: '8-POD CARGO DROP', targetCount: 8, targetKind: 'cargo',
    brief: 'Fly each supply pod through its drop gate over the riverside camps.',
    targetPoints: 1400, accent: '#53e0c8', startHour: 11, tag: 'MIDDAY · HEAVY',
  },
  {
    id: 'rescue', key: '3', title: '6-CLIMBER RESCUE', targetCount: 6, targetKind: 'rescue',
    brief: 'Sweep low past 6 stranded climbers to winch them aboard, then land gently.',
    targetPoints: 1800, accent: '#ff8a5c', startHour: 7.2, tag: 'DAWN · LOW & SLOW',
  },
  {
    id: 'photo', key: '4', title: '10-FRAME PHOTO SURVEY', targetCount: 10, targetKind: 'photo',
    brief: 'Frame 10 landmarks dead-centre in the viewfinder gates for the atlas.',
    targetPoints: 1150, accent: '#8fe3ff', startHour: 16.4, tag: 'GOLDEN HOUR',
  },
  {
    id: 'slalom', key: '5', title: '14-GATE SLALOM', targetCount: 14, targetKind: 'slalom',
    brief: 'Fourteen alternating gates, left-right-left. Bank hard, keep the speed.',
    targetPoints: 850, accent: '#b8f26d', startHour: 13, tag: 'MIDDAY · AGILITY',
  },
  {
    id: 'beacon', key: '6', title: '9-BEACON NIGHT MAIL', targetCount: 9, targetKind: 'beacon',
    brief: 'Carry the night mail through 9 lit beacons. The airfields are your lamps.',
    targetPoints: 1350, accent: '#c9a7ff', startHour: 20.6, tag: 'NIGHT · LIT FIELDS',
  },
  {
    id: 'survey', key: '7', title: '8-POINT RIVER SURVEY', targetCount: 8, targetKind: 'survey',
    brief: 'Map 8 river bends low over the water, then climb home to runway 12.',
    targetPoints: 1250, accent: '#53c8e0', startHour: 8.2, tag: 'MORNING · LOW LEVEL',
  },
  {
    id: 'storm', key: '8', title: '7-GATE STORM RUN', targetCount: 7, targetKind: 'storm',
    brief: 'Seven wide gates through crosswind and squall at dusk. Ride it out.',
    targetPoints: 1700, accent: '#ff6d8a', startHour: 18.4, tag: 'DUSK · WEATHER',
  },
  {
    id: 'tour', key: '9', title: '10-STOP GRAND TOUR', targetCount: 10, targetKind: 'tour',
    brief: 'The full atlas: 10 stops past all 8 airfields, dawn to full morning.',
    targetPoints: 1200, accent: '#ffe28a', startHour: 6.1, tag: 'DAWN→DAY · FULL ATLAS',
  },
  {
    id: 'endurance', key: '0', title: '16-RING ENDURANCE', targetCount: 16, targetKind: 'ring',
    brief: 'Sixteen rings, no shortcuts. Fuel stops at the outfields decide it.',
    targetPoints: 900, accent: '#ffb27f', startHour: 10.2, tag: 'LATE MORNING · LONG HAUL',
  },
  {
    id: 'hailstorm', key: '-', title: '9-GATE HAILSTORM RUN', targetCount: 9, targetKind: 'storm',
    brief: 'Nine wide gates through fog banks and hail cells at last light.',
    targetPoints: 1600, accent: '#bfe9ff', startHour: 19.1, tag: 'LAST LIGHT · HAIL + FOG',
  },
  {
    id: 'continental', key: '=', title: '14-STOP CONTINENTAL TOUR', targetCount: 14, targetKind: 'tour',
    brief: 'The whole atlas end to end: 14 stops, 8 airfields, dawn to dusk.',
    targetPoints: 1100, accent: '#d8f26d', startHour: 5.6, tag: 'DAWN→DUSK · CONTINENTAL',
  },
];

export const TOTAL_TARGETS = MISSIONS.reduce((sum, m) => sum + m.targetCount, 0); // 123

export const TARGET_KIND_INFO = {
  ring:   { noun: 'RING', goal: 'RINGS', spacing: 2500, radius: 150, baseAlt: 640, altSwing: 230, glyph: '◎' },
  cargo:  { noun: 'POD DELIVERED', goal: 'PODS', spacing: 3100, radius: 185, baseAlt: 640, altSwing: 230, glyph: '▣' },
  rescue: { noun: 'CLIMBER ABOARD', goal: 'RESCUED', spacing: 3100, radius: 185, baseAlt: 390, altSwing: 90, glyph: '✚' },
  photo:  { noun: 'FRAME CAPTURED', goal: 'FRAMES', spacing: 2600, radius: 140, baseAlt: 720, altSwing: 260, glyph: '▦' },
  slalom: { noun: 'GATE', goal: 'GATES', spacing: 2050, radius: 145, baseAlt: 600, altSwing: 190, glyph: '⧗' },
  beacon: { noun: 'BEACON', goal: 'BEACONS', spacing: 2800, radius: 165, baseAlt: 700, altSwing: 240, glyph: '✦' },
  survey: { noun: 'BEND MAPPED', goal: 'MAPPED', spacing: 3000, radius: 175, baseAlt: 430, altSwing: 120, glyph: '⌖' },
  storm:  { noun: 'STORM GATE', goal: 'GATES', spacing: 3300, radius: 205, baseAlt: 760, altSwing: 280, glyph: 'ϟ' },
  tour:   { noun: 'STOP', goal: 'STOPS', spacing: 2900, radius: 170, baseAlt: 660, altSwing: 250, glyph: '⚑' },
};

export function missionById(id) {
  return MISSIONS.find((m) => m.id === id) || MISSIONS[0];
}

// Targets sit on a hand-shaped line: alternating banks, climbing and diving, never centred,
// so the pilot must work throttle and bank together instead of flying straight.
export function buildTargetCourse(mission, startZ) {
  const info = TARGET_KIND_INFO[mission.targetKind];
  const targets = [];
  for (let i = 0; i < mission.targetCount; i++) {
    const z = startZ + 4200 + i * info.spacing;
    // Slalom alternates hard left/right; other routes swing on a hand-shaped line.
    const swing = mission.targetKind === 'slalom'
      ? (i % 2 === 0 ? -1 : 1) * (0.82 + 0.18 * Math.sin(i * 2.1))
      : Math.sin(i * 1.35 + 0.5);
    targets.push({
      index: i,
      kind: mission.targetKind,
      z,
      x: canyonCenterAt(z) + swing * 330,
      alt: info.baseAlt + Math.sin(i * 0.9 + 1.1) * info.altSwing,
      radius: info.radius,
      state: 'pending', // pending -> next -> cleared | missed
    });
  }
  const lastZ = targets[targets.length - 1].z;
  const runway = {
    x: canyonCenterAt(lastZ + 5200),
    alt: 6,
    zStart: lastZ + 4600,
    zEnd: lastZ + 4600 + 3400,
  };
  const courseEndZ = runway.zEnd + 1600;
  // Every route crosses the same 8-airport Sky Atlas (see atlas.js).
  const airports = buildAirports(courseEndZ, runway);
  return { targets, runway, courseEndZ, airports };
}

export function nextTarget(course) {
  return course.targets.find((t) => t.state === 'pending') || null;
}
export function clearedCount(course) {
  return course.targets.filter((t) => t.state === 'cleared').length;
}

// Crossing the target plane: inside the radius clears it, outside is a miss you must live with.
export function judgeTargetCrossing(target, aircraft) {
  const dx = aircraft.x - target.x;
  const dAlt = aircraft.alt - target.alt;
  const missDistance = Math.hypot(dx, dAlt);
  if (missDistance <= target.radius) {
    const centreBonus = Math.round(400 * (1 - missDistance / target.radius));
    return { cleared: true, points: centreBonus, missDistance };
  }
  return { cleared: false, points: 0, missDistance };
}

// Landing judgement: where, how fast, how hard, gear down or belly flop.
export function evaluateLanding(aircraft, runway) {
  const onStrip = aircraft.z >= runway.zStart && aircraft.z <= runway.zEnd;
  const centreOffset = Math.abs(aircraft.x - runway.x);
  const sinkRate = -aircraft.verticalSpeed; // positive = descending
  if (!onStrip || centreOffset > 110) {
    return { grade: 'OFF-STRIP', points: 0, survivable: sinkRate < 260 && aircraft.speedKnots < 150 };
  }
  if (!aircraft.gearDown) {
    return { grade: 'BELLY LANDING', points: 250, survivable: sinkRate < 200 };
  }
  let points = 1500;
  points -= Math.round(centreOffset * 4);
  points -= Math.max(0, Math.round((aircraft.speedKnots - 95) * 9));
  points -= Math.max(0, Math.round((sinkRate - 90) * 5));
  const grade = points > 1250 ? 'GREASED IT' : points > 900 ? 'SMOOTH' : points > 500 ? 'FIRM' : 'HEAVY';
  return { grade, points: Math.max(100, points), survivable: sinkRate < 420 };
}

export function missionScoreBreakdown(mission, course, aircraft, elapsedSeconds) {
  const cleared = clearedCount(course);
  const targetScore = cleared * mission.targetPoints + aircraft.centreBonusTotal;
  const timeBonus = Math.max(0, Math.round(2400 - elapsedSeconds * 7));
  const fuelBonus = Math.round(aircraft.fuel * 9);
  const hullBonus = Math.round((100 - aircraft.damage) * 8);
  return { cleared, targetScore, timeBonus, fuelBonus, hullBonus, total: targetScore + timeBonus + fuelBonus + hullBonus };
}

// --- Drawing the targets: glowing rings / gates the pilot can read from far away -------------

export function drawMissionTargets(ctx, camera, course, mission, timeSeconds) {
  const upcoming = nextTarget(course);
  // Far targets first so the next one always paints on top.
  const ordered = [...course.targets].sort((a, b) => b.z - a.z);
  for (const target of ordered) {
    const p = projectPoint(camera, target.x, target.alt, target.z);
    if (!p || p.distance > 15000) continue;
    const isNext = upcoming === target;
    const radiusPx = target.radius * p.scale;
    if (radiusPx < 3) continue;
    drawSingleTarget(ctx, p, radiusPx, target, mission, isNext, timeSeconds);
  }
}

function drawSingleTarget(ctx, p, radiusPx, target, mission, isNext, timeSeconds) {
  const cleared = target.state === 'cleared';
  const missed = target.state === 'missed';
  const colour = cleared ? '#57e389' : missed ? 'rgba(150,160,175,0.5)' : isNext ? mission.accent : 'rgba(110,205,255,0.85)';
  const pulse = isNext ? 1 + Math.sin(timeSeconds * 4.2) * 0.045 : 1;
  const r = radiusPx * pulse;

  // Beacon column so a target reads through haze before its ring resolves.
  if (isNext) {
    const beam = ctx.createLinearGradient(p.x, p.y - r * 2.6, p.x, p.y + r * 2.6);
    beam.addColorStop(0, 'rgba(255,210,62,0)');
    beam.addColorStop(0.5, 'rgba(255,210,62,0.20)');
    beam.addColorStop(1, 'rgba(255,210,62,0)');
    ctx.fillStyle = beam;
    ctx.fillRect(p.x - r * 0.16, p.y - r * 2.6, r * 0.32, r * 5.2);
  }
  // Outer glow, main torus, inner rim.
  ctx.strokeStyle = colour;
  ctx.globalAlpha = isNext ? 0.28 : 0.16;
  ctx.lineWidth = Math.max(2, r * 0.3);
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.lineWidth = clamp(r * 0.13, 2, 15);
  ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = clamp(r * 0.045, 1, 5);
  ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.9, 0, Math.PI * 2); ctx.stroke();
  // Rotating chevrons on the next target pull the eye to the centre.
  if (isNext && r > 26) {
    ctx.fillStyle = colour;
    for (let k = 0; k < 4; k++) {
      const a = timeSeconds * 1.6 + k * Math.PI / 2;
      const cx = p.x + Math.cos(a) * r, cy = p.y + Math.sin(a) * r;
      ctx.save();
      ctx.translate(cx, cy); ctx.rotate(a + Math.PI / 2);
      const s = clamp(r * 0.16, 5, 20);
      ctx.beginPath();
      ctx.moveTo(0, -s); ctx.lineTo(s * 0.62, s * 0.7); ctx.lineTo(-s * 0.62, s * 0.7);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }
  // Centre mark + number.
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.arc(p.x, p.y, clamp(r * 0.05, 1.6, 6), 0, Math.PI * 2); ctx.fill();
  if (r > 34) {
    ctx.font = `800 ${clamp(r * 0.42, 13, 44)}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(10,24,40,0.55)';
    ctx.fillText(cleared ? '✓' : String(target.index + 1), p.x + 2, p.y + 2);
    ctx.fillStyle = colour;
    ctx.fillText(cleared ? '✓' : String(target.index + 1), p.x, p.y);
  }
  // Kind glyph above the number so routes read differently at a glance.
  if (r > 40) {
    ctx.font = `800 ${clamp(r * 0.3, 11, 30)}px system-ui, sans-serif`;
    ctx.fillStyle = colour;
    ctx.fillText(TARGET_KIND_INFO[target.kind].glyph, p.x, p.y - r * 0.62);
  }
  // Photo gates get viewfinder corner brackets; beacons get a diamond frame.
  if (target.kind === 'photo' && r > 24) {
    ctx.strokeStyle = colour; ctx.lineWidth = clamp(r * 0.06, 2, 6); ctx.lineCap = 'round';
    const c = r * 0.78, arm = r * 0.34;
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.beginPath();
      ctx.moveTo(p.x + sx * c - sx * arm, p.y + sy * c);
      ctx.lineTo(p.x + sx * c, p.y + sy * c);
      ctx.lineTo(p.x + sx * c, p.y + sy * c - sy * arm);
      ctx.stroke();
    }
  }
  if ((target.kind === 'beacon' || target.kind === 'tour') && r > 24) {
    ctx.strokeStyle = colour; ctx.lineWidth = clamp(r * 0.05, 1.6, 5);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - r * 1.22); ctx.lineTo(p.x + r * 1.22, p.y);
    ctx.lineTo(p.x, p.y + r * 1.22); ctx.lineTo(p.x - r * 1.22, p.y);
    ctx.closePath(); ctx.stroke();
  }
  // Cargo gates and rescue points get a ground marker under the ring.
  if (target.kind !== 'ring' && r > 18) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y + r);
    ctx.lineTo(p.x, p.y + r * 1.9);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

export function targetDistanceLabel(target, aircraft) {
  if (!target) return 'RUNWAY 12';
  const metres = Math.max(0, Math.round((target.z - aircraft.z) / 3.28));
  return metres >= 1000 ? `${(metres / 1000).toFixed(1)} km` : `${metres} m`;
}

export function briefingLines(mission) {
  return [
    mission.title,
    mission.brief,
    'Low pass (<300 ft, <230 kt) over any of the 6 airfields = refuel + repair.',
    'Weather zones: crosswind shoves, rain drags, thermals lift. Traffic pays near-miss bonuses.',
    'Finish on runway 12 — gear down (G), centreline, gentle sink.',
  ];
}

export function lerpAngleDeg(a, b, t) {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return a + d * clamp(t, 0, 1);
}
export { lerp };
