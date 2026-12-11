const stage = document.getElementById('stage');
const video = document.getElementById('droneVideo');
const loader = document.getElementById('loader');
const hotspotLayer = document.getElementById('hotspotLayer');
const telemetryReadout = document.getElementById('telemetryReadout');
const projectTitle = document.getElementById('projectTitle');
const railFill = document.getElementById('railFill');
const chapterList = document.getElementById('chapterList');
const scrollCue = document.getElementById('scrollCue');

// Inspector elements
const inspector = document.getElementById('inspector');
const closeInspectorBtn = document.getElementById('closeInspectorBtn');
const inspectorCategory = document.getElementById('inspectorCategory');
const inspectorTitle = document.getElementById('inspectorTitle');
const inspectorSummary = document.getElementById('inspectorSummary');
const inspectorMetrics = document.getElementById('inspectorMetrics');
const inspectorExtra = document.getElementById('inspectorExtra');
const inspectorActions = document.getElementById('inspectorActions');

// HUD & Studio elements
const toggleHotspotsBtn = document.getElementById('toggleHotspotsBtn');
const toggleGlideBtn = document.getElementById('toggleGlideBtn');
const toggleStudioBtn = document.getElementById('toggleStudioBtn');
const studioPanel = document.getElementById('studioPanel');
const closeStudioBtn = document.getElementById('closeStudioBtn');
const dropZone = document.getElementById('dropZone');
const videoFileInput = document.getElementById('videoFileInput');
const studioTargetSelect = document.getElementById('studioTargetSelect');
const addPinModeBtn = document.getElementById('addPinModeBtn');
const newHotspotBtn = document.getElementById('newHotspotBtn');
const exportJsonBtn = document.getElementById('exportJsonBtn');
const resetDemoBtn = document.getElementById('resetDemoBtn');
const studioHint = document.getElementById('studioHint');
const modePills = document.querySelectorAll('.pill-btn');

const state = {
  config: null,
  duration: 67.5,
  targetProgress: 0,
  smoothProgress: 0,
  isSeeking: false,
  hotspotsVisible: true,
  gliding: false,
  selectedId: null,
  pinMode: false,
  customObjectUrl: null,
  hotspotElements: new Map(),
};

// --- Coordinate Mapping for object-fit: cover ---
function getVideoRenderBox() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const vidW = video.videoWidth || state.config?.width || 1280;
  const vidH = video.videoHeight || state.config?.height || 720;
  const scale = Math.max(vw / vidW, vh / vidH);
  const renderedW = vidW * scale;
  const renderedH = vidH * scale;
  return {
    offsetX: (vw - renderedW) / 2,
    offsetY: (vh - renderedH) / 2,
    renderedW,
    renderedH,
  };
}

function videoNormToScreen(nx, ny) {
  const box = getVideoRenderBox();
  return {
    x: box.offsetX + nx * box.renderedW,
    y: box.offsetY + ny * box.renderedH,
  };
}

function screenToVideoNorm(clientX, clientY) {
  const box = getVideoRenderBox();
  return {
    x: Math.max(0, Math.min(1, (clientX - box.offsetX) / box.renderedW)),
    y: Math.max(0, Math.min(1, (clientY - box.offsetY) / box.renderedH)),
  };
}

// --- Keyframe Interpolation ---
function sampleHotspotPosition(keyframes, t) {
  if (!keyframes || keyframes.length === 0) return null;
  if (keyframes.length === 1) {
    const k = keyframes[0];
    return k.visible === false ? null : { x: k.x, y: k.y };
  }
  if (t <= keyframes[0].t) {
    const k = keyframes[0];
    return k.visible === false ? null : { x: k.x, y: k.y };
  }
  const last = keyframes[keyframes.length - 1];
  if (t >= last.t) {
    return last.visible === false ? null : { x: last.x, y: last.y };
  }

  // Binary search bracketing keyframes
  let lo = 0;
  let hi = keyframes.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (keyframes[mid].t <= t) lo = mid;
    else hi = mid;
  }

  const a = keyframes[lo];
  const b = keyframes[hi];
  if (b.visible !== false && Math.abs(t - b.t) <= 0.06) return { x: b.x, y: b.y };
  if (a.visible === false || b.visible === false) return null;
  const span = b.t - a.t;
  const alpha = span > 0 ? (t - a.t) / span : 0;
  return {
    x: a.x + (b.x - a.x) * alpha,
    y: a.y + (b.y - a.y) * alpha,
  };
}

