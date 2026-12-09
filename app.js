'use strict';
/* ============================================================
   RELOJ DE AJEDREZ — motor + interfaz
   Semantica del control de tiempo segun las Leyes de Ajedrez
   FIDE 2023 (art. 6) y la norma de equipamiento C.03
   (vigente desde 01/03/2026).
   ============================================================ */

var $ = function (sel, root) { return (root || document).querySelector(sel); };
var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
var SECOND = 1000;
var MINUTE = 60000;
var STORAGE_KEY = 'relojAjedrez.v1';

/* ---------------------------- MODOS ---------------------------- */
var MODES = {
  suddenDeath: {
    label: 'Muerte subita', tag: '1 bolsa de tiempo',
    hint: 'Cada jugador tiene una sola bolsa de tiempo. Si se agota antes de acabar la partida, ese jugador pierde.',
    inc: false, delay: false, periods: false
  },
  fischer: {
    label: 'Incremento (Fischer)', tag: '+N s por jugada',
    hint: 'Cada jugada completada devuelve unos segundos al reloj. El tiempo sobrante se guarda, asi que el reloj puede subir. El primer incremento se cuenta desde la primera jugada, como exige la norma FIDE.',
    inc: true, delay: false, periods: false
  },
  delaySimple: {
    label: 'Retardo simple (US)', tag: 'N s gratis por turno',
    hint: 'Al empezar tu turno tienes unos segundos gratis antes de que el reloj empiece a descontar. El retardo no se acumula: si no lo usas, se pierde.',
    inc: false, delay: true, periods: false
  },
  delayBronstein: {
    label: 'Retardo Bronstein (FIDE)', tag: 'N s gratis por turno',
    hint: 'El mismo resultado que el retardo simple, pero el reloj muestra siempre el total disponible (tiempo principal mas retardo que queda). La norma FIDE llama "delay (Bronstein) mode" a este modo de espera.',
    inc: false, delay: true, periods: false
  },
  multiPeriod: {
    label: 'Torneo por periodos (FIDE)', tag: '2-4 tramos',
    hint: 'El tiempo se reparte en periodos: "40 jugadas en 90 minutos y luego 30 minutos para el resto". Al completar las jugadas exigidas, el siguiente periodo se suma a los dos jugadores y el tiempo sobrante se conserva.',
    inc: true, delay: false, periods: true
  }
};

/* --------------------- PRESETS NORMATIVOS --------------------- */
/* C.03 §3.3.1: controles que un reloj electronico debe traer por defecto. */
var FIDE_PRESETS = [
  { name: '100/40 + 50/20 + 15', periods: [[40,100],[20,50],[null,15]], inc: [30,30,30] },
  { name: '90/40 + 30',          periods: [[40,90],[null,30]],             inc: [30,30] },
  { name: '90 + 30s',            periods: [[null,90]],                    inc: [30] },
  { name: '120/40 + 60/20 + 15', periods: [[40,120],[20,60],[null,15]],    inc: [0,0,30] },
  { name: '120/40 + 60/20 + 30', periods: [[40,120],[20,60],[null,30]],    inc: [0,0,0] },
  { name: '120/40 + 30',         periods: [[40,120],[null,30]],            inc: [0,0] },
  { name: '60',                  periods: [[null,60]],                    inc: [0] },
  { name: '120/40 + 60',         periods: [[40,120],[null,60]],            inc: [0,0] },
  { name: '15 + 10s',            periods: [[null,15]],                    inc: [10] },
  { name: '25 + 10s',            periods: [[null,25]],                    inc: [10] },
  { name: '25',                  periods: [[null,25]],                    inc: [0] },
  { name: '3 + 2s',              periods: [[null,3]],                     inc: [2] },
  { name: '5 + 3s',              periods: [[null,5]],                     inc: [3] },
  { name: '5',                   periods: [[null,5]],                     inc: [0] }
];

/* Formatos de torneo habituales con etiqueta didactica. */
var FORMAT_PRESETS = [
  { name: '1+0',  label: 'Bala',    base: 1,  inc: 0 },
  { name: '1+1',  label: 'Bala',    base: 1,  inc: 1 },
  { name: '2+1',  label: 'Bala',    base: 2,  inc: 1 },
  { name: '3+0',  label: 'Relampago', base: 3,  inc: 0 },
  { name: '3+2',  label: 'Relampago', base: 3,  inc: 2 },
  { name: '5+0',  label: 'Relampago', base: 5,  inc: 0 },
  { name: '5+3',  label: 'Relampago', base: 5,  inc: 3 },
  { name: '5+5',  label: 'Relampago', base: 5,  inc: 5 },
  { name: '10+0', label: 'Rapida',  base: 10, inc: 0 },
  { name: '10+5', label: 'Rapida',  base: 10, inc: 5 },
  { name: '15+10',label: 'Rapida',  base: 15, inc: 10 },
  { name: '30+0', label: 'Rapida',  base: 30, inc: 0 },
  { name: '60+0', label: 'Clasica', base: 60, inc: 0 },
  { name: '90+30',label: 'Clasica', base: 90, inc: 30 }
];

var BASE_MINUTES = [1,2,3,5,10,15,20,30,45,60,90];
var INC_SECONDS  = [0,2,3,5,10,15,30];
var DELAY_SECONDS= [0,2,3,5,10];

/* ---------------------------- ESTADO ---------------------------- */
var DEFAULT_SETTINGS = {
  mode: 'fischer',
  baseMs: 300000,
  incMs: 3000,
  delayMs: 3000,
  periods: [{ moves: null, ms: 300000, incMs: 3000 }],
  names: ['Blancas', 'Negras'],
  firstMover: 0,
  handicapOn: false,
  handicapMs: 0,
  handicapSide: 1,
  rotateTop: true,
  tenths: true,
  sound: true,
  vibrate: true,
  wake: true,
  warnAt: 20,
  critAt: 10,
  theme: 'dark'
};

