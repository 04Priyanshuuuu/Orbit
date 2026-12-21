import { taskStripSize } from '../renderer/src/widgetDimensions';
import { rollDay, snapshot } from '../renderer/src/streaks';
import { randomUUID } from 'node:crypto';
import { nativeWidget } from './nativeWidget';
import { app, BrowserWindow, globalShortcut, ipcMain, Menu, Notification, screen, shell } from 'electron';
import { spawn, ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import fs from 'node:fs';

app.setName('Orbit');

function syncWindowsStartup(enabled: boolean) {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  // Portable builds run a temporary copy. Only the outer launcher survives exit.
  // Reuse the v0.3.0 value name so an upgrade replaces the stale Temp entry.
  app.setLoginItemSettings({
    name: 'electron.app.Orbit',
    path: '"' + (process.env.PORTABLE_EXECUTABLE_FILE || process.execPath) + '"',
    openAtLogin: enabled
  });
}

type TaskDraft = {
  title: string;
  time?: string;
  startTime?: string;
  endTime?: string;
  daily: boolean;
  listId?: string;
  recurrence?: TaskRecurrence;
};
type TaskUpdatePatch = {
  title: string;
  startTime?: string;
  endTime?: string;
  recurrence: TaskRecurrence;
};
type SettingsPatch = Partial<OrbitData['settings']>;

const isValidClockTime = (value: string) => {
  const match = value.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
};

const MIN_ORB_SIZE = 48;
const MEDIUM_ORB_SIZE = 116;
const SIZE_STEP_PX = 4;

const displayDefaults = {
  theme: 'glass',
  taskSeconds: 4, orbSeconds: 4, orbDisplay: 'both', slideEffect: 'slide',
  pauseOnHover: false, stripFontSize: 13
} as const;

function displaySettings(raw: SettingsPatch) {
  const valid = (value: number | undefined, min: number, max: number, fallback: number) =>
    typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : fallback;
  return {
    theme: raw.theme === 'colorful' || raw.theme === 'blend' || raw.theme === 'minimalist' ? raw.theme : displayDefaults.theme,
    taskSeconds: valid(raw.taskSeconds, 1, 3600, displayDefaults.taskSeconds),
    orbSeconds: valid(raw.orbSeconds, 1, 3600, displayDefaults.orbSeconds),
    stripFontSize: valid(raw.stripFontSize, 11, 20, displayDefaults.stripFontSize),
    orbDisplay: raw.orbDisplay === 'percent' || raw.orbDisplay === 'streak' ? raw.orbDisplay : displayDefaults.orbDisplay,
    slideEffect: raw.slideEffect === 'fade' || raw.slideEffect === 'none' ? raw.slideEffect : displayDefaults.slideEffect,
    pauseOnHover: raw.pauseOnHover === true
  } satisfies Partial<OrbitSettings>;
}

const defaultSettings: OrbitData['settings'] = {
  widgetX: 100,
  widgetY: 120,
  ...displayDefaults,
  taskStrip: false,
  widgetSize: 'medium',
  customOrbSize: MEDIUM_ORB_SIZE,
  widgetOpacity: 78,
  showProgressRing: true,
  showWidgetAnalytics: true,
  alwaysOnTop: process.platform !== 'win32',
  desktopOnly: process.platform === 'win32',
  desktopModeInitialized: true,
  rememberPosition: true,
  startWithWindows: false,
  defaultTimerMinutes: 25,
  timerSound: true
};
const initialData: OrbitData = {
  lists: [{ id: 'daily', name: 'Daily' }],
  tasks: [],
  completions: {},
  history: {},
  settings: defaultSettings,
  timer: {
    mode: 'focus',
    durationSeconds: 25 * 60,
    remainingSeconds: 25 * 60,
    elapsedSeconds: 0,
    endAt: null,
    startedAt: null,
    running: false
  }
};

let widget: BrowserWindow | null = null;
let dashboard: BrowserWindow | null = null;
let expanded = false;
let panelPinned = false;
let orbHiddenWhilePinned = false;
let userHiddenViaShortcut = false;
let shortcutRevealActive = false;
let desktopPinWorker: ChildProcess | null = null;
let desktopWidgetVisibilityGuard: NodeJS.Timeout | null = null;
let isAttachedToDesktop = false;
let desktopAttachPending = false;
let expandedPlacement: WidgetData['placement'] = {
  panelRight: true,
  orbX: 0,
  orbY: 0,
  orbSize: MEDIUM_ORB_SIZE,
  panelY: 0,
  panelWidth: 390,
  panelHeight: 560,
  windowWidth: 518,
  windowHeight: 560
};
let pendingExpandedBounds: Electron.Rectangle | null = null;
let pendingCollapsedBounds: Electron.Rectangle | null = null;
let storedData: OrbitData;
let dragStart: { cursorX: number; cursorY: number; windowX: number; windowY: number } | null = null;
let timerInterval: NodeJS.Timeout | null = null;
let timerFinishedOnStartup = false;
let transientInteractionActive = false;

const filePath = () => join(app.getPath('userData'), 'orbit-data.json');
const backupPath = () => `${filePath()}.bak`;
const temporaryPath = () => `${filePath()}.tmp`;
const panelWidth = 390;
const panelHeight = 560;
const panelGap = 12;

function getWorkAreaForWidget() {
  if (widget && !widget.isDestroyed()) {
    return screen.getDisplayMatching(widget.getBounds()).workArea;
  }
  return screen.getDisplayNearestPoint({
    x: storedData?.settings.widgetX ?? 100,
    y: storedData?.settings.widgetY ?? 120
  }).workArea;
}

const maxOrbSize = () => Math.max(240, getWorkAreaForWidget().height);

const widgetSize = (data = storedData) => {
  const ceiling = maxOrbSize();
  if (Number.isFinite(data.settings.customOrbSize)) {
    return Math.max(MIN_ORB_SIZE, Math.min(ceiling, Math.round(data.settings.customOrbSize!)));
  }
  if (data.settings.widgetSize === 'small') return MIN_ORB_SIZE;
  if (data.settings.widgetSize === 'large') return ceiling;
  return MEDIUM_ORB_SIZE;
};

function sizeLabelForPx(px: number): OrbitData['settings']['widgetSize'] {
  if (px <= MIN_ORB_SIZE + 12) return 'small';
  if (px >= maxOrbSize() - 24) return 'large';
  return 'medium';
}

function compactSize(size = widgetSize()) {
  return storedData.settings.taskStrip ? taskStripSize : {width: size, height: size};
}

function setWidgetBoundsSafe(bounds: Electron.Rectangle) {
  if (!widget || widget.isDestroyed()) return;
  const x = Math.round(bounds.x);
  const y = Math.round(bounds.y);
  const width = Math.max(1, Math.round(bounds.width));
  const height = Math.max(1, Math.round(bounds.height));
  const target = { x, y, width, height };
  const childResized = isAttachedToDesktop && nativeWidget?.resizeChild(widget,
    { ...target, ...screen.dipToScreenPoint({x,y}) }, screen.getDisplayMatching(target).scaleFactor);
  if (!childResized) widget.setBounds(target, false);
  lastClip = "";
  clipWidget();
}

const debugLog = (...values: unknown[]) => {
  if (!app.isPackaged) console.info('[Orbit]', ...values);
};
const dateKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function isValidDateKey(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isTaskScheduledForDate(task: OrbitTask, date: string): boolean {
  if (!isValidDateKey(date)) return false;
  if (task.recurrence?.type === 'once') return task.recurrence.date === date;
  if (task.recurrence?.type === 'daily') return true;
  if (task.recurrence?.type === 'weekly') {
    const [year, month, day] = date.split('-').map(Number);
    return task.recurrence.days.includes(new Date(year, month - 1, day).getDay());
  }
  if (task.daily) return true;
  if (task.date) return task.date === date;
  return isValidDateKey(task.createdAt?.slice(0, 10)) && task.createdAt.slice(0, 10) === date;
}

function normalizeData(value: unknown): OrbitData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Orbit data must contain a JSON object.');
  }
  const input = value as Partial<OrbitData>;
  if (input.tasks !== undefined && !Array.isArray(input.tasks)) throw new Error('Orbit task data is invalid.');
  if (input.lists !== undefined && !Array.isArray(input.lists)) throw new Error('Orbit list data is invalid.');
  if (input.settings !== undefined && (!input.settings || typeof input.settings !== 'object' || Array.isArray(input.settings))) {
    throw new Error('Orbit settings data is invalid.');
  }
  if (input.completions !== undefined && (!input.completions || typeof input.completions !== 'object' || Array.isArray(input.completions))) {
    throw new Error('Orbit completion data is invalid.');
  }
  if (input.history !== undefined && (!input.history || typeof input.history !== 'object' || Array.isArray(input.history))) {
    throw new Error('Orbit daily history data is invalid.');
  }
  const rawSettings: Partial<OrbitData['settings']> = input.settings ?? {};
  const resolvedSizeLabel = ['small', 'medium', 'large'].includes(rawSettings.widgetSize ?? '')
    ? rawSettings.widgetSize!
    : defaultSettings.widgetSize;
  const fallbackPx = resolvedSizeLabel === 'small' ? MIN_ORB_SIZE : resolvedSizeLabel === 'large' ? 680 : MEDIUM_ORB_SIZE;
  const settings: OrbitData['settings'] = {
    ...defaultSettings,
    ...rawSettings,
    ...displaySettings(rawSettings),
    widgetX: Number.isFinite(rawSettings.widgetX) ? rawSettings.widgetX! : defaultSettings.widgetX,
    widgetY: Number.isFinite(rawSettings.widgetY) ? rawSettings.widgetY! : defaultSettings.widgetY,
    taskStrip: rawSettings.taskStrip === true,
    widgetSize: resolvedSizeLabel,
    customOrbSize: Number.isFinite(rawSettings.customOrbSize)
      ? Math.max(MIN_ORB_SIZE, Math.round(rawSettings.customOrbSize!))
      : fallbackPx,
    widgetOpacity: Number.isFinite(rawSettings.widgetOpacity)
      ? Math.max(35, Math.min(100, Math.round(rawSettings.widgetOpacity!)))
      : defaultSettings.widgetOpacity,
    defaultTimerMinutes: Number.isFinite(rawSettings.defaultTimerMinutes)
      ? Math.max(1, Math.min(120, Math.round(rawSettings.defaultTimerMinutes!)))
      : defaultSettings.defaultTimerMinutes,
    showProgressRing: typeof rawSettings.showProgressRing === 'boolean' ? rawSettings.showProgressRing : defaultSettings.showProgressRing,
    showWidgetAnalytics: typeof rawSettings.showWidgetAnalytics === 'boolean' ? rawSettings.showWidgetAnalytics : true,
    alwaysOnTop: typeof rawSettings.alwaysOnTop === 'boolean' ? rawSettings.alwaysOnTop : defaultSettings.alwaysOnTop,
    desktopOnly: typeof rawSettings.desktopOnly === 'boolean' ? rawSettings.desktopOnly : defaultSettings.desktopOnly,
    rememberPosition: typeof rawSettings.rememberPosition === 'boolean' ? rawSettings.rememberPosition : defaultSettings.rememberPosition,
    startWithWindows: typeof rawSettings.startWithWindows === 'boolean' ? rawSettings.startWithWindows : defaultSettings.startWithWindows,
    timerSound: typeof rawSettings.timerSound === 'boolean' ? rawSettings.timerSound : defaultSettings.timerSound
  };
  // Migrate the old development default once, then respect explicit mode changes.
  if (!app.isPackaged && process.platform === 'win32' && !rawSettings.desktopModeInitialized) {
    settings.desktopOnly = true;
    settings.desktopModeInitialized = true;
  }
  if (settings.desktopOnly) settings.alwaysOnTop = false;
  const mode = input.timer?.mode === 'stopwatch' || input.timer?.mode === 'countdown' ? input.timer.mode : 'focus';
  const durationSeconds = Number.isFinite(input.timer?.durationSeconds)
    ? Math.max(0, Math.min(86399, Math.round(input.timer!.durationSeconds)))
    : settings.defaultTimerMinutes * 60;
  const timer: OrbitData['timer'] = input.timer
    ? {
        mode,
        active: input.timer.active ?? (input.timer.running || (mode === 'stopwatch' ? input.timer.elapsedSeconds > 0 :
          input.timer.remainingSeconds > 0 && input.timer.remainingSeconds < durationSeconds)),
        pausedMs: input.timer.pausedMs,
        durationSeconds,
        remainingSeconds: Number.isFinite(input.timer.remainingSeconds)
          ? Math.max(0, Math.min(86399, Math.round(input.timer.remainingSeconds)))
          : durationSeconds,
        elapsedSeconds: Number.isFinite(input.timer.elapsedSeconds)
          ? Math.max(0, Math.round(input.timer.elapsedSeconds))
          : 0,
        endAt: typeof input.timer.endAt === 'number' ? input.timer.endAt : null,
        startedAt: typeof input.timer.startedAt === 'number' ? input.timer.startedAt : null,
        running: input.timer.running === true
      }
    : {
        mode: 'focus',
        durationSeconds,
        remainingSeconds: durationSeconds,
        elapsedSeconds: 0,
        endAt: null,
        startedAt: null,
        running: false
      };

  const tasks: OrbitTask[] = (input.tasks ?? []).map((raw, index) => {
    if (!raw || typeof raw !== 'object') throw new Error(`Orbit task ${index + 1} is invalid.`);
    const task = raw as OrbitTask & { recurrence?: TaskRecurrence };
    let recurrence: TaskRecurrence | undefined;
    if (task.recurrence?.type === 'once' && isValidDateKey(task.recurrence.date)) {
      recurrence = { type: 'once', date: task.recurrence.date };
    } else if (task.recurrence?.type === 'daily') {
      recurrence = { type: 'daily' };
    } else if (task.recurrence?.type === 'weekly' && Array.isArray(task.recurrence.days)) {
      const days = [...new Set(task.recurrence.days.filter(day =>
        Number.isInteger(day) && day >= 0 && day <= 6
      ))];
      if (days.length) recurrence = { type: 'weekly', days };
    }
    if (!recurrence) {
      if (task.daily === true) recurrence = { type: 'daily' };
      else if (isValidDateKey(task.date)) recurrence = { type: 'once', date: task.date };
      else if (isValidDateKey(task.createdAt?.slice(0, 10))) {
        recurrence = { type: 'once', date: task.createdAt.slice(0, 10) };
      } else recurrence = { type: 'once', date: dateKey() };
    }
    return {
      ...task,
      recurrence,
      daily: recurrence.type === 'daily',
      date: recurrence.type === 'once' ? recurrence.date : task.date
    };
  });
  const completions = input.completions && typeof input.completions === 'object' ? input.completions : {};
  const history: OrbitData['history'] = {};
  for (const [key, record] of Object.entries(input.history ?? {})) {
    if (!record || typeof record !== 'object' || !Number.isFinite(record.totalTasks) ||
      !Number.isFinite(record.completedTasks) || !Number.isFinite(record.percentage)) {
      throw new Error(`Orbit daily history entry for ${key} is invalid.`);
    }
    history[key] = {
      totalTasks: Math.max(0, Math.round(record.totalTasks)),
      completedTasks: Math.max(0, Math.round(record.completedTasks)),
      percentage: Math.max(0, Math.min(100, Math.round(record.percentage))),
      ...(Array.isArray(record.taskIds)
        ? { taskIds: [...new Set(record.taskIds.filter((id): id is string => typeof id === 'string'))] }
        : {})
    };
  }
  for (const key of Object.keys(completions)) {
    history[key] ??= snapshot({tasks,completions},key);
  }
  const normalizedLists = (input.lists ?? structuredClone(initialData.lists)).filter(
    (list): list is { id: string; name: string } =>
      Boolean(list && typeof list.id === 'string' && typeof list.name === 'string' && list.name.trim())
  );
  for (const list of normalizedLists) if (list.id === 'daily') list.name = 'Daily';
  if (!normalizedLists.some(list => list.id === 'daily')) {
    normalizedLists.unshift({ id: 'daily', name: 'Daily' });
  }
  return {
    trash: Array.isArray(input.trash) ? input.trash : [],
    lists: normalizedLists,
    tasks,
    completions,
    history,
    settings,
    timer
  };
}

