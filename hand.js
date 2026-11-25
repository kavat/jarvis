// ============================================================================
// hand.js — Riconoscimento mani tramite webcam (MediaPipe Hand Landmarker)
// ============================================================================
// Gestisce due sole informazioni chiare verso la UI:
// 1. Posizione (x, y) specchiata e smussata della punta dell'indice (landmark 8).
// 2. Stato "pinch" (pollice 4 + indice 8 vicini) con isteresi per evitare tremolii:
//    - onPinchStart({ x, y }) quando unisci le dita
//    - onMove({ x, y, pinching }) a ogni frame
//    - onPinchEnd({ x, y }) quando riapri le dita
// ============================================================================

const MP_VISION_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";
const MP_WASM_URL = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm";
const HAND_MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

function injectHandStyles() {
  if (document.getElementById("jarvis-hand-styles")) return;
  const style = document.createElement("style");
  style.id = "jarvis-hand-styles";
  style.textContent = `
    #handHud {
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 9999;
    }
    #handCursor {
      position: fixed;
      top: 0;
      left: 0;
      width: 34px;
      height: 34px;
      margin: -17px 0 0 -17px;
      border-radius: 50%;
      border: 2px solid var(--accent, #5ce1ff);
      box-shadow: 0 0 16px rgba(92, 225, 255, 0.55), inset 0 0 10px rgba(92, 225, 255, 0.25);
      transform: translate3d(-200px, -200px, 0);
      transition: width 0.12s ease, height 0.12s ease, margin 0.12s ease, border-color 0.12s ease, background 0.12s ease;
      opacity: 0;
    }
    body[data-theme="sauron"] #handCursor {
      border-color: #ff6a1a;
      box-shadow: 0 0 18px rgba(255, 90, 20, 0.65), inset 0 0 10px rgba(255, 90, 20, 0.3);
    }
    #handCursor.visible {
      opacity: 1;
    }
    /* Quando pollice e indice sono uniti (pinch), il cursore si stringe per indicare la presa */
    #handCursor.pinch {
      width: 22px;
      height: 22px;
      margin: -11px 0 0 -11px;
      background: rgba(92, 225, 255, 0.28);
      border-width: 3px;
    }
    body[data-theme="sauron"] #handCursor.pinch {
      background: rgba(255, 106, 26, 0.32);
    }
    #handCursor::after {
      content: "";
      position: absolute;
      inset: 50%;
      width: 4px;
      height: 4px;
      margin: -2px 0 0 -2px;
      border-radius: 50%;
      background: currentColor;
    }
    #handCamPreview {
      position: fixed;
      right: 18px;
      bottom: 18px;
      width: 176px;
      height: 112px;
      border-radius: 10px;
      overflow: hidden;
      border: 1px solid rgba(92, 225, 255, 0.32);
      background: rgba(5, 12, 22, 0.72);
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
      opacity: 0;
      transform: translateY(10px);
      transition: opacity 0.25s ease, transform 0.25s ease;
      pointer-events: none;
      z-index: 9998;
    }
    body[data-theme="sauron"] #handCamPreview {
      border-color: rgba(255, 106, 26, 0.45);
    }
    #handCamPreview.active {
      opacity: 0.88;
      transform: translateY(0);
    }
    #handCamPreview video {
      width: 100%;
      height: 100%;
      object-fit: cover;
      transform: scaleX(-1);
      filter: contrast(1.1) saturate(0.85);
    }
    #handCamBadge {
      position: absolute;
      left: 8px;
      bottom: 6px;
      font-size: 9px;
      letter-spacing: 0.14em;
      color: #dff8ff;
      text-shadow: 0 1px 4px #000;
      font-family: inherit;
    }
  `;
  document.head.appendChild(style);
}

export class HandTracker {
  constructor({ onMove, onPinchStart, onPinchEnd, onState } = {}) {
    this.onMove = onMove;
    this.onPinchStart = onPinchStart;
    this.onPinchEnd = onPinchEnd;
    this.onState = onState;

    this.active = false;
    this.landmarker = null;
    this.stream = null;
    this.rafId = null;
    this.pinching = false;

    // Smussamento coordinate per un cursore fluido e stabile
    this.smoothX = window.innerWidth * 0.5;
    this.smoothY = window.innerHeight * 0.5;
    this.lastVideoTime = -1;

    injectHandStyles();
    this.mountUI();
  }