function freshPlayer() {
  return { bank: 0, moves: 0, times: [], lastMs: 0, totalMs: 0 };
}

var state = {
  phase: 'setup',            // setup | running | paused | finished
  active: 0,
  turnStart: 0,
  turnElapsedBase: 0,
  periodIndex: 0,
  pliesInPeriod: 0,
  pliesTotal: 0,
  players: [freshPlayer(), freshPlayer()],
  undo: [],
  result: null,
  warnedTurn: false,
  lastTick: -1,
  settings: loadSettings(),
  history: loadHistory()
};

/* -------------------------- PERSISTENCIA -------------------------- */
function loadSettings() {
  var s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  try {
    var raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return s;
    var saved = JSON.parse(raw);
    Object.keys(saved).forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(s, k)) s[k] = saved[k];
    });
    if (!MODES[s.mode]) s.mode = DEFAULT_SETTINGS.mode;
    if (!Array.isArray(s.periods) || !s.periods.length) s.periods = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.periods));
    if (!Array.isArray(s.names) || s.names.length !== 2) s.names = ['Blancas', 'Negras'];
  } catch (e) { /* almacenamiento no disponible: se usan los valores por defecto */ }
  return s;
}
function loadHistory() {
  try {
    var raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    var h = JSON.parse(raw);
    return Array.isArray(h.history) ? h.history : [];
  } catch (e) { return []; }
}
function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      mode: state.settings.mode, baseMs: state.settings.baseMs, incMs: state.settings.incMs,
      delayMs: state.settings.delayMs, periods: state.settings.periods, names: state.settings.names,
      firstMover: state.settings.firstMover, handicapOn: state.settings.handicapOn,
      handicapMs: state.settings.handicapMs, handicapSide: state.settings.handicapSide,
      rotateTop: state.settings.rotateTop, tenths: state.settings.tenths, sound: state.settings.sound,
      vibrate: state.settings.vibrate, wake: state.settings.wake, warnAt: state.settings.warnAt,
      critAt: state.settings.critAt, theme: state.settings.theme,
      history: state.history.slice(-200)
    }));
  } catch (e) { /* sin persistencia: la app sigue funcionando en memoria */ }
}

/* ---------------------------- MOTOR ---------------------------- */
function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

function mode() { return MODES[state.settings.mode]; }
function isDelay() { return mode().delay; }
function delayMs() { return isDelay() ? state.settings.delayMs : 0; }

function currentPeriod() {
  var ps = state.settings.periods;
  return ps[state.periodIndex] || ps[0] || { moves: null, ms: 0, incMs: 0 };
}
function pendingIncMs() {
  if (mode().periods) { var p = currentPeriod(); return p.incMs || 0; }
  return mode().inc ? state.settings.incMs : 0;
}

/* Tiempo real transcurrido del turno en curso (congelado en pausa). */
function turnElapsed() {
  return state.turnElapsedBase + (state.phase === 'running' ? nowMs() - state.turnStart : 0);
}
/* Parte del tiempo que consume el reloj del jugador. */
function chargedMs(elapsed) {
  var d = delayMs();
  if (d > 0) return Math.max(0, elapsed - d);
  return elapsed;
}
/* Valor que se muestra en el reloj del jugador i. */
function displayMs(i) {
  var p = state.players[i];
  var live = (state.phase === 'running' || state.phase === 'paused') && state.active === i;
  var e = live ? turnElapsed() : 0;
  var v = p.bank - chargedMs(e);
  if (delayMs() > 0) {
    if (state.settings.mode === 'delayBronstein') v += Math.max(0, delayMs() - e);
  } else {
    v += pendingIncMs();
  }
  return v;
}
/* Momento en el que se agota el reloj de i. */
function expiryMs(i) {
  return state.players[i].bank + (delayMs() > 0 ? delayMs() : pendingIncMs());
}

function resetGame(keepResult) {
  var s = state.settings;
  var p0 = mode().periods
    ? (s.periods[0] || { ms: 300000, incMs: 0 })
    : { ms: s.baseMs, incMs: s.incMs };
  state.phase = 'setup';
  state.turnStart = 0;
  state.turnElapsedBase = 0;
  state.periodIndex = 0;
  state.pliesInPeriod = 0;
  state.pliesTotal = 0;
  state.active = s.firstMover;
  state.undo = [];
  state.warnedTurn = false;
  state.lastTick = -1;
  if (!keepResult) state.result = null;
  state.players = [freshPlayer(), freshPlayer()];
  state.players[0].bank = p0.ms + (s.handicapOn && s.handicapSide === 0 ? s.handicapMs : 0);
  state.players[1].bank = p0.ms + (s.handicapOn && s.handicapSide === 1 ? s.handicapMs : 0);
}

function beginGame() {
  if (state.phase === 'finished') resetGame();
  state.phase = 'running';
  state.turnStart = nowMs();
  state.turnElapsedBase = 0;
  state.warnedTurn = false;
  state.lastTick = -1;
  requestWakeLock();
  render();
}

function pauseGame() {
  if (state.phase !== 'running') return;
  state.turnElapsedBase = turnElapsed();
  state.phase = 'paused';
  state.turnStart = 0;
  releaseWakeLock();
  render();
}

function resumeGame() {
  if (state.phase !== 'paused') return;
  state.phase = 'running';
  state.turnStart = nowMs();
  requestWakeLock();
  render();
}