const undoableDeletes = new Set<string>();

function saveDeleted(tasks: OrbitTask[], index: number, list?: OrbitList) {
  const ids = new Set(tasks.map(task => task.id));
  const completions: DeletedItem['completions'] = {};
  for (const [date, entries] of Object.entries(storedData.completions)) {
    for (const id of ids) {
      if (id in entries) (completions[date] ??= {})[id] = entries[id];
    }
  }
  const id = randomUUID();
  (storedData.trash ??= []).unshift({id, tasks, index, list, completions});
  undoableDeletes.add(id);
}

// Reserve deleted items' colors too, so undo and reordering keep each identity.
function assignColors(items: { colorIndex?: number }[]) {
  const used = new Set(items.map(item => item.colorIndex));
  let next = 0;
  for (const item of items) {
    if (Number.isSafeInteger(item.colorIndex)) continue;
    while (used.has(next)) next++;
    item.colorIndex = next++;
  }
}

function persistData() {
  const trash = storedData.trash ?? [];
  assignColors([...storedData.lists, ...trash.flatMap(item => item.list ? [item.list] : [])]);
  assignColors([...storedData.tasks, ...trash.flatMap(item => item.tasks)]);
  const path = filePath();
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  const temp = temporaryPath();
  const contents = JSON.stringify(storedData, null, 2);
  const fd = fs.openSync(temp, 'w');
  try {
    fs.writeFileSync(fd, contents, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  normalizeData(JSON.parse(fs.readFileSync(temp, 'utf8')));
  if (fs.existsSync(path)) {
    const backupTemp = `${backupPath()}.tmp`;
    fs.copyFileSync(path, backupTemp);
    normalizeData(JSON.parse(fs.readFileSync(backupTemp, 'utf8')));
    fs.renameSync(backupTemp, backupPath());
  }
  fs.renameSync(temp, path);
}

function loadData() {
  const path = filePath();
  if (!fs.existsSync(path) && fs.existsSync(backupPath())) {
    storedData = normalizeData(JSON.parse(fs.readFileSync(backupPath(), 'utf8')));
    persistData();
    return;
  }
  if (!fs.existsSync(path)) {
    storedData = structuredClone(initialData);
    persistData();
    return;
  }
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(path, 'utf8'));
    storedData = normalizeData(parsed);
    if (JSON.stringify(parsed) !== JSON.stringify(storedData)) persistData();
  } catch (error) {
    try {
      if (!fs.existsSync(backupPath())) throw error;
      storedData = normalizeData(JSON.parse(fs.readFileSync(backupPath(), 'utf8')));
      fs.renameSync(path, `${path}.corrupt-${Date.now()}`);
      persistData();
      console.warn(`Recovered Orbit data from ${backupPath()}; the invalid file was preserved.`, error);
    } catch (backupError) {
      console.error(`Unable to load Orbit data at ${path}. Existing files were left untouched.`, backupError);
      throw backupError;
    }
  }
}

