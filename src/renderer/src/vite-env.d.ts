/// <reference types="vite/client" />

declare global {
  type OrbitList = { id: string; name: string; colorIndex?: number };
  type TaskRecurrence =
    | { type: 'once'; date: string; endDate?:string }
    | { type: 'daily' }
    | { type: 'weekly'; days: number[] };
  type AlarmSound = 'Chime' | 'Pulse' | 'Ripple' | 'Custom';
  type AlarmNotice = {key:string; title:string};
  type TaskOptions = {alarm?:boolean; showDate?:boolean};
  type OrbitTask = TaskOptions & {
    lastAlarm?:string;
    colorIndex?: number;
    id: string;
    listId: string;
    title: string;
    time?: string;
    startTime?: string;
    endTime?: string;
    daily: boolean;
    date?: string;
    createdAt: string;
    recurrence?: TaskRecurrence;
  };
  type OrbitTaskDraft = TaskOptions & {
    title: string;
    time?: string;
    startTime?: string;
    endTime?: string;
    daily: boolean;
    listId?: string;
    recurrence?: TaskRecurrence;
  };
  type OrbitTaskPatch = TaskOptions & {
    title: string;
    startTime?: string;
    endTime?: string;
    recurrence: TaskRecurrence;
  };
  type OrbitSettings = {
    alarmSound?:AlarmSound;
    alarmVolume?:number; alarmDuration?:number;
    customSoundName?:string;
    panelWidth?: number;
    panelHeight?: number;
    theme: 'glass' | 'colorful' | 'blend' | 'minimalist';
    taskStrip?: boolean;
    taskSeconds: number;
    orbSeconds: number;
    orbDisplay: 'both' | 'percent' | 'streak';
    slideEffect: 'slide' | 'fade' | 'none';
    pauseOnHover: boolean;
    stripFontSize: number;
    widgetX: number;
    widgetY: number;
    widgetSize: 'small' | 'medium' | 'large';
    customOrbSize?: number;
    widgetOpacity: number;
    showProgressRing: boolean;
    showWidgetAnalytics?: boolean;
    alwaysOnTop: boolean;
    desktopOnly: boolean;
    desktopModeInitialized?: boolean;
    rememberPosition: boolean;
    startWithWindows: boolean;
    defaultTimerMinutes: number;
    timerSound: boolean;
  };
  type OrbitTimer = {
    active?: boolean;
    pausedMs?: number;
    mode: 'focus' | 'countdown' | 'stopwatch';
    durationSeconds: number;
    remainingSeconds: number;
    elapsedSeconds: number;
    endAt: number | null;
    startedAt: number | null;
    running: boolean;
  };
  type OrbitDailyHistory = {
    totalTasks: number;
    completedTasks: number;
    percentage: number;
    taskIds?: string[];
  };
  type DeletedItem = {
    id: string;
    list?: OrbitList;
    tasks: OrbitTask[];
    index: number;
    completions: Record<string, Record<string, boolean>>;
  };
  type OrbitData = {
    trash?: DeletedItem[];
    lists: OrbitList[];
    tasks: OrbitTask[];
    completions: Record<string, Record<string, boolean>>;
    history: Record<string, OrbitDailyHistory>;
    settings: OrbitSettings;
    timer: OrbitTimer;
  };
  type WidgetData = OrbitData & {
    alarmNotice?:AlarmNotice;
    percent: number;
    expanded: boolean;
    pinned?: boolean;
    orbHidden?: boolean;
    placement: {
      panelRight: boolean;
      orbX: number;
      orbY: number;
      orbSize?: number;
      panelY?: number;
      panelWidth: number;
      panelHeight: number;
      windowWidth: number;
      windowHeight: number;
    };
  };

  interface Window {
    orbit: {
      dismissAlarm:(key:string)=>void;
      loadSound:()=>Promise<Uint8Array>;
      saveSound:(bytes:Uint8Array,name:string)=>Promise<void>;
      focusEditor: () => void;
      storeBuild: boolean;
      openStartupSettings: () => Promise<void>;
      getData: () => Promise<OrbitData>;
      addTask: (draft: OrbitTaskDraft) => Promise<OrbitTask>;
      updateTask: (id: string, patch: OrbitTaskPatch) => Promise<OrbitTask>;
      toggleTask: (id: string) => Promise<void>;
      removeTask: (id: string) => Promise<void>;
      reorderTasks: (orderedIds: string[]) => Promise<void>;
      addList: (name: string) => Promise<OrbitList>;
      renameList: (id: string, name: string) => Promise<OrbitList>;
      removeList: (id: string) => Promise<void>;
      reorderLists: (orderedIds: string[]) => Promise<void>;
      updateSettings: (patch: Partial<OrbitSettings>) => Promise<OrbitSettings>;
      resetPosition: () => Promise<boolean>;
      resetSettings: () => Promise<OrbitSettings>;
      setTimerDuration: (minutes: number) => Promise<void>;
      configureTimer: (config: { mode: 'focus' | 'countdown' | 'stopwatch'; durationSeconds: number }) => Promise<void>;
      startTimer: () => Promise<void>;
      pauseTimer: () => Promise<void>;
      stopTimer: () => Promise<void>;
      resetTimer: () => Promise<void>;
      expandWidget: (value: boolean) => Promise<WidgetData['placement']>;
      setPanelPinned: (pinned: boolean) => Promise<boolean>;
      undoDelete: () => Promise<string | null>;
      restoreItem: (id: string) => Promise<void>;
      resizePanel: (width: number, height: number, finish: boolean) => void;
      applyWidgetExpansion: () => void;
      applyWidgetCollapse: () => void;
      openDashboard: () => void;
      openAuthor: () => Promise<void>;
      showWidgetContextMenu: () => void;
      beginWidgetDrag: (point: { x: number; y: number }) => void;
      moveWidgetDrag: (point: { x: number; y: number }) => void;
      endWidgetDrag: () => void;
      setWidgetTransientInteraction: (active: boolean) => void;
      onWidgetData: (callback: (data: WidgetData) => void) => () => void;
      onTimerData: (callback: (timer: OrbitTimer) => void) => () => void;
      onShowSettings: (listener: () => void) => () => void;
      onDataChanged: (callback: () => void) => () => void;
    };
  }
}

export {};
