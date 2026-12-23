import { contextBridge, ipcRenderer } from 'electron';

const orbitApi = {
  focusEditor: () => ipcRenderer.send('orbit:focus-editor'),
  storeBuild: ipcRenderer.sendSync('orbit:store-build'),
  openStartupSettings: () => ipcRenderer.invoke('orbit:startup-settings'),
  openAuthor: () => ipcRenderer.invoke('orbit:open-author'),
  undoDelete: () => ipcRenderer.invoke('orbit:undo-delete'),
  restoreItem: (id: string) => ipcRenderer.invoke('orbit:restore-item', id),
  resizePanel: (width: number, height: number, finish: boolean) => ipcRenderer.send('orbit:resize-panel', width, height, finish),
  getData: () => ipcRenderer.invoke('orbit:get-data'),
  addTask: (draft:OrbitTaskDraft) => ipcRenderer.invoke('orbit:add-task', draft),
  updateTask: (id:string, patch:OrbitTaskPatch) => ipcRenderer.invoke('orbit:update-task', id, patch),
  dismissAlarm: (key:string) => ipcRenderer.send('orbit:dismiss-alarm',key),
  loadSound: () => ipcRenderer.invoke('orbit:load-sound'),
  saveSound: (bytes:Uint8Array,name:string) => ipcRenderer.invoke('orbit:save-sound',bytes,name),
  toggleTask: (id: string) => ipcRenderer.invoke('orbit:toggle-task', id),
  removeTask: (id: string) => ipcRenderer.invoke('orbit:remove-task', id),
  reorderTasks: (orderedIds: string[]) => ipcRenderer.invoke('orbit:reorder-tasks', orderedIds),
  addList: (name: string) => ipcRenderer.invoke('orbit:add-list', name),
  renameList: (id: string, name: string) => ipcRenderer.invoke('orbit:rename-list', id, name),
  removeList: (id: string) => ipcRenderer.invoke('orbit:remove-list', id),
  reorderLists: (orderedIds: string[]) => ipcRenderer.invoke('orbit:reorder-lists', orderedIds),
  updateSettings: (patch: Partial<OrbitSettings>) => ipcRenderer.invoke('orbit:update-settings', patch),
  resetPosition: () => ipcRenderer.invoke('orbit:reset-position'),
  resetSettings: () => ipcRenderer.invoke('orbit:reset-settings'),
  setTimerDuration: (minutes: number) => ipcRenderer.invoke('orbit:timer-set-duration', minutes),
  configureTimer: (config: { mode: OrbitTimer['mode']; durationSeconds: number }) =>
    ipcRenderer.invoke('orbit:timer-configure', config),
  startTimer: () => ipcRenderer.invoke('orbit:timer-start'),
  pauseTimer: () => ipcRenderer.invoke('orbit:timer-pause'),
  stopTimer: () => ipcRenderer.invoke('orbit:timer-stop'),
  resetTimer: () => ipcRenderer.invoke('orbit:timer-reset'),
  expandWidget: (expanded: boolean) => ipcRenderer.invoke('orbit:expand-widget', expanded),
  setPanelPinned: (pinned: boolean) => ipcRenderer.invoke('orbit:set-panel-pinned', pinned),
  applyWidgetExpansion: () => ipcRenderer.send('orbit:apply-widget-expansion'),
  applyWidgetCollapse: () => ipcRenderer.send('orbit:apply-widget-collapse'),
  openDashboard: () => ipcRenderer.send('orbit:open-dashboard'),
  showWidgetContextMenu: () => ipcRenderer.send('orbit:show-widget-context-menu'),
  beginWidgetDrag: (point: { x: number; y: number }) => ipcRenderer.send('orbit:begin-widget-drag', point),
  moveWidgetDrag: (point: { x: number; y: number }) => ipcRenderer.send('orbit:move-widget-drag', point),
  endWidgetDrag: () => ipcRenderer.send('orbit:end-widget-drag'),
  setWidgetTransientInteraction: (active: boolean) => ipcRenderer.send('orbit:set-widget-transient-interaction', active),
  onWidgetData: (listener: (data: WidgetData) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, data: WidgetData) => listener(data);
    ipcRenderer.on('orbit:widget-data', wrapped);
    return () => ipcRenderer.removeListener('orbit:widget-data', wrapped);
  },
  onTimerData: (listener: (timer: OrbitTimer) => void) => {
    const wrapped = (_event: Electron.IpcRendererEvent, timer: OrbitTimer) => listener(timer);
    ipcRenderer.on('orbit:timer-data', wrapped);
    return () => ipcRenderer.removeListener('orbit:timer-data', wrapped);
  },
  onShowSettings: (listener: () => void) => {
    ipcRenderer.on('orbit:show-settings', listener);
    return () => ipcRenderer.removeListener('orbit:show-settings', listener);
  },
  onDataChanged: (listener: () => void) => {
    const wrapped = () => listener();
    ipcRenderer.on('orbit:data-changed', wrapped);
    return () => ipcRenderer.removeListener('orbit:data-changed', wrapped);
  }
};

contextBridge.exposeInMainWorld('orbit', orbitApi);
