// ============================================================================
// window.js — Finestre olografiche: spostamento, ingrandimento/riduzione e chiusura
// ============================================================================
// Miglioramenti per i gesti con la mano:
// - Area di aggancio più ampia su "+", "−", "×" e angolo "⌟".
// - Memoria dell'ultimo controllo puntato (hoverMemory) così un piccolo spostamento
//   del dito proprio mentre chiudi pollice e indice non fa "mancare" il pulsante.
// - Ridimensionamento dall'angolo più reattivo e salvataggio su localStorage + server.
// ============================================================================

const STORAGE_KEY = "jarvis_holo_windows_v1";
const MIN_W = 240;
const MIN_H = 150;
const STEP_RATIO = 0.25; // +25% o -25% a ogni pressione di "+" o "−"
const RESIZE_GAIN = 1.35; // reattività del trascinamento sull'angolo "⌟"

function injectWindowStyles() {
  if (document.getElementById("jarvis-window-styles")) return;
  const style = document.createElement("style");
  style.id = "jarvis-window-styles";
  style.textContent = `
    #holoWindowsLayer {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 60;
    }
    .holo-win {
      position: fixed;
      top: 0;
      left: 0;
      width: 340px;
      height: 220px;
      min-width: 240px;
      min-height: 150px;
      overflow: hidden;
      pointer-events: auto;
      border-radius: 14px;
      background: rgba(7, 18, 32, 0.78);
      backdrop-filter: blur(14px);
      -webkit-backdrop-filter: blur(14px);
      border: 1px solid rgba(92, 225, 255, 0.34);
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.55), inset 0 0 24px rgba(92, 225, 255, 0.08);
      color: #e6fbff;
      font-family: inherit;
      user-select: none;
      transition: box-shadow 0.16s ease, border-color 0.16s ease;
      will-change: transform, width, height;
    }
    body[data-theme="sauron"] .holo-win {
      background: rgba(24, 9, 5, 0.82);
      border-color: rgba(255, 106, 26, 0.42);
      box-shadow: 0 18px 46px rgba(0, 0, 0, 0.65), inset 0 0 24px rgba(255, 80, 15, 0.12);
      color: #ffece3;
    }
    .holo-win.hand-hover {
      border-color: rgba(92, 225, 255, 0.85);
      box-shadow: 0 0 28px rgba(92, 225, 255, 0.34), inset 0 0 24px rgba(92, 225, 255, 0.16);
    }
    body[data-theme="sauron"] .holo-win.hand-hover {
      border-color: rgba(255, 130, 40, 0.9);
      box-shadow: 0 0 28px rgba(255, 95, 20, 0.4), inset 0 0 24px rgba(255, 95, 20, 0.2);
    }
    .holo-win.grabbed,
    .holo-win.resizing {
      border-color: #ffffff;
      box-shadow: 0 24px 60px rgba(92, 225, 255, 0.42);
    }
    body[data-theme="sauron"] .holo-win.grabbed,
    body[data-theme="sauron"] .holo-win.resizing {
      border-color: #ffb36b;
      box-shadow: 0 24px 60px rgba(255, 90, 20, 0.48);
    }
    .holo-win.grabbed {
      cursor: grabbing;
    }
    .holo-win.resizing {
      cursor: nwse-resize;
    }
    .holo-win-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 11px 14px;
      border-bottom: 1px solid rgba(92, 225, 255, 0.2);
      cursor: grab;
    }
    body[data-theme="sauron"] .holo-win-head {
      border-bottom-color: rgba(255, 106, 26, 0.24);
    }
    .holo-win-tag {
      font-size: 10px;
      letter-spacing: 0.18em;
      opacity: 0.72;
      text-transform: uppercase;
    }
    .holo-win-title {
      font-size: 13px;
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      margin-top: 2px;
    }
    .holo-win-actions {
      display: flex;
      align-items: center;
      gap: 7px;
      flex: 0 0 auto;
    }
    /* Pulsanti leggermente più grandi per essere facili da centrare con la mano */
    .holo-win-btn {
      width: 32px;
      height: 32px;
      border-radius: 50%;
      border: 1px solid rgba(92, 225, 255, 0.38);
      background: rgba(92, 225, 255, 0.09);
      color: inherit;
      font-size: 16px;
      line-height: 1;
      cursor: pointer;
      display: grid;
      place-items: center;
      flex: 0 0 auto;
      transition: transform 0.1s ease, background 0.12s ease, border-color 0.12s ease;
    }
    body[data-theme="sauron"] .holo-win-btn {
      border-color: rgba(255, 106, 26, 0.45);
      background: rgba(255, 106, 26, 0.12);
    }
    .holo-win-btn.hand-target {
      transform: scale(1.14);
      background: rgba(92, 225, 255, 0.34);
      border-color: #ffffff;
    }
    body[data-theme="sauron"] .holo-win-btn.hand-target {
      transform: scale(1.14);
      background: rgba(255, 106, 26, 0.4);
      border-color: #ffb36b;
    }
    .holo-win-body {
      padding: 14px;
      height: calc(100% - 57px);
      overflow: auto;
      font-size: 13px;
      line-height: 1.5;
      color: rgba(230, 251, 255, 0.9);
      user-select: text;
      white-space: pre-wrap;
      box-sizing: border-box;
    }
    body[data-theme="sauron"] .holo-win-body {
      color: rgba(255, 236, 227, 0.92);
    }
    .holo-win-body textarea {
      width: 100%;
      height: 100%;
      min-height: 90px;
      resize: none;
      border: 1px solid rgba(92, 225, 255, 0.22);
      border-radius: 8px;
      background: rgba(0, 0, 0, 0.28);
      color: inherit;
      padding: 8px 10px;
      font: inherit;
      outline: none;
      box-sizing: border-box;
    }
    body[data-theme="sauron"] .holo-win-body textarea {
      border-color: rgba(255, 106, 26, 0.28);
    }
    /* Finestra con un video: niente margini, il video riempie tutto il corpo */
    .holo-win-body.media {
      padding: 0;
      overflow: hidden;
      white-space: normal;
      background: #000;
    }
    .holo-win-body.media iframe {
      width: 100%;
      height: 100%;
      border: 0;
      display: block;
    }
    /* Mentre si trascina o ridimensiona, il video non deve "rubare" il mouse alla finestra */
    #holoWindowsLayer.busy iframe {
      pointer-events: none;
    }
    /* Maniglia angolo in basso a destra per ridimensionare tenendo il pinch */
    .holo-win-corner {
      position: absolute;
      right: 4px;
      bottom: 4px;
      width: 30px;
      height: 30px;
      border-radius: 8px;
      border: 1px solid rgba(92, 225, 255, 0.42);
      background: rgba(92, 225, 255, 0.1);
      cursor: nwse-resize;
      display: grid;
      place-items: center;
      font-size: 12px;
      opacity: 0.85;
      transition: transform 0.1s ease, background 0.12s ease;
    }
    body[data-theme="sauron"] .holo-win-corner {
      border-color: rgba(255, 106, 26, 0.5);
      background: rgba(255, 106, 26, 0.15);
    }
    .holo-win-corner.hand-target,
    .holo-win.resizing .holo-win-corner {
      opacity: 1;
      transform: scale(1.12);
      background: rgba(92, 225, 255, 0.34);
      border-color: #ffffff;
    }
    body[data-theme="sauron"] .holo-win-corner.hand-target,
    body[data-theme="sauron"] .holo-win.resizing .holo-win-corner {
      background: rgba(255, 106, 26, 0.4);
      border-color: #ffb36b;
    }
  `;
  document.head.appendChild(style);
}

