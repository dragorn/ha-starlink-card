/* Starlink health card for Home Assistant, for the starlink integration. */
(() => {
const VERSION = '0.1.0';
const TYPE = 'starlink-health-card';
const DOMAIN = 'starlink';
const HOUR = 3600;
const REFRESH = 300;
/* The dish counts as unreachable after this long without data. */
const GRACE = 60;

const DEFAULTS = {
  history_hours: 24,
  ping_watch: 80, ping_problem: 150,
  drops_watch: 1, drops_problem: 5,
  obstruction_watch: 0.5, obstruction_problem: 2,
};
/* Parts of the expanded view, in display order. */
const PARTS = {
  timeline: 'Connection timeline', ping: 'Ping and drops', throughput: 'Throughput',
  power: 'Power', alerts: 'Alerts', status: 'Status, totals and dish details',
};
const COLOURS = ['ping', 'drops', 'download', 'upload', 'power', 'good', 'watch', 'problem'];
const SCHEMES = {
  default: ['#378add', '#e76624', '#00a888', '#8f7bea', '#e24d8b', '#2fcc71', '#ffc008', '#ff4658'],
  theme: ['var(--primary-color)', 'var(--accent-color)', 'var(--primary-color)', 'var(--accent-color)', 'var(--primary-color)', 'var(--success-color)', 'var(--warning-color)', 'var(--error-color)'],
  /* Okabe-Ito */
  colorblind: ['#56b4e9', '#e69f00', '#009e73', '#cc79a7', '#56b4e9', '#56b4e9', '#f0e442', '#d55e00'],
};
const ICONS = ['icon_healthy', 'icon_watch', 'icon_unhealthy'];
const LABELS = {
  show: 'Elements to show', color_scheme: 'Color scheme', colors: 'Custom colors', icons: 'Icons',
  icon_healthy: 'Healthy', icon_watch: 'Needs watching', icon_unhealthy: 'Problem',
  color_ping: 'Ping', color_drops: 'Ping drops', color_download: 'Download', color_upload: 'Upload', color_power: 'Power',
  color_good: 'Healthy', color_watch: 'Needs watching', color_problem: 'Problem',
  device_id: 'Starlink dish', name: 'Name', expanded: 'Start expanded', limits: 'Limits',
  history_hours: 'Time range of the charts',
  ping_watch: 'Ping: watch from', ping_problem: 'Ping: problem from',
  drops_watch: 'Ping drops: watch from', drops_problem: 'Ping drops: problem from',
  obstruction_watch: 'Sky obstructed: watch from', obstruction_problem: 'Sky obstructed: problem from',
};
const HELP = {
  show: 'Shown when the card is expanded. The verdict always uses all the data. If this was never set, everything is shown.',
};
const UNITS = {
  history_hours: 'hours', ping_watch: 'ms', ping_problem: 'ms', drops_watch: '%', drops_problem: '%',
  obstruction_watch: '%', obstruction_problem: '%',
};

/* Dish alerts: [level, text].  Level 3 is only listed.  mast_near_vertical is on when the mast is not vertical. */
const ALERTS = {
  motors_stuck: [2, 'Motors stuck'],
  thermal_shutdown: [2, 'Shut down because of heat'],
  thermal_throttle: [1, 'Slowed down because of heat'],
  power_supply_thermal_throttle: [1, 'Power supply slowed down because of heat'],
  mast_near_vertical: [1, 'Mast is not vertical'],
  slow_ethernet: [1, 'Slow Ethernet link'],
  unexpected_location: [1, 'Dish is not at its expected location'],
  lower_signal_than_predicted: [1, 'Signal is lower than predicted'],
  update: [3, 'Software update pending'],
  roaming: [3, 'Roaming'],
  heating: [3, 'Heating'],
};
const REASONS = {
  actuator_activity: 'adjusting position', booting: 'booting', cable_test: 'cable test', inhibit_rf: 'transmission inhibited',
  no_downlink: 'no downlink', no_pings: 'no ping replies', no_sats: 'no satellites', obstructed: 'obstructed',
  searching: 'searching', sky_search: 'searching the sky', thermal_shutdown: 'shut down because of heat',
};
/* Entities that decide the connection status. */
const STATUS_KEYS = ['connection', 'connection_state', 'stowed', 'power_save_idle', 'currently_obstructed'];
const CHART_KEYS = ['ping', 'ping_drop_rate', 'downlink_throughput', 'uplink_throughput', 'power'];
const TOTAL_KEYS = ['download', 'upload', 'energy'];
/* Longest first: one key can be the end of another. */
const KEYS = [...STATUS_KEYS, ...CHART_KEYS, ...TOTAL_KEYS, ...Object.keys(ALERTS),
  'obstruction', 'last_boot_time', 'signal_quality', 'azimuth', 'elevation', 'gps_satellites'].sort((a, b) => b.length - a.length);
/* Status: [text, color, opacity]. */
const STATUS = {
  connected: ['Connected', 'var(--sl-good)', 1],
  obstructed: ['Obstructed', 'var(--sl-watch)', 1],
  disconnected: ['Disconnected', 'var(--sl-problem)', 1],
  stowed: ['Stowed', 'var(--sl-ink2)', 0.6],
  sleeping: ['Sleeping', 'var(--sl-ink2)', 0.6],
  nodata: ['No data', 'var(--sl-grid)', 1],
};
const online = status => status === 'connected' || status === 'obstructed';

const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = v => (v === null || v === undefined || v === '' ? NaN : Number(v));
const ok = Number.isFinite;
const known = v => v !== undefined && v !== 'unavailable' && v !== 'unknown';
/* A color from the picker ([r, g, b]) or from YAML ('#rrggbb'), as CSS. */
function cssColour(v) {
  if (Array.isArray(v) && v.length === 3 && v.every(n => Number.isInteger(n) && n >= 0 && n <= 255)) return 'rgb(' + v.join() + ')';
  return typeof v === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v) ? v : null;
}
const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
const capital = s => s[0].toUpperCase() + s.slice(1);
const avg = a => a.reduce((t, v) => t + v, 0) / a.length;
const round = v => (v >= 10 ? Math.round(v) : +v.toFixed(1));
/* The next clean number at or above v, for the top of an axis. */
function nice(v) {
  const unit = 10 ** Math.floor(Math.log10(v));
  return +(([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8].find(m => m * unit >= v) || 10) * unit).toPrecision(2);
}
function duration(s) {
  s = Math.max(0, Math.round(s));
  if (s < 60) return s + ' s';
  const m = Math.floor(s / 60), h = Math.floor(m / 60);
  if (m < 60) return m + ' min' + (s % 60 && m < 10 ? ' ' + (s % 60) + ' s' : '');
  if (h < 10) return h + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '');
  return m < 48 * 60 ? Math.round(m / 60) + ' h' : plural(Math.floor(h / 24), 'day');
}

