import { itemColor } from '../themes';
import { taskStripSize } from '../widgetDimensions';
import { useUndoDelete } from '../useUndoDelete';
import { FormEvent, PointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, Check, Clock3, ExternalLink, Flame, Pause, Pin, PinOff, Play, Plus, RotateCcw, Square, Timer } from 'lucide-react';
import { calculateListDayProgress } from '../analytics';
import { overallStreak } from '../streaks';
import { TimerPanel } from './TimerPanel';
import { StreakCalendar } from './StreakCalendar';
import { formatTaskTime, formatTimeRange, formatRecurrence, isTaskScheduledForDate, isValidTimeRange } from '../taskInput';
import { TimePicker } from './TimePicker';

const dateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

type RecurrencePreset = 'once' | 'daily' | 'weekdays' | 'weekends' | 'custom';

function getRecurrencePreset(recurrence: TaskRecurrence, customMode: boolean): RecurrencePreset {
  if (customMode && recurrence.type === 'weekly') return 'custom';
  if (recurrence.type === 'once') return 'once';
  if (recurrence.type === 'daily') return 'daily';
  const isWeekdays = recurrence.days.length === 5 && [1, 2, 3, 4, 5].every(d => recurrence.days.includes(d));
  if (isWeekdays) return 'weekdays';
  const isWeekends = recurrence.days.length === 2 && [0, 6].every(d => recurrence.days.includes(d));
  if (isWeekends) return 'weekends';
  return 'custom';
}

function formatClockDisplay(totalSeconds: number, forceHours = false): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0 || forceHours) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function DailyStrip({data, today, paused}: {data: WidgetData; today: string; paused: boolean}) {
  const daily = data.tasks.filter(t => t.listId === 'daily' && isTaskScheduledForDate(t, today));
  const pending = daily.filter(t => !data.completions[today]?.[t.id]);
  const [index, setIndex] = useState(0);
  const queue = JSON.stringify(pending.map(t => t.id));
  useEffect(() => { setIndex(0); }, [queue]);
  useEffect(() => {
    if (paused || pending.length < 2) return;
    const interval = window.setInterval(() => setIndex(i => (i + 1) % pending.length), data.settings.taskSeconds * 1000);
    return () => window.clearInterval(interval);
  }, [queue, pending.length, paused, data.settings.taskSeconds]);
  const task = pending[index] ?? pending[0];
  const title = task?.title ?? (daily.length ? 'All done' : 'No tasks today');
  return <strong className="strip-copy" style={{...itemColor(task), fontSize: data.settings.stripFontSize}} key={task?.id ?? title} title={title}>{title}</strong>;
}