export class HoloWindowManager {
  constructor({ onSound } = {}) {
    this.onSound = onSound;
    this.windows = new Map();
    this.zCounter = 61;
    this.grabbed = null;     // { id, offsetX, offsetY } -> spostamento attivo
    this.resizing = null;    // { id, startX, startY, startW, startH } -> resize attivo dall'angolo
    this.lastControl = null; // { winId, action: "close"|"plus"|"minus"|"corner", at } -> tolleranza durante chiusura dita
    this.syncTimer = null;

    injectWindowStyles();
    this.layer = document.getElementById("holoWindowsLayer");
    if (!this.layer) {
      this.layer = document.createElement("div");
      this.layer.id = "holoWindowsLayer";
      document.body.appendChild(this.layer);
    }
  }

  readWindowContent(win) {
    const ta = win.el.querySelector(".holo-win-body textarea");
    if (ta) return ta.value;
    const bodyEl = win.el.querySelector(".holo-win-body");
    return bodyEl ? bodyEl.textContent : "";
  }

  serializeState() {
    // Le finestre video non si salvano: dopo un riavvio non c'è nulla da riprodurre.
    return [...this.windows.values()].filter((win) => !win.media).map((win) => {
      const rect = win.el.getBoundingClientRect();
      return {
        id: win.id,
        tag: win.tag,
        title: win.title,
        content: this.readWindowContent(win),
        editable: !!win.editable,
        x: Math.round(win.x),
        y: Math.round(win.y),
        width: Math.round(rect.width || win.width || 340),
        height: Math.round(rect.height || win.height || 220),
        zIndex: Number(win.el.style.zIndex) || 61,
      };
    });
  }