function getTodayTasks(data = storedData) {
  const key = dateKey();
  const tasks = data.tasks.filter(task => task.listId === 'daily' && isTaskScheduledForDate(task, key));
  return [...new Map(tasks.map(task => [task.id, task])).values()];
}

function updateDailyHistory(key: string) {
  storedData.history[key] = snapshot(storedData, key);
}

function widgetPayload(): WidgetData {
  const todayTasks = getTodayTasks();
  const completed = todayTasks.filter(task => storedData.completions[dateKey()]?.[task.id] === true).length;
  return {
    ...storedData,
    percent: todayTasks.length ? Math.round(completed / todayTasks.length * 100) : 0,
    history: storedData.history,
    completions: storedData.completions,
    settings: storedData.settings,
    timer: currentTimer(),
    expanded,
    pinned: panelPinned,
    orbHidden: orbHiddenWhilePinned,
    placement: {
      ...expandedPlacement,
      orbSize: widgetSize()
    }
  };
}

function currentTimer(): OrbitData['timer'] {
  if (storedData.timer.mode === 'stopwatch') {
    if (!storedData.timer.running || !storedData.timer.startedAt) return storedData.timer;
    const elapsedSeconds = Math.min(86399, Math.max(0, Math.floor((Date.now() - storedData.timer.startedAt) / 1000)));
    return { ...storedData.timer, elapsedSeconds, running: true };
  }
  if (!storedData.timer.running || !storedData.timer.endAt) return storedData.timer;
  const remainingSeconds = Math.max(0, Math.ceil((storedData.timer.endAt - Date.now()) / 1000));
  return { ...storedData.timer, remainingSeconds, running: remainingSeconds > 0 };
}

let lastClip = '';
function clipWidget() {
  if (!nativeWidget || !widget || widget.isDestroyed()) return;
  const scale = screen.getDisplayMatching(widget.getBounds()).scaleFactor;
  const panel = expanded ? expandedPlacement : null;
  const key = JSON.stringify([scale, compactSize(), panel, orbHiddenWhilePinned]);
  if (key === lastClip) return;
  if (nativeWidget.clip(widget, scale, compactSize(), panel, orbHiddenWhilePinned)) lastClip = key;
}

function sendWidgetData() {
  clipWidget();
  if (widget && !widget.isDestroyed()) widget.webContents.send('orbit:widget-data', widgetPayload());
}

function sendTimerData() {
  const timer = currentTimer();
  sendWidgetData();
  dashboard?.webContents.send('orbit:timer-data', timer);
}

function broadcastDataChanged() {
  sendWidgetData();
  dashboard?.webContents.send('orbit:data-changed');
}

function loadRenderer(target: BrowserWindow, hash: string) {
  const devUrl = process.env.ELECTRON_RENDERER_URL;
  const rendererPath = join(__dirname, '../renderer/index.html');
  const load = devUrl
    ? (() => {
        const url = new URL(devUrl);
        url.hash = hash;
        debugLog(`Loading ${hash} renderer from ${url.toString()}`);
        return target.loadURL(url.toString());
      })()
    : (() => {
        debugLog(`Loading ${hash} renderer from ${rendererPath}`);
        return target.loadFile(rendererPath, { hash });
      })();
  void load.then(async () => {
    if (app.isPackaged || target.isDestroyed()) return;
    await new Promise(resolve => setTimeout(resolve, 1500));
    if (target.isDestroyed()) return;
  }).catch(error => console.error(`Unable to load or inspect the Orbit ${hash} window.`, error));
}

function clampBounds(x: number, y: number, width: number, height: number) {
  const display = screen.getDisplayMatching({ x, y, width, height });
  const { workArea } = display;
  return {
    x: Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - width)),
    y: Math.max(workArea.y, Math.min(y, workArea.y + workArea.height - height))
  };
}

function persistPosition() {
  if (!storedData.settings.rememberPosition || !widget || widget.isDestroyed()) return;
  const [windowX, windowY] = widget.getPosition();
  const widgetX = windowX + (expanded ? expandedPlacement.orbX : 0);
  const widgetY = windowY + (expanded ? expandedPlacement.orbY : 0);
  if (widgetX === storedData.settings.widgetX && widgetY === storedData.settings.widgetY) return;
  storedData.settings = { ...storedData.settings, widgetX, widgetY };
  persistData();
}

function getExpandedBounds(circleX: number, circleY: number, size: number): Electron.Rectangle {
  const {width, height} = compactSize(size);
  const display = screen.getDisplayNearestPoint({ x: circleX + width / 2, y: circleY + height / 2 });
  const { workArea } = display;
  const rightSpace = Math.max(0, workArea.x + workArea.width - circleX - width);
  const leftSpace = Math.max(0, circleX - workArea.x);
  const panelWidth = storedData.settings.panelWidth ?? 390;
  const panelHeight = storedData.settings.panelHeight ?? 560;
  const panelRight = expanded && (expandedPlacement.panelRight ? rightSpace : leftSpace) >= 320 + panelGap
    ? expandedPlacement.panelRight : rightSpace >= panelWidth + panelGap || rightSpace >= leftSpace;
  const availableSideSpace = panelRight ? rightSpace : leftSpace;
  const actualPanelWidth = Math.min(panelWidth, Math.max(0, availableSideSpace - panelGap));
  const actualPanelHeight = Math.min(panelHeight, workArea.height);
  const windowWidth = actualPanelWidth + panelGap + width;
  const windowHeight = Math.max(actualPanelHeight, height);
  const orbX = panelRight ? 0 : actualPanelWidth + panelGap;
  const clampedCircleY = Math.max(workArea.y, Math.min(circleY, workArea.y + workArea.height - height));
  const desiredX = panelRight ? circleX : circleX - windowWidth + width;
  const desiredY = clampedCircleY - Math.round((windowHeight - height) / 2);
  const bounds = {
    x: Math.max(workArea.x, Math.min(desiredX, workArea.x + workArea.width - windowWidth)),
    y: Math.max(workArea.y, Math.min(desiredY, workArea.y + workArea.height - windowHeight))
  };
  const orbY = Math.max(0, Math.min(clampedCircleY - bounds.y, windowHeight - height));
  const panelY = Math.max(0, Math.min(Math.round((windowHeight - actualPanelHeight) / 2), windowHeight - actualPanelHeight));
  expandedPlacement = {
    panelRight,
    orbX,
    orbY,
    orbSize: size,
    panelY,
    panelWidth: actualPanelWidth,
    panelHeight: actualPanelHeight,
    windowWidth,
    windowHeight
  };
  return { ...bounds, width: windowWidth, height: windowHeight };
}

function stopDesktopPinWorker() {
  if (desktopPinWorker && !desktopPinWorker.killed) {
    try {
      desktopPinWorker.kill();
    } catch {}
  }
  desktopPinWorker = null;
}

function needsDesktopParent() {
  const {desktopOnly, theme} = storedData.settings;
  return desktopOnly && !shortcutRevealActive && theme !== 'minimalist' && theme !== 'blend';
}

function syncDesktopWidgetVisibilityGuard() {
  if (desktopWidgetVisibilityGuard) {
    clearInterval(desktopWidgetVisibilityGuard);
    desktopWidgetVisibilityGuard = null;
  }
  if (!storedData.settings.desktopOnly || desktopAttachPending) return;
  const keepVisible = () => {
    if (!widget || widget.isDestroyed() || userHiddenViaShortcut || !storedData.settings.desktopOnly) return;
    if (widget.isMinimized()) widget.restore();
    if (!widget.isVisible()) widget.showInactive();
    if (isAttachedToDesktop && !shortcutRevealActive && !dragStart) nativeWidget?.keepAboveIcons(widget);
    if (!isAttachedToDesktop && !shortcutRevealActive && !dragStart && !needsDesktopParent()) {
      nativeWidget?.placeAboveDesktop(widget);
    }
  };
  keepVisible();
  desktopWidgetVisibilityGuard = setInterval(keepVisible, 700);
}

