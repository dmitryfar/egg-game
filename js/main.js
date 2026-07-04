import { PoseTracker } from './pose.js';
import { Basket } from './basket.js';
import { Game } from './game.js';
import { Renderer } from './render.js';
import { buildDecor, getRamps } from './decor.js';
import { WolfMask } from './mask.js';
import { Music } from './music.js';

const stage = document.getElementById('stage');
const video = document.getElementById('cam');
const canvas = document.getElementById('fx');
const decorEl = document.getElementById('decor');
const scoreEl = document.getElementById('score');
const livesEl = document.getElementById('lives');
const overlay = document.getElementById('overlay');
const panelStart = document.getElementById('panel-start');
const panelGameover = document.getElementById('panel-gameover');
const panelLoading = document.getElementById('panel-loading');
const loadingMsg = document.getElementById('loading-msg');
const finalScoreEl = document.getElementById('final-score');

const pose = new PoseTracker();
const basket = new Basket();
const game = new Game();
const renderer = new Renderer(canvas);
const mask = new WolfMask();
const music = new Music();

let poseReady = false;
let lastT = 0;
let lastScore = -1;
let lastLives = -1;
let lastLevel = -1;

function showPanel(panel) {
  overlay.classList.remove('hidden');
  for (const p of [panelStart, panelGameover, panelLoading]) {
    p.classList.toggle('hidden', p !== panel);
  }
}

function hideOverlay() {
  overlay.classList.add('hidden');
}

function layout() {
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  renderer.resize(w, h, window.devicePixelRatio || 1);
  buildDecor(decorEl, w, h);
  game.setStageSize(w, h);
  game.setRamps(getRamps(w, h));
}

function updateHud() {
  if (game.score !== lastScore) {
    lastScore = game.score;
    scoreEl.textContent = String(game.score).padStart(4, '0');
  }
  if (game.lives !== lastLives) {
    lastLives = game.lives;
    livesEl.textContent = '';
    for (let i = 0; i < 3; i++) {
      const s = document.createElement('span');
      s.className = 'life' + (i < game.lives ? ' on' : ' off');
      s.textContent = i < game.lives ? '🐰' : '🥚';
      livesEl.appendChild(s);
    }
  }
}

function loop(t) {
  const dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
  lastT = t;

  const w = stage.clientWidth;
  const h = stage.clientHeight;

  if (poseReady) {
    const hands = pose.update(t, w, h);
    basket.update(hands, dt, w, h);
    mask.update(hands, dt);
  }

  game.update(dt, basket);
  renderer.draw(game, basket, mask);
  updateHud();

  if (game.state === 'playing' && game.level !== lastLevel) {
    lastLevel = game.level;
    music.setLevel(game.level);
  }

  if (game.state === 'gameover' && panelGameover.classList.contains('hidden')) {
    finalScoreEl.textContent = String(game.score);
    showPanel(panelGameover);
    music.stop();
  }

  requestAnimationFrame(loop);
}

async function begin() {
  showPanel(panelLoading);
  try {
    if (!poseReady) {
      mask.load(); // non-blocking: the game works even if the sprite fails
      await pose.init(video);
      poseReady = true;
    }
    hideOverlay();
    game.start();
    lastLevel = -1;
    music.start();
  } catch (err) {
    console.error(err);
    loadingMsg.textContent = 'Не получилось: ' + (err && err.message ? err.message : err);
  }
}

document.getElementById('btn-start').addEventListener('click', begin);
document.getElementById('btn-restart').addEventListener('click', begin);

const btnMute = document.getElementById('btn-mute');
btnMute.addEventListener('click', () => {
  const muted = music.toggleMute();
  btnMute.textContent = muted ? '🔇' : '🔊';
  btnMute.classList.toggle('muted', muted);
});

window.addEventListener('resize', layout);
layout();
showPanel(panelStart);
requestAnimationFrame(loop);