function snapshot() {
  state.undo.push({
    active: state.active,
    turnElapsedBase: state.turnElapsedBase,
    periodIndex: state.periodIndex,
    pliesInPeriod: state.pliesInPeriod,
    pliesTotal: state.pliesTotal,
    banks: [state.players[0].bank, state.players[1].bank],
    moves: [state.players[0].moves, state.players[1].moves],
    totals: [state.players[0].totalMs, state.players[1].totalMs],
    times: [state.players[0].times.slice(), state.players[1].times.slice()],
    phase: state.phase
  });
  if (state.undo.length > 30) state.undo.shift();
}

function undo() {
  var s = state.undo.pop();
  if (!s) return;
  state.active = s.active;
  state.turnElapsedBase = s.turnElapsedBase;
  state.periodIndex = s.periodIndex;
  state.pliesInPeriod = s.pliesInPeriod;
  state.pliesTotal = s.pliesTotal;
  state.players[0].bank = s.banks[0];
  state.players[1].bank = s.banks[1];
  state.players[0].moves = s.moves[0];
  state.players[1].moves = s.moves[1];
  state.players[0].totalMs = s.totals[0];
  state.players[1].totalMs = s.totals[1];
  state.players[0].times = s.times[0];
  state.players[1].times = s.times[1];
  state.phase = s.phase;
  state.warnedTurn = false;
  state.lastTick = -1;
  if (state.phase === 'running') state.turnStart = nowMs();
  render();
}

/* Pulsacion del reloj de un jugador. */
function press(side) {
  if (state.phase === 'finished') return;
  if (state.phase !== 'running') return;
  if (side !== state.active) { flash('Ese reloj no esta corriendo.'); return; }

  var e = turnElapsed();
  if (e >= expiryMs(side)) { endGame(side, e); return; }  /* la bandera ya habia caido */

  snapshot();
  var p = state.players[side];
  var inc = pendingIncMs();
  p.bank -= chargedMs(e);
  if (inc > 0) p.bank += inc;
  p.moves += 1;
  p.times.push(e);
  p.totalMs += e;
  p.lastMs = e;

  state.pliesInPeriod += 1;
  state.pliesTotal += 1;
  state.turnElapsedBase = 0;
  state.warnedTurn = false;
  state.lastTick = -1;

  advancePeriod();

  state.active = 1 - side;
  state.turnStart = nowMs();
  playClick();
  buzz(12);
  render();
}

/* Cambio de periodo: el tiempo del nuevo tramo se suma a los dos y el
   sobrante de cada uno se conserva (Leyes 6.3.2). */
function advancePeriod() {
  if (!mode().periods) return;
  var ps = state.settings.periods;
  if (state.periodIndex >= ps.length - 1) return;
  var p = ps[state.periodIndex];
  if (p.moves && Math.floor(state.pliesInPeriod / 2) >= p.moves) {
    state.periodIndex += 1;
    state.pliesInPeriod = 0;
    var np = ps[state.periodIndex];
    state.players[0].bank += np.ms;
    state.players[1].bank += np.ms;
    flash('Periodo ' + (state.periodIndex + 1) + ' de ' + ps.length + ': +' + fmtClock(np.ms, false) + ' para cada uno.');
  }
}

/* Fin de partida por caida de bandera. */
function endGame(loser, elapsed) {
  var e = elapsed == null ? turnElapsed() : elapsed;
  state.phase = 'finished';
  state.turnElapsedBase = e;
  state.players[loser].times.push(e);
  state.players[loser].totalMs += e;
  state.result = { winner: 1 - loser, loser: loser, tie: false, lastMoveMs: e, incomplete: true };
  releaseWakeLock();
  playFlag();
  buzz([40,80,40]);
  state.result.entry = saveHistory();
  render();
  showSummary();
}

/* --------------------------- FORMATO --------------------------- */
function pad(n) { return (n < 10 ? '0' : '') + n; }
function fmtClock(ms, withTenths) {
  var neg = ms < 0;
  var total = Math.max(0, ms) / 1000;
  var h = Math.floor(total / 3600);
  var m = Math.floor((total % 3600) / 60);
  var sec = Math.floor(total % 60);
  var tenth = Math.floor((total - Math.floor(total)) * 10);
  var out;
  var tenths = withTenths == null ? state.settings.tenths : withTenths;
  if (tenths && ms > 0 && ms < 10000) out = m + ':' + pad(sec) + '.' + tenth;
  else if (h > 0) out = h + ':' + pad(m) + ':' + pad(sec);
  else out = m + ':' + pad(sec);
  return (neg ? '-' : '') + out;
}
function fmtDuration(ms) {
  var total = Math.max(0, Math.round(ms / 1000));
  var m = Math.floor(total / 60), s = total % 60;
  if (m && s) return m + ' min ' + s + ' s';
  if (m) return m + ' min';
  return s + ' s';
}
function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ---------------------------- SONIDO ---------------------------- */
var audioCtx = null;
function getAudio() {
  if (!state.settings.sound) return null;
  try {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended' && audioCtx.resume) audioCtx.resume();
    return audioCtx;
  } catch (e) { return null; }
}
function beep(freq, dur, type, gain) {
  var ctx = getAudio();
  if (!ctx) return;
  try {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type || 'square';
    o.frequency.value = freq;
    g.gain.setValueAtTime(gain == null ? 0.04 : gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime + dur);
  } catch (e) { /* audio no disponible */ }
}
function playClick() { beep(760, 0.045, 'square', 0.025); }
function playWarn() { beep(1240, 0.13, 'sine', 0.05); }
function playTick() { beep(1500, 0.04, 'sine', 0.028); }
function playFlag() {
  beep(240, 0.35, 'sawtooth', 0.07);
  setTimeout(function () { beep(170, 0.55, 'sawtooth', 0.07); }, 220);
}
function buzz(pattern) {
  if (!state.settings.vibrate) return;
  try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) { /* sin vibracion */ }
}

