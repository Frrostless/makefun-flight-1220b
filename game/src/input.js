// input.js — keyboard, mouse and touch flight controls.
// Arrows / WASD pitch and roll, Shift / Ctrl work the throttle, the mouse (or a
// touch drag) steers by offset from screen centre, a tap/click confirms. One-shot
// keys (gear, camera, mission, restart, mode) are queued as events so the game
// loop can consume them exactly once. Routes 10-12 sit on 0, - and =.

export function createInputState() {
  return {
    keys: new Set(),
    mouseSteerX: 0,   // -1..1, right positive
    mouseSteerY: 0,   // -1..1, down positive (pull back to climb)
    mouseActive: false,
    events: [],       // queued one-shot actions: 'gear' | 'camera' | 'pause' | 'restart' | 'mission:1' ...
  };
}

const EVENT_KEYS = {
  KeyG: 'gear', KeyF: 'camera', KeyP: 'pause', KeyR: 'restart', KeyM: 'mute',
  KeyQ: 'aircraft:prev', KeyE: 'aircraft:next', KeyT: 'time:jump', KeyV: 'mode:next',
  Digit1: 'mission:1', Digit2: 'mission:2', Digit3: 'mission:3',
  Digit4: 'mission:4', Digit5: 'mission:5', Digit6: 'mission:6',
  Digit7: 'mission:7', Digit8: 'mission:8', Digit9: 'mission:9',
  Digit0: 'mission:10', Minus: 'mission:11', Equal: 'mission:12',
  Enter: 'confirm', Space: 'confirm',
};

export function bindKeyboardAndMouse(input, canvas, onFirstGesture) {
  let gestured = false;
  const gesture = () => { if (!gestured) { gestured = true; onFirstGesture(); } };
  window.addEventListener('keydown', (event) => {
    gesture();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
    if (!event.repeat && EVENT_KEYS[event.code]) input.events.push(EVENT_KEYS[event.code]);
    input.keys.add(event.code);
  });
  window.addEventListener('keyup', (event) => input.keys.delete(event.code));
  window.addEventListener('blur', () => input.keys.clear());
  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect();
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    // Dead zone around the centre so a resting mouse does not fight the keyboard.
    input.mouseSteerX = Math.abs(nx) < 0.08 ? 0 : nx;
    input.mouseSteerY = Math.abs(ny) < 0.08 ? 0 : ny;
    input.mouseActive = true;
  });
  canvas.addEventListener('pointerdown', (event) => {
    gesture();
    // Touch drag / click also steers from where the finger lands, and a tap
    // confirms (take off from the menu, fly again from the debrief).
    const rect = canvas.getBoundingClientRect();
    const nx = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    input.mouseSteerX = Math.abs(nx) < 0.08 ? 0 : nx;
    input.mouseSteerY = Math.abs(ny) < 0.08 ? 0 : ny;
    input.mouseActive = true;
    input.events.push('confirm');
  });
  canvas.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'touch') input.mouseActive = false;
  });
  canvas.addEventListener('pointerleave', () => { input.mouseActive = false; });
}

// Fold raw keys + mouse into the three continuous controls the flight model reads.
export function readFlightControls(input) {
  const held = (...codes) => codes.some((c) => input.keys.has(c));
  let rollCommand = 0, pitchCommand = 0, throttleCommand = 0;
  if (held('ArrowLeft', 'KeyA')) rollCommand -= 1;
  if (held('ArrowRight', 'KeyD')) rollCommand += 1;
  if (held('ArrowUp', 'KeyW')) pitchCommand += 1;    // arcade pitch: up climbs
  if (held('ArrowDown', 'KeyS')) pitchCommand -= 1;
  if (held('ShiftLeft', 'ShiftRight')) throttleCommand += 1;
  if (held('ControlLeft', 'ControlRight', 'KeyC')) throttleCommand -= 1;
  if (input.mouseActive) {
    rollCommand += input.mouseSteerX * 1.15;
    pitchCommand += -input.mouseSteerY * 0.95;       // mouse up = nose up
  }
  const clampUnit = (v) => Math.max(-1, Math.min(1, v));
  return {
    rollCommand: clampUnit(rollCommand),
    pitchCommand: clampUnit(pitchCommand),
    throttleCommand,
    airBrake: held('KeyB'),
  };
}

export function drainInputEvents(input) {
  const events = input.events;
  input.events = [];
  return events;
}

export const CONTROL_HELP_LINES = [
  '↑ / W climb   ↓ / S descend   ← → / A D bank   mouse / touch-drag steers · tap = take off',
  'Shift throttle +   Ctrl throttle −   B air brake   G gear   F cockpit   V mode (×1 / ×1.5 / ×2)',
  '1–9, 0, −, = pick 12 routes   Q / E 5 aircraft   T jump clock +2h   R restart   P pause',
];
