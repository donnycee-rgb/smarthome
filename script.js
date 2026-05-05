/**
 * Smart Home Control — script.js
 *
 * CORS FIX:
 *   All requests go through the local proxy (proxy.js running on port 8080).
 *   The proxy forwards to the ESP32 and adds the required CORS headers,
 *   so the browser never makes a direct cross-origin request.
 *
 *   Start the proxy first:  node proxy.js
 *   Then open index.html normally (e.g. with Live Server).
 */

const PROXY_PORT = 8080;
const PROXY_BASE = `http://localhost:${PROXY_PORT}`;

let ESP_IP     = '192.168.0.100';
let pollTimer  = null;
let motionLevel = 0;

// ── Helpers ─────────────────────────────────────────────────────────────────

const ts = () =>
  new Date().toLocaleTimeString('en-GB', {
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });

function addLog(msg, tag, cls) {
  const box   = document.getElementById('logBox');
  const first = box.querySelector('.log-time');
  if (first && first.textContent === '--:--:--') box.innerHTML = '';

  const e = document.createElement('div');
  e.className = 'log-entry';
  e.innerHTML = `
    <span class="log-time">${ts()}</span>
    <span class="log-msg">${msg}</span>
    <span class="log-tag ${cls}">${tag}</span>`;
  box.insertBefore(e, box.firstChild);
  while (box.children.length > 30) box.removeChild(box.lastChild);
}

function clearLog() {
  document.getElementById('logBox').innerHTML = '';
}

function setConn(state, msg) {
  document.getElementById('connDot').className  = 'conn-dot ' + state;
  document.getElementById('connText').textContent = msg;
  document.getElementById('navDot').style.display = state === 'online' ? 'block' : 'none';

  const el = document.getElementById('infoConn');
  el.textContent = state === 'online'   ? 'Online'
                 : state === 'loading'  ? 'Connecting'
                 : 'Offline';
  el.style.color = state === 'online'   ? 'var(--on)'
                 : state === 'error'    ? 'var(--red)'
                 : 'var(--text3)';
}

// Show a banner if the proxy is not reachable
function setProxyBanner(visible) {
  const b = document.getElementById('proxyBanner');
  if (b) b.classList.toggle('visible', visible);
}

// ── Proxy health check ───────────────────────────────────────────────────────

async function checkProxy() {
  try {
    await fetch(`${PROXY_BASE}/ping`, { signal: AbortSignal.timeout(2000) });
    setProxyBanner(false);
    return true;
  } catch {
    setProxyBanner(true);
    return false;
  }
}

// ── Connection ───────────────────────────────────────────────────────────────

async function connect() {
  const v = document.getElementById('esp32ip').value.trim();
  if (!v) return;
  ESP_IP = v;

  document.getElementById('infoIP').textContent = v;
  setConn('loading', 'Connecting...');
  addLog(`Connecting to <strong>${v}</strong>`, 'SYS', 'tag-sys');

  const proxyOk = await checkProxy();
  if (!proxyOk) {
    addLog('Proxy server not running — start <strong>node proxy.js</strong>', 'ERR', 'tag-off');
    setConn('error', 'Proxy offline');
    return;
  }

  fetchStatus();
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(fetchStatus, 3000);
}

// ── API calls (all via proxy) ────────────────────────────────────────────────

async function sendCmd(route) {
  // e.g. http://localhost:8080/proxy?ip=192.168.0.100&path=/fan/on
  const url = `${PROXY_BASE}/proxy?ip=${encodeURIComponent(ESP_IP)}&path=${encodeURIComponent(route)}`;
  try {
    await fetch(url);
    const label = route.replace(/\//g, ' ').trim();
    addLog(`Command: <strong>${label}</strong>`, 'CMD', 'tag-on');
    setTimeout(fetchStatus, 500);
  } catch (e) {
    addLog(`Command failed: <strong>${route}</strong>`, 'ERR', 'tag-off');
    setConn('error', 'Command failed');
  }
}

async function fetchStatus() {
  const url = `${PROXY_BASE}/proxy?ip=${encodeURIComponent(ESP_IP)}&path=/status`;
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error('bad status');
    const d = await r.json();
    render(d);
    setConn('online', ESP_IP);
    document.getElementById('lastUpdated').textContent = `Updated ${ts()}`;
  } catch (e) {
    setConn('error', 'No response');
    document.getElementById('lastUpdated').textContent = 'Connection lost';
  }
}