/* -------------------------- PANTALLA ENCENDIDA -------------------------- */
var wakeLock = null;
function requestWakeLock() {
  if (!state.settings.wake || !('wakeLock' in navigator)) return;
  try {
    navigator.wakeLock.request('screen').then(function (l) {
      wakeLock = l;
      l.addEventListener('release', function () { wakeLock = null; });
    }).catch(function () { wakeLock = null; });
  } catch (e) { wakeLock = null; }
}
function releaseWakeLock() {
  if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; }
}

/* ---------------------------- PINTADO ---------------------------- */
var flashTimer = null;
function flash(text) {
  var el = $('#status');
  el.textContent = text;
  if (flashTimer) clearTimeout(flashTimer);
  flashTimer = setTimeout(function () { flashTimer = null; render(); }, 2600);
}

function render() {
  var s = state.settings;
  var warn = s.warnAt * SECOND;
  var crit = s.critAt * SECOND;

  for (var i = 0; i < 2; i++) {
    var ms = displayMs(i);
    var panel = $('#side-' + i);
    var face = $('#face-' + i);
    var digits = $('#digits-' + i);
    digits.textContent = fmtClock(ms);

    var running = state.phase === 'running' || state.phase === 'paused';
    var isActive = running && state.active === i;
    panel.classList.toggle('is-active', isActive);
    panel.classList.toggle('is-idle', running && !isActive);
    panel.classList.toggle('is-warn', ms > 0 && ms <= warn);
    panel.classList.toggle('is-crit', ms > 0 && ms <= crit);
    panel.classList.toggle('is-out', ms <= 0);
    face.disabled = !(state.phase === 'running' && isActive);

    $('#turn-' + i).hidden = !isActive;
    $('#meta-' + i).textContent = metaText(i);
  }

  $('#side-1').classList.toggle('rotated', s.rotateTop);
  $('#control-label').textContent = controlLabel();
  $('#btn-start').textContent = state.phase === 'running' ? 'Pausar'
    : state.phase === 'paused' ? 'Continuar' : 'Empezar';
  $('#btn-undo').disabled = state.undo.length === 0;
  if (!flashTimer) $('#status').textContent = statusText();
}

function controlLabel() {
  var s = state.settings;
  if (mode().periods) {
    var ps = s.periods;
    var txt = ps.map(function (p) {
      return (p.moves ? p.moves + ' jugadas en ' : '') + fmtClock(p.ms, false);
    }).join(' + ');
    return 'FIDE · ' + txt;
  }
  var base = fmtClock(s.baseMs, false);
  if (mode().inc) return base + ' + ' + Math.round(s.incMs / SECOND) + ' s';
  if (mode().delay) return base + ' con ' + Math.round(s.delayMs / SECOND) + ' s de retardo';
  return base;
}

function statusText() {
  var s = state.settings;
  var name = function (i) { return s.names[i] || (i === 0 ? 'Blancas' : 'Negras'); };
  if (state.phase === 'setup') {
    var extra = '';
    if (mode().periods) {
      var p = currentPeriod();
      if (p.moves) extra = ' Periodo 1: ' + p.moves + ' jugadas en ' + fmtClock(p.ms, false) + '.';
    }
    return 'Pulsa Empezar. ' + name(state.active) + ' juega primero.' + extra;
  }
  if (state.phase === 'paused') return 'En pausa. Pulsa Continuar para seguir.';
  if (state.phase === 'finished') {
    if (state.result && state.result.tie) return 'Tablas.';
    return 'Se agoto el tiempo de ' + name(state.result.loser) + '.';
  }
  var bits = [];
  bits.push(name(state.active) + ' piensa');
  var last = state.players[state.active].lastMs;
  if (last) bits.push('ultima jugada ' + fmtClock(last, false));
  if (mode().periods) {
    var p = currentPeriod();
    var done = Math.floor(state.pliesInPeriod / 2);
    if (p.moves) bits.push('faltan ' + Math.max(0, p.moves - done) + ' jugadas para cambiar de periodo');
    else bits.push('periodo ' + (state.periodIndex + 1) + ' de ' + s.periods.length);
  }
  return bits.join(' · ');
}

function metaText(i) {
  var p = state.players[i];
  var bits = [];
  bits.push(p.moves + (p.moves === 1 ? ' jugada' : ' jugadas'));
  if (state.phase === 'running' && state.active === i) {
    bits.push('va ' + fmtClock(turnElapsed(), true));
  } else if (p.lastMs) {
    bits.push('ultima ' + fmtClock(p.lastMs, false));
  }
  return bits.join(' · ');
}

/* ------------------------- BUCLE DE ANIMACION ------------------------- */
function loop() {
  if (state.phase === 'running') {
    var i = state.active;
    var ms = displayMs(i);
    var warn = state.settings.warnAt * SECOND;
    if (ms <= warn && ms > 0 && !state.warnedTurn) {
      state.warnedTurn = true;
      playWarn();
      buzz(30);
    }
    if (ms <= 5000 && ms > 0) {
      var sec = Math.ceil(ms / 1000);
      if (sec !== state.lastTick) { state.lastTick = sec; playTick(); }
    }
    if (ms <= 0) { endGame(i); }
    else render();
  }
  requestAnimationFrame(loop);
}

/* --------------------------- AJUSTES (UI) --------------------------- */
function chip(label, active, onClick, title) {
  var b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip' + (active ? ' is-active' : '');
  b.textContent = label;
  if (title) b.title = title;
  b.addEventListener('click', onClick);
  return b;
}

function buildModeChips() {
  var host = $('#mode-chips');
  host.innerHTML = '';
  Object.keys(MODES).forEach(function (key) {
    var m = MODES[key];
    host.appendChild(chip(m.label, state.settings.mode === key, function () {
      applyMode(key);
    }, m.hint));
  });
}