/* The connection status, from a function that gives an entity's state by key. */
function statusOf(get) {
  const connection = get('connection'), state = get('connection_state');
  if (!known(connection)) return {status: 'nodata'};
  if (get('stowed') === 'on' || state === 'stowed') return {status: 'stowed'};
  const obstructed = get('currently_obstructed') === 'on';
  if (connection === 'on') return {status: obstructed ? 'obstructed' : 'connected'};
  if (get('power_save_idle') === 'on' || state === 'sleeping') return {status: 'sleeping'};
  return {status: 'disconnected', reason: Object.hasOwn(REASONS, state ?? '') ? REASONS[state] : obstructed ? 'obstructed' : undefined};
}

/* Periods of one status from the state history: tracks is [key, [[time, state], ...]] pairs. */
function periodsOf(tracks, start, end) {
  const events = tracks.flatMap(([key, rows]) => rows.map(([t, state]) => [Math.max(start, t), key, state]))
    .filter(e => e[0] < end).sort((a, b) => a[0] - b[0]);
  const now = {}, raw = [{from: start, status: 'nodata'}];
  for (const [t, key, state] of events) {
    now[key] = state;
    const next = {from: t, ...statusOf(k => now[k])}, last = raw[raw.length - 1];
    /* One poll updates the entities one after another, which isn't a change of its own. */
    if (t - last.from < 1) raw[raw.length - 1] = {...next, from: last.from};
    else raw.push(next);
  }
  const out = [];
  for (const p of raw) {
    const last = out[out.length - 1];
    if (last && last.status === p.status && last.reason === p.reason) continue;
    if (last) last.to = p.from;
    out.push(p);
  }
  out[out.length - 1].to = end;
  return out;
}

const W = 420, X0 = 34, X1 = W - 6;
const STYLE = `
:host{--sl-ink:var(--primary-text-color);--sl-ink2:var(--secondary-text-color);--sl-grid:var(--divider-color);--sl-bg:var(--ha-card-background,var(--card-background-color))}
ha-card{padding:16px;color:var(--sl-ink);font-size:14px;line-height:1.4}
h2,h3{margin:0;font:inherit}
.head{display:flex;gap:14px;align-items:center;width:100%;padding:0;border:0;border-radius:6px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
.head:focus-visible{outline:2px solid var(--sl-ping);outline-offset:6px}
.head:disabled{cursor:default}
.icon{flex:none;width:36px;height:36px}
span.icon{display:flex;align-items:center;justify-content:center;border-radius:50%;--mdc-icon-size:22px}
.chev{flex:none;width:24px;height:24px;margin-left:auto;transition:transform .15s}
.head[aria-expanded=true] .chev{transform:rotate(180deg)}
.vt span{display:block}.name,.why{color:var(--sl-ink2)}.why{margin-top:2px}
.verdict{font-size:18px;font-weight:500;line-height:1.3}
.body{margin-top:18px}.body[hidden]{display:none}
h3{display:flex;justify-content:space-between;gap:8px;margin:16px 0 4px;font-weight:500}
h3 span{color:var(--sl-ink2);text-align:right}h3 b{font-weight:500}
.dot{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:8px}
.key{display:flex;flex-wrap:wrap;gap:2px 14px;margin-top:2px;padding-left:${X0 / W * 100}%;color:var(--sl-ink2);font-size:12px}
.key .dot,h3 span .dot{width:8px;height:8px;margin-right:5px}
.plot{position:relative}.plot svg{display:block;width:100%;height:auto;overflow:visible}
text{fill:var(--sl-ink2);font-size:11px}
.hit{fill:transparent;outline:none;cursor:pointer}
.hit:hover,.hit:focus-visible{fill:var(--sl-ink);fill-opacity:.1}
.tip{position:absolute;z-index:2;pointer-events:none;background:var(--sl-bg);border:1px solid var(--sl-grid);border-radius:8px;padding:6px 9px;font-size:12px;white-space:pre-line;width:max-content;max-width:230px;box-shadow:0 2px 8px rgba(0,0,0,.3)}
ul{list-style:none;margin:0;padding:0}li{padding:2px 0}li span{color:var(--sl-ink2)}
.foot{display:flex;flex-wrap:wrap;gap:4px 18px;margin-top:14px;padding-top:12px;border-top:1px solid var(--sl-grid);color:var(--sl-ink2)}
.foot b{color:var(--sl-ink);font-weight:600}
.note{color:var(--sl-ink2);margin:4px 0}
@media (prefers-reduced-motion:reduce){.chev{transition:none}}
`;

const LEVEL = ['var(--sl-good)', 'var(--sl-watch)', 'var(--sl-problem)', 'var(--sl-ink2)'];
const dot = (c, opacity = 1) => '<i class="dot" style="background:' + c + ';opacity:' + opacity + '"></i>';
const tick = (y, label) => '<text x="' + (X0 - 6) + '" y="' + (y + 4) + '" text-anchor="end">' + label + '</text>';
const hline = (y, label) => '<line x1="' + X0 + '" x2="' + X1 + '" y1="' + y + '" y2="' + y + '" stroke="var(--sl-grid)"/>' + tick(y, label);
const limitLine = (y, label) => '<line x1="' + X0 + '" x2="' + X1 + '" y1="' + y + '" y2="' + y + '" stroke="var(--sl-ink2)" stroke-width="1.5" stroke-dasharray="6 4"/>' +
  '<text x="' + (X0 + 2) + '" y="' + (y - 4) + '">' + label + '</text>';
