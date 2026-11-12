import { musicRhythm } from './musicRhythm';

const FRAME_INTERVAL = 1000 / 30;
const REST_THRESHOLD = 0.003;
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
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let width = 0;
  let height = 24;
  let frame = 0;
  let lastDrawAt = 0;
  let phase = 0;
  let energy = 0;
  let dragging = false;
  let visible = true;
  let disposed = false;
  let colors = { track: '#665c54', loaded: '#928374', played: '#ebdbb2', cursor: '#83a598' };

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
    if (!width || disposed) return;
    const count = Math.max(48, Math.min(160, Math.ceil(width / 5)));
    const middle = height / 2;
    const centers: number[] = [];
    const radii: number[] = [];
    const string = new Path2D();
    const ribbon = new Path2D();

    for (let index = 0; index <= count; index++) {
      const position = index / count;
      const envelope = index === 0 || index === count ? 0 : Math.pow(Math.sin(Math.PI * position), 0.9);
      const sampleIndex = Math.floor(position * (waveform.length - 8));
      let sample = 0;
      for (let offset = 0; offset < 8; offset++) sample += waveform[sampleIndex + offset];
      sample /= 8;

      // Low string modes supply the tension; real audio adds small ripples.
      const vibration = Math.sin(phase) * 0.62
        + Math.sin(Math.PI * position * 2 - phase * 1.3) * 0.28
        + sample * 0.12;
      const center = middle + envelope * energy * height * 0.22 * vibration;
      const radius = envelope * (0.45 + energy * (2.7 + 0.45 * Math.sin(Math.PI * position * 3 + phase)));
      centers.push(center);
      radii.push(radius);
      const x = position * width;
      if (index === 0) {
        string.moveTo(x, center);
        ribbon.moveTo(x, center - radius);
      } else {
        string.lineTo(x, center);
        ribbon.lineTo(x, center - radius);
      }
    }
    for (let index = count; index >= 0; index--) {
      ribbon.lineTo(index / count * width, centers[index] + radii[index]);
    }
    ribbon.closePath();

    drawing.clearRect(0, 0, width, height);
    drawing.lineWidth = 0.85;
    drawing.lineJoin = 'round';
    drawing.lineCap = 'round';
    const paint = (color: string, opacity: number) => {
      drawing.fillStyle = color;
      drawing.strokeStyle = color;
      drawing.globalAlpha = opacity * (0.16 + energy * 0.16);
      drawing.fill(ribbon);
      drawing.globalAlpha = opacity * 0.55;
      drawing.stroke(ribbon);
      drawing.globalAlpha = opacity;
      drawing.stroke(string);
    };
    paint(colors.track, 0.85);
    let loaded = 0;
    if (duration() > 0 && audio.buffered.length) {
      loaded = clamp(audio.buffered.end(audio.buffered.length - 1) / duration());
    }
    for (const [portion, color] of [[loaded, colors.loaded], [progress(), colors.played]] as const) {
      if (portion <= 0) continue;
      drawing.save();
      drawing.beginPath();
      drawing.rect(0, 0, portion * width, height);
      drawing.clip();
      paint(color, 1);
      drawing.restore();
    }
    const position = progress();
    const point = position * count;
    const left = Math.floor(point);
    const right = Math.min(count, left + 1);
    const cursorY = centers[left] + (centers[right] - centers[left]) * (point - left);
    drawing.globalAlpha = 1;
    drawing.fillStyle = colors.cursor;
    drawing.beginPath();
    drawing.arc(Math.max(2, Math.min(width - 2, position * width)), cursorY, dragging ? 3 : 2, 0, Math.PI * 2);
    drawing.fill();
  }

  const needsFrames = () => !disposed && visible && !document.hidden
    && (dragging || (!motion.matches && ((!audio.paused && !audio.ended) || energy > REST_THRESHOLD)));

  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  function start() {
    if (!frame && needsFrames()) {
      lastDrawAt = performance.now() - FRAME_INTERVAL;
      frame = requestAnimationFrame(tick);
    }
  }

  function tick(now: number) {
    frame = 0;
    if (!needsFrames()) return;
    if (now - lastDrawAt >= FRAME_INTERVAL) {
      const delta = Math.min(0.1, Math.max(0.001, (now - lastDrawAt) / 1000));
      lastDrawAt = now;
      let target = 0;
      if (!motion.matches && !audio.paused && !audio.ended && musicRhythm.readWaveform(waveform)) {
        let sum = 0;
        for (const value of waveform) sum += value * value;
        target = clamp(Math.sqrt(Math.sqrt(sum / waveform.length)) * 1.9);
      }
      const response = target > energy ? 0.07 : 0.17;
      energy += (target - energy) * (1 - Math.exp(-delta / response));
      if (target === 0 && energy < REST_THRESHOLD) energy = 0;
      if (motion.matches) energy = 0;
      phase = (phase + delta * (9 + energy * 5)) % (Math.PI * 20);
      if (dragging) updateAria();
      draw();
    }
    if (needsFrames()) frame = requestAnimationFrame(tick);
  }

  const refresh = () => {
    updateAria();
    if (visible && !document.hidden) draw();
    start();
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
      track: style.getPropertyValue('--border-color').trim() || colors.track,
      loaded: style.getPropertyValue('--post-meta-color').trim() || colors.loaded,
      played: style.getPropertyValue('--text-color').trim() || colors.played,
      cursor: style.getPropertyValue('--link-color').trim() || colors.cursor,
    };
    refresh();
  };

  const reset = () => {
    energy = 0;
    phase = 0;
    waveform.fill(0);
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
  const mediaEvents = ['play', 'pause', 'ended', 'timeupdate', 'seeked', 'durationchange', 'loadedmetadata', 'progress'] as const;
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