function applyMode(key) {
  var s = state.settings;
  var prev = s.mode;
  if (prev === key) return;
  if (MODES[key].periods && !MODES[prev].periods) {
    s.periods = [{ moves: null, ms: s.baseMs, incMs: s.incMs }];
  } else if (!MODES[key].periods && MODES[prev].periods) {
    var p0 = s.periods[0] || { ms: 300000, incMs: 0 };
    s.baseMs = p0.ms;
    s.incMs = p0.incMs || 0;
  }
  s.mode = key;
  persist();
  resetGame();
  syncSettingsUI();
  render();
}

function buildNumberChips(host, values, current, unit, onPick, format) {
  host.innerHTML = '';
  values.forEach(function (v) {
    host.appendChild(chip(format ? format(v) : v + unit, current === v, function () { onPick(v); }));
  });
}

function buildBaseChips() {
  var host = $('#base-presets');
  host.innerHTML = '';
  BASE_MINUTES.forEach(function (m) {
    host.appendChild(chip(m + ' min', state.settings.baseMs === m * MINUTE, function () {
      state.settings.baseMs = m * MINUTE;
      persist(); resetGame(); syncSettingsUI(); render();
    }));
  });

  var title = document.createElement('h4');
  title.className = 'fgroup__sub';
  title.textContent = 'Formatos habituales';
  var host2 = document.createElement('div');
  host2.className = 'chips';
  host2.id = 'format-presets';
  FORMAT_PRESETS.forEach(function (f) {
    host2.appendChild(chip(f.name, state.settings.baseMs === f.base * MINUTE &&
      state.settings.incMs === f.inc * SECOND &&
      (f.inc > 0 ? state.settings.mode === 'fischer' : state.settings.mode === 'suddenDeath'),
      function () {
        state.settings.mode = f.inc > 0 ? 'fischer' : 'suddenDeath';
        state.settings.baseMs = f.base * MINUTE;
        state.settings.incMs = f.inc * SECOND;
        persist(); resetGame(); syncSettingsUI(); render();
      }, f.label));
  });
  var anchor = $('#group-base .row');
  anchor.parentNode.insertBefore(title, anchor);
  anchor.parentNode.insertBefore(host2, anchor);
}

function buildFideChips() {
  var host = $('#fide-presets');
  host.innerHTML = '';
  FIDE_PRESETS.forEach(function (p) {
    host.appendChild(chip(p.name, false, function () {
      state.settings.mode = 'multiPeriod';
      state.settings.periods = p.periods.map(function (pd, idx) {
        return { moves: pd[0], ms: pd[1] * MINUTE, incMs: (p.inc[idx] || 0) * SECOND };
      });
      persist(); resetGame(); syncSettingsUI(); render();
    }));
  });
}

function buildPeriodEditor() {
  var host = $('#period-editor');
  host.innerHTML = '';
  state.settings.periods.forEach(function (p, idx) {
    var row = document.createElement('div');
    row.className = 'period';

    var label = document.createElement('span');
    label.className = 'period__label';
    label.textContent = 'Periodo ' + (idx + 1);
    row.appendChild(label);

    var moves = document.createElement('input');
    moves.type = 'number'; moves.min = '0'; moves.max = '999';
    moves.placeholder = 'jugadas'; moves.inputMode = 'numeric';
    moves.value = p.moves == null ? '' : p.moves;
    moves.title = 'Jugadas exigidas en este periodo (vacio = hasta el final)';
    moves.addEventListener('change', function () {
      var v = parseInt(moves.value, 10);
      state.settings.periods[idx].moves = (isNaN(v) || v <= 0) ? null : v;
      persist(); resetGame(); render();
    });

    var mins = document.createElement('input');
    mins.type = 'number'; mins.min = '1'; mins.max = '240';
    mins.placeholder = 'minutos'; mins.inputMode = 'numeric';
    mins.value = Math.round(p.ms / MINUTE);
    mins.title = 'Minutos de este periodo';
    mins.addEventListener('change', function () {
      var v = parseInt(mins.value, 10);
      if (isNaN(v) || v <= 0) v = 1;
      state.settings.periods[idx].ms = v * MINUTE;
      persist(); resetGame(); render();
    });

    var inc = document.createElement('input');
    inc.type = 'number'; inc.min = '0'; inc.max = '60';
    inc.placeholder = 'inc. s'; inc.inputMode = 'numeric';
    inc.value = Math.round((p.incMs || 0) / SECOND);
    inc.title = 'Incremento por jugada en este periodo';
    inc.addEventListener('change', function () {
      var v = parseInt(inc.value, 10);
      if (isNaN(v) || v < 0) v = 0;
      state.settings.periods[idx].incMs = v * SECOND;
      persist(); resetGame(); render();
    });

    var del = document.createElement('button');
    del.type = 'button'; del.className = 'period__del'; del.textContent = '×';
    del.title = 'Quitar este periodo';
    del.addEventListener('click', function () {
      if (state.settings.periods.length <= 1) return;
      state.settings.periods.splice(idx, 1);
      persist(); resetGame(); buildPeriodEditor(); render();
    });

    row.appendChild(moves); row.appendChild(mins); row.appendChild(inc); row.appendChild(del);
    host.appendChild(row);
  });
}

