// ============================================================================
// window.js — Finestre olografiche: spostamento, ingrandimento/riduzione e persistenza
// ============================================================================
// Controlli separati per evitare confusione:
// - Pinch e trascina sul corpo/header della finestra: sposta la finestra.
// - Pinch (o clic) su "+" e "−": ingrandisce o rimpicciolisce a scatti del 25%.
// - Pinch e trascina sull'angolo "⌟" in basso a destra: ridimensiona trascinando.
// - Pulsante "×": chiude la finestra.
// Ogni modifica viene salvata su localStorage e sincronizzata su data/windows.json.
// ============================================================================

const STORAGE_KEY = "jarvis_holo_windows_v1";
const MIN_W = 240;
const MIN_H = 150;
const STEP_RATIO = 0.25; // +25% o -25% a ogni pressione di "+" o "−"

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
      gap: 6px;
      flex: 0 0 auto;
    }
    .holo-win-btn {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: 1px solid rgba(92, 225, 255, 0.35);
      background: rgba(92, 225, 255, 0.08);
      color: inherit;
      font-size: 15px;
      line-height: 1;
      cursor: pointer;
      display: grid;
      place-items: center;
      flex: 0 0 auto;
    }
    body[data-theme="sauron"] .holo-win-btn {
      border-color: rgba(255, 106, 26, 0.45);
      background: rgba(255, 106, 26, 0.12);
    }
    .holo-win-btn.hand-target {
      background: rgba(92, 225, 255, 0.32);
      border-color: #ffffff;
    }
    body[data-theme="sauron"] .holo-win-btn.hand-target {
      background: rgba(255, 106, 26, 0.38);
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
    /* Maniglia dedicata nell'angolo in basso a destra per ridimensionare tenendo il pinch */
    .holo-win-corner {
      position: absolute;
      right: 5px;
      bottom: 5px;
      width: 24px;
      height: 24px;
      border-radius: 6px;
      border: 1px solid rgba(92, 225, 255, 0.35);
      background: rgba(92, 225, 255, 0.08);
      cursor: nwse-resize;
      display: grid;
      place-items: center;
      font-size: 11px;
      opacity: 0.8;
    }
    body[data-theme="sauron"] .holo-win-corner {
      border-color: rgba(255, 106, 26, 0.45);
      background: rgba(255, 106, 26, 0.14);
    }
    .holo-win-corner.hand-target,
    .holo-win.resizing .holo-win-corner {
      opacity: 1;
      background: rgba(92, 225, 255, 0.32);
      border-color: #ffffff;
    }
    body[data-theme="sauron"] .holo-win-corner.hand-target,
    body[data-theme="sauron"] .holo-win.resizing .holo-win-corner {
      background: rgba(255, 106, 26, 0.38);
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
    this.grabbed = null;  // { id, offsetX, offsetY } -> trascinamento posizione
    this.resizing = null; // { id, startX, startY, startW, startH } -> trascinamento angolo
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
    return [...this.windows.values()].map((win) => {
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
    const ta = editable ? document.createElement("textarea") : null;
    if (editable && ta) {
      ta.placeholder = "Scrivi o detta appunti…";
      ta.value = content;
      ta.addEventListener("input", () => this.saveState());
      bodyEl.appendChild(ta);
    } else {
      bodyEl.textContent = content || "Scheda attiva. Pinch per spostare, + / − per scalare, ⌟ per ridimensionare.";
    }

    const winObj = { id, tag, title, editable, el, x: posX, y: posY, width: winW, height: winH };
    this.windows.set(id, winObj);
    this.layer.appendChild(el);

    // Trascinamento da mouse/touch sull'intestazione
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

    // Ridimensionamento da mouse/touch sull'angolo in basso a destra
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
    if (!_skipSave) this.saveState({ immediateServer: true });
    return winObj;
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

  // Ingrandisce o rimpicciolisce a scatti regolari (es. 1.25 per +25%, 0.75 per -25%)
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
    win.el.remove();
    this.windows.delete(id);
    this.saveState({ immediateServer: true });
    this.onSound?.("close");
  }

  closeAll() {
    [...this.windows.keys()].forEach((id) => this.close(id));
  }

  // Rileva su quale finestra e su quale controllo puntato (×, +, −, angolo ⌟) cade il cursore
  hitTest(x, y) {
    const candidates = [...this.windows.values()].sort((a, b) => Number(b.el.style.zIndex) - Number(a.el.style.zIndex));
    for (const win of candidates) {
      const rect = win.el.getBoundingClientRect();
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        const closeRect = win.el.querySelector(".holo-win-close").getBoundingClientRect();
        const plusRect = win.el.querySelector(".holo-win-plus").getBoundingClientRect();
        const minusRect = win.el.querySelector(".holo-win-minus").getBoundingClientRect();
        const cornerRect = win.el.querySelector(".holo-win-corner").getBoundingClientRect();

        const near = (r, pad = 6) => x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;

        return {
          win,
          onClose: near(closeRect),
          onPlus: near(plusRect),
          onMinus: near(minusRect),
          onCorner: near(cornerRect, 10),
        };
      }
    }
    return null;
  }

  startDrag(id, pointerX, pointerY) {
    const win = this.windows.get(id);
    if (!win) return;
    this.focus(id, { save: false });
    win.el.classList.add("grabbed");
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
    const dx = pointerX - this.resizing.startX;
    const dy = pointerY - this.resizing.startY;
    this.setSize(this.resizing.id, this.resizing.startW + dx, this.resizing.startH + dy);
  }

  endResize() {
    if (!this.resizing) return;
    const win = this.windows.get(this.resizing.id);
    win?.el.classList.remove("resizing");
    this.resizing = null;
    this.saveState({ immediateServer: true });
    this.onSound?.("drop");
  }

  // Aggiorna trascinamento/ridimensionamento continuo oppure evidenzia il bersaglio sotto la mano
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
    for (const win of this.windows.values()) {
      const isTargetWin = hit?.win.id === win.id;
      win.el.classList.toggle("hand-hover", isTargetWin);
      win.el.querySelector(".holo-win-plus")?.classList.toggle("hand-target", isTargetWin && !!hit.onPlus);
      win.el.querySelector(".holo-win-minus")?.classList.toggle("hand-target", isTargetWin && !!hit.onMinus);
      win.el.querySelector(".holo-win-close")?.classList.toggle("hand-target", isTargetWin && !!hit.onClose);
      win.el.querySelector(".holo-win-corner")?.classList.toggle("hand-target", isTargetWin && !!hit.onCorner);
    }
  }

  // Al pinch: esegue subito l'azione del controllo puntato oppure avvia trascinamento/resize
  handleHandPinchStart({ x, y }) {
    const hit = this.hitTest(x, y);
    if (!hit) return false;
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

  // Al rilascio del pinch: chiude il trascinamento o il resize continuo e salva
  handleHandPinchEnd() {
    if (this.resizing) this.endResize();
    if (this.grabbed) this.endDrag();
  }
}
