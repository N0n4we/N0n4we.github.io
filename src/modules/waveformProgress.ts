import { musicRhythm } from './musicRhythm';

const FRAME_INTERVAL = 16;
const STROKE_WIDTH = 1.5;
const MAX_OFFSET = 10;
const WAVE_SPEED = 0.24; // CSS pixels per millisecond
const MIN_SWAY_HZ = 0;
const MAX_SWAY_HZ = 12;
const FULL_TURN = 2 * Math.PI;
const clamp = (value: number) => Math.max(0, Math.min(1, value));

function formatTime(seconds: number): string {
  const time = Math.max(0, Math.floor(seconds));
  return `${Math.floor(time / 60)}:${String(time % 60).padStart(2, '0')}`;
}

/** Draw over APlayer's seek target, retaining its native mouse/touch dragging. */
export function mountWaveformProgress(
  container: HTMLElement,
  audio: HTMLAudioElement,
  seek: (seconds: number) => void,
  toggle: () => void,
): () => void {
  const slider = container.querySelector<HTMLElement>('.aplayer-bar-wrap');
  const playedBar = container.querySelector<HTMLElement>('.aplayer-played');
  if (!slider || !playedBar) return () => {};

  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return () => {};
  const drawing = context;
  canvas.className = 'waveform-progress';
  canvas.setAttribute('aria-hidden', 'true');
  slider.append(canvas);
  container.classList.add('aplayer-waveform');
  slider.setAttribute('role', 'slider');
  slider.setAttribute('aria-label', '播放进度');
  slider.setAttribute('aria-valuemin', '0');
  slider.setAttribute('aria-valuemax', '100');
  slider.tabIndex = 0;

  const waveform = new Float32Array(1024);
  const heights = [{ time: 0, offset: 0 }];
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0;
  let height = 24;
  let frame = 0;
  let lastDrawAt = 0;
  let waveTime = 0;
  let amplitude = 0;
  let frequency = MIN_SWAY_HZ;
  let phase = 0;
  let dragging = false;
  let visible = true;
  let disposed = false;
  let colors = { unplayed: '#928374', played: '#ebdbb2' };

  const duration = () => Number.isFinite(audio.duration) ? audio.duration : 0;
  const progress = () => dragging
    ? clamp((parseFloat(playedBar.style.width) || 0) / 100)
    : clamp(duration() > 0 ? audio.currentTime / duration() : 0);

  const updateAria = () => {
    const total = duration();
    const position = progress();
    slider.setAttribute('aria-valuenow', (position * 100).toFixed(1));
    slider.setAttribute('aria-valuetext', `${formatTime(position * total)} / ${formatTime(total)}`);
    slider.setAttribute('aria-disabled', String(total <= 0));
  };

  function draw() {
    if (!width || !height || disposed) return;
    const middle = height / 2;
    const offsetLimit = Math.min(MAX_OFFSET, Math.max(0, middle - STROKE_WIDTH / 2));
    const leftTime = waveTime - width / WAVE_SPEED;
    // Keep one sample past the left edge so the line continues to the edge.
    while (heights.length > 1 && heights[1].time <= leftTime) heights.shift();

    const path = new Path2D();
    const first = heights[0];
    const firstX = width - (waveTime - first.time) * WAVE_SPEED;
    const firstY = middle + first.offset * offsetLimit;
    if (firstX > 0) {
      path.moveTo(0, middle);
      path.lineTo(Math.max(0, firstX - WAVE_SPEED * FRAME_INTERVAL), middle);
      path.lineTo(firstX, firstY);
    } else {
      path.moveTo(firstX, firstY);
    }
    for (let index = 1; index < heights.length; index++) {
      const { time, offset } = heights[index];
      path.lineTo(width - (waveTime - time) * WAVE_SPEED, middle + offset * offsetLimit);
    }

    // A hard color stop marks the seek position on a single, uniform stroke.
    const position = progress();
    drawing.strokeStyle = position === 0 ? colors.unplayed : colors.played;
    if (position > 0 && position < 1) {
      const gradient = drawing.createLinearGradient(0, 0, width, 0);
      gradient.addColorStop(position, colors.played);
      gradient.addColorStop(position, colors.unplayed);
      drawing.strokeStyle = gradient;
    }
    drawing.clearRect(0, 0, width, height);
    drawing.lineWidth = STROKE_WIDTH;
    drawing.lineJoin = 'round';
    drawing.lineCap = 'round';
    drawing.stroke(path);
  }

  const waveActive = () => !motion.matches && !audio.paused && !audio.ended;
  const needsFrames = () => !disposed && visible && !document.hidden
    && (dragging || waveActive());

  function advanceWave(elapsed: number) {
    let level = 0;
    let pulse = 0;
    if (musicRhythm.readWaveform(waveform)) {
      let sum = 0;
      for (const value of waveform) sum += value * value;
      // Compress loud peaks so heavily mastered tracks still show dynamics.
      const rms = Math.max(0, Math.sqrt(sum / waveform.length) - 0.008);
      level = rms / (rms + 0.32);
      pulse = musicRhythm.getRhythmPulse();
    }

    const targetAmplitude = clamp(level * (1 + pulse * 0.48));
    const amplitudeResponse = targetAmplitude > amplitude ? 55 : 180;
    amplitude += (targetAmplitude - amplitude) * (1 - Math.exp(-elapsed / amplitudeResponse));

    const pace = clamp(amplitude * 0.8 + pulse * 0.65);
    const targetFrequency = MIN_SWAY_HZ + (MAX_SWAY_HZ - MIN_SWAY_HZ) * pace;
    const frequencyResponse = targetFrequency > frequency ? 60 : 210;
    const previousFrequency = frequency;
    frequency += (targetFrequency - frequency) * (1 - Math.exp(-elapsed / frequencyResponse));
    // Integrate frequency to keep the oscillator phase continuous.
    phase = (phase + FULL_TURN * (previousFrequency + frequency) / 2 * elapsed / 1000) % FULL_TURN;
    waveTime += elapsed;
    // Only sample the right edge. Earlier heights move left without changing.
    heights.push({ time: waveTime, offset: Math.sin(phase) * amplitude });
  }

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function start() {
    if (!frame && needsFrames()) {
      lastDrawAt = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  function tick(now: number) {
    frame = 0;
    if (!needsFrames()) return;
    const elapsed = now - lastDrawAt;
    if (elapsed >= FRAME_INTERVAL) {
      lastDrawAt = now;
      if (waveActive()) advanceWave(elapsed);
      if (dragging) updateAria();
      draw();
    }
    if (needsFrames()) frame = requestAnimationFrame(tick);
  }

  const refresh = () => {
    updateAria();
    if (visible && !document.hidden) draw();
    if (needsFrames()) start();
    else stop();
  };

  const resize = () => {
    width = slider.clientWidth;
    height = slider.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    drawing.setTransform(ratio, 0, 0, ratio, 0, 0);
    const style = getComputedStyle(container);
    colors = {
      unplayed: style.getPropertyValue('--post-meta-color').trim() || colors.unplayed,
      played: style.getPropertyValue('--text-color').trim() || colors.played,
    };
    refresh();
  };

  const reset = () => {
    amplitude = 0;
    frequency = MIN_SWAY_HZ;
    phase = 0;
    waveTime = 0;
    heights.length = 1;
    heights[0] = { time: 0, offset: 0 };
    refresh();
  };
  const beginDrag = () => { dragging = true; start(); };
  const endDrag = () => {
    if (!dragging) return;
    dragging = false;
    stop();
    // APlayer commits its seek in the same mouseup/touchend dispatch.
    frame = requestAnimationFrame(() => { frame = 0; refresh(); });
  };
  const motionChanged = () => { stop(); reset(); };
  const visibilityChanged = () => {
    if (document.hidden) stop();
    else refresh();
  };
  const keyDown = (event: KeyboardEvent) => {
    const total = duration();
    let next = audio.currentTime;
    switch (event.key) {
      case 'ArrowLeft': case 'ArrowDown': next -= 5; break;
      case 'ArrowRight': case 'ArrowUp': next += 5; break;
      case 'Home': next = 0; break;
      case 'End': next = total; break;
      case ' ': case 'Enter': toggle(); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (total > 0 && event.key !== ' ' && event.key !== 'Enter') {
      seek(Math.max(0, Math.min(total, next)));
      refresh();
    }
  };

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(slider);
  const intersectionObserver = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible) refresh();
    else stop();
  });
  intersectionObserver.observe(slider);
  const mediaEvents = ['play', 'pause', 'ended', 'timeupdate', 'seeked', 'durationchange', 'loadedmetadata'] as const;
  for (const event of mediaEvents) audio.addEventListener(event, refresh);
  audio.addEventListener('loadstart', reset);
  slider.addEventListener('mousedown', beginDrag);
  slider.addEventListener('touchstart', beginDrag, { passive: true });
  slider.addEventListener('keydown', keyDown);
  const endEvents = ['mouseup', 'touchend', 'touchcancel'] as const;
  for (const event of endEvents) document.addEventListener(event, endDrag);
  window.addEventListener('blur', endDrag);
  document.addEventListener('visibilitychange', visibilityChanged);
  motion.addEventListener('change', motionChanged);
  resize();

  return () => {
    disposed = true;
    stop();
    resizeObserver.disconnect();
    intersectionObserver.disconnect();
    for (const event of mediaEvents) audio.removeEventListener(event, refresh);
    audio.removeEventListener('loadstart', reset);
    slider.removeEventListener('mousedown', beginDrag);
    slider.removeEventListener('touchstart', beginDrag);
    slider.removeEventListener('keydown', keyDown);
    for (const event of endEvents) document.removeEventListener(event, endDrag);
    window.removeEventListener('blur', endDrag);
    document.removeEventListener('visibilitychange', visibilityChanged);
    motion.removeEventListener('change', motionChanged);
    for (const name of ['role', 'aria-label', 'aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext', 'aria-disabled', 'tabindex']) slider.removeAttribute(name);
    container.classList.remove('aplayer-waveform');
    canvas.remove();
  };
}
