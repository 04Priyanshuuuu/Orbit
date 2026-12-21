import koffi from 'koffi';
import type { BrowserWindow } from 'electron';

function loadWindows() {
  const user = koffi.load('user32.dll');
  const gdi = koffi.load('gdi32.dll');
  const parent = user.func('uintptr_t GetParent(uintptr_t)');
  const toClient = user.func('int ScreenToClient(uintptr_t, void *)');
  const position = user.func('int SetWindowPos(uintptr_t, uintptr_t, int, int, int, int, unsigned int)');
  const previous = user.func('uintptr_t GetWindow(uintptr_t, unsigned int)');
  const find = user.func('uintptr_t __stdcall FindWindowExW(uintptr_t, uintptr_t, const char16_t *, const char16_t *)');
  const keyState = user.func('short GetAsyncKeyState(int)');
  const setRegion = user.func('int SetWindowRgn(uintptr_t, uintptr_t, int)');
  const ellipse = gdi.func('uintptr_t CreateEllipticRgn(int, int, int, int)');
  const rounded = gdi.func('uintptr_t CreateRoundRectRgn(int, int, int, int, int, int)');
  const combine = gdi.func('int CombineRgn(uintptr_t, uintptr_t, uintptr_t, int)');
  const release = gdi.func('int DeleteObject(uintptr_t)');
  const handle = (win: BrowserWindow) => {
    const buf = win.getNativeWindowHandle();
    return buf.length === 8 ? buf.readBigUInt64LE() : buf.readUInt32LE();
  };
  return {
    // Stay immediately above Explorer's icon host without becoming a child.
    // A top-level window keeps Chromium's per-pixel alpha composition.
    placeAboveDesktop(win: BrowserWindow) {
      const hwnd = handle(win);
      for (const name of ['Progman', 'WorkerW']) {
        let host: number | bigint = 0;
        while ((host = find(0, host, name, null))) {
          if (!find(host, 0, 'SHELLDLL_DefView', null)) continue;
          const above = previous(host, 3); // GW_HWNDPREV
          if (BigInt(above) === BigInt(hwnd)) return;
          position(hwnd, above, 0, 0, 0, 0, 0x13);
          return;
        }
      }
    },
    keepAboveIcons(win: BrowserWindow) {
      const hwnd = handle(win);
      // GW_HWNDPREV only checks siblings within the desktop host.
      if (parent(hwnd) && previous(hwnd, 3)) position(hwnd, 0, 0, 0, 0, 0, 0x13);
    },
    pressed: () => (keyState(1) & 0x8000) !== 0,
    resizeChild(win: BrowserWindow, bounds: Electron.Rectangle, scale: number) {
      const hwnd = handle(win);
      const host = parent(hwnd);
      if (!host) return false;
      const origin = new Int32Array([bounds.x, bounds.y]);
      if (!toClient(host, origin)) return false;
      // Move and resize in one call. Electron's top-level coordinates do not
      // account for Explorer's client origin after SetParent.
      return !!position(hwnd, 0, origin[0], origin[1], Math.round(bounds.width * scale),
        Math.round(bounds.height * scale), 0x14);
    },
    move(win: BrowserWindow, point: Electron.Point) {
      const hwnd = handle(win);
      const origin = new Int32Array([point.x, point.y]);
      const host = parent(hwnd);
      if (host && !toClient(host, origin)) return false;
      // Child window positions are relative to Explorer's client area.
      return !!position(hwnd, 0, origin[0], origin[1], 0, 0, 0x15);
    },
    clip(win: BrowserWindow, scale: number, size: Electron.Size, panel: WidgetData['placement'] | null, hidden: boolean) {
      const px = (v: number) => Math.round(v * scale);
      const x = panel?.orbX ?? 0;
      const y = panel?.orbY ?? 0;
      let region = hidden && panel ? 0 : size.width === size.height
        ? ellipse(px(x), px(y), px(x + size.width), px(y + size.height))
        : rounded(px(x), px(y), px(x + size.width) + 1, px(y + size.height) + 1, px(28), px(28));
      if (panel && panel.panelWidth > 0) {
        const left = panel.panelRight ? panel.windowWidth - panel.panelWidth : 0;
        const top = panel.panelY ?? 0;
        const box = rounded(px(left), px(top), px(left + panel.panelWidth) + 1,
          px(top + panel.panelHeight) + 1, px(48), px(48));
        if (region && box) {
          combine(region, region, box, 2);
          release(box);
        } else if (box) region = box;
      }
      // Windows owns the region after a successful SetWindowRgn.
      if (!region) return false;
      if (setRegion(handle(win), region, 1)) return true;
      release(region);
      return false;
    }
  };
}

export const nativeWidget = process.platform === 'win32' ? loadWindows() : null;