function findBestTimestampForHotspot(hotspot) {
  const visibleFrames = (hotspot.keyframes || []).filter(k => k.visible !== false);
  if (!visibleFrames.length) return 0;
  let best = visibleFrames[0];
  let bestScore = Infinity;
  for (const k of visibleFrames) {
    const distFromCenter = Math.hypot(k.x - 0.5, k.y - 0.5);
    if (distFromCenter < bestScore) {
      bestScore = distFromCenter;
      best = k;
    }
  }
  return best.t;
}

// --- Scroll & Video Sync ---
function getMaxScroll() {
  return Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
}

function scrollToTime(t) {
  const progress = Math.max(0, Math.min(1, t / (state.duration || 1)));
  const targetY = progress * getMaxScroll();
  window.scrollTo({ top: targetY, behavior: 'smooth' });
}

function updateScrollTarget() {
  const maxScroll = getMaxScroll();
  state.targetProgress = Math.max(0, Math.min(1, window.scrollY / maxScroll));
  if (window.scrollY > 36) {
    scrollCue.classList.add('is-hidden');
  } else {
    scrollCue.classList.remove('is-hidden');
  }
}

video.addEventListener('seeked', () => {
  state.isSeeking = false;
});

video.addEventListener('loadedmetadata', () => {
  // Respect config.duration if it intentionally trims trailing end-cards on the default tour
  const configDur = state.config?.duration;
  state.duration = configDur && video.duration ? Math.min(video.duration, configDur) : (video.duration || configDur || 12);
  if (video.readyState >= 2) {
    loader.classList.add('is-hidden');
  }
});

video.addEventListener('canplay', () => {
  loader.classList.add('is-hidden');
});

let lastTickMs = performance.now();

function setGlide(enabled) {
  state.gliding = enabled;
  toggleGlideBtn.classList.toggle('is-active', enabled);
  toggleGlideBtn.setAttribute('aria-pressed', String(enabled));
  toggleGlideBtn.innerHTML = enabled
    ? '<span class="btn-icon">⏸</span> Gliding'
    : '<span class="btn-icon">▶</span> Auto-Glide';
}

function tick(now = performance.now()) {
  const dt = Math.min(0.05, Math.max(0, (now - lastTickMs) / 1000));
  lastTickMs = now;

  if (state.gliding) {
    const maxScroll = getMaxScroll();
    const nextY = window.scrollY + (maxScroll / (state.duration || 67.5)) * dt;
    if (nextY >= maxScroll) {
      window.scrollTo(0, maxScroll);
      setGlide(false);
    } else {
      window.scrollTo(0, nextY);
    }
  }

  // Smooth inertial damping toward scroll position
  const diff = state.targetProgress - state.smoothProgress;
  state.smoothProgress += Math.abs(diff) < 0.00015 ? diff : diff * 0.14;

  const duration = state.duration || 67.5;
  const desiredTime = Math.max(0, Math.min(duration - 0.01, state.smoothProgress * duration));

  // Only issue a new seek when the decoder isn't mid-seek
  if (!state.isSeeking && video.readyState >= 2 && Math.abs(video.currentTime - desiredTime) > 0.012) {
    state.isSeeking = true;
    video.currentTime = desiredTime;
  }

  const activeTime = Number.isFinite(video.currentTime) ? video.currentTime : desiredTime;
  updateHudTelemetry(activeTime, duration);
  renderHotspots(activeTime);
  requestAnimationFrame(tick);
}

function updateHudTelemetry(t, duration) {
  const chapters = state.config?.chapters || [];
  const btns = chapterList.querySelectorAll('.chapter-btn');
  let activeIdx = 0;
  for (let i = 0; i < chapters.length; i++) {
    if (t >= chapters[i].t - 0.3) activeIdx = i;
  }
  const zoneLabel = (chapters[activeIdx]?.label || 'AERIAL FLIGHT').toUpperCase();
  telemetryReadout.textContent = `${zoneLabel} · ${t.toFixed(2)}s / ${duration.toFixed(2)}s`;
  railFill.style.height = `${(state.smoothProgress * 100).toFixed(2)}%`;
  btns.forEach((b, idx) => b.classList.toggle('is-active', idx === activeIdx));
}