function syncSettingsUI() {
  var s = state.settings;
  var m = MODES[s.mode];
  $('#mode-hint').textContent = m.hint;
  buildModeChips();
  buildBaseChips();
  buildNumberChips($('#inc-presets'), INC_SECONDS, Math.round(s.incMs / SECOND), ' s', function (v) {
    s.incMs = v * SECOND; persist(); resetGame(); syncSettingsUI(); render();
  });
  buildNumberChips($('#delay-presets'), DELAY_SECONDS, Math.round(s.delayMs / SECOND), ' s', function (v) {
    s.delayMs = v * SECOND; persist(); resetGame(); syncSettingsUI(); render();
  });
  buildFideChips();
  buildPeriodEditor();

  $('#group-base').hidden = !!m.periods;
  $('#group-inc').hidden = !m.inc || m.periods;
  $('#group-delay').hidden = !m.delay;
  $('#group-periods').hidden = !m.periods;
  $('#delay-hint').textContent = s.mode === 'delayBronstein'
    ? 'El reloj muestra el total disponible (tiempo principal + retardo que queda). Es la forma que describe la norma FIDE.'
    : 'El reloj principal se queda quieto durante el retardo y despues empieza a descontar. El retardo no se guarda.';

  $('#in-min').value = Math.round(s.baseMs / MINUTE);
  $('#in-sec').value = Math.round((s.baseMs % MINUTE) / SECOND);
  $('#in-inc').value = Math.round(s.incMs / SECOND);
  $('#in-delay').value = Math.round(s.delayMs / SECOND);
  $('#in-name-0').value = s.names[0];
  $('#in-name-1').value = s.names[1];
  $('#in-first-mover').checked = s.firstMover === 1;
  $('#in-handicap').checked = s.handicapOn;
  $('#handicap-row').hidden = !s.handicapOn;
  $('#in-handicap-secs').value = Math.round(s.handicapMs / SECOND);
  $('#in-handicap-side').value = String(s.handicapSide);
  $('#in-rotate-top').checked = s.rotateTop;
  $('#in-tenths').checked = s.tenths;
  $('#in-sound').checked = s.sound;
  $('#in-vibrate').checked = s.vibrate;
  $('#in-wake').checked = s.wake;
  $('#in-warn').value = s.warnAt;
  $('#in-crit').value = s.critAt;
  renderStats();
}

/* --------------------------- HISTORIAL --------------------------- */
function saveHistory() {
  var s = state.settings;
  var res = state.result;
  if (!res) return;
  var entry = {
    when: Date.now(),
    control: controlLabel(),
    winner: res.tie ? 'tie' : res.winner,
    moves: Math.floor(state.pliesTotal / 2),
    durationMs: state.players[0].totalMs + state.players[1].totalMs,
    times: [state.players[0].times.slice(), state.players[1].times.slice()],
    names: s.names.slice()
  };
  state.history.push(entry);
  if (state.history.length > 200) state.history = state.history.slice(-200);
  persist();
  return entry;
}

function renderStats() {
  var host = $('#stats');
  var h = state.history;
  if (!h.length) {
    host.innerHTML = '<p class="empty">Todavia no hay partidas registradas.</p>';
    return;
  }
  var w = 0, l = 0, d = 0, dur = 0, moves = 0, avgThink = 0, samples = 0;
  h.forEach(function (g) {
    if (g.winner === 'tie') d++;
    else if (g.winner === 0) w++;
    else l++;
    dur += g.durationMs || 0;
    moves += g.moves || 0;
    (g.times || [[], []]).forEach(function (side) {
      side.forEach(function (t) { avgThink += t; samples++; });
    });
  });
  var rows = [
    [String(h.length), 'partidas'],
    [w + ' / ' + l + ' / ' + d, 'victorias / derrotas / tablas'],
    [fmtDuration(dur / h.length), 'duracion media'],
    [samples ? fmtClock(avgThink / samples, false) : '—', 'media por jugada'],
    [String(Math.round(moves / h.length)), 'jugadas de media']
  ];
  var html = '<div class="stats">';
  rows.forEach(function (r) {
    html += '<div class="stat"><b>' + esc(r[0]) + '</b><span>' + esc(r[1]) + '</span></div>';
  });
  html += '</div>';

  var recent = h.slice(-12).reverse();
  html += '<div class="history">';
  recent.forEach(function (g) {
    var when = new Date(g.when);
    var resTxt = g.winner === 'tie' ? 'Tablas'
      : (g.names && g.names[g.winner]) || (g.winner === 0 ? 'Blancas' : 'Negras');
    html += '<div class="history__row"><span>' + esc(resTxt) + ' · ' + esc(g.control) +
      '</span><span>' + when.toLocaleDateString('es-ES') + ' · ' + (g.moves || 0) + ' j.</span></div>';
  });
  html += '</div>';
  host.innerHTML = html;
}

/* --------------------------- RESUMEN --------------------------- */
function playerStats(p) {
  var total = p.totalMs;
  var avg = p.times.length ? total / p.times.length : 0;
  var maxIdx = -1, maxVal = -1;
  p.times.forEach(function (t, i) { if (t > maxVal) { maxVal = t; maxIdx = i; } });
  var opening = p.times.slice(0, 10).reduce(function (a, b) { return a + b; }, 0);
  return { total: total, avg: avg, maxIdx: maxIdx, maxVal: maxVal, opening: opening, count: p.times.length };
}

function insights(p, st) {
  var out = [];
  if (st.total > 0 && st.count >= 6) {
    var share = st.opening / st.total;
    if (share > 0.4) {
      out.push('Te has gastado el ' + Math.round(share * 100) + ' % de tu tiempo en las primeras ' +
        Math.min(10, st.count) + ' jugadas. En un partida de casa el problema casi nunca es el final: es la apertura.');
    }
    if (st.maxVal > 0 && st.maxVal / st.total > 0.25) {
      out.push('La jugada ' + (st.maxIdx + 1) + ' se llevo el ' + Math.round(st.maxVal / st.total * 100) +
        ' % de tu tiempo. Ahi suele haber una decision de mas: intenta tener una respuesta preparada antes de mover.');
    }
  }
  if (!out.length) {
    out.push('Reparto equilibrado: ninguna jugada se lleva una parte desproporcionada de tu tiempo. Eso es justo lo que se busca cuando se juega con reloj.');
  }
  return out;
}