// ── Render ───────────────────────────────────────────────────────────────────

function render(d) {
  // Sensors
  if (d.temperature !== undefined) {
    document.getElementById('tempVal').textContent = d.temperature;
    document.getElementById('humVal').textContent  = d.humidity;
  }

  // Fan
  const fanCard = document.getElementById('card-fan');
  const fanSvg  = document.getElementById('fanSvg');
  if (d.fan) {
    fanCard.classList.add('active');
    fanSvg.classList.add('spinning');
    const b = document.getElementById('fanBadge');
    b.textContent = d.fanManual ? 'Manual on' : 'Auto on';
    b.className   = 'badge ' + (d.fanManual ? 'on' : 'auto');
    document.getElementById('fanSub').textContent =
      d.fanManual ? 'Manually activated' : `Auto — ${d.temperature}°C detected`;
  } else {
    fanCard.classList.remove('active');
    fanSvg.classList.remove('spinning');
    const b = document.getElementById('fanBadge');
    b.textContent = 'Off'; b.className = 'badge';
    document.getElementById('fanSub').textContent = 'Auto mode — activates above 26 °C';
  }

  // Bulb
  const bulbCard = document.getElementById('card-bulb');
  if (d.bulb) {
    bulbCard.classList.add('active');
    const b = document.getElementById('bulbBadge');
    b.textContent = d.bulbManual ? 'Manual on' : 'Auto on';
    b.className   = 'badge ' + (d.bulbManual ? 'on' : 'auto');
    document.getElementById('bulbSub').textContent =
      d.bulbManual ? 'Manually activated' : 'Motion detected — auto activated';
  } else {
    bulbCard.classList.remove('active');
    const b = document.getElementById('bulbBadge');
    b.textContent = 'Off'; b.className = 'badge';
    document.getElementById('bulbSub').textContent = 'Auto mode — activates on motion';
  }

  // Gate
  const gateCard = document.getElementById('card-gate');
  const gb = document.getElementById('gateBadge');
  if (d.gate === 'open') {
    gateCard.classList.add('active');
    gb.textContent = 'Open'; gb.className = 'badge open';
  } else {
    gateCard.classList.remove('active');
    gb.textContent = 'Closed'; gb.className = 'badge';
  }

  // Motion
  const mb         = document.getElementById('motionBadge');
  const motionBig  = document.getElementById('motionBig');
  const motionCard = document.getElementById('card-motion');
  if (d.motion) {
    motionLevel = Math.min(motionLevel + 1, 10);
    motionCard.classList.add('active');
    mb.textContent = 'Detected'; mb.className = 'badge alert';
    motionBig.textContent = 'MOTION';
    motionBig.classList.add('detected');
    document.getElementById('motionSub').textContent = 'Movement detected in area';
  } else {
    motionLevel = Math.max(motionLevel - 1, 0);
    motionCard.classList.remove('active');
    mb.textContent = 'Clear'; mb.className = 'badge';
    motionBig.textContent = 'CLEAR';
    motionBig.classList.remove('detected');
    document.getElementById('motionSub').textContent = 'No movement — area is clear';
  }
  document.getElementById('motionFill').style.width = (motionLevel * 10) + '%';
}

// ── Theme ────────────────────────────────────────────────────────────────────

function toggleTheme() {
  const html = document.documentElement;
  const dark = html.getAttribute('data-theme') === 'dark';
  html.setAttribute('data-theme', dark ? 'light' : 'dark');
  const icon = document.getElementById('themeIcon');
  icon.innerHTML = dark
    ? '<path d="M7 1.5A5.5 5.5 0 1 0 12.5 7 4 4 0 1 1 7 1.5z" fill="currentColor" stroke="none"/>'
    : '<circle cx="7" cy="7" r="2.5"/><path d="M7 1v1.5M7 11.5V13M1 7h1.5M11.5 7H13M2.9 2.9l1 1M10.1 10.1l1 1M2.9 11.1l1-1M10.1 2.9l1-1"/>';
}

// ── Boot ─────────────────────────────────────────────────────────────────────

window.addEventListener('DOMContentLoaded', () => {
  checkProxy().then(ok => {
    if (!ok) {
      addLog('Proxy not running — start <strong>node proxy.js</strong> first', 'SYS', 'tag-off');
    }
  });
});