const plot = (h, label, inner) =>
  '<div class="plot"><svg viewBox="0 0 ' + W + ' ' + h + '" role="group" aria-label="' + esc(label) + '">' + inner + '</svg></div>';
const heading = (c, title, meta) => '<h3><b>' + (c ? dot(c) : '') + title + '</b><span>' + meta + '</span></h3>';
const note = text => '<p class="note">' + esc(text) + '</p>';

function icon(level, custom) {
  const ink = level === 2 ? '#fff' : '#0b0b0b';
  if (custom) return '<span class="icon" style="background:' + LEVEL[level] + ';color:' + ink + '"><ha-icon icon="' + esc(custom) + '"></ha-icon></span>';
  const path = ['M10 18.5l5.5 5.5L26 13', 'M18 9v11M18 26v.1', 'M12 12l12 12M24 12L12 24', 'M11 18h14'][level];
  return '<svg class="icon" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="18" fill="' + LEVEL[level] +
    '"/><path fill="none" stroke="' + ink + '" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="' + path + '"/></svg>';
}

class StarlinkHealthCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({mode: 'open'});
    this._seen = new Map();
  }

  static getStubConfig() { return {show: Object.keys(PARTS)}; }

  static getConfigForm() {
    const number = name => ({name, selector: {number: {mode: 'box', step: 'any', min: 0, unit_of_measurement: UNITS[name]}}});
    return {
      schema: [
        {name: 'device_id', selector: {device: {integration: DOMAIN}}},
        {name: 'name', selector: {text: {}}},
        {name: 'expanded', selector: {boolean: {}}},
        {name: 'show', selector: {select: {multiple: true, mode: 'list', options: Object.entries(PARTS).map(([value, label]) => ({value, label}))}}},
        {name: 'history_hours', selector: {number: {mode: 'box', min: 1, max: 240, unit_of_measurement: UNITS.history_hours}}},
        {name: 'color_scheme', selector: {select: {mode: 'dropdown', options: [
          {value: 'default', label: 'Default'}, {value: 'theme', label: 'Home Assistant theme'},
          {value: 'colorblind', label: 'Color-blind friendly'}, {value: 'custom', label: 'Custom'},
        ]}}},
        {name: 'colors', type: 'expandable', flatten: true, title: 'Custom colors (used by the Custom scheme)', schema: [
          {name: '', type: 'grid', schema: COLOURS.map(c => ({name: 'color_' + c, selector: {color_rgb: {}}}))},
        ]},
        {name: 'icons', type: 'expandable', flatten: true, title: 'Icons', schema: ICONS.map(name => ({name, selector: {icon: {}}}))},
        {name: 'limits', type: 'expandable', flatten: true, title: 'Limits', schema: Object.keys(DEFAULTS).filter(k => k !== 'history_hours').map(number)},
      ],
      computeLabel: s => LABELS[s.name] || s.name,
      computeHelper: s => (s.name in DEFAULTS ? 'Default: ' + DEFAULTS[s.name] : HELP[s.name]),
    };
  }

  setConfig(config) {
    const limits = {};
    for (const [k, d] of Object.entries(DEFAULTS)) {
      const v = config[k] ?? d;
      if (typeof v !== 'number' || !ok(v)) throw new Error(k + ' must be a number');
      limits[k] = v;
    }
    if (limits.history_hours < 1 || limits.history_hours > 240) throw new Error('history_hours must be from 1 to 240');
    const show = config.show ?? Object.keys(PARTS);
    if (!Array.isArray(show) || show.some(p => !Object.hasOwn(PARTS, p))) throw new Error('show must be a list of: ' + Object.keys(PARTS).join(', '));
    const scheme = config.color_scheme || 'default';
    if (scheme !== 'custom' && !Object.hasOwn(SCHEMES, scheme)) throw new Error('color_scheme must be one of: ' + Object.keys(SCHEMES).join(', ') + ', custom');
    const colours = COLOURS.map((c, i) => {
      const v = config['color_' + c], css = cssColour(v);
      if (v && !css) throw new Error('color_' + c + " must be [red, green, blue] or '#rrggbb'");
      if (scheme === 'custom' && css) return css;
      return 'var(--starlink-' + c + '-color,' + (SCHEMES[scheme] || SCHEMES.default)[i] + ')';
    });
    for (const k of ICONS) {
      if (config[k] && !/^[\w-]+:[\w-]+$/.test(config[k])) throw new Error(k + ' must be an icon name such as mdi:check-circle');
    }
    COLOURS.forEach((c, i) => this.style.setProperty('--sl-' + c, colours[i]));
    this._show = new Set(show);
    this._config = config;
    this._limits = limits;
    this._open = undefined;
    this._sig = undefined;
    this._model = undefined;
    this._hist = undefined;
    this._update();
  }

  set hass(hass) {
    this._hass = hass;
    this._update();
  }

  connectedCallback() { this._update(); }
  disconnectedCallback() { clearTimeout(this._timer); }

  getCardSize() { return this._open ? 14 : 2; }
  getGridOptions() { return {columns: 12, min_columns: 6, rows: 'auto'}; }

  _update() {
    if (!this._hass || !this._config || !this.isConnected) return;
    if (this._registry !== this._hass.entities || this._sig === undefined) this._resolve();
    if (!this._model) return;
    let changed = this._fresh, moved = this._fresh;
    this._fresh = false;
    for (const [id, key] of this._model.tracked) {
      const s = this._hass.states[id];
      if (this._seen.get(id) === s) continue;
      if (STATUS_KEYS.includes(key) && this._seen.get(id)?.state !== s?.state) moved = true;
      this._seen.set(id, s);
      changed = true;
    }
    if (moved || (changed && Date.now() / 1000 - (this._fetched || 0) > REFRESH)) this._fetch();
    if (changed) this._queue();
  }

  /* One poll changes many entities in a row; draw them together. */
  _queue() {
    this._frame ??= requestAnimationFrame(() => {
      this._frame = undefined;
      if (this.isConnected) this._render();
    });
  }

  /* Find the dish's entities by unique ID, so renamed entities still match. */
  async _resolve() {
    this._registry = this._hass.entities;
    const all = Object.values(this._hass.entities || {}).filter(e => e.platform === DOMAIN && e.device_id);
    const devices = [...new Set(all.map(e => e.device_id))];
    const device = this._config.device_id || (devices.length === 1 ? devices[0] : undefined);
    const ids = all.filter(e => e.device_id === device && /^(binary_sensor|sensor|switch)\./.test(e.entity_id)).map(e => e.entity_id).sort();
    const sig = device + '|' + devices.length + '|' + ids.join();
    if (sig === this._sig) return;
    this._sig = sig;
    this._model = undefined;
    if (!ids.length) {
      this._message(!devices.length ? 'No Starlink dish found. Set up the Starlink integration first.'
        : device ? 'The selected Starlink dish was not found. Choose it again in the card settings.'
          : 'There is more than one Starlink dish. Choose one in the card settings.');
      return;
    }
    let entries;
    try {
      entries = await this._hass.callWS({type: 'config/entity_registry/get_entries', entity_ids: ids});
    } catch (e) {
      if (this._sig !== sig) return;
      this._sig = undefined;
      this._registry = this._hass.entities;
      this._message('Could not read the Starlink entities: ' + (e?.message || e));
      return;
    }
    if (this._sig !== sig) return;
    const ent = {}, tracked = new Map();
    for (const id of ids) {
      const uid = entries[id]?.unique_id || '', key = KEYS.find(k => uid.endsWith('_' + k));
      if (!key) continue;
      ent[key] = id;
      tracked.set(id, key);
    }
    this._model = {device, ent, tracked};
    this._seen.clear();
    this._fresh = true;
    this._hist = undefined;
    this._fetched = 0;
    this._update();
  }

  async _fetch() {
    const model = this._model, now = Date.now() / 1000, hours = this._limits.history_hours;
    this._fetched = now;
    if (this._busy === model) { this._again = true; return; }
    this._busy = model;
    const time = s => new Date((now - s) * 1000).toISOString();
    const ids = keys => keys.map(k => model.ent[k]).filter(Boolean);
    const stats = (keys, types, seconds, period) => (ids(keys).length ? this._hass.callWS({
      type: 'recorder/statistics_during_period', start_time: time(seconds), statistic_ids: ids(keys), period, types,
      units: {data_rate: 'Mbit/s', duration: 'ms', energy: 'kWh', information: 'GB', power: 'W', unitless: '%'},
    }) : {});
    const track = ids([...STATUS_KEYS, 'last_boot_time']);
    /* Home Assistant keeps five-minute statistics as long as the history, and hourly ones for good. */
    const period = hours > 48 ? 'hour' : '5minute', step = hours > 48 ? HOUR : 300;
    const [states, charts, totals, recent] = await Promise.allSettled([
      track.length ? this._hass.callWS({
        type: 'history/history_during_period', start_time: time(hours * HOUR), entity_ids: track, minimal_response: true, no_attributes: true,
      }) : {},
      stats(CHART_KEYS, ['mean', 'min', 'max'], hours * HOUR, period),
      stats(TOTAL_KEYS, ['change'], hours * HOUR, period),
      stats(['ping', 'ping_drop_rate'], ['mean'], 1800, '5minute'),
    ]);
    if (this._busy === model) this._busy = undefined;
    if (this._model !== model) return;
    const failed = r => (r.status === 'rejected' ? r.reason?.message || String(r.reason) : undefined);
    this._hist = {
      step, states: states.value, statesError: failed(states),
      charts: charts.value, totals: totals.value, chartsError: failed(charts), recent: recent.value, recentError: failed(recent),
    };
    this._render();
    if (this._again) { this._again = false; this._fetch(); }
  }

  _state(key) { return this._hass.states[this._model.ent[key]]; }
  _value(key) { return num(this._state(key)?.state); }

  _snapshot() {
    const {ent} = this._model, hist = this._hist, now = Date.now() / 1000, l = this._limits;
    const span = l.history_hours * HOUR, end = Math.ceil(now / 60) * 60, start = end - span;
    const s = {now, start, end, span, periods: [], series: {}, totals: {}, restarts: []};
    s.slots = Math.min(48, Math.round(l.history_hours * 12));
    s.size = span / s.slots;
    Object.assign(s, statusOf(k => this._state(k)?.state));
    if (s.status === 'nodata') this._noticed ??= now;
    else this._noticed = undefined;
    const since = Date.parse(this._state('connection')?.last_changed) / 1000;
    s.since = ok(since) ? Math.min(now, since) : this._noticed ?? now;

    const rows = key => (hist?.states?.[ent[key]] || []).map(r => [r.lu ?? r.lc, r.s]);
    if (hist?.states) {
      const tracks = STATUS_KEYS.filter(k => ent[k]).map(k => {
        const past = rows(k), live = this._state(k), at = Date.parse(live?.last_changed) / 1000;
        if (live && (!past.length || past[past.length - 1][1] !== live.state)) past.push([ok(at) ? Math.min(at, now) : now, live.state]);
        return [k, past];
      });
      if (ent.connection) s.periods = periodsOf(tracks, start, now);
      let boot;
      for (const v of [...rows('last_boot_time').map(r => r[1]), this._state('last_boot_time')?.state]) {
        const t = Date.parse(v) / 1000;
        /* The integration can recalculate this at each poll, so small shifts aren't restarts. */
        if (!ok(t) || Math.abs(t - boot) <= 60) continue;
        boot = t;
        if (t > start && t <= now) s.restarts.push(t);
      }
    }
    const off = s.periods.filter(p => !online(p.status));
    const read = (list, key, step) => (list?.[ent[key]] || []).map(r => ({
      t: r.start / 1000, mean: num(r.mean), min: num(r.min ?? r.mean), max: num(r.max ?? r.mean), change: num(r.change),
      out: off.some(p => p.from < r.start / 1000 + step && p.to > r.start / 1000),
      gone: off.some(p => p.from <= r.start / 1000 && p.to >= r.start / 1000 + step),
    }));
    for (const k of CHART_KEYS) if (ent[k]) s.series[k] = read(hist?.charts, k, hist?.step).filter(r => ok(r.mean) && r.t >= start - hist.step);
    s.series.ping = s.series.ping?.filter(r => !r.gone);
    /* Every ping is dropped during an outage, which the timeline already shows. */
    s.series.ping_drop_rate = s.series.ping_drop_rate?.filter(r => !r.out);
    for (const k of TOTAL_KEYS) {
      const q = read(hist?.totals, k, hist?.step).filter(r => ok(r.change));
      if (q.length) s.totals[k] = q.reduce((t, r) => t + r.change, 0);
    }
    /* Without the state history, outages can't be left out. */
    const recent = key => {
      const q = hist?.states ? read(hist.recent, key, 300).filter(r => ok(r.mean) && r.t >= now - 1500).slice(-3).filter(r => !r.out) : [];
      return q.length ? avg(q.map(r => r.mean)) : null;
    };
    s.ping = recent('ping');
    s.drops = recent('ping_drop_rate');
    s.alerts = Object.entries(ALERTS).filter(([k]) => this._state(k)?.state === 'on').map(([, a]) => a).sort((a, b) => (b[0] % 3) - (a[0] % 3));
    s.obstruction = this._value('obstruction');
    return s;
  }

  _verdict(s) {
    const l = this._limits, down = s.now - s.since;
    if (s.status === 'nodata') {
      if (!this._model.ent.connection) return {level: 3, title: 'No dish data', why: 'The connectivity entity is missing or disabled'};
      if (down < GRACE) return {level: 3, title: 'No dish data', why: 'Waiting for the dish'};
      return {level: 2, title: 'Dish is unreachable', why: 'Home Assistant has had no data for ' + duration(down)};
    }
    if (s.status === 'stowed') return {level: 3, title: 'Dish is stowed', why: 'No internet until it is unstowed'};
    if (s.status === 'sleeping') return {level: 3, title: 'Dish is sleeping', why: 'No internet until it wakes up'};
    /* [level, text, about the dish itself] */
    const reasons = [], off = s.status === 'disconnected';
    const limit = (v, name, text) => {
      if (v !== null && ok(v) && v >= l[name + '_watch']) reasons.push([v >= l[name + '_problem'] ? 2 : 1, text()]);
    };
    if (off) reasons.push([2, s.reason ? capital(s.reason) + ' for ' + duration(down) : 'No connection for ' + duration(down)]);
    else {
      limit(s.ping, 'ping', () => 'Ping is high at ' + Math.round(s.ping) + ' ms');
      limit(s.drops, 'drops', () => this._n(round(s.drops)) + '% of pings dropped');
    }
    limit(s.obstruction, 'obstruction', () => this._n(+s.obstruction.toFixed(2)) + '% of the sky is obstructed');
    for (const [level, text] of s.alerts) if (level < 3) reasons.push([level, text, true]);
    reasons.sort((a, b) => b[0] - a[0]);
    const level = reasons.length ? reasons[0][0] : 0;
    const about = level && reasons.every(r => r[2] || r[0] < level) ? 'Dish' : 'Connection';
    const title = off ? 'Disconnected' : about + [' is healthy', ' needs watching', ' problem'][level];
    let why = reasons.map(r => r[1]).join('. ');
    if (!why) {
      why = [s.ping === null ? '' : 'Ping ' + Math.round(s.ping) + ' ms', s.drops === null ? '' : this._n(round(s.drops)) + '% dropped'].filter(Boolean).join(', ');
      why = why ? why + ' over 15 min' : 'Connected';
    }
    if (!off && (this._hist?.recentError || this._hist?.statesError)) why += '. Ping and drops could not be checked';
    return {level, title, why};
  }

  _n(v) { return v.toLocaleString(this._hass.locale?.language); }
  _date(t, opts) { return new Date(t * 1000).toLocaleString(this._hass.locale?.language, opts); }

  _message(text) {
    clearTimeout(this._timer);
    this.shadowRoot.innerHTML = '<style>' + STYLE + '</style><ha-card>' + esc(text) + '</ha-card>';
    this._body = undefined;
  }

  _storageKey() { return TYPE + ':' + this._model.device; }

  _isOpen() {
    if (!this._show.size) return false;
    if (this._open === undefined) {
      let saved = null;
      try { saved = localStorage.getItem(this._storageKey()); } catch (e) { /* storage blocked */ }
      this._open = saved === null ? !!this._config.expanded : saved === '1';
    }
    return this._open;
  }

  _toggle() {
    this._open = !this._isOpen();
    try { localStorage.setItem(this._storageKey(), this._open ? '1' : '0'); } catch (e) { /* storage blocked */ }
    this._render();
  }

  _build() {
    this.shadowRoot.innerHTML = '<style>' + STYLE + '</style><ha-card><h2><button class="head" aria-controls="body"></button></h2><div class="body" id="body"></div></ha-card>';
    this._head = this.shadowRoot.querySelector('.head');
    this._headHtml = this._bodyHtml = undefined;
    this._body = this.shadowRoot.querySelector('.body');
    this._head.addEventListener('click', () => this._toggle());
    const show = e => this._tip(e.target.closest?.('.hit'));
    this._body.addEventListener('mouseover', show);
    this._body.addEventListener('focusin', show);
    this._body.addEventListener('mouseleave', () => this._tip());
    this._body.addEventListener('focusout', () => this._tip());
    const more = e => {
      const hit = e.target.closest?.('.hit');
      if (!hit) return;
      /* Each chart is one tab stop; the arrow keys move through it. */
      const next = e.key === 'ArrowLeft' ? hit.previousElementSibling : e.key === 'ArrowRight' ? hit.nextElementSibling : undefined;
      if (next?.classList.contains('hit')) { e.preventDefault(); next.focus({preventScroll: true}); }
      if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      this.dispatchEvent(new CustomEvent('hass-more-info', {bubbles: true, composed: true, detail: {entityId: hit.dataset.e}}));
    };
    this._body.addEventListener('click', more);
    this._body.addEventListener('keydown', more);
  }

  _tip(target) {
    this._tipEl?.remove();
    this._tipEl = undefined;
    if (!target) return;
    const box = target.closest('.plot'), a = target.getBoundingClientRect(), b = box.getBoundingClientRect();
    const el = document.createElement('div');
    el.className = 'tip';
    el.textContent = target.dataset.t;
    box.append(el);
    el.style.left = Math.max(0, Math.min(b.width - el.offsetWidth, a.left - b.left + a.width / 2 - el.offsetWidth / 2)) + 'px';
    el.style.top = a.top - b.top - el.offsetHeight - 4 + 'px';
    this._tipEl = el;
  }

  _render() {
    if (!this._model) return;
    if (!this._body) this._build();
    const s = this._snapshot(), v = this._verdict(s), open = this._isOpen();
    /* Nothing updates while the dish is unreachable, so the card has to. */
    clearTimeout(this._timer);
    if (s.status === 'nodata' && this.isConnected) {
      const wait = GRACE - (s.now - s.since);
      this._timer = setTimeout(() => this._render(), (wait > 0 ? wait + 0.1 : 60) * 1000);
    }
    const device = this._hass.devices?.[this._model.device], name = this._config.name || device?.name_by_user || device?.name || 'Starlink';
    this._head.disabled = !this._show.size;
    this._head.setAttribute('aria-expanded', open);
    const head = icon(v.level, this._config[ICONS[v.level]]) + '<span class="vt"><span class="name">' + esc(name) + '</span><span class="verdict">' + esc(v.title) +
      '</span><span class="why">' + esc(v.why) + '</span></span>' + (this._show.size ? '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="var(--sl-ink2)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M6 9l6 6 6-6"/></svg>' : '');
    if (head !== this._headHtml) this._head.innerHTML = this._headHtml = head;
    this._body.hidden = !open;
    if (!open) { this._tip(); this._body.innerHTML = this._bodyHtml = ''; return; }
    const parts = {timeline: '_timeline', ping: '_pingChart', throughput: '_throughput', power: '_powerChart', alerts: '_alerts', status: '_footer'};
    const body = Object.keys(PARTS).filter(p => this._show.has(p)).map(p => this[parts[p]](s)).join('');
    if (body === this._bodyHtml) return;
    /* A redraw keeps the focused or hovered mark. */
    const tipKey = this._tipEl && this._body.querySelector('.hit:hover')?.dataset.k, focusKey = this.shadowRoot.activeElement?.dataset?.k;
    this._tip();
    this._body.innerHTML = this._bodyHtml = body;
    const find = k => [...this._body.querySelectorAll('.hit')].find(e => e.dataset.k === k);
    if (focusKey) find(focusKey)?.focus({preventScroll: true});
    else if (tipKey) this._tip(find(tipKey));
  }

  /* Labeled times on the shared axis, at round local times. */
  _times(s) {
    const steps = [15, 30, 60, 120, 180, 360, 720, 1440, 2880], step = steps.find(m => s.span / 60 / m <= 5) || 2880, out = [];
    for (let t = Math.ceil(s.start / 900) * 900; t < s.end; t += 900) {
      const d = new Date(t * 1000), minute = d.getHours() * 60 + d.getMinutes();
      if (step < 2880 ? minute % step : minute || Math.round((t - d.getTimezoneOffset() * 60) / 86400) % 2) continue;
      out.push([t, this._date(t, step >= 1440 ? {month: 'short', day: 'numeric'} : step >= 60 && !d.getMinutes() ? {hour: 'numeric'} : {hour: 'numeric', minute: '2-digit'})]);
    }
    return out;
  }

  _x(s, t) { return +(X0 + (Math.max(s.start, Math.min(s.end, t)) - s.start) / s.span * (X1 - X0)).toFixed(2); }

  _axis(s, y) {
    return this._times(s).map(([t, label]) => {
      const x = this._x(s, t);
      return '<text x="' + x + '" y="' + y + '" text-anchor="' + (x > X1 - 18 ? 'end' : x < X0 + 18 ? 'start' : 'middle') + '">' + esc(label) + '</text>';
    }).join('');
  }

  /* Behind every chart: time lines, and the periods without a connection. */
  _back(s, y, h) {
    let g = this._times(s).map(([t]) => '<line x1="' + this._x(s, t) + '" x2="' + this._x(s, t) + '" y1="' + y + '" y2="' + (y + h) + '" stroke="var(--sl-grid)"/>').join('');
    for (const p of s.periods) {
      if (online(p.status)) continue;
      const bad = p.status === 'disconnected', x = this._x(s, p.from), w = Math.max(1.5, this._x(s, p.to === s.now ? s.end : p.to) - x);
      g += '<rect x="' + Math.min(x, X1 - w) + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + (bad ? STATUS.disconnected[1] : 'var(--sl-grid)') + '" fill-opacity="' + (bad ? 0.28 : 0.5) + '"/>';
      if (p.status === 'nodata' && w > 60 && h > 40) g += '<text x="' + (x + w / 2) + '" y="' + (y + h / 2 + 4) + '" text-anchor="middle">No data</text>';
    }
    return g;
  }

  _hits(s, key, entity, y, h, tip) {
    const w = (X1 - X0) / s.slots, day = s.span > 24 * HOUR ? {weekday: 'short'} : {}, time = {hour: 'numeric', minute: '2-digit'};
    let g = '';
    for (let i = 0; i < s.slots; i++) {
      const from = s.start + i * s.size, to = from + s.size;
      const text = esc(this._date(from, {...day, ...time}) + ' to ' + this._date(to, time) + '\n' + tip(from, to));
      g += '<rect class="hit" role="button" tabindex="' + (i === s.slots - 1 ? 0 : -1) + '" x="' + (X0 + i * w).toFixed(2) + '" y="' + y + '" width="' + w.toFixed(2) + '" height="' + h +
        '" data-k="' + key + i + '" data-e="' + esc(this._model.ent[entity]) + '" data-t="' + text + '" aria-label="' + text + '"/>';
    }
    return '<g>' + g + '</g>';
  }

  /* Average line with a min-max band.  Missing statistics leave a gap. */
  _line(s, rows, y, c) {
    const step = this._hist.step, runs = [];
    rows.forEach((r, i) => {
      if (!i || r.t - rows[i - 1].t > step * 1.5) runs.push([]);
      runs[runs.length - 1].push(r);
    });
    const at = (r, k) => this._x(s, r.t + step / 2) + ' ' + y(r[k]).toFixed(1);
    return runs.map(q => '<path fill="' + c + '" fill-opacity=".22" d="M' + q.map(r => at(r, 'max')).join('L') + 'L' + [...q].reverse().map(r => at(r, 'min')).join('L') + 'z"/>' +
      '<path fill="none" stroke="' + c + '" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" d="M' + q.map(r => at(r, 'mean')).join('L') + (q.length === 1 ? 'h.01' : '') + '"/>').join('');
  }

  _in(rows, from, to) { return (rows || []).filter(r => r.t + this._hist.step / 2 >= from && r.t + this._hist.step / 2 < to); }

  /* Mean, minimum and maximum of some statistics, as text. */
  _spread(q) { return [avg(q.map(r => r.mean)), Math.min(...q.map(r => r.min)), Math.max(...q.map(r => r.max))].map(v => this._n(round(v))); }

  /* What to show in place of a chart that has nothing to draw. */
  _missing(rows) {
    if (!this._hist) return note('Loading history…');
    if (this._hist.chartsError) return note('Statistics are not available: ' + this._hist.chartsError);
    return rows.some(r => r?.length) ? '' : note('No statistics for this time range.');
  }

  _timeline(s) {
    if (!this._model.ent.connection) return '';
    const head = meta => heading('', 'Connection', esc(meta));
    if (!this._hist) return head('') + note('Loading history…');
    if (this._hist.statesError) return head('') + note('History is not available: ' + this._hist.statesError);
    const total = status => s.periods.filter(p => p.status === status).reduce((t, p) => t + p.to - p.from, 0), down = total('disconnected'), lost = total('nodata');
    /* An outage can change its reason on the way. */
    const count = s.periods.filter((p, i) => p.status === 'disconnected' && s.periods[i - 1]?.status !== 'disconnected').length;
    const meta = [count ? duration(down) + ' down, ' + plural(count, 'outage') : lost ? '' : 'No downtime', lost >= 1 ? 'no data for ' + duration(lost) : ''].filter(Boolean).join(', ') || 'No downtime';
    const y = 16, h = 20;
    let g = '';
    /* Short periods are drawn last and wider than they were, so they stay visible. */
    for (const p of [...s.periods].sort((a, b) => (b.to - b.from) - (a.to - a.from))) {
      const [, c, o] = STATUS[p.status], from = this._x(s, p.from), w = Math.max(2, this._x(s, p.to === s.now ? s.end : p.to) - from), x = Math.min(from, X1 - w);
      const box = '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="';
      g += (o < 1 ? box + 'var(--sl-bg)"/>' : '') + box + c + '" fill-opacity="' + o + '"/>';
    }
    let last = -Infinity;
    for (const t of s.restarts) {
      const x = this._x(s, t), right = x > X1 - 50;
      g += '<path d="M' + x + ' ' + (y - 1) + 'l-4 -6h8z" fill="var(--sl-ink2)"/>';
      if (x - last > 60) g += '<text x="' + (x + (right ? -8 : 8)) + '" y="' + (y - 4) + '"' + (right ? ' text-anchor="end"' : '') + '>Restart</text>';
      last = x;
    }
    g += this._axis(s, y + h + 14) + this._hits(s, 't', 'connection', y, h, (a, b) => {
      const q = s.periods.filter(p => p.to > a && p.from < b), boots = s.restarts.filter(t => t >= a && t < b);
      return (q.length === 1 ? capital(STATUS[q[0].status][0]) + (q[0].reason ? ', ' + q[0].reason : '')
        : q.filter(p => p.status !== 'connected').slice(0, 5).map(p => STATUS[p.status][0] + ' ' + duration(Math.min(b, p.to) - Math.max(a, p.from)) + (p.reason ? ', ' + p.reason : '')).join('\n') || 'Connected') +
        boots.map(t => '\nRestarted at ' + this._date(t, {hour: 'numeric', minute: '2-digit'})).join('');
    });
    const used = Object.keys(STATUS).filter(k => s.periods.some(p => p.status === k));
    return head(capital(meta)) + plot(y + h + 18, 'Connection timeline', g) +
      '<div class="key">' + used.map(k => '<span>' + dot(STATUS[k][1], STATUS[k][2]) + STATUS[k][0] + '</span>').join('') + '</div>';
  }

  _pingChart(s) {
    const {ping, ping_drop_rate: drops} = s.series, l = this._limits;
    if (!ping) return '';
    const meta = [s.ping === null ? '' : Math.round(s.ping) + ' ms', s.drops === null ? '' : this._n(round(s.drops)) + '% dropped'].filter(Boolean).join(', ') || 'No recent data';
    const head = heading('var(--sl-ping)', 'Ping (ms)', esc(this._hist ? meta : '')), missing = this._missing([ping, drops]);
    if (missing) return head + missing;
    const H = 64, D = 26, dy = 8 + H + 26, top = nice(Math.max(100, l.ping_watch, ...ping.map(r => r.max))), y = v => 8 + H - v / top * H;
    let g = this._back(s, 8, H) + hline(y(top), this._n(top)) + hline(y(0), 0) + limitLine(y(l.ping_watch), 'Watch ' + this._n(l.ping_watch) + ' ms') + this._line(s, ping, y, 'var(--sl-ping)');
    if (drops) {
      const bins = Array.from({length: s.slots}, (_, i) => this._in(drops, s.start + i * s.size, s.start + (i + 1) * s.size)).map(q => (q.length ? avg(q.map(r => r.mean)) : null));
      const most = nice(Math.max(1, ...bins)), w = (X1 - X0) / s.slots;
      g += this._back(s, dy, D) + '<circle cx="' + (X0 + 5) + '" cy="' + (dy - 9) + '" r="4" fill="var(--sl-drops)"/><text x="' + (X0 + 13) + '" y="' + (dy - 5) + '">Drops (%)</text>' + hline(dy + D, 0) + tick(dy + 2, this._n(most));
      bins.forEach((v, i) => {
        if (v === null) return;
        const h = Math.max(1, v / most * D), r = Math.min(2, h);
        g += '<path fill="var(--sl-drops)" d="M' + (X0 + i * w + 1).toFixed(2) + ' ' + (dy + D) + 'v' + -(h - r) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (w - 2 - 2 * r).toFixed(2) + 'q' + r + ' 0 ' + r + ' ' + r + 'v' + (h - r) + 'z"/>';
      });
    }
    const bottom = drops ? dy + D : 8 + H;
    g += this._hits(s, 'p', 'ping', 8, bottom - 8, (a, b) => {
      const p = this._in(ping, a, b), d = this._in(drops, a, b), t = this._spread(p);
      return (p.length ? 'Ping ' + t[0] + ' ms (' + t[1] + ' to ' + t[2] + ')' : 'No ping data') + (d.length ? '\nDrops ' + this._n(round(avg(d.map(r => r.mean)))) + '%' : p.length && drops ? '\nDrops not measured during an outage' : '');
    });
    return head + plot(bottom + 6, 'Ping and drops', g);
  }

  /* Upload has its own scale, or it would be a flat line. */
  _throughput(s) {
    const {downlink_throughput: down, uplink_throughput: up} = s.series;
    if (!down || !up) return '';
    const head = heading('', 'Throughput (Mbit/s)', dot('var(--sl-download)') + 'Download &nbsp; ' + dot('var(--sl-upload)') + 'Upload'), missing = this._missing([down, up]);
    if (missing) return head + missing;
    const D = 62, U = 30, mid = 8 + D, d = nice(Math.max(10, ...down.map(r => r.max))), u = nice(Math.max(5, ...up.map(r => r.max)));
    const g = this._back(s, 8, D + U) + hline(8, this._n(d)) + hline(mid + U, this._n(u)) + this._line(s, down, v => mid - v / d * D, 'var(--sl-download)') + this._line(s, up, v => mid + v / u * U, 'var(--sl-upload)') +
      '<line x1="' + X0 + '" x2="' + X1 + '" y1="' + mid + '" y2="' + mid + '" stroke="var(--sl-ink2)" stroke-opacity=".6"/>' + tick(mid, 0) +
      this._hits(s, 'd', 'downlink_throughput', 8, D + U, (a, b) => {
        const text = (name, q) => { const t = this._spread(q); return q.length ? name + ' ' + t[0] + ' Mbit/s (up to ' + t[2] + ')' : ''; };
        return [text('Download', this._in(down, a, b)), text('Upload', this._in(up, a, b))].filter(Boolean).join('\n') || 'No data';
      });
    return head + plot(mid + U + 8, 'Throughput', g);
  }

  _powerChart(s) {
    const rows = s.series.power;
    if (!rows) return '';
    const missing = this._missing([rows]), head = heading('var(--sl-power)', 'Power (W)', missing ? '' : Math.round(avg(rows.map(r => r.mean))) + ' W average');
    if (missing) return head + missing;
    const H = 56, top = nice(Math.max(50, ...rows.map(r => r.max))), y = v => 8 + H - v / top * H;
    const g = this._back(s, 8, H) + hline(y(top), this._n(top)) + hline(y(0), 0) + this._line(s, rows, y, 'var(--sl-power)') + this._axis(s, 8 + H + 16) +
      this._hits(s, 'w', 'power', 8, H, (a, b) => { const q = this._in(rows, a, b), t = this._spread(q); return q.length ? t[0] + ' W (' + t[1] + ' to ' + t[2] + ')' : 'No data'; });
    return head + plot(H + 28, 'Power', g);
  }

  _alerts(s) {
    const word = {1: 'Watch', 2: 'Problem', 3: 'Info'};
    return heading('', 'Alerts', '') + (s.alerts.length ? '<ul>' + s.alerts.map(([level, text]) => '<li>' + dot(LEVEL[level]) + text + ' <span>' + word[level] + '</span></li>').join('') + '</ul>'
      : note(s.status === 'nodata' && this._model.ent.connection ? 'Unknown without data from the dish' : 'No active alerts'));
  }

  _footer(s) {
    const items = [], boot = Date.parse(this._state('last_boot_time')?.state) / 1000;
    const add = (name, v, unit, digits = 0) => { if (ok(v)) items.push([name, this._n(+v.toFixed(digits)) + unit]); };
    if (ok(boot)) {
      const h = Math.max(0, (s.now - boot) / HOUR);
      items.push(['Up', h < 1 ? duration(h * HOUR) : h < 48 ? plural(Math.floor(h), 'hour') : plural(Math.floor(h / 24), 'day')]);
    }
    const watts = this._state('power');
    add('Power now', num(watts?.state), ' ' + (watts?.attributes?.unit_of_measurement || 'W'), watts?.attributes?.unit_of_measurement === 'kW' ? 3 : 0);
    add('Downloaded', s.totals.download, ' GB', 1);
    add('Uploaded', s.totals.upload, ' GB', 1);
    add('Energy', s.totals.energy, ' kWh', 2);
    add('Sky obstructed', s.obstruction, '%', 2);
    add('GPS satellites', this._value('gps_satellites'), '');
    add('Signal quality', this._value('signal_quality'), '%');
    add('Azimuth', this._value('azimuth'), '°');
    add('Elevation', this._value('elevation'), '°');
    return items.length ? '<div class="foot">' + items.map(([k, v]) => '<span>' + k + ' <b>' + esc(v) + '</b></span>').join('') + '</div>' : '';
  }
}

if (!customElements.get(TYPE)) customElements.define(TYPE, StarlinkHealthCard);
window.customCards = window.customCards || [];
if (!window.customCards.some(c => c.type === TYPE)) {
  window.customCards.push({type: TYPE, name: 'Starlink Health', description: 'Connection health, outages, ping, throughput and power for a Starlink dish', preview: true});
}
console.info('starlink-health-card ' + VERSION);
})();