function showSummary() {
  var s = state.settings;
  var res = state.result;
  if (!res) return;
  var body = $('#summary-body');
  var title = $('#summary-title');

  if (res.tie) {
    title.textContent = 'Tablas';
  } else {
    title.textContent = 'Se agoto el tiempo de ' + (s.names[res.loser] || 'las negras');
  }

  var st0 = playerStats(state.players[0]);
  var st1 = playerStats(state.players[1]);
  var html = '';

  html += '<div class="result"><div class="result__badge">' + (res.tie ? '=' : '1-0') + '</div><div>' +
    '<h3>' + (res.tie ? 'Empate' : (s.names[res.winner] || 'Ganador') + ' gana') + '</h3>' +
    '<p>' + (res.tie ? 'Declarado manualmente.'
      : (s.names[res.loser] || 'El rival') + ' se quedo sin tiempo en la jugada ' + (Math.floor(state.pliesTotal / 2) + 1) + '.') +
    '</p></div></div>';

  html += '<div class="stats">';
  html += '<div class="stat"><b>' + fmtClock(st0.total, false) + '</b><span>' + esc(s.names[0]) + ' · tiempo total</span></div>';
  html += '<div class="stat"><b>' + fmtClock(st1.total, false) + '</b><span>' + esc(s.names[1]) + ' · tiempo total</span></div>';
  html += '<div class="stat"><b>' + fmtClock(st0.avg, false) + '</b><span>' + esc(s.names[0]) + ' · media</span></div>';
  html += '<div class="stat"><b>' + fmtClock(st1.avg, false) + '</b><span>' + esc(s.names[1]) + ' · media</span></div>';
  html += '<div class="stat"><b>' + (st0.maxVal > 0 ? fmtClock(st0.maxVal, false) : '—') + '</b><span>' +
    esc(s.names[0]) + ' · jugada mas larga</span></div>';
  html += '<div class="stat"><b>' + (st1.maxVal > 0 ? fmtClock(st1.maxVal, false) : '—') + '</b><span>' +
    esc(s.names[1]) + ' · jugada mas larga</span></div>';
  html += '</div>';

  var ins = insights(state.players[0], st0);
  html += '<div class="insight">' + esc(ins[0]) + '</div>';

  var maxT = 1;
  state.players[0].times.forEach(function (t) { if (t > maxT) maxT = t; });
  state.players[1].times.forEach(function (t) { if (t > maxT) maxT = t; });
  var n = Math.max(state.players[0].times.length, state.players[1].times.length);
  if (n) {
    html += '<div class="chart"><div class="chart__legend">' +
      '<span><i style="background:var(--side-white)"></i>' + esc(s.names[0]) + '</span>' +
      '<span><i style="background:var(--side-black)"></i>' + esc(s.names[1]) + '</span>' +
      '</div>';
    for (var i = 0; i < n; i++) {
      var w = state.players[0].times[i], b = state.players[1].times[i];
      html += '<div class="chart__row"><span class="chart__n">' + (i + 1) + '</span><div class="chart__bars">';
      html += '<div class="chart__bar chart__bar--w" style="width:' + (w ? (w / maxT * 100).toFixed(1) : 0) +
        '%" title="' + esc(s.names[0]) + ' jugada ' + (i + 1) + ': ' + fmtClock(w || 0, false) + '"></div>';
      html += '<div class="chart__bar chart__bar--b" style="width:' + (b ? (b / maxT * 100).toFixed(1) : 0) +
        '%" title="' + esc(s.names[1]) + ' jugada ' + (i + 1) + ': ' + fmtClock(b || 0, false) + '"></div>';
      html += '</div></div>';
    }
    html += '</div>';
  }

  if (res.incomplete && res.lastMoveMs) {
    html += '<p class="hint">La ultima jugada de ' + esc(s.names[res.loser]) + ' no se completo: se contabilizan ' +
      fmtClock(res.lastMoveMs, false) + ' como tiempo perdido.</p>';
  }
  body.innerHTML = html;

  var dlg = $('#dlg-summary');
  if (typeof dlg.showModal === 'function') { if (!dlg.open) dlg.showModal(); }
}

function markTie() {
  if (!state.result) return;
  state.result.tie = true;
  if (state.result.entry) state.result.entry.winner = 'tie';
  persist();
  showSummary();
  render();
}

/* ---------------------------- ARRANQUE ---------------------------- */
function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme === 'light' ? 'light' : 'dark');
}