// --- Hotspot Rendering & Inspector ---
function buildHotspotsDOM() {
  hotspotLayer.innerHTML = '';
  state.hotspotElements.clear();
  studioTargetSelect.innerHTML = '';

  const hotspots = state.config?.hotspots || [];
  for (const hs of hotspots) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'hotspot';
    btn.dataset.id = hs.id;
    btn.innerHTML = `
      <span class="hotspot-reticle">${hs.badge || '•'}</span>
      <span class="hotspot-pill">
        ${hs.title}
        <small>${hs.category || 'Inspect Element'}</small>
      </span>
    `;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      selectHotspot(hs.id);
    });
    hotspotLayer.appendChild(btn);
    state.hotspotElements.set(hs.id, btn);

    const opt = document.createElement('option');
    opt.value = hs.id;
    opt.textContent = `${hs.badge || '•'} · ${hs.title}`;
    studioTargetSelect.appendChild(opt);
  }
}

function buildChaptersDOM() {
  chapterList.innerHTML = '';
  const chapters = state.config?.chapters || [];
  for (const ch of chapters) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'chapter-btn';
    btn.textContent = ch.label;
    btn.addEventListener('click', () => scrollToTime(ch.t));
    li.appendChild(btn);
    chapterList.appendChild(li);
  }
}

function renderHotspots(t) {
  const hotspots = state.config?.hotspots || [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  for (const hs of hotspots) {
    const el = state.hotspotElements.get(hs.id);
    if (!el) continue;

    const norm = sampleHotspotPosition(hs.keyframes, t);
    if (!norm) {
      el.classList.remove('is-visible');
      el.style.pointerEvents = 'none';
      continue;
    }

    const screen = videoNormToScreen(norm.x, norm.y);
    const inViewport = screen.x >= 44 && screen.x <= vw - 44 && screen.y >= 72 && screen.y <= vh - 44;

    if (!inViewport) {
      el.classList.remove('is-visible');
      el.style.pointerEvents = 'none';
      continue;
    }

    el.style.left = `${screen.x.toFixed(1)}px`;
    el.style.top = `${screen.y.toFixed(1)}px`;
    el.classList.add('is-visible');
    el.style.pointerEvents = state.hotspotsVisible ? 'auto' : 'none';
    el.classList.toggle('is-selected', hs.id === state.selectedId);
  }

  hotspotLayer.classList.toggle('has-selection', !!state.selectedId);
}

function selectHotspot(id) {
  const hs = (state.config?.hotspots || []).find(h => h.id === id);
  if (!hs) return;

  state.selectedId = id;
  inspectorCategory.textContent = hs.category || 'Architectural Feature';
  inspectorTitle.textContent = hs.title;
  inspectorSummary.textContent = hs.summary || '';

  inspectorMetrics.innerHTML = (hs.metrics || []).map(m => `
    <div class="metric-card">
      <span class="metric-label">${m.label}</span>
      <span class="metric-value">${m.value}</span>
    </div>
  `).join('');

  inspectorExtra.classList.add('hidden');
  inspectorExtra.innerHTML = '';

  inspectorActions.innerHTML = '';
  const actions = hs.actions?.length ? hs.actions : [{ id: 'focus', label: 'Lock Camera Here' }];

  for (const act of actions) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `action-btn ${act.id === 'focus' ? 'primary' : ''}`;
    btn.textContent = act.label;
    btn.addEventListener('click', () => handleHotspotAction(hs, act.id));
    inspectorActions.appendChild(btn);
  }

  inspector.classList.add('is-open');
  inspector.setAttribute('aria-hidden', 'false');
}

function closeInspector() {
  state.selectedId = null;
  inspector.classList.remove('is-open');
  inspector.setAttribute('aria-hidden', 'true');
}