function getWidgetHwndDecimal(): string | null {
  if (!widget || widget.isDestroyed()) return null;
  const buf = widget.getNativeWindowHandle();
  if (buf.length >= 8) return buf.readBigUInt64LE(0).toString();
  if (buf.length >= 4) return String(buf.readUInt32LE(0));
  return null;
}

function moveWidgetBehindApps() {
  if (process.platform !== 'win32' || !widget || widget.isDestroyed() || !storedData.settings.desktopOnly) return;
  const hwnd = getWidgetHwndDecimal();
  if (!hwnd) return;
  const psScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class OrbitDesktopZOrder {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
}
"@
[OrbitDesktopZOrder]::SetWindowPos([IntPtr]::new(${hwnd}), [IntPtr]::new(1), 0, 0, 0, 0, 0x0001 -bor 0x0002 -bor 0x0010) | Out-Null
`;
  spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
    { windowsHide: true, stdio: 'ignore' }
  );
}

function attachWidgetToWindowsDesktop(enableDesktopPin: boolean) {
  if (process.platform !== 'win32' || !widget || widget.isDestroyed()) return;
  if (desktopPinWorker || enableDesktopPin === isAttachedToDesktop) return;
  const hwnd = getWidgetHwndDecimal();
  if (!hwnd) return;
  desktopAttachPending = true;

  const psScript = `
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class OrbitWin32 {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);
  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr FindWindowEx(IntPtr parentHandle, IntPtr childAfter, string className, string windowTitle);
  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr SetParent(IntPtr hWndChild, IntPtr hWndNewParent);
  [DllImport("user32.dll", EntryPoint = "GetWindowLongPtr", SetLastError = true)]
  public static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll", EntryPoint = "SetWindowLongPtr", SetLastError = true)]
  public static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);
  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")]
  public static extern IntPtr GetParent(IntPtr window);
  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
  [DllImport("user32.dll")]
  public static extern bool GetWindowRect(IntPtr window, out RECT rect);
  [DllImport("user32.dll")]
  public static extern bool ScreenToClient(IntPtr window, ref POINT point);
  public struct RECT { public int left, top, right, bottom; }
  public struct POINT { public int x, y; }

  public static bool Pin(IntPtr target, IntPtr parent, uint expectedPid) {
    uint pid;
    RECT rect;
    GetWindowThreadProcessId(target, out pid);
    if (pid != expectedPid || !GetWindowRect(target, out rect)) return false;
    POINT pos = new POINT { x = rect.left, y = rect.top };
    bool attach = parent != IntPtr.Zero;
    if (attach && !ScreenToClient(parent, ref pos)) return false;
    const int child = 0x40000000, popup = unchecked((int)0x80000000);
    IntPtr original = GetWindowLongPtr(target, -16);
    int style = unchecked((int)original.ToInt64());
    if (attach) SetWindowLongPtr(target, -16, new IntPtr((style | child) & ~popup));
    SetParent(target, parent);
    if (!attach) SetWindowLongPtr(target, -16, new IntPtr((style | popup) & ~child));
    if (GetParent(target) != parent) {
      SetWindowLongPtr(target, -16, original);
      return false;
    }

    // Above the icon view within Explorer, below normal application windows.
    return SetWindowPos(target, IntPtr.Zero, pos.x, pos.y, 0, 0, 0x31);
  }
}
"@