function wire() {
  for (var i = 0; i < 2; i++) {
    (function (side) {
      $('#face-' + side).addEventListener('click', function () { press(side); });
    })(i);
  }

  $('#btn-start').addEventListener('click', function () {
    if (state.phase === 'running') pauseGame();
    else if (state.phase === 'paused') resumeGame();
    else beginGame();
  });
  $('#btn-undo').addEventListener('click', function () { undo(); });
  $('#btn-reset').addEventListener('click', function () {
    resetGame();
    render();
    flash('Partida reiniciada.');
  });

  $('#btn-settings').addEventListener('click', function () {
    syncSettingsUI();
    openDialog('#dlg-settings');
  });
  $('#btn-help').addEventListener('click', function () { openDialog('#dlg-help'); });
  $('#btn-theme').addEventListener('click', function () {
    state.settings.theme = state.settings.theme === 'light' ? 'dark' : 'light';
    persist(); applyTheme();
  });
  $('#btn-fullscreen').addEventListener('click', function () {
    if (!document.fullscreenElement) {
      if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen();
    } else if (document.exitFullscreen) document.exitFullscreen();
  });

  $$('[data-close]').forEach(function (b) {
    b.addEventListener('click', function () {
      var d = document.getElementById(b.getAttribute('data-close'));
      if (d && d.close) d.close();
    });
  });

  $('#btn-add-period').addEventListener('click', function () {
    if (state.settings.periods.length >= 4) return;
    var last = state.settings.periods[state.settings.periods.length - 1];
    state.settings.periods.push({ moves: null, ms: last ? last.ms : 300000, incMs: last ? last.incMs : 0 });
    persist(); resetGame(); buildPeriodEditor(); render();
  });

  $('#in-min').addEventListener('change', function () {
    var v = parseInt(this.value, 10);
    if (isNaN(v) || v < 0) v = 0;
    var sec = parseInt($('#in-sec').value, 10);
    if (isNaN(sec) || sec < 0) sec = 0;
    state.settings.baseMs = v * MINUTE + sec * SECOND;
    persist(); resetGame(); syncSettingsUI(); render();
  });
  $('#in-sec').addEventListener('change', function () {
    var v = parseInt(this.value, 10);
    if (isNaN(v) || v < 0) v = 0;
    state.settings.baseMs = parseInt($('#in-min').value, 10) * MINUTE + v * SECOND;
    persist(); resetGame(); syncSettingsUI(); render();
  });
  $('#in-inc').addEventListener('change', function () {
    var v = parseInt(this.value, 10);
    if (isNaN(v) || v < 0) v = 0;
    state.settings.incMs = v * SECOND;
    persist(); resetGame(); syncSettingsUI(); render();
  });
  $('#in-delay').addEventListener('change', function () {
    var v = parseInt(this.value, 10);
    if (isNaN(v) || v < 0) v = 0;
    state.settings.delayMs = v * SECOND;
    persist(); resetGame(); syncSettingsUI(); render();
  });
  $('#in-name-0').addEventListener('input', function () {
    state.settings.names[0] = this.value; persist();
    $('#name-0').textContent = this.value || 'Blancas';
    render();
  });
  $('#in-name-1').addEventListener('input', function () {
    state.settings.names[1] = this.value; persist();
    $('#name-1').textContent = this.value || 'Negras';
    render();
  });
  $('#in-first-mover').addEventListener('change', function () {
    state.settings.firstMover = this.checked ? 1 : 0;
    persist(); resetGame(); render();
  });
  $('#in-handicap').addEventListener('change', function () {
    state.settings.handicapOn = this.checked;
    $('#handicap-row').hidden = !this.checked;
    persist(); resetGame(); render();
  });
  $('#in-handicap-secs').addEventListener('change', function () {
    var v = parseInt(this.value, 10);
    if (isNaN(v) || v < 0) v = 0;
    state.settings.handicapMs = v * SECOND;
    persist(); resetGame(); render();
  });
  $('#in-handicap-side').addEventListener('change', function () {
    state.settings.handicapSide = parseInt(this.value, 10);
    persist(); resetGame(); render();
  });
  $('#in-rotate-top').addEventListener('change', function () {
    state.settings.rotateTop = this.checked; persist(); render();
  });
  $('#in-tenths').addEventListener('change', function () {
    state.settings.tenths = this.checked; persist(); render();
  });
  $('#in-sound').addEventListener('change', function () {
    state.settings.sound = this.checked; persist();
    if (this.checked) playClick();
  });
  $('#in-vibrate').addEventListener('change', function () {
    state.settings.vibrate = this.checked; persist();
  });
  $('#in-wake').addEventListener('change', function () {
    state.settings.wake = this.checked; persist();
    if (this.checked && state.phase === 'running') requestWakeLock();
  });
  $('#in-warn').addEventListener('change', function () {
    var v = parseInt(this.value, 10);
    if (isNaN(v) || v < 5) v = 5;
    state.settings.warnAt = v; persist(); render();
  });
  $('#in-crit').addEventListener('change', function () {
    var v = parseInt(this.value, 10);
    if (isNaN(v) || v < 2) v = 2;
    state.settings.critAt = v; persist(); render();
  });
  $('#btn-clear-history').addEventListener('click', function () {
    state.history = [];
    persist();
    renderStats();
    flash('Historial borrado.');
  });
  $('#btn-summary-new').addEventListener('click', function () {
    var d = $('#dlg-summary');
    if (d && d.close) d.close();
    resetGame();
    render();
  });
  $('#btn-summary-tie').addEventListener('click', function () { markTie(); });

  document.addEventListener('keydown', function (ev) {
    if (ev.target && /^(INPUT|SELECT|TEXTAREA)$/.test(ev.target.tagName)) return;
    var k = ev.key;
    if (k === ' ' || k === 'Spacebar') {
      ev.preventDefault();
      if (state.phase === 'running') press(state.active);
      else if (state.phase === 'paused') resumeGame();
      else beginGame();
    } else if (k === 'p' || k === 'P') {
      if (state.phase === 'running') pauseGame(); else if (state.phase === 'paused') resumeGame();
    } else if (k === 'r' || k === 'R') {
      resetGame(); render();
    } else if (k === 'u' || k === 'U') {
      undo();
    } else if (k === 's' || k === 'S') {
      syncSettingsUI(); openDialog('#dlg-settings');
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && state.phase === 'running') requestWakeLock();
  });
}

function openDialog(sel) {
  var d = $(sel);
  if (!d) return;
  if (typeof d.showModal === 'function') { if (!d.open) d.showModal(); }
  else d.setAttribute('open', '');
}

function init() {
  applyTheme();
  $('#name-0').textContent = state.settings.names[0] || 'Blancas';
  $('#name-1').textContent = state.settings.names[1] || 'Negras';
  resetGame();
  syncSettingsUI();
  wire();
  render();
  requestAnimationFrame(loop);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(function () { /* sin service worker */ });
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