function handleHotspotAction(hs, actionId) {
  if (actionId === 'focus') {
    const bestT = findBestTimestampForHotspot(hs);
    scrollToTime(bestT);
    return;
  }

  if (actionId === 'blueprint') {
    inspectorExtra.classList.remove('hidden');
    inspectorExtra.innerHTML = `
      <strong>Engineering &amp; Material Spec</strong><br/>
      ${hs.blueprintNote || 'Custom architectural assembly engineered for coastal wind and thermal loads.'}
    `;
    setAtmosphereMode('blueprint');
    return;
  }

  if (actionId === 'lighting') {
    const current = stage.dataset.fx || 'golden';
    const next = current === 'twilight' ? 'golden' : 'twilight';
    setAtmosphereMode(next);
    inspectorExtra.classList.remove('hidden');
    inspectorExtra.textContent = next === 'twilight'
      ? 'Switched to Twilight Illumination preview — architectural accents and pool optics boosted.'
      : 'Restored original Golden Hour sunlight balance.';
    return;
  }

  if (actionId === 'tour') {
    inspectorExtra.classList.remove('hidden');
    inspectorExtra.innerHTML = `
      <form id="tourForm" class="tour-form">
        <strong>Request Private Architectural Briefing</strong>
        <input class="tour-input" type="email" required placeholder="your@email.com" />
        <button class="action-btn primary" type="submit">Confirm Briefing Request</button>
      </form>
    `;
    const form = document.getElementById('tourForm');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      inspectorExtra.innerHTML = `<strong>Confirmed!</strong> A private drone &amp; site walkthrough dossier for <em>${hs.title}</em> is queued.`;
    });
  }
}

function setAtmosphereMode(mode) {
  stage.dataset.fx = mode;
  modePills.forEach(p => p.classList.toggle('is-active', p.dataset.fx === mode));
}

// --- Studio & Custom MP4 Workflow ---
function setPinMode(enabled) {
  state.pinMode = enabled;
  stage.classList.toggle('is-pinning', enabled);
  addPinModeBtn.classList.toggle('is-active', enabled);
  addPinModeBtn.textContent = enabled ? 'Click on Video to Pin…' : '+ Pin Keyframe on Video';
}

function loadCustomVideoFile(file) {
  if (!file || !file.type.startsWith('video/')) return;
  if (state.customObjectUrl) URL.revokeObjectURL(state.customObjectUrl);
  state.customObjectUrl = URL.createObjectURL(file);
  loader.classList.remove('is-hidden');
  video.src = state.customObjectUrl;
  video.load();
  projectTitle.textContent = file.name.replace(/\.[^.]+$/, '').toUpperCase();

  // Initialize clean starter landmark for custom footage if desired
  state.config = {
    title: projectTitle.textContent,
    duration: 10,
    width: 1280,
    height: 720,
    chapters: [{ label: '01 · Start', t: 0 }],
    hotspots: [
      {
        id: 'custom-1',
        badge: '01',
        title: 'Primary Building Feature',
        category: 'Custom Pin',
        summary: 'Pinned directly onto your custom MP4 footage. Add more keyframes as you scroll to track camera motion.',
        metrics: [
          { label: 'Source', value: 'Custom MP4' },
          { label: 'Tracking', value: 'Keyframed' },
          { label: 'Status', value: 'Active' },
        ],
        actions: [
          { id: 'focus', label: 'Lock Camera Here' },
          { id: 'blueprint', label: 'Inspect Spec' },
        ],
        keyframes: [],
      },
    ],
  };
  closeInspector();
  buildChaptersDOM();
  buildHotspotsDOM();
  studioHint.textContent = 'Custom MP4 loaded! Scroll to a clear frame, click "+ Pin Keyframe on Video", and click on a building element.';
}

// Stage click for Pin Mode
document.addEventListener('click', (e) => {
  if (!state.pinMode) return;
  // Ignore clicks inside HUD, inspector, or studio panel
  if (e.target.closest('.hud-top, .inspector, .studio-panel, .chapter-rail, .hotspot')) return;

  const targetId = studioTargetSelect.value;
  const hs = (state.config?.hotspots || []).find(h => h.id === targetId);
  if (!hs) return;

  const norm = screenToVideoNorm(e.clientX, e.clientY);
  const t = +(video.currentTime || 0).toFixed(3);

  hs.keyframes = hs.keyframes || [];
  // Replace existing keyframe within 0.08s or insert sorted
  const existingIdx = hs.keyframes.findIndex(k => Math.abs(k.t - t) < 0.08);
  const kf = { t, x: +norm.x.toFixed(4), y: +norm.y.toFixed(4), visible: true };
  if (existingIdx >= 0) hs.keyframes[existingIdx] = kf;
  else {
    hs.keyframes.push(kf);
    hs.keyframes.sort((a, b) => a.t - b.t);
  }

  studioHint.textContent = `Pinned "${hs.title}" at ${t.toFixed(2)}s (${(norm.x * 100).toFixed(1)}%, ${(norm.y * 100).toFixed(1)}%). Scroll further to add motion keyframes!`;
  setPinMode(false);
});