export function Widget() {
  const [data, setData] = useState<WidgetData | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [orbHidden, setOrbHidden] = useState(false);
  const [selectedListId, setSelectedListId] = useState<string | null>(null);
  const [creatingList, setCreatingList] = useState(false);
  const [newListName, setNewListName] = useState('');
  const [renamingListId, setRenamingListId] = useState<string | null>(null);
  const [renameListName, setRenameListName] = useState('');
  const [calendar, setCalendar] = useState(false);
  const [hovered, setHovered] = useState(false);
  const paused = hovered && !!data?.settings.pauseOnHover;
  const [showStreak, setShowStreak] = useState(false);
  const display = data?.settings.orbDisplay;
  const streakSlide = display === 'streak' || (display === 'both' && showStreak);
  const cycling = display === 'both' && !data?.settings.taskStrip && !data?.timer.active && !orbHidden;
  const intervalSeconds = data?.settings.orbSeconds;
  useEffect(() => {
    if (!cycling || !intervalSeconds) { setShowStreak(false); return; }
    if (paused) return;
    const id = window.setInterval(() => setShowStreak(value => !value), intervalSeconds * 1000);
    return () => window.clearInterval(id);
  }, [cycling, paused, intervalSeconds]);
  useEffect(() => {
    if (!expanded) setCalendar(false);
  }, [expanded]);
  const [timerOpen, setTimerOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [selectedTime, setSelectedTime] = useState<{ startTime: string; endTime: string } | null>(null);
  const [startTime, setStartTime] = useState('07:00');
  const [endTime, setEndTime] = useState('08:00');
  const [timePickerOpen, setTimePickerOpen] = useState(false);
  const [recurrence, setRecurrence] = useState<TaskRecurrence>({ type: 'once', date: dateKey(new Date()) });
  const [customMode, setCustomMode] = useState(false);
  const [customDays, setCustomDays] = useState<number[]>([]);

  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editHasTime, setEditHasTime] = useState(false);
  const [editStartTime, setEditStartTime] = useState('07:00');
  const [editEndTime, setEditEndTime] = useState('08:00');
  const [editRecurrence, setEditRecurrence] = useState<TaskRecurrence>({ type: 'once', date: dateKey(new Date()) });
  const [editCustomMode, setEditCustomMode] = useState(false);
  const [editCustomDays, setEditCustomDays] = useState<number[]>([]);

  const [error, setError] = useState('');
  useUndoDelete(id => setSelectedListId(id === 'daily' ? null : id), setError);
  const taskInputRef = useRef<HTMLInputElement>(null);
  const listInputRef = useRef<HTMLInputElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const editTitleInputRef = useRef<HTMLInputElement>(null);
  const addingTask = useRef(false);
  const savingTaskEdit = useRef(false);
  const addingList = useRef(false);
  const renamingList = useRef(false);
  const pointer = useRef<{ x: number; y: number; dragging: boolean; source: 'orb' | 'panel' } | null>(null);
  const reorderDrag = useRef<{
    kind: 'task' | 'list';
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    held: boolean;
    dragging: boolean;
    targetId: string;
    holdTimer: number;
    offsetX: number;
    offsetY: number;
    width: number;
    height: number;
    label: string;
    orderedIds?: string[];
  } | null>(null);
  const [heldReorder, setHeldReorder] = useState<{ kind: 'task' | 'list'; id: string } | null>(null);
  const [dragGhost, setDragGhost] = useState<{
    kind: 'task' | 'list'; label: string; x: number; y: number; width: number; height: number;
  } | null>(null);
  const [reorderPreview, setReorderPreview] = useState<{
    kind: 'task' | 'list'; ids: string[]; targetId: string;
  } | null>(null);
  const previousReorderPositions = useRef(new Map<string, DOMRect>());
  const resize = useRef<{ x: number; y: number; width: number; height: number; side: number; horizontal: boolean } | null>(null);
  const resizeFrame = useRef(0);
  function beginResize(event: PointerEvent<HTMLButtonElement>, horizontal: boolean) {
    if (!data || event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const panel = data.placement;
    resize.current = { x: event.screenX, y: event.screenY, width: panel.panelWidth,
      height: panel.panelHeight, side: panel.panelRight ? 1 : -1, horizontal };
  }
  function cancelResize() {
    cancelAnimationFrame(resizeFrame.current);
    resize.current = null;
  }
  function resizePanel(event: PointerEvent<HTMLButtonElement>, finish: boolean) {
    const start = resize.current;
    if (!start) return;
    event.stopPropagation();
    const width = start.width + (event.screenX - start.x) * start.side;
    const height = start.height + (start.horizontal ? 0 : event.screenY - start.y);
    cancelAnimationFrame(resizeFrame.current);
    if (finish) {
      resize.current = null;
      window.orbit.resizePanel(width, height, true);
    } else {
      resizeFrame.current = requestAnimationFrame(() => window.orbit.resizePanel(width, height, false));
    }
  }

  useLayoutEffect(() => {
    if (!expanded) return;
    document.querySelector('.widget-list-tabs .selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    document.querySelector('.widget-tasks')?.scrollTo(0, 0);
  }, [selectedListId, expanded, creatingList, renamingListId]);

  const suppressReorderClick = useRef(false);
  const expandedRef = useRef(false);
  const transitioning = useRef(false);
  const applyExpansion = useRef(false);
  const applyCollapse = useRef(false);

  const syncFromStorage = () =>
    window.orbit.getData().then(value => {
      const today = dateKey(new Date());
      const tasks = value.tasks.filter(task =>
        task.listId === 'daily' && isTaskScheduledForDate(task, today)
      );
      const completed = tasks.filter(task => value.completions[today]?.[task.id] === true).length;
      const percent = tasks.length ? Math.round(completed / tasks.length * 100) : 0;
      setData(current => ({
        ...value,
        percent,
        expanded: current?.expanded ?? expandedRef.current,
        pinned: current?.pinned ?? pinned,
        orbHidden: current?.orbHidden ?? orbHidden,
        placement: current?.placement ?? {
          panelRight: true,
          orbX: 0,
          orbY: 0,
          orbSize: value.settings.customOrbSize ?? 116,
          panelY: 0,
          panelWidth: 390,
          panelHeight: 560,
          windowWidth: 518,
          windowHeight: 560
        }
      }));
    }).catch(reason => setError(reason instanceof Error ? reason.message : 'Unable to load Orbit data.'));

  useEffect(() => {
    const unsubscribeWidget = window.orbit.onWidgetData(value => {
      setData(value);
      setPinned(Boolean(value.pinned));
      setOrbHidden(Boolean(value.orbHidden));
      if (!value.expanded) {
        expandedRef.current = false;
        setExpanded(false);
        setPinned(false);
        setOrbHidden(false);
        setTimePickerOpen(false);
        setTimerOpen(false);
        setCreatingList(false);
        setNewListName('');
        setRenamingListId(null);
        setRenameListName('');
        setEditingTaskId(null);
      }
    });
    const unsubscribeData = window.orbit.onDataChanged(() => {
      void syncFromStorage();
    });
    void syncFromStorage();
    return () => {
      unsubscribeWidget();
      unsubscribeData();
    };
  }, []);

  useEffect(() => {
    if (selectedListId && data && !data.lists.some(list => list.id === selectedListId)) {
      setSelectedListId(null);
    }
    if (renamingListId && data && !data.lists.some(list => list.id === renamingListId)) {
      setRenamingListId(null);
      setRenameListName('');
    }
    if (editingTaskId && data && !data.tasks.some(task => task.id === editingTaskId)) {
      setEditingTaskId(null);
    }
  }, [data, selectedListId, renamingListId, editingTaskId]);

  useLayoutEffect(() => {
    if (applyExpansion.current) {
      applyExpansion.current = false;
      window.orbit.applyWidgetExpansion();
    } else if (applyCollapse.current) {
      applyCollapse.current = false;
      window.orbit.applyWidgetCollapse();
    }
  }, [expanded, data?.placement]);

  useLayoutEffect(() => {
    if (!previousReorderPositions.current.size) return;
    document.querySelectorAll<HTMLElement>('[data-reorder-kind][data-reorder-id]').forEach(element => {
      const id = element.dataset.reorderId;
      const before = id ? previousReorderPositions.current.get(id) : undefined;
      if (!before) return;
      element.getAnimations().filter(anim => anim.id === 'orbit-reorder').forEach(anim => anim.cancel());
      const after = element.getBoundingClientRect();
      const x = before.left - after.left;
      const y = before.top - after.top;
      if ((x || y) && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        element.animate([
          { transform: `translate(${x}px, ${y}px)` },
          { transform: 'translate(0, 0)' }
        ], { id: 'orbit-reorder', duration: 190, easing: 'cubic-bezier(.2, .8, .2, 1)' });
      }
    });
    previousReorderPositions.current.clear();
  }, [reorderPreview]);

  useEffect(() => {
    window.orbit.setWidgetTransientInteraction(
      pinned || timePickerOpen || timerOpen || creatingList || Boolean(renamingListId) || Boolean(editingTaskId)
    );
  }, [pinned, timePickerOpen, timerOpen, creatingList, renamingListId, editingTaskId]);

  useEffect(() => {
    if (!creatingList) return;
    const frame = requestAnimationFrame(() => {
      listInputRef.current?.focus();
      listInputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [creatingList]);

  useEffect(() => {
    if (!renamingListId) return;
    const frame = requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [renamingListId]);

  useEffect(() => {
    if (!editingTaskId) return;
    const frame = requestAnimationFrame(() => {
      editTitleInputRef.current?.focus();
      editTitleInputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [editingTaskId]);

  const togglePanel = async () => {
    if (transitioning.current) return;
    transitioning.current = true;
    setError('');
    try {
      const opening = !expandedRef.current;
      if (!opening) {
        setPinned(false);
        setOrbHidden(false);
        setTimePickerOpen(false);
        setTimerOpen(false);
        setCreatingList(false);
        setNewListName('');
        setRenamingListId(null);
        setRenameListName('');
        setEditingTaskId(null);
      } else {
        await syncFromStorage();
      }
      if (opening !== expandedRef.current) {
        const placement = await window.orbit.expandWidget(opening);
        setData(current => current ? { ...current, placement } : current);
        expandedRef.current = opening;
        if (opening) applyExpansion.current = true;
        else applyCollapse.current = true;
        setExpanded(opening);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to change the widget panel.');
    } finally {
      transitioning.current = false;
    }
  };

  async function togglePinPanel() {
    setError('');
    try {
      const next = await window.orbit.setPanelPinned(!pinned);
      setPinned(next);
      if (!next) setOrbHidden(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to pin panel.');
    }
  }

  const onOrbPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('.orb-hover-controls')) return;
    event.preventDefault();
    window.orbit.beginWidgetDrag({ x: event.screenX, y: event.screenY });
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Native tracking continues. */ }
    pointer.current = { x: event.screenX, y: event.screenY, dragging: false, source: 'orb' };
  };

  const onPanelPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button, input, label, select, textarea, a, .streak-calendar, .widget-tasks, .timer-panel, .scheduling-popup')) {
      return;
    }
    window.orbit.beginWidgetDrag({ x: event.screenX, y: event.screenY });
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Native tracking continues. */ }
    pointer.current = { x: event.screenX, y: event.screenY, dragging: false, source: 'panel' };
  };

  const onPointerMove = (event: PointerEvent<HTMLElement>) => {
    const active = pointer.current;
    if (!active) return;
    if (!active.dragging && Math.hypot(event.screenX - active.x, event.screenY - active.y) > 4) {
      active.dragging = true;
    }
    if (active.dragging) window.orbit.moveWidgetDrag({ x: event.screenX, y: event.screenY });
  };

  const onPointerUp = () => {
    const active = pointer.current;
    if (!active) return;
    pointer.current = null;
    window.orbit.endWidgetDrag();
    if (!active.dragging && active.source === 'orb') {
      void togglePanel();
    }
  };

  const onPointerCancel = () => {
    pointer.current = null;
    window.orbit.endWidgetDrag();
  };

  function clearReorderDrag() {
    const active = reorderDrag.current;
    if (active) window.clearTimeout(active.holdTimer);
    reorderDrag.current = null;
    setHeldReorder(null);
    setDragGhost(null);
    setReorderPreview(null);
  }

  function moveDragGhost(active: NonNullable<typeof reorderDrag.current>, clientX: number, clientY: number) {
    setDragGhost({
      kind: active.kind,
      label: active.label,
      x: clientX - active.offsetX,
      y: clientY - active.offsetY,
      width: active.width,
      height: active.height
    });
  }

  function previewReorder(kind: 'task' | 'list', draggedId: string, targetId: string): string[] | null {
    const sourceIds = reorderPreview?.kind === kind
      ? reorderPreview.ids
      : kind === 'task'
        ? visibleTasks.map(task => task.id)
        : data?.lists.filter(list => list.id !== 'daily').map(list => list.id) ?? [];
    const from = sourceIds.indexOf(draggedId);
    const to = sourceIds.indexOf(targetId);
    if (from < 0 || to < 0) return null;
    previousReorderPositions.current = new Map(
      [...document.querySelectorAll<HTMLElement>(`[data-reorder-kind="${kind}"][data-reorder-id]`)]
        .map(element => [element.dataset.reorderId ?? '', element.getBoundingClientRect()])
    );
    const ids = [...sourceIds];
    ids.splice(from, 1);
    ids.splice(to, 0, draggedId);
    setReorderPreview({ kind, ids, targetId });
    return ids;
  }

  function commitReorder(active: NonNullable<typeof reorderDrag.current>) {
    if (!data || !active.dragging) return;
    const baseIds = active.kind === 'task'
      ? visibleTasks.map(task => task.id)
      : data.lists.filter(list => list.id !== 'daily').map(list => list.id);
    const ids = active.orderedIds ?? [...baseIds];
    if (!active.orderedIds) {
      const from = ids.indexOf(active.id);
      const to = ids.indexOf(active.targetId);
      if (from < 0 || to < 0) return;
      ids.splice(from, 1);
      ids.splice(to, 0, active.id);
    }
    if (ids.every((id, index) => id === baseIds[index])) return;
    suppressReorderClick.current = true;
    window.setTimeout(() => { suppressReorderClick.current = false; }, 0);
    // Commit the preview locally until the main process broadcasts the saved order.
    setData(current => {
      if (!current) return current;
      const rank = (id: string) => ids.indexOf(id);
      if (active.kind === 'list') return { ...current, lists: [...current.lists].sort((a,b) => rank(a.id) - rank(b.id)) };
      const subset = current.tasks.filter(t => ids.includes(t.id)).sort((a,b) => rank(a.id) - rank(b.id));
      let i = 0;
      return { ...current, tasks: current.tasks.map(t => ids.includes(t.id) ? subset[i++] : t) };
    });
    void runAction(active.kind === 'task' ? window.orbit.reorderTasks(ids) : window.orbit.reorderLists(ids));
  }

  function beginReorderDrag(kind: 'task' | 'list', id: string, event: PointerEvent<HTMLElement>) {
    const target = event.target as HTMLElement;
    if (
      event.button !== 0 ||
      (kind === 'task' && target.closest('button, input, textarea')) ||
      (kind === 'list' && target.closest('.delete-list-tab'))
    ) return;
    event.stopPropagation();
    const bounds = event.currentTarget.getBoundingClientRect();
    const active = {
      kind,
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      held: false,
      dragging: false,
      targetId: id,
      holdTimer: 0,
      offsetX: event.clientX - bounds.left,
      offsetY: event.clientY - bounds.top,
      width: bounds.width,
      height: bounds.height,
      label: kind === 'task'
        ? data?.tasks.find(task => task.id === id)?.title ?? ''
        : data?.lists.find(list => list.id === id)?.name ?? ''
    };
    active.holdTimer = window.setTimeout(() => {
      if (reorderDrag.current?.pointerId === event.pointerId) {
        reorderDrag.current.held = true;
        setHeldReorder({ kind, id });
        moveDragGhost(reorderDrag.current, event.clientX, event.clientY);
      }
    }, 180);
    reorderDrag.current = active;
  }

  function moveReorderDrag(event: PointerEvent<HTMLElement>) {
    const active = reorderDrag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const moved = Math.hypot(event.clientX - active.startX, event.clientY - active.startY) > 5;
    if (!active.dragging && moved) {
      event.currentTarget.setPointerCapture(event.pointerId);
      active.dragging = true;
      setHeldReorder({ kind: active.kind, id: active.id });
    }
    if (!active.dragging) return;
    event.preventDefault();
    moveDragGhost(active, event.clientX, event.clientY);
    const horizontal = active.kind === 'list';
    const container = event.currentTarget;
    const rect = container.getBoundingClientRect();
    const pos = horizontal ? event.clientX : event.clientY;
    const edge = pos < (horizontal ? rect.left : rect.top) + 18 ? -12 :
      pos > (horizontal ? rect.right : rect.bottom) - 18 ? 12 : 0;
    if (horizontal) container.scrollLeft += edge;
    else container.scrollTop += edge;
    const elements = Array.from(container.querySelectorAll<HTMLElement>('[data-reorder-id]'));
    const from = elements.findIndex(el => el.dataset.reorderId === active.id);
    if (from < 0) return;
    // Measure layout positions, independent of the animated transforms.
    const parent = elements[from].offsetParent as HTMLElement;
    if (!parent) return;
    const origin = parent.getBoundingClientRect();
    const cursor = horizontal ? pos - origin.left + parent.scrollLeft : pos - origin.top + parent.scrollTop;
    let to = from;
    elements.forEach((el, i) => {
      const start = horizontal ? el.offsetLeft : el.offsetTop;
      const extent = horizontal ? el.offsetWidth : el.offsetHeight;
      const middle = start + extent * (i < from ? 0.7 : 0.3);
      if (i < from && cursor < middle) to = Math.min(i, to);
      if (i > from && cursor > middle) to = Math.max(i, to);
    });
    if (from !== to) {
      active.targetId = elements[to].dataset.reorderId!;
      const ids = previewReorder(active.kind, active.id, active.targetId);
      if (ids) active.orderedIds = ids;
    }
  }

  useEffect(() => {
    const reset = () => { if (reorderDrag.current) clearReorderDrag(); };
    window.addEventListener('blur', reset);
    window.addEventListener('pointerup', reset);
    window.addEventListener('pointercancel', reset);
    return () => {
      window.removeEventListener('blur', reset);
      window.removeEventListener('pointerup', reset);
      window.removeEventListener('pointercancel', reset);
    };
  }, []);

  function finishReorderDrag(event: PointerEvent<HTMLElement>) {
    const active = reorderDrag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.stopPropagation();
    clearReorderDrag();
    if (active.dragging) commitReorder(active);
  }

  function cancelReorderDrag(event: PointerEvent<HTMLElement>) {
    const active = reorderDrag.current;
    if (active?.pointerId !== event.pointerId) return;
    event.stopPropagation();
    clearReorderDrag();
  }

  async function addTask(event: FormEvent) {
    event.preventDefault();
    if (addingTask.current) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('A task title is required.');
      return;
    }
    if (recurrence.type === 'weekly' && !recurrence.days.length) {
      setError('Select at least one weekday for a custom recurrence.');
      return;
    }
    setError('');
    addingTask.current = true;
    try {
      const normalizedRecurrence: TaskRecurrence =
        recurrence.type === 'once'
          ? { type: 'once', date: dateKey(new Date()) }
          : recurrence;
      await window.orbit.addTask({
        title: cleanTitle,
        startTime: selectedTime?.startTime,
        endTime: selectedTime?.endTime,
        daily: normalizedRecurrence.type === 'daily',
        recurrence: normalizedRecurrence,
        listId: selectedListId ?? 'daily'
      });
      await syncFromStorage();
      setTitle('');
      setSelectedTime(null);
      setStartTime('07:00');
      setEndTime('08:00');
      setTimePickerOpen(false);
      setRecurrence({ type: 'once', date: dateKey(new Date()) });
      setCustomMode(false);
      setCustomDays([]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to add this task.');
    } finally {
      addingTask.current = false;
    }
  }

  function startEditTask(task: OrbitTask) {
    setError('');
    setTimePickerOpen(false);
    setTimerOpen(false);
    setEditingTaskId(task.id);
    setEditTitle(task.title);
    if (task.startTime && task.endTime) {
      setEditHasTime(true);
      setEditStartTime(task.startTime);
      setEditEndTime(task.endTime);
    } else if (task.time) {
      setEditHasTime(true);
      setEditStartTime(task.time);
      const [h, m] = task.time.split(':').map(Number);
      const nextH = (h + 1) % 24;
      setEditEndTime(`${String(nextH).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
    } else {
      setEditHasTime(false);
      setEditStartTime('07:00');
      setEditEndTime('08:00');
    }
    const baseRec: TaskRecurrence = task.recurrence
      ?? (task.daily ? { type: 'daily' } : { type: 'once', date: task.date || dateKey(new Date()) });
    setEditRecurrence(baseRec);
    if (baseRec.type === 'weekly') {
      setEditCustomDays(baseRec.days);
      const preset = getRecurrencePreset(baseRec, false);
      setEditCustomMode(preset === 'custom');
    } else {
      setEditCustomDays([]);
      setEditCustomMode(false);
    }
  }

  function cancelEditTask() {
    setEditingTaskId(null);
    setError('');
  }

  async function submitEditTask(event: FormEvent) {
    event.preventDefault();
    if (!editingTaskId || savingTaskEdit.current) return;
    const cleanTitle = editTitle.trim();
    if (!cleanTitle) {
      setError('A task title is required.');
      return;
    }
    if (editHasTime && !isValidTimeRange(editStartTime, editEndTime)) {
      setError('Choose valid times, with the end later than the start.');
      return;
    }
    if (editRecurrence.type === 'weekly' && !editRecurrence.days.length) {
      setError('Select at least one weekday for a custom recurrence.');
      return;
    }
    setError('');
    savingTaskEdit.current = true;
    try {
      const normalizedRecurrence: TaskRecurrence =
        editRecurrence.type === 'once'
          ? { type: 'once', date: editRecurrence.date || dateKey(new Date()) }
          : editRecurrence;
      await window.orbit.updateTask(editingTaskId, {
        title: cleanTitle,
        startTime: editHasTime ? editStartTime : undefined,
        endTime: editHasTime ? editEndTime : undefined,
        recurrence: normalizedRecurrence
      });
      await syncFromStorage();
      setEditingTaskId(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to update this task.');
    } finally {
      savingTaskEdit.current = false;
    }
  }

  function confirmTimeSelection() {
    if (!isValidTimeRange(startTime, endTime)) {
      setError('Choose valid times, with the end later than the start.');
      return;
    }
    if (recurrence.type === 'weekly' && !recurrence.days.length) {
      setError('Select at least one weekday for a custom recurrence.');
      return;
    }
    setSelectedTime({ startTime, endTime });
    setTimePickerOpen(false);
    setError('');
    taskInputRef.current?.focus();
  }

  function cancelTimeSelection() {
    setTimePickerOpen(false);
    setStartTime(selectedTime?.startTime ?? '07:00');
    setEndTime(selectedTime?.endTime ?? '08:00');
    setError('');
    taskInputRef.current?.focus();
  }

  function startCreateList() {
    setError('');
    setTimerOpen(false);
    setRenamingListId(null);
    setRenameListName('');
    setNewListName('');
    setCreatingList(true);
  }

  function cancelCreateList() {
    setCreatingList(false);
    setNewListName('');
    setError('');
  }

  async function submitNewList(event: FormEvent) {
    event.preventDefault();
    if (addingList.current) return;
    const clean = newListName.trim();
    if (!clean) {
      setError('A list name is required.');
      return;
    }
    setError('');
    addingList.current = true;
    try {
      const list = await window.orbit.addList(clean);
      await syncFromStorage();
      setSelectedListId(list.id);
      setNewListName('');
      setCreatingList(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to create this list.');
    } finally {
      addingList.current = false;
    }
  }

  function startRenameList(list: OrbitList) {
    setError('');
    setTimerOpen(false);
    setCreatingList(false);
    setNewListName('');
    setSelectedListId(list.id);
    setRenamingListId(list.id);
    setRenameListName(list.name);
  }

  function cancelRenameList() {
    setRenamingListId(null);
    setRenameListName('');
    setError('');
  }

  async function submitRenameList(event: FormEvent) {
    event.preventDefault();
    if (!renamingListId || renamingList.current) return;
    const clean = renameListName.trim();
    if (!clean) {
      setError('A list name is required.');
      return;
    }
    setError('');
    renamingList.current = true;
    try {
      await window.orbit.renameList(renamingListId, clean);
      await syncFromStorage();
      setRenamingListId(null);
      setRenameListName('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to rename this list.');
    } finally {
      renamingList.current = false;
    }
  }

  async function deleteList(id: string) {
    setError('');
    try {
      await window.orbit.removeList(id);
      if (selectedListId === id) setSelectedListId(null);
      if (renamingListId === id) {
        setRenamingListId(null);
        setRenameListName('');
      }
      await syncFromStorage();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to delete this list.');
    }
  }

  async function runAction(action: Promise<unknown>) {
    setError('');
    try {
      await action;
      await syncFromStorage();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to complete that action.');
    }
  }

  if (!data) return <div className="widget-root"><div className="widget-error">{error || 'Loading…'}</div></div>;

  const now = new Date();
  const today = dateKey(now);
  const activeListId = selectedListId ?? 'daily';
  const visibleTasks = selectedListId
    ? data.tasks.filter(task => task.listId === selectedListId)
    : data.tasks.filter(task => task.listId === 'daily' && isTaskScheduledForDate(task, today));
  const orderedVisibleTasks = reorderPreview?.kind === 'task'
    ? reorderPreview.ids.map(id => visibleTasks.find(task => task.id === id)).filter((task): task is OrbitTask => Boolean(task))
    : visibleTasks;
  const customLists = data.lists.filter(list => list.id !== 'daily');
  const orderedCustomLists = reorderPreview?.kind === 'list'
    ? reorderPreview.ids.map(id => customLists.find(list => list.id === id)).filter((list): list is OrbitList => Boolean(list))
    : customLists;
  const streak = overallStreak(data.history, now);
  const orbPercent = calculateListDayProgress(data, now, activeListId).percent;

  const timer = data.timer;
  const isTimerShowingInOrb = Boolean(timer.active || timer.running);
  const isCountdownActive = isTimerShowingInOrb && timer.mode !== 'stopwatch';
  const isStopwatchActive = isTimerShowingInOrb && timer.mode === 'stopwatch';

  let orbLabel = `${orbPercent}%`;
  let orbRatio = orbPercent / 100;
  let orbHasHours = false;

  if (isCountdownActive) {
    orbHasHours = timer.durationSeconds >= 3600;
    orbLabel = formatClockDisplay(timer.remainingSeconds, orbHasHours);
    orbRatio = timer.durationSeconds > 0 ? Math.max(0, Math.min(1, timer.remainingSeconds / timer.durationSeconds)) : 0;
  } else if (isStopwatchActive) {
    orbHasHours = timer.elapsedSeconds >= 3600 || timer.durationSeconds >= 3600;
    orbHasHours = timer.elapsedSeconds >= 3600;
    orbLabel = formatClockDisplay(timer.elapsedSeconds, orbHasHours);
    const cycle = timer.durationSeconds > 0 ? timer.durationSeconds : 3600;
    orbRatio = Math.max(0, Math.min(1, (timer.elapsedSeconds % cycle) / cycle || (timer.elapsedSeconds > 0 && timer.elapsedSeconds % cycle === 0 ? 1 : 0)));
  }

  const size = data.placement.orbSize ?? data.settings.customOrbSize ?? (data.settings.widgetSize === 'small' ? 48 : data.settings.widgetSize === 'large' ? 680 : 116);
  const miniIconSize = Math.max(10, Math.min(15, Math.round(size * 0.125)));
  const ringRadius = 47.4;
  const circumference = 2 * Math.PI * ringRadius;

  // Exact tip point on the circle in rotated SVG coordinates (0 rad = top 12 o'clock)
  const tipAngle = orbRatio * 2 * Math.PI;
  const tipX = 50 + ringRadius * Math.cos(tipAngle);
  const tipY = 50 + ringRadius * Math.sin(tipAngle);
  // Rotate sparkler emitter along the tangent direction of the burning tip
  const tangentDeg = (tipAngle * 180) / Math.PI + 90;
  const showSparkler = orbRatio > 0.005 && orbRatio < 0.998;
  const isActivelyBurning = timer.running || (!isTimerShowingInOrb && orbRatio > 0);

  const activePreset = getRecurrencePreset(recurrence, customMode);
  const editPreset = getRecurrencePreset(editRecurrence, editCustomMode);
  const rootStyle = {
    '--compact-width': (data.settings.taskStrip ? taskStripSize.width : size) + 'px',
    '--compact-height': (data.settings.taskStrip ? taskStripSize.height : size) + 'px',
    '--widget-size': `${size}px`,
    '--widget-opacity': data.settings.widgetOpacity / 100,
    '--orb-left': expanded ? `${data.placement.orbX}px` : '0px',
    '--orb-top': expanded ? `${data.placement.orbY}px` : '0px',
    '--panel-top': expanded ? `${data.placement.panelY ?? 0}px` : '0px',
    '--panel-width': `${data.placement.panelWidth}px`,
    '--panel-height': `${data.placement.panelHeight}px`,
    '--window-width': `${data.placement.windowWidth}px`,
    '--window-height': `${data.placement.windowHeight}px`
  } as React.CSSProperties;

  return <div
    data-theme={data.settings.theme}
    className={`widget-root ${expanded ? 'expanded' : ''} ${expanded && !data.placement.panelRight ? 'panel-on-left' : ''}`}
    style={rootStyle}
    onPointerDown={event => {
      if (expandedRef.current && !pinned && event.target === event.currentTarget) void togglePanel();
    }}
  >
    {!orbHidden && <div
      role="button"
      tabIndex={0}
      className={`orb ${data.settings.taskStrip ? 'daily-strip' : isTimerShowingInOrb ? 'timer-active' : ''}`}
      data-effect={data.settings.slideEffect}
      onMouseEnter={() => setHovered(true)}
      aria-label={expanded ? 'Close task panel' : 'Open task panel'}
      aria-expanded={expanded}
      onPointerDown={onOrbPointerDown}
      onContextMenu={event => {
        event.preventDefault();
        window.orbit.showWidgetContextMenu();
      }}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onMouseMove={event => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const x = (event.clientX - bounds.left) / bounds.width - 0.5;
        const y = (event.clientY - bounds.top) / bounds.height - 0.5;
        event.currentTarget.style.setProperty('--tilt-x', `${-y * 6}deg`);
        event.currentTarget.style.setProperty('--tilt-y', `${x * 6}deg`);
      }}
      onMouseLeave={event => {
        setHovered(false);
        event.currentTarget.style.setProperty('--tilt-x', '0deg');
        event.currentTarget.style.setProperty('--tilt-y', '0deg');
      }}
      onKeyDown={event => {
        if (event.target !== event.currentTarget) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          void togglePanel();
        }
      }}
    >
      {data.settings.taskStrip ? <DailyStrip data={data} today={today} paused={paused} /> : <>
      {data.settings.showProgressRing && <svg className="orb-ring-svg" viewBox="0 0 100 100" aria-hidden="true">
        <circle className="orb-track" cx="50" cy="50" r={ringRadius} />
        <circle
          className="orb-progress"
          cx="50"
          cy="50"
          r={ringRadius}
          style={{
            strokeDasharray: circumference,
            strokeDashoffset: circumference * (1 - orbRatio)
          }}
        />
      </svg>}
      {isTimerShowingInOrb ? <span className={orbHasHours ? 'orb-timer-text compact' : 'orb-timer-text'}>{orbLabel}</span>
        : streakSlide ? <span key="streak" className="orb-slide orb-days" aria-label={'Daily streak ' + streak.current + ', best ' + streak.max}>
          <Flame size="1em" aria-hidden="true" />{streak.current}
        </span> : <span key="percent" className="orb-slide">{orbLabel}</span>}
      {isTimerShowingInOrb && (
        <div
          className="orb-hover-controls"
          role="group"
          aria-label="Timer quick controls"
          onPointerDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}
        >
          <button
            type="button"
            className="orb-mini-btn"
            title="Stop timer"
            aria-label="Stop timer"
            onClick={() => { void runAction(window.orbit.stopTimer()); }}
          >
            <Square size={miniIconSize} fill="currentColor" />
          </button>
          <button
            type="button"
            className="orb-mini-btn center"
            title={timer.running ? 'Pause timer' : 'Resume timer'}
            aria-label={timer.running ? 'Pause timer' : 'Resume timer'}
            onClick={() => {
              void runAction(timer.running ? window.orbit.pauseTimer() : window.orbit.startTimer());
            }}
          >
            {timer.running ? <Pause size={miniIconSize} strokeWidth={2.2} /> : <Play size={miniIconSize} strokeWidth={2.2} />}
          </button>
          <button
            type="button"
            className="orb-mini-btn"
            title="Reset timer"
            aria-label="Reset timer"
            onClick={() => { void runAction(window.orbit.resetTimer()); }}
          >
            <RotateCcw size={miniIconSize} strokeWidth={2} />
          </button>
        </div>
      )}
      </>}
    </div>}
    {expanded && <section
      className={`widget-panel ${pinned ? 'pinned' : ''}`}
      aria-label="Task panel"
      onPointerDown={onPanelPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerDownCapture={() => window.orbit.setWidgetTransientInteraction(true)}
    >
      <header className="widget-head">
        {creatingList ? (
          <form className="new-list-form" onSubmit={submitNewList}>
            <input
              ref={listInputRef}
              value={newListName}
              onChange={event => setNewListName(event.target.value)}
              placeholder="List name..."
              maxLength={40}
              aria-label="New list name"
              onKeyDown={event => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelCreateList();
                }
              }}
            />
            <button type="submit" className="new-list-save" aria-label="Save list" title="Save list">
              <Check size={13} />
            </button>
            <button type="button" className="new-list-cancel" aria-label="Cancel new list" title="Cancel" onClick={cancelCreateList}>
              ×
            </button>
          </form>
        ) : renamingListId ? (
          <form className="new-list-form" onSubmit={submitRenameList}>
            <input
              ref={renameInputRef}
              value={renameListName}
              onChange={event => setRenameListName(event.target.value)}
              placeholder="Rename list..."
              maxLength={40}
              aria-label="Rename list"
              onKeyDown={event => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelRenameList();
                }
              }}
            />
            <button type="submit" className="new-list-save" aria-label="Save list name" title="Save">
              <Check size={13} />
            </button>
            <button type="button" className="new-list-cancel" aria-label="Cancel rename" title="Cancel" onClick={cancelRenameList}>
              ×
            </button>
          </form>
        ) : (
          <nav onClickCapture={() => { setTimerOpen(false); setCalendar(false); }} onPointerMove={moveReorderDrag} onPointerUp={finishReorderDrag} onPointerCancel={cancelReorderDrag} onLostPointerCapture={cancelReorderDrag} onWheel={event => { event.currentTarget.scrollLeft += event.deltaY; }} className="widget-list-tabs" aria-label="Task lists">
            <button
              type="button"
              style={itemColor(data.lists.find(list => list.id === 'daily'), true)}
              className={`list-tab ${selectedListId === null ? 'selected' : ''}`}
              onClick={() => setSelectedListId(null)}
            >Daily</button>
            {orderedCustomLists.map(list => (
              <div
                key={list.id}
                className={`list-tab-item ${selectedListId === list.id ? 'selected' : ''} ${heldReorder?.kind === 'list' && heldReorder.id === list.id ? 'reorder-lifted' : ''} ${reorderPreview?.kind === 'list' && reorderPreview.targetId === list.id ? 'reorder-drop-target' : ''}`}
                style={itemColor(list, true)}
                data-reorder-kind="list"
                data-reorder-id={list.id}
                onPointerDown={event => beginReorderDrag('list', list.id, event)}
                onClick={() => { if (!suppressReorderClick.current) setSelectedListId(list.id); }}
                onDoubleClick={event => { if (!(event.target as HTMLElement).closest('.delete-list-tab')) startRenameList(list); }}
              >
                <button
                  type="button"
                  className="list-tab-name"
                  aria-pressed={selectedListId === list.id}
                  title={`${list.name} (double-click to rename)`}
                >{list.name}</button>
                <button
                  type="button"
                  className="delete-list-tab"
                  aria-label={`Delete ${list.name} list`}
                  title={`Delete ${list.name}`}
                  onClick={event => {
                    event.stopPropagation();
                    void deleteList(list.id);
                  }}
                >×</button>
              </div>
            ))}
          </nav>
        )}
        <button type="button" className="add-list-button" aria-label="Create a list" title="Create a list" onClick={() => { setCalendar(false); setTimerOpen(false); startCreateList(); }}>
          <Plus size={15} />
        </button>
        <button
          type="button"
          className={`pin-header-button ${pinned ? 'active' : ''}`}
          aria-label={pinned ? 'Unpin panel from screen' : 'Pin panel on screen'}
          title={pinned ? 'Unpin panel' : 'Pin panel on desktop'}
          onClick={() => { void togglePinPanel(); }}
        >
          {pinned ? <PinOff size={13} /> : <Pin size={13} />}
        </button>
        <button
          type="button"
          className={`timer-header-button ${timerOpen || isTimerShowingInOrb ? 'active' : ''}`}
          aria-label="Focus & study timer"
          title="Focus & study timer"
          aria-expanded={timerOpen}
          onClick={() => { setCalendar(false); setError(''); setTimePickerOpen(false); setTimerOpen(open => !open); }}
        >
          <Timer size={14} />
        </button>
        <button type="button" className={'timer-header-button' + (calendar ? ' active' : '')}
          aria-label="Daily streak calendar" aria-expanded={calendar} title="Daily streak calendar"
          onClick={() => { setTimePickerOpen(false); setTimerOpen(false); setCalendar(value => !value); }}>
          <CalendarDays size={14} />
        </button>
        <button type="button" className="open-dashboard-button" aria-label="Open Orbit" title="Open Orbit" onClick={() => window.orbit.openDashboard()}>
          <ExternalLink size={14} />
        </button>
      </header>

      {timerOpen ? <TimerPanel timer={timer} minutes={data.settings.defaultTimerMinutes}
        close={() => setTimerOpen(false)} /> : calendar ? <StreakCalendar data={data} close={() => setCalendar(false)} /> : <>
      <div className="widget-add-wrap">
        <form className="widget-add" onSubmit={addTask}>
          <input
            ref={taskInputRef}
            value={title}
            onChange={event => setTitle(event.target.value)}
            placeholder="Add a task"
            maxLength={100}
            aria-label="Add a task"
          />
          <button type="submit" aria-label="Add task" title="Add task"><Plus size={17} /></button>
          <button
            type="button"
            className={selectedTime || recurrence.type !== 'once' ? 'has-schedule' : ''}
            aria-label="Choose task time"
            title={selectedTime ? formatTimeRange(selectedTime.startTime, selectedTime.endTime) : 'Choose task time'}
            onClick={() => {
              setStartTime(selectedTime?.startTime ?? '07:00');
              setEndTime(selectedTime?.endTime ?? '08:00');
              setTimerOpen(false);
              setTimePickerOpen(open => !open);
              setError('');
            }}
          ><Clock3 size={16} /></button>
        </form>
        {timePickerOpen && <div
          className="scheduling-popup"
          role="group"
          aria-label="Task scheduling controls"
          onKeyDown={event => {
            if (event.key === 'Escape') {
              event.preventDefault();
              cancelTimeSelection();
            }
          }}
        >
          <TimePicker
            startTime={startTime}
            endTime={endTime}
            onStartChange={setStartTime}
            onEndChange={setEndTime}
            onCancel={cancelTimeSelection}
            onConfirm={confirmTimeSelection}
          />
          <div className="recurrence-options" aria-label="Recurrence">
            <button
              type="button"
              className={activePreset === 'once' ? 'selected' : ''}
              onClick={() => {
                setCustomMode(false);
                setRecurrence({ type: 'once', date: dateKey(new Date()) });
              }}
            >Only today</button>
            <button
              type="button"
              className={activePreset === 'daily' ? 'selected' : ''}
              onClick={() => {
                setCustomMode(false);
                setRecurrence({ type: 'daily' });
              }}
            >Daily</button>
            <button
              type="button"
              className={activePreset === 'weekdays' ? 'selected' : ''}
              onClick={() => {
                setCustomMode(false);
                setRecurrence({ type: 'weekly', days: [1, 2, 3, 4, 5] });
              }}
            >Weekdays</button>
            <button
              type="button"
              className={activePreset === 'weekends' ? 'selected' : ''}
              onClick={() => {
                setCustomMode(false);
                setRecurrence({ type: 'weekly', days: [0, 6] });
              }}
            >Weekends</button>
            <button
              type="button"
              className={activePreset === 'custom' ? 'selected' : ''}
              onClick={() => {
                setCustomMode(true);
                setRecurrence({ type: 'weekly', days: customDays });
              }}
            >Custom</button>
          </div>
          {recurrence.type === 'weekly' && <div className="weekday-options">
            {[1, 2, 3, 4, 5, 6, 0].map(day => <button type="button" key={day}
              className={recurrence.days.includes(day) ? 'selected' : ''}
              onClick={() => {
                const next = recurrence.days.includes(day)
                  ? recurrence.days.filter(value => value !== day)
                  : [...recurrence.days, day];
                setCustomMode(true);
                setCustomDays(next);
                setRecurrence({ type: 'weekly', days: next });
              }}
            >{['S', 'M', 'T', 'W', 'T', 'F', 'S'][day]}</button>)}
          </div>}
          <div className="recurrence-summary">
            {selectedTime ? `${formatTimeRange(selectedTime.startTime, selectedTime.endTime)} · ` : ''}
            {formatRecurrence(recurrence)}
          </div>
        </div>}
      </div>
      <div onPointerMove={moveReorderDrag} onPointerUp={finishReorderDrag} onPointerCancel={cancelReorderDrag} onLostPointerCapture={cancelReorderDrag} className="widget-tasks" aria-label="Tasks">
        {orderedVisibleTasks.length ? orderedVisibleTasks.map(task => {
          if (editingTaskId === task.id) {
            return (
              <form
                key={task.id}
                className="widget-task-editor"
                onSubmit={submitEditTask}
                onKeyDown={event => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    cancelEditTask();
                  }
                }}
              >
                <div className="task-editor-top">
                  <input
                    ref={editTitleInputRef}
                    value={editTitle}
                    onChange={event => setEditTitle(event.target.value)}
                    placeholder="Task title..."
                    maxLength={100}
                    aria-label="Edit task title"
                  />
                  <button
                    type="button"
                    className={`task-editor-time-toggle ${editHasTime ? 'active' : ''}`}
                    onClick={() => setEditHasTime(value => !value)}
                    title={editHasTime ? 'Remove time range' : 'Add time range'}
                  >
                    <Clock3 size={12} />
                    <span>{editHasTime ? formatTimeRange(editStartTime, editEndTime) : 'No time'}</span>
                  </button>
                </div>

                {editHasTime && (
                  <div className="task-editor-times">
                    <label>
                      <span>Start</span>
                      <input
                        type="time"
                        value={editStartTime}
                        onChange={event => setEditStartTime(event.target.value)}
                      />
                    </label>
                    <label>
                      <span>End</span>
                      <input
                        type="time"
                        value={editEndTime}
                        onChange={event => setEditEndTime(event.target.value)}
                      />
                    </label>
                  </div>
                )}

                <div className="task-editor-recurrence">
                  <button
                    type="button"
                    className={editPreset === 'once' ? 'selected' : ''}
                    onClick={() => {
                      setEditCustomMode(false);
                      setEditRecurrence({ type: 'once', date: dateKey(new Date()) });
                    }}
                  >Today</button>
                  <button
                    type="button"
                    className={editPreset === 'daily' ? 'selected' : ''}
                    onClick={() => {
                      setEditCustomMode(false);
                      setEditRecurrence({ type: 'daily' });
                    }}
                  >Daily</button>
                  <button
                    type="button"
                    className={editPreset === 'weekdays' ? 'selected' : ''}
                    onClick={() => {
                      setEditCustomMode(false);
                      setEditRecurrence({ type: 'weekly', days: [1, 2, 3, 4, 5] });
                    }}
                  >Weekdays</button>
                  <button
                    type="button"
                    className={editPreset === 'weekends' ? 'selected' : ''}
                    onClick={() => {
                      setEditCustomMode(false);
                      setEditRecurrence({ type: 'weekly', days: [0, 6] });
                    }}
                  >Weekends</button>
                  <button
                    type="button"
                    className={editPreset === 'custom' ? 'selected' : ''}
                    onClick={() => {
                      setEditCustomMode(true);
                      setEditRecurrence({ type: 'weekly', days: editCustomDays });
                    }}
                  >Custom</button>
                </div>

                {editRecurrence.type === 'weekly' && (
                  <div className="weekday-options">
                    {[1, 2, 3, 4, 5, 6, 0].map(day => (
                      <button
                        type="button"
                        key={day}
                        className={editRecurrence.days.includes(day) ? 'selected' : ''}
                        onClick={() => {
                          const next = editRecurrence.days.includes(day)
                            ? editRecurrence.days.filter(value => value !== day)
                            : [...editRecurrence.days, day];
                          setEditCustomMode(true);
                          setEditCustomDays(next);
                          setEditRecurrence({ type: 'weekly', days: next });
                        }}
                      >{['S', 'M', 'T', 'W', 'T', 'F', 'S'][day]}</button>
                    ))}
                  </div>
                )}

                <div className="task-editor-actions">
                  <button type="button" className="cancel-btn" onClick={cancelEditTask}>Cancel</button>
                  <button type="submit" className="save-btn">Save</button>
                </div>
              </form>
            );
          }

          const done = data.completions[today]?.[task.id] === true;
          const taskTime = task.startTime && task.endTime
            ? formatTimeRange(task.startTime, task.endTime)
            : task.time ? formatTaskTime(task.time) : '';
          return <div
            className={`widget-task ${done ? 'done' : ''} ${heldReorder?.kind === 'task' && heldReorder.id === task.id ? 'reorder-lifted' : ''} ${reorderPreview?.kind === 'task' && reorderPreview.targetId === task.id ? 'reorder-drop-target' : ''}`}
            key={task.id}
            style={itemColor(task)}
            data-reorder-kind="task"
            data-reorder-id={task.id}
            onPointerDown={event => beginReorderDrag('task', task.id, event)}
            onDoubleClick={() => {
              if (!suppressReorderClick.current) startEditTask(task);
            }}
            title="Double-click to edit task"
          >
            <button
              className="check"
              aria-label={`${done ? 'Mark incomplete' : 'Complete'} ${task.title}`}
              onClick={() => { void runAction(window.orbit.toggleTask(task.id)); }}
            >{done && <Check size={12} />}</button>
            <span className="widget-task-title">{task.title}</span>
            {taskTime && <small>{taskTime}</small>}
            <button className="delete-task" aria-label={`Delete ${task.title}`} title="Delete task" onClick={() => { void runAction(window.orbit.removeTask(task.id)); }}>×</button>
          </div>;
        }) : <p className="empty-state">No tasks yet. Add one above.</p>}
      </div>

      </>}
      <button type="button" className="panel-edge" tabIndex={-1} aria-label="Resize panel width"
        onPointerDown={event => beginResize(event, true)}
        onPointerMove={event => resizePanel(event, false)}
        onPointerUp={event => resizePanel(event, true)}
        onPointerCancel={cancelResize} />
      <button type="button" className="panel-resize" aria-label="Resize task panel"
        title="Drag to resize · Double-click to reset"
        onDoubleClick={() => window.orbit.resizePanel(390, 560, true)}
        onKeyDown={event => {
          const dx = event.key === 'ArrowRight' ? 20 : event.key === 'ArrowLeft' ? -20 : 0;
          const dy = event.key === 'ArrowDown' ? 20 : event.key === 'ArrowUp' ? -20 : 0;
          if (dx || dy) {
            event.preventDefault();
            window.orbit.resizePanel(data.placement.panelWidth + dx, data.placement.panelHeight + dy, true);
          }
        }}
        onPointerDown={event => beginResize(event, false)}
        onPointerMove={event => resizePanel(event, false)}
        onPointerUp={event => resizePanel(event, true)}
        onPointerCancel={cancelResize} />
      {error && <div className="widget-error" role="alert">{error}</div>}
    </section>}
    {dragGhost && createPortal(
      <div
        className={`reorder-drag-ghost ${dragGhost.kind}`}
        style={{ left: dragGhost.x, top: dragGhost.y, width: dragGhost.width, height: dragGhost.height }}
        aria-hidden="true"
      >
        <span>{dragGhost.label}</span>
      </div>,
      document.body
    )}
  </div>;
}