$target = [IntPtr]::new(${hwnd})
$desktop = [IntPtr]::Zero
if (${enableDesktopPin ? '$true' : '$false'}) {
  foreach ($class in @("Progman", "WorkerW")) {
    $candidate = [IntPtr]::Zero
    do {
      $candidate = [OrbitWin32]::FindWindowEx([IntPtr]::Zero, $candidate, $class, [NullString]::Value)
      if ($candidate -eq [IntPtr]::Zero) { break }
      $view = [OrbitWin32]::FindWindowEx($candidate, [IntPtr]::Zero, "SHELLDLL_DefView", [NullString]::Value)
      if ($view -ne [IntPtr]::Zero) {
        $desktop = $candidate
        break
      }
    } while ($true)
    if ($desktop -ne [IntPtr]::Zero) { break }
  }
  if ($desktop -eq [IntPtr]::Zero) { exit 2 }
}
if ([OrbitWin32]::Pin($target, $desktop, ${process.pid})) { exit 0 }
exit 1
`;

  const worker = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(psScript, 'utf16le').toString('base64')],
    { windowsHide: true, stdio: 'ignore' }
  );
  desktopPinWorker = worker;
  worker.once('error', error => console.error('Desktop helper failed', error));
  worker.once('close', code => {
    if (desktopPinWorker !== worker) return;
    desktopPinWorker = null;
    desktopAttachPending = false;
    if (!widget || widget.isDestroyed()) return;
    if (code === 0) isAttachedToDesktop = enableDesktopPin;
    if (isAttachedToDesktop) {
      const {width, height} = compactSize();
      const [x, y] = widget.getPosition();
      setWidgetBoundsSafe({x, y, width: expanded ? expandedPlacement.windowWidth : width,
        height: expanded ? expandedPlacement.windowHeight : height});
    } else {
      lastClip = '';
      clipWidget();
    }
    const requested = needsDesktopParent();
    if (requested !== enableDesktopPin) {
      applyWidgetSettings();
      return;
    }
    if (code !== 0) {
      console.warn('Desktop parenting failed', code);
      if (requested) moveWidgetBehindApps();
    }
    // Repaint the transparent surface after Windows changes the native parent.
    widget.setBackgroundColor('#00000000');
    if (!userHiddenViaShortcut) widget.showInactive();
    widget.webContents.invalidate();
    if (!requested && (shortcutRevealActive || storedData.settings.alwaysOnTop)) {
      widget.setAlwaysOnTop(true, 'screen-saver');
    }
    syncDesktopWidgetVisibilityGuard();
  });
}

function applyWidgetSettings() {
  if (!widget || widget.isDestroyed()) return;
  const desktop = storedData.settings.desktopOnly && !shortcutRevealActive;
  if (!isAttachedToDesktop) {
    widget.setAlwaysOnTop(!desktop && (shortcutRevealActive || storedData.settings.alwaysOnTop), 'screen-saver');
  }
  attachWidgetToWindowsDesktop(needsDesktopParent());
  syncDesktopWidgetVisibilityGuard();
  const size = widgetSize();
  const [x, y] = widget.getPosition();
  if (expanded) {
    const circleX = x + expandedPlacement.orbX;
    const circleY = y + expandedPlacement.orbY;
    setWidgetBoundsSafe(getExpandedBounds(circleX, circleY, size));
  } else {
    const dimensions = compactSize(size);
    const bounds = clampBounds(x, y, dimensions.width, dimensions.height);
    setWidgetBoundsSafe({ ...bounds, ...dimensions });
  }
}

function stepWidgetSize(direction: 1 | -1) {
  const currentPx = widgetSize();
  const ceiling = maxOrbSize();
  const nextPx = Math.max(MIN_ORB_SIZE, Math.min(ceiling, currentPx + direction * SIZE_STEP_PX));
  if (nextPx === currentPx) return;
  storedData.settings = {
    ...storedData.settings,
    customOrbSize: nextPx,
    widgetSize: sizeLabelForPx(nextPx)
  };
  persistData();
  applyWidgetSettings();
  broadcastDataChanged();
}

function toggleDesktopOverlayMode() {
  setWidgetDisplayMode(!storedData.settings.desktopOnly);
}

function setWidgetDisplayMode(desktopOnly: boolean) {
  if (desktopOnly && !storedData.settings.desktopOnly && widget && !widget.isDestroyed() && widget.isVisible()) {
    // Remove it from the active app straight away; it is shown again after native desktop attachment completes.
    desktopAttachPending = true;
    widget.hide();
  }
  storedData.settings = {
    ...storedData.settings,
    desktopOnly,
    alwaysOnTop: !desktopOnly
  };
  persistData();
  applyWidgetSettings();
  broadcastDataChanged();
}

function hideWidget() {
  if (!widget || widget.isDestroyed()) return;
  userHiddenViaShortcut = true;
  widget.hide();
  if (shortcutRevealActive) {
    shortcutRevealActive = false;
    applyWidgetSettings();
  }
}

function revealWidgetFromShortcut() {
  if (!widget || widget.isDestroyed()) return;
  userHiddenViaShortcut = false;
  orbHiddenWhilePinned = false;
  if (storedData.settings.desktopOnly) {
    // The shortcut is an explicit summon: temporarily lift the desktop widget above every app.
    shortcutRevealActive = true;
    widget.setAlwaysOnTop(true, 'screen-saver');
    widget.showInactive();
    widget.moveTop();
    attachWidgetToWindowsDesktop(false);
    return;
  }
  widget.showInactive();
  widget.moveTop();
  applyWidgetSettings();
  sendWidgetData();
}

function toggleTaskStrip() {
  storedData.settings.taskStrip = !storedData.settings.taskStrip;
  applyWidgetSettings();
  persistData();
  broadcastDataChanged();
}

function showWidgetContextMenu(event: Electron.IpcMainEvent) {
  if (!widget || widget.isDestroyed() || event.sender !== widget.webContents) return;
  const isDesktopWidget = storedData.settings.desktopOnly;
  Menu.buildFromTemplate([
    { label: storedData.settings.taskStrip ? 'Switch to circular orb' : 'Switch to Daily task strip',
      accelerator: 'Control+Shift+C', click: toggleTaskStrip },
    { type: 'separator' },
    {
      label: 'Always on top',
      type: 'radio',
      checked: !isDesktopWidget,
      click: () => setWidgetDisplayMode(false)
    },
    {
      label: 'Keep as widget',
      type: 'radio',
      checked: isDesktopWidget,
      click: () => setWidgetDisplayMode(true)
    },
    { type: 'separator' },
    { label: 'Settings', click: () => createDashboard(true) },
    { label: 'Hide', click: hideWidget }
  ]).popup({ window: widget });
}

function createWidget() {
  if (widget && !widget.isDestroyed()) {
    if (widget.isMinimized()) widget.restore();
    userHiddenViaShortcut = false;
    widget.showInactive();
    applyWidgetSettings();
    return;
  }
  isAttachedToDesktop = false;
  const {width, height} = compactSize();
  const position = storedData.settings.rememberPosition
    ? clampBounds(storedData.settings.widgetX, storedData.settings.widgetY, width, height)
    : clampBounds(100, 120, width, height);
  const pinOnTop = storedData.settings.alwaysOnTop && !storedData.settings.desktopOnly;
  widget = new BrowserWindow({
    title: '',
    width,
    height,
    minWidth: 1,
    minHeight: 1,
    ...position,
    show: false,
    frame: false,
    titleBarStyle: 'hidden',
    transparent: true,
    resizable: true,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    thickFrame: false,
    type: 'toolbar',
    alwaysOnTop: pinOnTop,
    skipTaskbar: true,
    hasShadow: false,
    icon: join(__dirname, '../../build/icon.png'),
    backgroundColor: '#00000000',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  lastClip = '';
  // Only the panel handles may resize this shaped window. Native edge
  // resizing would change the viewport without updating the clip or layout.
  widget.on('will-resize', event => event.preventDefault());
  widget.setMenuBarVisibility(false);
  if (pinOnTop) {
    widget.setAlwaysOnTop(true, 'screen-saver');
  }
  loadRenderer(widget, 'widget');
  widget.on('page-title-updated', (event) => {
    event.preventDefault();
  });
  let saveMove: NodeJS.Timeout | undefined;
  widget.on('move', () => {
    if (dragStart) return;
    clearTimeout(saveMove);
    saveMove = setTimeout(() => {
      if (!desktopAttachPending && widget && !widget.isDestroyed() && !widget.isMinimized()) persistPosition();
    }, 250);
  });
  widget.once('closed', () => clearTimeout(saveMove));
  widget.on('minimize', () => {
    if (!userHiddenViaShortcut && widget && !widget.isDestroyed()) {
      widget.restore();
      widget.showInactive();
    }
  });
  widget.on('hide', () => {
    if (!userHiddenViaShortcut && !desktopAttachPending && widget && !widget.isDestroyed()) {
      setTimeout(() => {
        if (!userHiddenViaShortcut && widget && !widget.isDestroyed() && !widget.isVisible()) {
          widget.showInactive();
        }
      }, 40);
    }
  });
  widget.on('blur', () => {
    setTimeout(collapseWidgetOnBlur, 120);
  });
  widget.on('closed', () => {
    persistPosition();
    isAttachedToDesktop = false;
    widget = null;
  });
  widget.webContents.on('did-finish-load', () => {
    if (!widget || widget.isDestroyed()) return;
    if (!userHiddenViaShortcut) widget.showInactive();
    sendWidgetData();
    if (!app.isPackaged && storedData.settings.desktopOnly && !isAttachedToDesktop && !desktopAttachPending) {
      const startingWidget = widget;
      startingWidget.setAlwaysOnTop(true, 'screen-saver');
      debugLog('Widget ready', startingWidget.getBounds(), 'Pinning to desktop in 5 seconds.');
      setTimeout(() => {
        if (widget === startingWidget && !startingWidget.isDestroyed()) applyWidgetSettings();
      }, 5000);
    } else {
      applyWidgetSettings();
    }
  });
}

function createDashboard(settings = false) {
  if (dashboard && !dashboard.isDestroyed()) {
    if (dashboard.isMinimized()) dashboard.restore();
    dashboard.show();
    dashboard.focus();
    if (settings) dashboard.webContents.send('orbit:show-settings');
    return;
  }
  dashboard = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 820,
    minHeight: 600,
    title: 'Orbit',
    show: true,
    transparent: false,
    icon: join(__dirname, '../../build/icon.png'),
    backgroundColor: '#06080b',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  loadRenderer(dashboard, settings ? 'settings' : 'app');
  dashboard.on('closed', () => { dashboard = null; });
  dashboard.webContents.on('did-finish-load', () => {
    dashboard?.webContents.send('orbit:data-changed');
    dashboard?.webContents.send('orbit:timer-data', currentTimer());
  });
}

function prepareWidgetExpansion() {
  if (!widget || widget.isDestroyed()) return expandedPlacement;
  if (expanded) return expandedPlacement;
  const [windowX, windowY] = widget.getPosition();
  const size = widgetSize();
  const bounds = getExpandedBounds(windowX, windowY, size);
  pendingExpandedBounds = bounds;
  return expandedPlacement;
}

function prepareWidgetCollapse() {
  pendingExpandedBounds = null;
  const size = widgetSize();
  const {width, height} = compactSize(size);
  if (!widget || widget.isDestroyed() || !expanded) {
    expandedPlacement = {
      panelRight: true,
      orbX: 0,
      orbY: 0,
      orbSize: size,
      panelY: 0,
      panelWidth,
      panelHeight,
      windowWidth: panelWidth + panelGap + width,
      windowHeight: Math.max(panelHeight, height)
    };
    return expandedPlacement;
  }
  const [windowX, windowY] = widget.getPosition();
  const x = windowX + expandedPlacement.orbX;
  const y = windowY + expandedPlacement.orbY;
  pendingCollapsedBounds = { ...clampBounds(x, y, width, height), width, height };
  return {
    panelRight: true,
    orbX: 0,
    orbY: 0,
    orbSize: size,
    panelY: 0,
    panelWidth,
    panelHeight,
    windowWidth: panelWidth + panelGap + width,
    windowHeight: Math.max(panelHeight, height)
  };
}

function applyWidgetExpansion(event: Electron.IpcMainEvent) {
  if (!widget || widget.isDestroyed() || event.sender !== widget.webContents || !pendingExpandedBounds) return;
  expanded = true;
  orbHiddenWhilePinned = false;
  pendingCollapsedBounds = null;
  if (dragStart) {
    dragStart.windowX = pendingExpandedBounds.x;
    dragStart.windowY = pendingExpandedBounds.y;
  }
  setWidgetBoundsSafe(pendingExpandedBounds);
  pendingExpandedBounds = null;
  sendWidgetData();
}

function applyWidgetCollapse(event: Electron.IpcMainEvent) {
  if (!widget || widget.isDestroyed() || event.sender !== widget.webContents) return;
  if (expanded && pendingCollapsedBounds) {
    expanded = false;
    orbHiddenWhilePinned = false;
    setWidgetBoundsSafe(pendingCollapsedBounds);
    panelPinned = false;
    transientInteractionActive = false;
    persistPosition();
  }
  pendingCollapsedBounds = null;
  pendingExpandedBounds = null;
  sendWidgetData();
}

function collapseWidgetOnBlur() {
  if (!widget || widget.isDestroyed() || !expanded || widget.isFocused()) return;
  if (panelPinned || transientInteractionActive || dragStart) return;
  pendingCollapsedBounds = null;
  const circleX = widget.getBounds().x + expandedPlacement.orbX;
  const circleY = widget.getBounds().y + expandedPlacement.orbY;
  const {width, height} = compactSize();
  const bounds = { ...clampBounds(circleX, circleY, width, height), width, height };
  expanded = false;
  orbHiddenWhilePinned = false;
  setWidgetBoundsSafe(bounds);
  transientInteractionActive = false;
  persistPosition();
  sendWidgetData();
}

function repositionExpandedWidget() {
  if (!widget || widget.isDestroyed() || !expanded) return;
  const [x, y] = widget.getPosition();
  const circleX = x + expandedPlacement.orbX;
  const circleY = y + expandedPlacement.orbY;
  setWidgetBoundsSafe(getExpandedBounds(circleX, circleY, widgetSize()));
  persistPosition();
  sendWidgetData();
}

function notifyTimerComplete(body = 'Your Orbit timer has finished.') {
  if (!Notification.isSupported()) return;
  new Notification({
    title: storedData.timer.mode === 'focus' ? 'Focus session complete' : 'Countdown complete',
    body,
    silent: !storedData.settings.timerSound
  }).show();
}

function syncTimerInterval() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
  if (!storedData.timer.running) return;
  if (storedData.timer.mode !== 'stopwatch' && !storedData.timer.endAt) return;
  if (storedData.timer.mode === 'stopwatch' && !storedData.timer.startedAt) return;

  timerInterval = setInterval(() => {
    const timer = currentTimer();
    if (timer.mode === 'stopwatch') {
      sendTimerData();
      return;
    }
    if (timer.remainingSeconds > 0) {
      sendTimerData();
      return;
    }
    storedData.timer = {
      ...storedData.timer,
      remainingSeconds: 0,
      active: false,
      endAt: null,
      running: false
    };
    persistData();
    syncTimerInterval();
    sendTimerData();
    notifyTimerComplete(timer.mode === 'focus' ? 'Focus session complete.' : 'Your Orbit countdown timer has finished.');
  }, 1000);
}

function validateRecurrence(raw: TaskRecurrence): TaskRecurrence {
  if (!raw || typeof raw !== 'object') throw new Error('Task recurrence is invalid.');
  if (raw.type === 'once') {
    if (!isValidDateKey(raw.date)) throw new Error('The task date is invalid.');
    return { type: 'once', date: raw.date };
  }
  if (raw.type === 'daily') {
    return { type: 'daily' };
  }
  if (raw.type === 'weekly' && Array.isArray(raw.days)) {
    const days = [...new Set(raw.days.filter(day => Number.isInteger(day) && day >= 0 && day <= 6))];
    if (!days.length) throw new Error('Select at least one weekday for a custom recurrence.');
    return { type: 'weekly', days };
  }
  throw new Error('Task recurrence is invalid.');
}

function registerIpc() {
  ipcMain.handle('orbit:open-author', () => shell.openExternal('https://github.com/04Priyanshuuuu'));
  ipcMain.handle('orbit:get-data', () => {
    return { ...storedData, timer: currentTimer() };
  });
  ipcMain.handle('orbit:add-task', (_event, draft: TaskDraft) => {
    if (!draft || typeof draft !== 'object') throw new Error('Task details are invalid.');
    const title = typeof draft.title === 'string' ? draft.title.trim().slice(0, 100) : '';
    if (!title) throw new Error('A task title is required.');
    const listId = typeof draft.listId === 'string' ? draft.listId : 'daily';
    if (!storedData.lists.some(list => list.id === listId)) throw new Error('The selected list does not exist.');
    const hasStartTime = draft.startTime !== undefined;
    const hasEndTime = draft.endTime !== undefined;
    if (hasStartTime !== hasEndTime) throw new Error('Both a start time and end time are required.');
    let startTime: string | undefined;
    let endTime: string | undefined;
    if (hasStartTime && hasEndTime) {
      if (typeof draft.startTime !== 'string' || typeof draft.endTime !== 'string') {
        throw new Error('Task times are invalid.');
      }
      const startMinutes = isValidClockTime(draft.startTime);
      const endMinutes = isValidClockTime(draft.endTime);
      if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
        throw new Error('The end time must be later than a valid start time.');
      }
      startTime = draft.startTime;
      endTime = draft.endTime;
    }
    let time: string | undefined;
    if (draft.time !== undefined) {
      if (typeof draft.time !== 'string' || isValidClockTime(draft.time) === null) {
        throw new Error('Task time is invalid.');
      }
      time = draft.time;
    }
    let recurrence: TaskRecurrence;
    if (draft.recurrence) {
      recurrence = validateRecurrence(draft.recurrence);
    } else if (draft.daily === true) {
      recurrence = { type: 'daily' };
    } else {
      recurrence = { type: 'once', date: dateKey() };
    }
    const task: OrbitTask = {
      id: `task-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
      listId,
      title,
      ...(time ? { time } : {}),
      ...(startTime && endTime ? { startTime, endTime } : {}),
      daily: recurrence.type === 'daily',
      date: recurrence.type === 'once' ? recurrence.date : '',
      recurrence,
      createdAt: new Date().toISOString()
    };
    storedData.tasks.push(task);
    updateDailyHistory(dateKey());
    persistData();
    broadcastDataChanged();
    return task;
  });
  ipcMain.handle('orbit:update-task', (_event, id: string, patch: TaskUpdatePatch) => {
    const task = storedData.tasks.find(item => item.id === id);
    if (!task) throw new Error('The selected task does not exist.');
    if (!patch || typeof patch !== 'object') throw new Error('Task update is invalid.');
    const title = typeof patch.title === 'string' ? patch.title.trim().slice(0, 100) : '';
    if (!title) throw new Error('A task title is required.');

    const hasStartTime = patch.startTime !== undefined && patch.startTime !== '';
    const hasEndTime = patch.endTime !== undefined && patch.endTime !== '';
    if (hasStartTime !== hasEndTime) throw new Error('Both a start time and end time are required.');

    let startTime: string | undefined;
    let endTime: string | undefined;
    if (hasStartTime && hasEndTime) {
      if (typeof patch.startTime !== 'string' || typeof patch.endTime !== 'string') {
        throw new Error('Task times are invalid.');
      }
      const startMinutes = isValidClockTime(patch.startTime);
      const endMinutes = isValidClockTime(patch.endTime);
      if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
        throw new Error('The end time must be later than a valid start time.');
      }
      startTime = patch.startTime;
      endTime = patch.endTime;
    }

    const recurrence = validateRecurrence(patch.recurrence);
    task.title = title;
    if (startTime && endTime) {
      task.startTime = startTime;
      task.endTime = endTime;
      delete task.time;
    } else {
      delete task.startTime;
      delete task.endTime;
      delete task.time;
    }
    task.recurrence = recurrence;
    task.daily = recurrence.type === 'daily';
    task.date = recurrence.type === 'once' ? recurrence.date : '';

    updateDailyHistory(dateKey());
    persistData();
    broadcastDataChanged();
    return task;
  });
  ipcMain.handle('orbit:toggle-task', (_event, id: string) => {
    if (!storedData.tasks.some(task => task.id === id)) return;
    const key = dateKey();
    storedData.completions[key] ??= {};
    storedData.completions[key][id] = !storedData.completions[key][id];
    updateDailyHistory(key);
    persistData();
    broadcastDataChanged();
  });
  ipcMain.handle('orbit:remove-task', (_event, id: string) => {
    const task = storedData.tasks.find(item => item.id === id);
    if (!task) return;
    saveDeleted([task], storedData.tasks.indexOf(task));
    for (const day of Object.values(storedData.completions)) delete day[id];
    storedData.tasks = storedData.tasks.filter(task => task.id !== id);
    updateDailyHistory(dateKey());
    persistData();
    broadcastDataChanged();
  });
  ipcMain.handle('orbit:reorder-tasks', (_event, orderedIds: string[]) => {
    if (!Array.isArray(orderedIds) || orderedIds.length < 2) return;
    const idSet = new Set(orderedIds);
    if (idSet.size !== orderedIds.length) throw new Error('Duplicate task in reorder.');
    const taskMap = new Map(storedData.tasks.map(t => [t.id, t]));
    const reorderedSubset = orderedIds.map(id => taskMap.get(id)).filter((t): t is OrbitTask => Boolean(t));
    if (reorderedSubset.length !== orderedIds.length || reorderedSubset.some(t => t.listId !== reorderedSubset[0].listId)) {
      throw new Error('Tasks changed. Please try again.');
    }
    let idx = 0;
    storedData.tasks = storedData.tasks.map(task => (idSet.has(task.id) ? reorderedSubset[idx++] ?? task : task));
    persistData();
    broadcastDataChanged();
  });
  ipcMain.on('orbit:show-widget-context-menu', showWidgetContextMenu);
  ipcMain.handle('orbit:add-list', (_event, name: string) => {
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 40) : '';
    if (!cleanName) throw new Error('A list name is required.');
    if (storedData.lists.some(list => list.name.trim().toLowerCase() === cleanName.toLowerCase())) {
      throw new Error('A list with that name already exists.');
    }
    let id: string;
    do {
      id = `list-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;
    } while (storedData.lists.some(list => list.id === id));
    const list = { id, name: cleanName };
    storedData.lists.push(list);
    persistData();
    broadcastDataChanged();
    return list;
  });
  ipcMain.handle('orbit:rename-list', (_event, id: string, name: string) => {
    if (typeof id !== 'string' || id === 'daily') {
      throw new Error('The default Daily list cannot be renamed.');
    }
    const cleanName = typeof name === 'string' ? name.trim().slice(0, 40) : '';
    if (!cleanName) throw new Error('A list name is required.');
    const target = storedData.lists.find(list => list.id === id);
    if (!target) throw new Error('The selected list does not exist.');
    if (storedData.lists.some(list => list.id !== id && list.name.trim().toLowerCase() === cleanName.toLowerCase())) {
      throw new Error('A list with that name already exists.');
    }
    target.name = cleanName;
    persistData();
    broadcastDataChanged();
    return target;
  });
  ipcMain.handle('orbit:remove-list', (_event, id: string) => {
    if (typeof id !== 'string' || id === 'daily') {
      throw new Error('The default Daily list cannot be deleted.');
    }
    if (!storedData.lists.some(list => list.id === id)) return;
    const index = storedData.lists.findIndex(list => list.id === id);
    saveDeleted(storedData.tasks.filter(task => task.listId === id), index, storedData.lists[index]);
    const removedTaskIds = new Set(
      storedData.tasks.filter(task => task.listId === id).map(task => task.id)
    );
    storedData.lists = storedData.lists.filter(list => list.id !== id);
    storedData.tasks = storedData.tasks.filter(task => task.listId !== id);
    for (const dayCompletions of Object.values(storedData.completions)) {
      for (const taskId of removedTaskIds) {
        delete dayCompletions[taskId];
      }
    }
    updateDailyHistory(dateKey());
    persistData();
    broadcastDataChanged();
  });
  function restoreItem(id: string) {
    const item = storedData.trash?.find(entry => entry.id === id);
    if (!item) throw new Error('This item is no longer in Recently deleted.');
    if (item.list) {
      const list = { ...item.list };
      while (storedData.lists.some(l => l.name.toLowerCase() === list.name.toLowerCase())) list.name += ' (restored)';
      storedData.lists.splice(item.index, 0, list);
      storedData.tasks.push(...item.tasks);
    } else {
      if (!storedData.lists.some(l => l.id === item.tasks[0].listId)) throw new Error('Restore the parent list first.');
      storedData.tasks.splice(item.index, 0, ...item.tasks);
    }
    for (const [day, values] of Object.entries(item.completions)) Object.assign(storedData.completions[day] ??= {}, values);
    storedData.trash = storedData.trash?.filter(entry => entry !== item);
    updateDailyHistory(dateKey());
    persistData();
    broadcastDataChanged();
    undoableDeletes.delete(id);
    return item.list?.id ?? item.tasks[0].listId;
  }
  ipcMain.handle('orbit:restore-item', (_event, id: string) => { restoreItem(id); });
  ipcMain.handle('orbit:undo-delete', () => {
    const latest = storedData.trash?.find(item => undoableDeletes.has(item.id));
    return latest ? restoreItem(latest.id) : null;
  });
  ipcMain.handle('orbit:reorder-lists', (_event, orderedIds: string[]) => {
    if (!Array.isArray(orderedIds) || orderedIds.length < 2) return;
    const dailyList = storedData.lists.find(l => l.id === 'daily') ?? { id: 'daily', name: 'Daily' };
    const customLists = storedData.lists.filter(l => l.id !== 'daily');
    const customMap = new Map(customLists.map(l => [l.id, l]));
    const nextCustom: OrbitList[] = [];
    for (const id of orderedIds) {
      const found = customMap.get(id);
      if (found) {
        nextCustom.push(found);
        customMap.delete(id);
      }
    }
    for (const leftover of customMap.values()) {
      nextCustom.push(leftover);
    }
    storedData.lists = [dailyList, ...nextCustom];
    persistData();
    broadcastDataChanged();
  });
  ipcMain.handle('orbit:update-settings', (_event, patch: SettingsPatch) => {
    if (!patch || typeof patch !== 'object') throw new Error('Settings update is invalid.');
    const next = { ...storedData.settings, ...patch };
    const display = displaySettings(next);
    for (const key of Object.keys(display) as (keyof typeof display)[]) {
      if (next[key] !== display[key]) throw new Error('Invalid display setting: ' + key);
    }
    if (patch.widgetSize) {
      if (!['small', 'medium', 'large'].includes(patch.widgetSize)) throw new Error('Widget size is invalid.');
      if (patch.customOrbSize === undefined) {
        next.customOrbSize = patch.widgetSize === 'small'
          ? MIN_ORB_SIZE
          : patch.widgetSize === 'large'
            ? maxOrbSize()
            : MEDIUM_ORB_SIZE;
      }
    }
    if (patch.customOrbSize !== undefined) {
      next.customOrbSize = Math.max(MIN_ORB_SIZE, Math.min(maxOrbSize(), Math.round(patch.customOrbSize)));
      next.widgetSize = sizeLabelForPx(next.customOrbSize);
    }
    if (patch.widgetOpacity !== undefined) next.widgetOpacity = Math.max(35, Math.min(100, Math.round(patch.widgetOpacity)));
    if (patch.defaultTimerMinutes !== undefined) next.defaultTimerMinutes = Math.max(1, Math.min(120, Math.round(patch.defaultTimerMinutes)));
    if (patch.desktopOnly === true) next.alwaysOnTop = false;
    if (patch.alwaysOnTop === true) next.desktopOnly = false;
    if (patch.rememberPosition === true && widget && !widget.isDestroyed()) {
      const [windowX, windowY] = widget.getPosition();
      const widgetX = windowX + (expanded ? expandedPlacement.orbX : 0);
      const widgetY = windowY + (expanded ? expandedPlacement.orbY : 0);
      next.widgetX = widgetX;
      next.widgetY = widgetY;
    }
    storedData.settings = next;
    if (patch.defaultTimerMinutes !== undefined && !storedData.timer.active && !storedData.timer.running && storedData.timer.mode === 'focus') {
      const durationSeconds = next.defaultTimerMinutes * 60;
      storedData.timer = {
        mode: 'focus',
        durationSeconds,
        remainingSeconds: durationSeconds,
        elapsedSeconds: 0,
        endAt: null,
        startedAt: null,
        running: false
      };
    }
    if (patch.startWithWindows !== undefined) syncWindowsStartup(next.startWithWindows);
    persistData();
    if (patch.theme !== undefined || Object.keys(patch).some(key => !(key in display))) applyWidgetSettings();
    broadcastDataChanged();
    return storedData.settings;
  });
  ipcMain.handle('orbit:reset-position', () => {
    const position = clampBounds(100, 120, compactSize().width, compactSize().height);
    storedData.settings = { ...storedData.settings, widgetX: position.x, widgetY: position.y };
    if (widget && !widget.isDestroyed()) {
      expanded = false;
      panelPinned = false;
      orbHiddenWhilePinned = false;
      transientInteractionActive = false;
      pendingExpandedBounds = null;
      pendingCollapsedBounds = null;
      setWidgetBoundsSafe({ ...position, ...compactSize() });
    }
    persistData();
    broadcastDataChanged();
    return true;
  });
  ipcMain.handle('orbit:reset-settings', () => {
    const position = clampBounds(100, 120, MEDIUM_ORB_SIZE, MEDIUM_ORB_SIZE);
    storedData.settings = { ...defaultSettings, widgetX: position.x, widgetY: position.y };
    storedData.timer = {
      mode: 'focus',
      durationSeconds: 25 * 60,
      remainingSeconds: 25 * 60,
      elapsedSeconds: 0,
      endAt: null,
      startedAt: null,
      running: false
    };
    syncWindowsStartup(false);
    expanded = false;
    panelPinned = false;
    orbHiddenWhilePinned = false;
    transientInteractionActive = false;
    pendingExpandedBounds = null;
    pendingCollapsedBounds = null;
    applyWidgetSettings();
    if (widget && !widget.isDestroyed()) setWidgetBoundsSafe({ ...position, ...compactSize() });
    persistData();
    syncTimerInterval();
    broadcastDataChanged();
    return storedData.settings;
  });
  ipcMain.handle('orbit:timer-set-duration', (_event, minutes: number) => {
    if (!Number.isFinite(minutes) || minutes < 1 || minutes > 120) throw new Error('Timer duration must be between 1 and 120 minutes.');
    const durationSeconds = Math.round(minutes) * 60;
    storedData.timer = {
      mode: 'focus',
      durationSeconds,
      remainingSeconds: durationSeconds,
      elapsedSeconds: 0,
      endAt: null,
      startedAt: null,
      running: false
    };
    persistData();
    syncTimerInterval();
    sendTimerData();
  });
  ipcMain.handle('orbit:timer-configure', (_event, config: { mode: OrbitTimer['mode']; durationSeconds: number }) => {
    const mode = config?.mode;
    if (!['focus','countdown','stopwatch'].includes(mode)) throw new Error('Unknown timer mode.');
    const rawDuration = Number.isFinite(config?.durationSeconds) ? Math.round(config.durationSeconds) : 0;
    if (mode !== 'stopwatch' && (rawDuration < 1 || rawDuration > 86399)) {
      throw new Error('Set at least 1 second for the countdown timer.');
    }
    const durationSeconds = Math.max(0, Math.min(86399, rawDuration));
    storedData.timer = {
      mode,
      durationSeconds,
      remainingSeconds: mode !== 'stopwatch' ? durationSeconds : 0,
      elapsedSeconds: 0,
      endAt: null,
      startedAt: null,
      running: false
    };
    persistData();
    syncTimerInterval();
    sendTimerData();
  });
  ipcMain.handle('orbit:timer-start', () => {
    const active = currentTimer();
    if (active.running) return;
    if (active.mode === 'stopwatch') {
      storedData.timer = {
        ...active,
        endAt: null,
        startedAt: Date.now() - (active.pausedMs ?? active.elapsedSeconds * 1000),
        active: true, pausedMs: undefined,
        running: true
      };
    } else {
      const remaining = active.remainingSeconds <= 0 ? Math.max(1, active.durationSeconds) : active.remainingSeconds;
      storedData.timer = {
        ...active,
        remainingSeconds: remaining,
        startedAt: null,
        endAt: Date.now() + (active.pausedMs || remaining * 1000),
        active: true, pausedMs: undefined,
        running: true
      };
    }
    persistData();
    syncTimerInterval();
    sendTimerData();
  });
  ipcMain.handle('orbit:timer-pause', () => {
    const t = storedData.timer;
    if (!t.running || !currentTimer().running) return;
    const pausedMs = t.mode === 'stopwatch' ? Date.now() - t.startedAt! : t.endAt! - Date.now();
    storedData.timer = {
      pausedMs: Math.max(0, pausedMs),
      ...currentTimer(),
      endAt: null,
      startedAt: null,
      running: false
    };
    persistData();
    syncTimerInterval();
    sendTimerData();
  });
  function resetTimer(active: boolean) {
    storedData.timer = {
      ...storedData.timer,
      active, pausedMs: undefined,
      remainingSeconds: storedData.timer.mode !== 'stopwatch' ? storedData.timer.durationSeconds : 0,
      elapsedSeconds: 0,
      endAt: null,
      startedAt: null,
      running: false
    };
    persistData();
    syncTimerInterval();
    sendTimerData();
  }
  ipcMain.handle('orbit:timer-reset', () => resetTimer(true));
  ipcMain.handle('orbit:timer-stop', () => resetTimer(false));
  ipcMain.handle('orbit:expand-widget', (event, value: boolean) => {
    if (!widget || event.sender !== widget.webContents) throw new Error('Only the widget can change its expanded state.');
    return value ? prepareWidgetExpansion() : prepareWidgetCollapse();
  });
  ipcMain.handle('orbit:set-panel-pinned', (event, pinned: boolean) => {
    if (!widget || event.sender !== widget.webContents) throw new Error('Only the widget can pin the panel.');
    panelPinned = pinned === true;
    if (!panelPinned) orbHiddenWhilePinned = false;
    sendWidgetData();
    return panelPinned;
  });
  ipcMain.on('orbit:resize-panel', (event, width: number, height: number, finish: boolean) => {
    if (!expanded || !widget || event.sender !== widget.webContents || !Number.isFinite(width) || !Number.isFinite(height)) return;
    const [x, y] = widget.getPosition();
    const anchorX = x + expandedPlacement.orbX;
    const anchorY = y + expandedPlacement.orbY;
    storedData.settings.panelWidth = Math.max(320, Math.min(1600, Math.round(width)));
    storedData.settings.panelHeight = Math.max(300, Math.min(1600, Math.round(height)));
    const bounds = getExpandedBounds(anchorX, anchorY, widgetSize());
    const area = screen.getDisplayNearestPoint({x: anchorX, y: anchorY}).workArea;
    bounds.y = Math.max(area.y, Math.min(y, area.y + area.height - bounds.height));
    expandedPlacement.orbY = Math.max(0, Math.min(anchorY - bounds.y, bounds.height - compactSize().height));
    setWidgetBoundsSafe(bounds);
    if (finish) {
      storedData.settings.panelWidth = expandedPlacement.panelWidth;
      storedData.settings.panelHeight = expandedPlacement.panelHeight;
      persistData();
    }
    sendWidgetData();
  });
  ipcMain.on('orbit:apply-widget-expansion', event => applyWidgetExpansion(event));
  ipcMain.on('orbit:apply-widget-collapse', event => applyWidgetCollapse(event));
  ipcMain.on('orbit:open-dashboard', () => {
    createDashboard();
  });
  let tracking: NodeJS.Timeout | undefined;
  let moved = false;
  function moveDrag(point: Electron.Point) {
    if (!widget || widget.isDestroyed() || !dragStart) return;
    const dx = point.x - dragStart.cursorX;
    const dy = point.y - dragStart.cursorY;
    if (!moved && Math.hypot(dx, dy) <= 4) return;
    moved = true;
    const [width, height] = widget.getSize();
    const { workArea } = screen.getDisplayNearestPoint(point);
    const x = Math.round(Math.max(workArea.x, Math.min(dragStart.windowX + dx, workArea.x + workArea.width - width)));
    const y = Math.round(Math.max(workArea.y, Math.min(dragStart.windowY + dy, workArea.y + workArea.height - height)));
    if (!isAttachedToDesktop || !nativeWidget?.move(widget, screen.dipToScreenPoint({ x, y }))) {
      widget.setPosition(x, y, false);
    }
  }
  function finishDrag() {
    clearInterval(tracking);
    tracking = undefined;
    dragStart = null;
    if (!moved || !widget || widget.isDestroyed()) return;
    moved = false;
    if (expanded) repositionExpandedWidget();
    clipWidget();
    persistPosition();
  }
  ipcMain.on('orbit:begin-widget-drag', (event, point: Electron.Point) => {
    if (!widget || event.sender !== widget.webContents || !Number.isFinite(point?.x) || !Number.isFinite(point?.y)) return;
    finishDrag();
    const [windowX, windowY] = widget.getPosition();
    dragStart = { cursorX: point.x, cursorY: point.y, windowX, windowY };
    // Chromium can lose capture when Explorer owns the desktop child.
    if (nativeWidget && nativeWidget.pressed()) {
      tracking = setInterval(() => {
        if (!widget || widget.isDestroyed()) return finishDrag();
        moveDrag(screen.getCursorScreenPoint());
        if (!nativeWidget?.pressed()) finishDrag();
      }, 16);
    }
  });
  ipcMain.on('orbit:move-widget-drag', (event, point: Electron.Point) => {
    if (widget && event.sender === widget.webContents && !tracking && Number.isFinite(point?.x) && Number.isFinite(point?.y)) moveDrag(point);
  });
  ipcMain.on('orbit:end-widget-drag', event => {
    if (!widget || event.sender !== widget.webContents) return;
    if (tracking && nativeWidget?.pressed()) return;
    if (tracking) moveDrag(screen.getCursorScreenPoint());
    finishDrag();
  });
  ipcMain.on('orbit:set-widget-transient-interaction', (event, active: boolean) => {
    if (!widget || event.sender !== widget.webContents) return;
    transientInteractionActive = active === true;
  });
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
app.on('second-instance', () => {
  if (widget && !widget.isDestroyed()) {
    if (widget.isMinimized()) widget.restore();
    userHiddenViaShortcut = false;
    widget.showInactive();
    applyWidgetSettings();
  }
});

app.whenReady().then(() => {
  if (!hasSingleInstanceLock) return;
  try {
    loadData();
    let lastDay = dateKey();
    rollDay(storedData, new Date());
    persistData();
    const rollover = setInterval(() => {
      if (dateKey() === lastDay) return;
      rollDay(storedData, new Date());
      persistData();
      lastDay = dateKey();
      broadcastDataChanged();
    }, 15000);
    app.once('will-quit', () => clearInterval(rollover));
    registerIpc();
    createWidget();
    syncWindowsStartup(storedData.settings.startWithWindows);
    if (storedData.timer.running) {
      if (storedData.timer.mode !== 'stopwatch' && storedData.timer.endAt) {
        if (currentTimer().remainingSeconds === 0) {
          storedData.timer = { ...storedData.timer, active: false, remainingSeconds: 0, endAt: null, running: false };
          persistData();
          timerFinishedOnStartup = true;
        } else {
          syncTimerInterval();
        }
      } else if (storedData.timer.mode === 'stopwatch' && storedData.timer.startedAt) {
        syncTimerInterval();
      }
    }
    sendWidgetData();

    // Global Shortcuts
    globalShortcut.register('Control+Alt+Space', () => {
      if (!widget || widget.isDestroyed()) return;
      if (expanded && panelPinned) {
        if (!widget.isVisible()) {
          userHiddenViaShortcut = false;
          widget.showInactive();
          orbHiddenWhilePinned = false;
        } else {
          orbHiddenWhilePinned = !orbHiddenWhilePinned;
        }
        sendWidgetData();
        return;
      }
      if (widget.isVisible()) {
        hideWidget();
      } else {
        revealWidgetFromShortcut();
      }
    });
    for (const [key, direction] of [['Z', 1], ['X', -1]] as const) {
      const accelerator = 'Control+Shift+' + key;
      if (!globalShortcut.register(accelerator, () => stepWidgetSize(direction))) {
        console.warn('Orbit could not register', accelerator);
      }
    }
    if (!globalShortcut.register('Control+Shift+C', toggleTaskStrip)) {
      console.warn('Orbit could not register Control+Shift+C');
    }
    globalShortcut.register('Control+Shift+Space', () => {
      toggleDesktopOverlayMode();
    });

    app.on('activate', () => createDashboard());
    app.on('window-all-closed', () => {});
    screen.on('display-metrics-changed', () => applyWidgetSettings());
    screen.on('display-removed', () => applyWidgetSettings());
    if (timerFinishedOnStartup) notifyTimerComplete();
  } catch (error) {
    console.error('Orbit failed to initialize. Existing local data was not intentionally removed.', error);
    app.quit();
  }
});

app.on('will-quit', () => {
  stopDesktopPinWorker();
  if (desktopWidgetVisibilityGuard) clearInterval(desktopWidgetVisibilityGuard);
  try {
    if (storedData) persistData();
  } catch (error) {
    console.error('Unable to persist Orbit data during shutdown.', error);
  }
  if (timerInterval) clearInterval(timerInterval);
  globalShortcut.unregisterAll();
});