  mountUI() {
    let hud = document.getElementById("handHud");
    if (!hud) {
      hud = document.createElement("div");
      hud.id = "handHud";
      hud.innerHTML = `<div id="handCursor"></div>`;
      document.body.appendChild(hud);
    }
    this.cursorEl = document.getElementById("handCursor");

    let preview = document.getElementById("handCamPreview");
    if (!preview) {
      preview = document.createElement("div");
      preview.id = "handCamPreview";
      preview.innerHTML = `<video playsinline muted></video><span id="handCamBadge">HAND TRACKING</span>`;
      document.body.appendChild(preview);
    }
    this.previewEl = preview;
    this.videoEl = preview.querySelector("video");
    this.badgeEl = preview.querySelector("#handCamBadge");
  }

  async ensureModel() {
    if (this.landmarker) return this.landmarker;
    this.onState?.("CARICAMENTO VISIONE…");
    const vision = await import(MP_VISION_URL);
    const fileset = await vision.FilesetResolver.forVisionTasks(MP_WASM_URL);
    this.landmarker = await vision.HandLandmarker.createFromOptions(fileset, {
      baseOptions: {
        modelAssetPath: HAND_MODEL_URL,
        delegate: "GPU",
      },
      runningMode: "VIDEO",
      numHands: 1,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });
    return this.landmarker;
  }

  async start() {
    if (this.active) return true;
    try {
      await this.ensureModel();
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: "user",
        },
        audio: false,
      });
      this.videoEl.srcObject = this.stream;
      await this.videoEl.play();
      this.active = true;
      this.previewEl.classList.add("active");
      this.onState?.("MANI ATTIVE");
      this.loop();
      return true;
    } catch (err) {
      this.onState?.(`ERRORE CAM: ${err.message}`);
      this.stop();
      return false;
    }
  }

  stop() {
    this.active = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    if (this.pinching) {
      this.pinching = false;
      this.onPinchEnd?.({ x: this.smoothX, y: this.smoothY });
    }
    this.cursorEl?.classList.remove("visible", "pinch");
    this.previewEl?.classList.remove("active");
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.videoEl) this.videoEl.srcObject = null;
    this.onState?.("MANI OFF");
  }

  toggle() {
    return this.active ? (this.stop(), Promise.resolve(false)) : this.start();
  }

  loop() {
    if (!this.active) return;
    const video = this.videoEl;
    if (video && video.readyState >= 2 && video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = video.currentTime;
      const now = performance.now();
      const result = this.landmarker.detectForVideo(video, now);
      const hand = result?.landmarks?.[0];

      if (hand && hand.length >= 9) {
        const indexTip = hand[8];   // punta indice -> posizione cursore
        const thumbTip = hand[4];   // punta pollice -> distanza per pinch
        const wrist = hand[0];      // polso
        const middleBase = hand[9]; // base medio -> scala del palmo

        // Specchia l'asse X e applica un margine per raggiungere comodamente tutti i bordi
        const normX = Math.min(1, Math.max(0, (1 - indexTip.x - 0.08) / 0.84));
        const normY = Math.min(1, Math.max(0, (indexTip.y - 0.08) / 0.84));

        const targetX = normX * window.innerWidth;
        const targetY = normY * window.innerHeight;

        this.smoothX += (targetX - this.smoothX) * 0.34;
        this.smoothY += (targetY - this.smoothY) * 0.34;

        // Rapporto distanza pollice-indice rispetto alla dimensione del palmo
        const pinchDist = Math.hypot(indexTip.x - thumbTip.x, indexTip.y - thumbTip.y);
        const palmScale = Math.max(0.06, Math.hypot(middleBase.x - wrist.x, middleBase.y - wrist.y));
        const ratio = pinchDist / palmScale;

        // Soglie con isteresi: entra in pinch sotto 0.34, esce sopra 0.46
        const nextPinch = this.pinching ? ratio < 0.46 : ratio < 0.34;

        this.cursorEl.classList.add("visible");
        this.cursorEl.classList.toggle("pinch", nextPinch);
        this.cursorEl.style.transform = `translate3d(${this.smoothX.toFixed(1)}px, ${this.smoothY.toFixed(1)}px, 0)`;
        this.badgeEl.textContent = nextPinch ? "PINCH · PRESA" : "MANO RILEVATA";

        if (nextPinch && !this.pinching) {
          this.pinching = true;
          this.onPinchStart?.({ x: this.smoothX, y: this.smoothY });
        } else if (!nextPinch && this.pinching) {
          this.pinching = false;
          this.onPinchEnd?.({ x: this.smoothX, y: this.smoothY });
        }

        this.onMove?.({ x: this.smoothX, y: this.smoothY, pinching: this.pinching });
      } else {
        this.cursorEl.classList.remove("visible", "pinch");
        this.badgeEl.textContent = "CERCO MANO…";
        if (this.pinching) {
          this.pinching = false;
          this.onPinchEnd?.({ x: this.smoothX, y: this.smoothY });
        }
      }
    }
    this.rafId = requestAnimationFrame(() => this.loop());
  }
}