  async syncToServer(list) {
    try {
      await fetch("/api/windows", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ windows: list }),
      });
    } catch {}
  }

  saveState({ immediateServer = false } = {}) {
    try {
      const list = this.serializeState();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
      clearTimeout(this.syncTimer);
      if (immediateServer) {
        this.syncToServer(list);
      } else {
        this.syncTimer = setTimeout(() => this.syncToServer(list), 250);
      }
    } catch {}
  }

  applyList(list, { silent = true } = {}) {
    if (!Array.isArray(list)) return 0;
    const sorted = [...list].sort((a, b) => (a.zIndex || 61) - (b.zIndex || 61));
    let count = 0;
    for (const item of sorted) {
      if (!item || typeof item !== "object") continue;
      const maxZ = Number(item.zIndex) || 61;
      if (maxZ > this.zCounter) this.zCounter = maxZ;
      this.create({
        id: item.id,
        tag: item.tag || "MODULO OLOGRAFICO",
        title: item.title || "PANNELLO DATI",
        content: typeof item.content === "string" ? item.content : "",
        editable: !!item.editable,
        x: Number.isFinite(item.x) ? item.x : 90,
        y: Number.isFinite(item.y) ? item.y : 110,
        width: Number.isFinite(item.width) ? item.width : 340,
        height: Number.isFinite(item.height) ? item.height : 220,
        zIndex: maxZ,
        _silent: silent,
        _skipSave: true,
      });
      count++;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.serializeState()));
    } catch {}
    return count;
  }

  restoreFromLocal({ silent = true } = {}) {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return 0;
      const list = JSON.parse(raw);
      return this.applyList(list, { silent });
    } catch {
      return 0;
    }
  }

  async restore({ silent = true } = {}) {
    try {
      const r = await fetch("/api/windows", { cache: "no-store" });
      if (r.ok) {
        const data = await r.json();
        if (Array.isArray(data.windows)) {
          if (data.windows.length > 0) {
            return this.applyList(data.windows, { silent });
          }
          localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
          return 0;
        }
      }
    } catch {}
    return this.restoreFromLocal({ silent });
  }

  create({
    id = `win-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    tag = "MODULO OLOGRAFICO",
    title = "PANNELLO DATI",
    content = "",
    editable = false,
    x,
    y,
    width = 340,
    height = 220,
    zIndex,
    media = false,   // true: finestra per un video (il chiamante riempie il corpo con un iframe)
    onClose = null,  // funzione chiamata quando la finestra si chiude (serve a fermare il video)
    _silent = false,
    _skipSave = false,
  } = {}) {
    if (this.windows.has(id)) {
      const existing = this.windows.get(id);
      this.focus(id, { save: !_skipSave });
      if (content) this.updateContent(id, content);
      return existing;
    }

    const idx = this.windows.size;
    const winW = Math.max(MIN_W, Math.min(window.innerWidth - 20, Number(width) || 340));
    const winH = Math.max(MIN_H, Math.min(window.innerHeight - 20, Number(height) || 220));
    const maxX = Math.max(0, window.innerWidth - winW);
    const maxY = Math.max(0, window.innerHeight - winH);

    const rawX = Number.isFinite(x) ? x : 90 + (idx % 4) * 44;
    const rawY = Number.isFinite(y) ? y : 110 + (idx % 4) * 38;
    const posX = Math.min(maxX, Math.max(0, rawX));
    const posY = Math.min(maxY, Math.max(0, rawY));

    const el = document.createElement("section");
    el.className = "holo-win";
    el.dataset.winId = id;
    const finalZ = Number.isFinite(zIndex) ? zIndex : ++this.zCounter;
    el.style.zIndex = String(finalZ);
    el.style.width = `${winW}px`;
    el.style.height = `${winH}px`;
    el.style.transform = `translate3d(${posX}px, ${posY}px, 0)`;

    el.innerHTML = `
      <header class="holo-win-head">
        <div>
          <div class="holo-win-tag"></div>
          <div class="holo-win-title"></div>
        </div>
        <div class="holo-win-actions">
          <button class="holo-win-btn holo-win-plus" type="button" title="Ingrandisci (+25%)">+</button>
          <button class="holo-win-btn holo-win-minus" type="button" title="Riduci (-25%)">−</button>
          <button class="holo-win-btn holo-win-close" type="button" title="Chiudi">×</button>
        </div>
      </header>
      <div class="holo-win-body"></div>
      <div class="holo-win-corner" title="Tieni il pinch e trascina per ridimensionare">⌟</div>
    `;

    el.querySelector(".holo-win-tag").textContent = tag;
    el.querySelector(".holo-win-title").textContent = title;

    const bodyEl = el.querySelector(".holo-win-body");
    const ta = editable && !media ? document.createElement("textarea") : null;
    if (media) {
      bodyEl.classList.add("media");
    } else if (editable && ta) {
      ta.placeholder = "Scrivi o detta appunti…";
      ta.value = content;
      ta.addEventListener("input", () => this.saveState());
      bodyEl.appendChild(ta);
    } else {
      bodyEl.textContent = content || "Scheda attiva. Pinch per spostare, + / − per scalare, ⌟ per ridimensionare, × per chiudere.";
    }

    const winObj = { id, tag, title, editable, media, onClose, bodyEl, el, x: posX, y: posY, width: winW, height: winH };
    this.windows.set(id, winObj);
    this.layer.appendChild(el);

    // Trascinamento mouse/touch sull'intestazione
    const head = el.querySelector(".holo-win-head");
    el.addEventListener("pointerdown", () => this.focus(id));
    head.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".holo-win-btn")) return;
      e.preventDefault();
      this.startDrag(id, e.clientX, e.clientY);
      const onMove = (ev) => this.dragTo(ev.clientX, ev.clientY);
      const onUp = () => {
        this.endDrag();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });

    // Ridimensionamento mouse/touch sull'angolo
    const corner = el.querySelector(".holo-win-corner");
    corner.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.startResize(id, e.clientX, e.clientY);
      const onMove = (ev) => this.resizeTo(ev.clientX, ev.clientY);
      const onUp = () => {
        this.endResize();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });

    el.querySelector(".holo-win-plus").addEventListener("click", () => this.stepSize(id, 1 + STEP_RATIO));
    el.querySelector(".holo-win-minus").addEventListener("click", () => this.stepSize(id, 1 - STEP_RATIO));
    el.querySelector(".holo-win-close").addEventListener("click", () => this.close(id));

    if (!_silent) this.onSound?.("open");
    if (!_skipSave && !media) this.saveState({ immediateServer: true });
    return winObj;
  }

  /** Cambia il titolo mostrato nell'intestazione di una finestra. */
  setTitle(id, title) {
    const win = this.windows.get(id);
    if (!win) return;
    win.title = String(title || "").slice(0, 120);
    const el = win.el.querySelector(".holo-win-title");
    if (el) el.textContent = win.title;
  }

  setSize(id, width, height) {
    const win = this.windows.get(id);
    if (!win) return;
    const maxW = Math.max(MIN_W, window.innerWidth - win.x - 12);
    const maxH = Math.max(MIN_H, window.innerHeight - win.y - 12);
    const nextW = Math.max(MIN_W, Math.min(maxW, Math.round(width)));
    const nextH = Math.max(MIN_H, Math.min(maxH, Math.round(height)));
    win.width = nextW;
    win.height = nextH;
    win.el.style.width = `${nextW}px`;
    win.el.style.height = `${nextH}px`;
  }

  stepSize(id, multiplier) {
    const win = this.windows.get(id);
    if (!win) return;
    this.focus(id, { save: false });
    const rect = win.el.getBoundingClientRect();
    const baseW = rect.width || win.width || 340;
    const baseH = rect.height || win.height || 220;
    this.setSize(id, baseW * multiplier, baseH * multiplier);
    this.saveState({ immediateServer: true });
    this.onSound?.("grab");
  }

  updateContent(id, content) {
    const win = this.windows.get(id);
    if (!win) return;
    const bodyEl = win.el.querySelector(".holo-win-body");
    const ta = bodyEl.querySelector("textarea");
    if (ta) ta.value = content;
    else bodyEl.textContent = content;
    win.content = content;
    this.saveState({ immediateServer: true });
  }

  focus(id, { save = true } = {}) {
    const win = this.windows.get(id);
    if (!win) return;
    win.el.style.zIndex = String(++this.zCounter);
    if (save) this.saveState();
  }

  close(id) {
    const win = this.windows.get(id);
    if (!win) return;
    if (this.grabbed?.id === id) this.grabbed = null;
    if (this.resizing?.id === id) this.resizing = null;
    if (this.lastControl?.winId === id) this.lastControl = null;
    try {
      win.onClose?.(); // es. ferma il video
    } catch {}
    win.el.remove();
    this.windows.delete(id);
    this.layer.classList.remove("busy");
    this.saveState({ immediateServer: true });
    this.onSound?.("close");
  }

  closeAll() {
    [...this.windows.keys()].forEach((id) => this.close(id));
  }

  // Hit-test con padding ampio sui pulsanti e sull'angolo per facilitare il pinch
  hitTest(x, y) {
    const candidates = [...this.windows.values()].sort((a, b) => Number(b.el.style.zIndex) - Number(a.el.style.zIndex));
    for (const win of candidates) {
      const rect = win.el.getBoundingClientRect();
      const closeRect = win.el.querySelector(".holo-win-close").getBoundingClientRect();
      const plusRect = win.el.querySelector(".holo-win-plus").getBoundingClientRect();
      const minusRect = win.el.querySelector(".holo-win-minus").getBoundingClientRect();
      const cornerRect = win.el.querySelector(".holo-win-corner").getBoundingClientRect();

      const near = (r, pad) => x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;

      const onClose = near(closeRect, 14);
      const onPlus = near(plusRect, 14);
      const onMinus = near(minusRect, 14);
      const onCorner = near(cornerRect, 22);

      // Consenti il pinch anche appena fuori dal bordo se punta l'angolo o un pulsante
      if ((x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) || onClose || onPlus || onMinus || onCorner) {
        return { win, onClose, onPlus, onMinus, onCorner };
      }
    }
    return null;
  }

  startDrag(id, pointerX, pointerY) {
    const win = this.windows.get(id);
    if (!win) return;
    this.focus(id, { save: false });
    win.el.classList.add("grabbed");
    this.layer.classList.add("busy");
    this.grabbed = {
      id,
      offsetX: pointerX - win.x,
      offsetY: pointerY - win.y,
    };
    this.onSound?.("grab");
  }

  dragTo(pointerX, pointerY) {
    if (!this.grabbed) return;
    const win = this.windows.get(this.grabbed.id);
    if (!win) return;
    const maxX = Math.max(0, window.innerWidth - win.el.offsetWidth);
    const maxY = Math.max(0, window.innerHeight - win.el.offsetHeight);
    win.x = Math.min(maxX, Math.max(0, pointerX - this.grabbed.offsetX));
    win.y = Math.min(maxY, Math.max(0, pointerY - this.grabbed.offsetY));
    win.el.style.transform = `translate3d(${win.x.toFixed(1)}px, ${win.y.toFixed(1)}px, 0)`;
  }

  endDrag() {
    if (!this.grabbed) return;
    const win = this.windows.get(this.grabbed.id);
    win?.el.classList.remove("grabbed");
    this.layer.classList.remove("busy");
    this.grabbed = null;
    this.saveState({ immediateServer: true });
    this.onSound?.("drop");
  }

  startResize(id, pointerX, pointerY) {
    const win = this.windows.get(id);
    if (!win) return;
    this.focus(id, { save: false });
    const rect = win.el.getBoundingClientRect();
    win.el.classList.add("resizing");
    this.layer.classList.add("busy");
    this.resizing = {
      id,
      startX: pointerX,
      startY: pointerY,
      startW: rect.width || win.width || 340,
      startH: rect.height || win.height || 220,
    };
    this.onSound?.("grab");
  }

  resizeTo(pointerX, pointerY) {
    if (!this.resizing) return;
    const dx = (pointerX - this.resizing.startX) * RESIZE_GAIN;
    const dy = (pointerY - this.resizing.startY) * RESIZE_GAIN;
    this.setSize(this.resizing.id, this.resizing.startW + dx, this.resizing.startH + dy);
  }

  endResize() {
    if (!this.resizing) return;
    const win = this.windows.get(this.resizing.id);
    win?.el.classList.remove("resizing");
    this.layer.classList.remove("busy");
    this.resizing = null;
    this.saveState({ immediateServer: true });
    this.onSound?.("drop");
  }

  handleHandMove({ x, y, pinching }) {
    if (pinching && this.resizing) {
      this.resizeTo(x, y);
      return;
    }
    if (pinching && this.grabbed) {
      this.dragTo(x, y);
      return;
    }

    const hit = this.hitTest(x, y);
    if (hit && !pinching) {
      const action = hit.onClose ? "close" : hit.onPlus ? "plus" : hit.onMinus ? "minus" : hit.onCorner ? "corner" : null;
      if (action) {
        this.lastControl = { winId: hit.win.id, action, at: performance.now() };
      }
    }

    for (const win of this.windows.values()) {
      const isTargetWin = hit?.win.id === win.id;
      win.el.classList.toggle("hand-hover", isTargetWin);
      win.el.querySelector(".holo-win-plus")?.classList.toggle("hand-target", isTargetWin && !!hit.onPlus);
      win.el.querySelector(".holo-win-minus")?.classList.toggle("hand-target", isTargetWin && !!hit.onMinus);
      win.el.querySelector(".holo-win-close")?.classList.toggle("hand-target", isTargetWin && !!hit.onClose);
      win.el.querySelector(".holo-win-corner")?.classList.toggle("hand-target", isTargetWin && !!hit.onCorner);
    }
  }

  handleHandPinchStart({ x, y }) {
    let hit = this.hitTest(x, y);

    // Se il cursore era appena sopra +, −, × o ⌟ negli ultimi 450ms, recupera quel controllo
    if (hit && !hit.onClose && !hit.onPlus && !hit.onMinus && !hit.onCorner && this.lastControl) {
      const age = performance.now() - this.lastControl.at;
      if (age < 450 && this.lastControl.winId === hit.win.id) {
        hit = {
          ...hit,
          onClose: this.lastControl.action === "close",
          onPlus: this.lastControl.action === "plus",
          onMinus: this.lastControl.action === "minus",
          onCorner: this.lastControl.action === "corner",
        };
      }
    } else if (!hit && this.lastControl && performance.now() - this.lastControl.at < 350) {
      const win = this.windows.get(this.lastControl.winId);
      if (win) {
        hit = {
          win,
          onClose: this.lastControl.action === "close",
          onPlus: this.lastControl.action === "plus",
          onMinus: this.lastControl.action === "minus",
          onCorner: this.lastControl.action === "corner",
        };
      }
    }

    if (!hit) return false;
    this.lastControl = null;

    if (hit.onClose) {
      this.close(hit.win.id);
      return true;
    }
    if (hit.onPlus) {
      this.stepSize(hit.win.id, 1 + STEP_RATIO);
      return true;
    }
    if (hit.onMinus) {
      this.stepSize(hit.win.id, 1 - STEP_RATIO);
      return true;
    }
    if (hit.onCorner) {
      this.startResize(hit.win.id, x, y);
      return true;
    }
    this.startDrag(hit.win.id, x, y);
    return true;
  }

  handleHandPinchEnd() {
    if (this.resizing) this.endResize();
    if (this.grabbed) this.endDrag();
  }
}
