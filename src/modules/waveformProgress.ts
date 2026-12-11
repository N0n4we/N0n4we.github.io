import { musicRhythm } from './musicRhythm';

const FRAME_INTERVAL = 16;
const SAMPLE_INTERVAL = 32;
const STROKE_WIDTH = 2;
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
  const unplayedBar = slider?.querySelector<HTMLElement>('.aplayer-bar');
  const playedBar = unplayedBar?.querySelector<HTMLElement>('.aplayer-played');
  if (!slider || !unplayedBar || !playedBar) return () => {};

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
  const bars: { above: number; below: number }[] = [];
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0;
  let height = 0;
  let barCount = 0;
  let frame = 0;
  let lastDrawAt = 0;
  let lastSampleAt = 0;
  let dragging = false;
  let visible = true;
  let disposed = false;
  let playedColor: string;
  let unplayedColor: string;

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
    const spacing = width / barCount;
    const reach = middle - 3;
    const path = new Path2D();
    for (let index = 0; index < barCount; index++) {
      const x = width - (index + 0.5) * spacing;
      const bar = bars[index];
      path.moveTo(x, middle - Math.max(1, (bar?.above ?? 0) * reach));
      path.lineTo(x, middle + Math.max(1, (bar?.below ?? 0) * reach));
    }

    // Keep the seek boundary at its exact position between or within bars.
    const position = progress();
    drawing.strokeStyle = position === 0 ? unplayedColor : playedColor;
    if (position > 0 && position < 1) {
      const gradient = drawing.createLinearGradient(0, 0, width, 0);
      gradient.addColorStop(position, playedColor);
      gradient.addColorStop(position, unplayedColor);
      drawing.strokeStyle = gradient;
    }
    drawing.clearRect(0, 0, width, height);
    drawing.lineWidth = STROKE_WIDTH;
    drawing.lineCap = 'round';
    drawing.stroke(path);
  }

  const waveActive = () => !motion.matches && !audio.paused && !audio.ended;
  const needsFrames = () => !disposed && visible && !document.hidden
    && (dragging || waveActive());

  function sampleWave() {
    if (!musicRhythm.readWaveform(waveform)) return;

    let positiveEnergy = 0;
    let negativeEnergy = 0;
    for (const value of waveform) {
      if (value >= 0) positiveEnergy += value * value;
      else negativeEnergy += value * value;
    }

    // Measure each half independently and compress loud peaks to retain detail.
    const gain = 1 + musicRhythm.getRhythmPulse() * 0.3;
    const barHeight = (energy: number) => {
      const rms = Math.max(0, Math.sqrt(2 * energy / waveform.length) - 0.008);
      return clamp(gain * rms / (rms + 0.2));
    };
    bars.unshift({ above: barHeight(positiveEnergy), below: barHeight(negativeEnergy) });
    if (bars.length > barCount) bars.pop();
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
    if (now - lastDrawAt >= FRAME_INTERVAL) {
      lastDrawAt = now;
      if (waveActive() && now - lastSampleAt >= SAMPLE_INTERVAL) {
        lastSampleAt = now;
        sampleWave();
      }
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
    barCount = Math.min(125, Math.round(width / 5) || 1);
    bars.length = Math.min(bars.length, barCount);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    drawing.setTransform(ratio, 0, 0, ratio, 0, 0);
    playedColor = getComputedStyle(playedBar).backgroundColor;
    unplayedColor = getComputedStyle(unplayedBar).backgroundColor;
    refresh();
  };

  const reset = () => {
    bars.length = 0;
    lastSampleAt = 0;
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