// --- Event Listeners ---
window.addEventListener('scroll', updateScrollTarget, { passive: true });
window.addEventListener('wheel', () => { if (state.gliding) setGlide(false); }, { passive: true });
window.addEventListener('touchstart', () => { if (state.gliding) setGlide(false); }, { passive: true });
window.addEventListener('resize', () => renderHotspots(video.currentTime || 0));

toggleGlideBtn.addEventListener('click', () => setGlide(!state.gliding));

closeInspectorBtn.addEventListener('click', closeInspector);

toggleHotspotsBtn.addEventListener('click', () => {
  state.hotspotsVisible = !state.hotspotsVisible;
  hotspotLayer.classList.toggle('is-hidden', !state.hotspotsVisible);
  toggleHotspotsBtn.classList.toggle('is-active', state.hotspotsVisible);
  toggleHotspotsBtn.setAttribute('aria-pressed', String(state.hotspotsVisible));
  toggleHotspotsBtn.innerHTML = state.hotspotsVisible
    ? '<span class="btn-icon">◎</span> Pins On'
    : '<span class="btn-icon">○</span> Pins Off';
});

modePills.forEach(pill => {
  pill.addEventListener('click', () => setAtmosphereMode(pill.dataset.fx));
});

toggleStudioBtn.addEventListener('click', () => {
  const open = !studioPanel.classList.contains('is-open');
  studioPanel.classList.toggle('is-open', open);
  studioPanel.setAttribute('aria-hidden', String(!open));
  toggleStudioBtn.setAttribute('aria-expanded', String(open));
});

closeStudioBtn.addEventListener('click', () => {
  studioPanel.classList.remove('is-open');
  studioPanel.setAttribute('aria-hidden', 'true');
  setPinMode(false);
});

addPinModeBtn.addEventListener('click', () => setPinMode(!state.pinMode));

newHotspotBtn.addEventListener('click', () => {
  const idx = (state.config?.hotspots?.length || 0) + 1;
  const badge = String(idx).padStart(2, '0');
  const title = window.prompt('Name this architectural element:', `Feature ${badge}`);
  if (!title) return;
  const newHs = {
    id: `custom-${Date.now()}`,
    badge,
    title,
    category: 'Custom Annotation',
    summary: 'User-defined interactive hotspot tracked across the drone video.',
    metrics: [
      { label: 'Marker', value: `#${badge}` },
      { label: 'Tracking', value: 'Keyframed' },
      { label: 'Mode', value: 'Interactive' },
    ],
    actions: [
      { id: 'focus', label: 'Lock Camera Here' },
      { id: 'blueprint', label: 'Inspect Spec' },
    ],
    keyframes: [],
  };
  state.config.hotspots.push(newHs);
  buildHotspotsDOM();
  studioTargetSelect.value = newHs.id;
  setPinMode(true);
});

exportJsonBtn.addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(state.config, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'hotspots.json';
  a.click();
  URL.revokeObjectURL(url);
});

resetDemoBtn.addEventListener('click', () => initDefaultDemo());

videoFileInput.addEventListener('change', (e) => {
  if (e.target.files?.[0]) loadCustomVideoFile(e.target.files[0]);
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('is-dragover');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('is-dragover'));
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('is-dragover');
  if (e.dataTransfer?.files?.[0]) loadCustomVideoFile(e.dataTransfer.files[0]);
});

// --- Initialization ---
async function initDefaultDemo() {
  if (state.customObjectUrl) {
    URL.revokeObjectURL(state.customObjectUrl);
    state.customObjectUrl = null;
  }
  const res = await fetch('./assets/hotspots.json');
  state.config = await res.json();
  state.duration = state.config.duration || 12;
  projectTitle.textContent = state.config.title || 'SOLSTICE PAVILION';

  const defaultVideo = state.config.videoSrc || './assets/drone-tour.mp4';
  if (!video.getAttribute('src')?.endsWith(defaultVideo.replace('./', ''))) {
    loader.classList.remove('is-hidden');
    video.src = defaultVideo;
    video.load();
  }

  closeInspector();
  buildChaptersDOM();
  buildHotspotsDOM();
}

await initDefaultDemo();
updateScrollTarget();
requestAnimationFrame(tick);
