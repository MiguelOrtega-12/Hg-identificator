/* ==========================================================================
   HgSense AgNPs — Lógica de Aplicación Guiada por Niveles (Vanilla JS)
   Canvas ROI 50×50 px | RGB → HSV | Calibración R²=0.992
   Flujo Paso a Paso + Señal de Activación Nivel 2 (UV-C 254 nm)
   ========================================================================== */

(() => {
  'use strict';

  // ---------- Constantes Ópticas y de Calibración ----------
  const BLANK_REF = { r: 235, g: 195, b: 30, s: 87.2 };
  const CALIBRATION_SLOPE = 1.45; // Conc_extracto_ppb = Delta_S * 1.45 (R² = 0.992)
  const ROI_SIZE = 50;
  const CANVAS_W = 320;
  const CANVAS_H = 220;
  const STORAGE_KEY = 'hgsense_agnps_history_v1';

  const MATRICES = {
    water: {
      key: 'water',
      name: 'Agua (Puntos calientes / Efluentes)',
      shortName: 'Agua',
      pillText: 'Matriz: Agua (1×)',
      factor: 1,
      unit: 'ppb (µg/L)',
      unitShort: 'ppb',
    },
    sludge: {
      key: 'sludge',
      name: 'Lodo / Sedimento (Frasco 0 - Tapa Roja)',
      shortName: 'Lodo / Sedimento',
      pillText: 'Matriz: Lodo (10×)',
      factor: 10,
      unit: 'ppb (µg/kg base seca)',
      unitShort: 'ppb',
    },
  };

  // ---------- Escenarios Demo Realistas ----------
  const DEMO_SCENARIOS = {
    clean_water: {
      matrix: 'water',
      targetStep: 1,
      location: 'Río Alto Beni — Zona de Cabecera',
      notes: 'Tamizaje Nivel 1 limpio (< 5 ppb). Prueba finalizada ahorrando reactivos (Demo).',
      tubeA: { r: 234, g: 194, b: 32, label: 'Tubo A • Agua Limpia' },
      tubeC: null,
    },
    mine_effluent: {
      matrix: 'water',
      targetStep: 1,
      location: 'Efluente Minero — Quebrada Mapiri',
      notes: 'Descarga minera severa confirmada en Nivel 1 (> 20 ppb). Señal Nivel 2 activada (Demo).',
      tubeA: { r: 235, g: 212, b: 102, label: 'Tubo A • Efluente Minero' },
      tubeC: null,
    },
    anoxic_sludge: {
      matrix: 'sludge',
      targetStep: 3,
      location: 'Poza Minera Anóxica — Cuenca Tipuani',
      notes: 'Sedimento anóxico con foco activo de metilación confirmado por UV-C 254 nm (Demo).',
      tubeA: { r: 235, g: 204, b: 64, label: 'Tubo A • Lodo 10×' },
      tubeC: { r: 235, g: 216, b: 120, label: 'Tubo C • Post UV-C 254 nm' },
    },
  };

  // ---------- Historial Precargado de Cuencas Bolivianas ----------
  const DEFAULT_HISTORY = [
    {
      id: 'demo-bo-1',
      dateISO: '2026-11-20T09:15:00',
      location: 'Río Beni — Sector Rurrenabaque (Control)',
      matrix: 'water',
      hg2: 1.4,
      hgTotal: null,
      methylHg: null,
      level2Used: false,
      semaphore: 'green',
      notes: 'Tamizaje Nivel 1 limpio. Incluido en lote 5% auditoría NB 512.',
    },
    {
      id: 'demo-bo-2',
      dateISO: '2026-11-21T14:40:00',
      location: 'Río Tipuani — Descarga Cooperativa Baja',
      matrix: 'water',
      hg2: 14.8,
      hgTotal: 16.3,
      methylHg: 1.5,
      level2Used: true,
      semaphore: 'yellow',
      notes: 'Supera límite RMCH Bolivia (1–2 ppb). Monitoreo de fuente activo.',
    },
    {
      id: 'demo-bo-3',
      dateISO: '2026-11-23T11:20:00',
      location: 'Mapiri — Poza de Relave Anóxica #2',
      matrix: 'sludge',
      hg2: 209.3,
      hgTotal: 554.8,
      methylHg: 345.5,
      level2Used: true,
      semaphore: 'red',
      notes: 'Supera umbral CCME (170 ppb) y PEL (486 ppb). Foco activo de CH₃Hg⁺.',
    },
    {
      id: 'demo-bo-4',
      dateISO: '2026-11-24T16:05:00',
      location: 'Lago Titicaca — Bahía Cohana (Sedimento)',
      matrix: 'sludge',
      hg2: 86.2,
      hgTotal: 129.4,
      methylHg: 43.2,
      level2Used: true,
      semaphore: 'yellow',
      notes: 'Alerta en sedimento lacustre. Nivel 2 UV-C aplicado para verificar metilación.',
    },
  ];

  // ---------- Estado Global ----------
  const state = {
    view: 'measure', // 'measure' | 'history' | 'protocol'
    step: 0, // 0: Matriz, 1: Nivel 1, 2: Nivel 2, 3: Dictamen
    matrix: 'water',
    originMode: 'real', // 'real' | 'demo'
    level2ManualUnlock: false,
    lastSignaledTubeAId: null,
    filter: 'all',
    tubes: {
      A: createEmptyTubeState(),
      C: createEmptyTubeState(),
    },
    history: [],
  };

  function createEmptyTubeState() {
    return {
      id: 0,
      hasImage: false,
      sourceCanvas: null,
      roiX: Math.floor((CANVAS_W - ROI_SIZE) / 2),
      roiY: Math.floor((CANVAS_H - ROI_SIZE) / 2),
      metrics: null,
    };
  }

  // ---------- Referencias del DOM ----------
  const dom = {
    navMeasure: document.getElementById('navMeasure'),
    navHistory: document.getElementById('navHistory'),
    navProtocol: document.getElementById('navProtocol'),
    historyCountBadge: document.getElementById('historyCountBadge'),

    topbarTitle: document.getElementById('topbarTitle'),
    topbarSub: document.getElementById('topbarSub'),
    headerMatrixPill: document.getElementById('headerMatrixPill'),
    originBadge: document.getElementById('originBadge'),

    viewMeasure: document.getElementById('viewMeasure'),
    viewHistory: document.getElementById('viewHistory'),
    viewProtocol: document.getElementById('viewProtocol'),

    btnResetSession: document.getElementById('btnResetSession'),
    demoButtons: document.querySelectorAll('.demo-btn'),

    stepTab0: document.getElementById('stepTab0'),
    stepTab1: document.getElementById('stepTab1'),
    stepTab2: document.getElementById('stepTab2'),
    stepTab2Sub: document.getElementById('stepTab2Sub'),
    stepTab3: document.getElementById('stepTab3'),

    stepPanel0: document.getElementById('stepPanel0'),
    stepPanel1: document.getElementById('stepPanel1'),
    stepPanel2: document.getElementById('stepPanel2'),
    stepPanel3: document.getElementById('stepPanel3'),

    level2SignalBanner: document.getElementById('level2SignalBanner'),
    signalKicker: document.getElementById('signalKicker'),
    signalText: document.getElementById('signalText'),
    btnSignalGoLevel2: document.getElementById('btnSignalGoLevel2'),

    btnMatrixWater: document.getElementById('btnMatrixWater'),
    btnMatrixSludge: document.getElementById('btnMatrixSludge'),
    sludgeReminder: document.getElementById('sludgeReminder'),
    btnGoStep1: document.getElementById('btnGoStep1'),

    cameraInputA: document.getElementById('cameraInputA'),
    uploadInputA: document.getElementById('uploadInputA'),
    canvasA: document.getElementById('canvasA'),
    centerRoiA: document.getElementById('centerRoiA'),
    telemetryEmptyA: document.getElementById('telemetryEmptyA'),
    telemetryA: document.getElementById('telemetryA'),
    swatchA: document.getElementById('swatchA'),
    rgbTextA: document.getElementById('rgbTextA'),
    hsvTextA: document.getElementById('hsvTextA'),
    brTextA: document.getElementById('brTextA'),
    deltaSTextA: document.getElementById('deltaSTextA'),
    concLabelA: document.getElementById('concLabelA'),
    concTextA: document.getElementById('concTextA'),

    level1GateBanner: document.getElementById('level1GateBanner'),
    gateTitle: document.getElementById('gateTitle'),
    gateDesc: document.getElementById('gateDesc'),
    gateActions: document.getElementById('gateActions'),

    btnBackStep0: document.getElementById('btnBackStep0'),
    btnUnlockLevel2: document.getElementById('btnUnlockLevel2'),
    btnNextFromLevel1: document.getElementById('btnNextFromLevel1'),

    cameraInputC: document.getElementById('cameraInputC'),
    uploadInputC: document.getElementById('uploadInputC'),
    canvasC: document.getElementById('canvasC'),
    centerRoiC: document.getElementById('centerRoiC'),
    telemetryEmptyC: document.getElementById('telemetryEmptyC'),
    telemetryC: document.getElementById('telemetryC'),
    swatchC: document.getElementById('swatchC'),
    rgbTextC: document.getElementById('rgbTextC'),
    hsvTextC: document.getElementById('hsvTextC'),
    brTextC: document.getElementById('brTextC'),
    deltaSTextC: document.getElementById('deltaSTextC'),
    concLabelC: document.getElementById('concLabelC'),
    concTextC: document.getElementById('concTextC'),

    btnBackStep1: document.getElementById('btnBackStep1'),
    btnGoStep3: document.getElementById('btnGoStep3'),

    resultLevelBadge: document.getElementById('resultLevelBadge'),
    resultTitle: document.getElementById('resultTitle'),
    semaphoreBanner: document.getElementById('semaphoreBanner'),
    semaphoreBadge: document.getElementById('semaphoreBadge'),
    semaphoreMessage: document.getElementById('semaphoreMessage'),
    semaphoreNormRef: document.getElementById('semaphoreNormRef'),
    bulbRed: document.getElementById('bulbRed'),
    bulbYellow: document.getElementById('bulbYellow'),
    bulbGreen: document.getElementById('bulbGreen'),

    kpiHg2: document.getElementById('kpiHg2'),
    kpiHgTotal: document.getElementById('kpiHgTotal'),
    kpiMethyl: document.getElementById('kpiMethyl'),
    kpiUnit1: document.getElementById('kpiUnit1'),
    kpiUnit2: document.getElementById('kpiUnit2'),
    kpiUnit3: document.getElementById('kpiUnit3'),

    speciationBarWrap: document.getElementById('speciationBarWrap'),
    speciationPctLabel: document.getElementById('speciationPctLabel'),
    barInorganic: document.getElementById('barInorganic'),
    barMethyl: document.getElementById('barMethyl'),

    saveForm: document.getElementById('saveMeasurementForm'),
    inputLocation: document.getElementById('inputLocation'),
    inputNotes: document.getElementById('inputNotes'),
    btnBackFromResult: document.getElementById('btnBackFromResult'),
    btnNewMeasurement: document.getElementById('btnNewMeasurement'),

    btnRestoreDemoHistory: document.getElementById('btnRestoreDemoHistory'),
    btnExportCsv: document.getElementById('btnExportCsv'),
    historySummary: document.getElementById('historySummary'),
    filterButtons: document.querySelectorAll('.filter-btn'),
    historyList: document.getElementById('historyList'),

    calibrationChart: document.getElementById('calibrationChart'),
    toast: document.getElementById('toast'),
  };

  // ---------- Ciencia del Color y Calibración ----------

  function rgbToHsv(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;

    let h = 0;
    if (d !== 0) {
      if (max === rn) h = 60 * (((gn - bn) / d) % 6);
      else if (max === gn) h = 60 * ((bn - rn) / d + 2);
      else h = 60 * ((rn - gn) / d + 4);
    }
    if (h < 0) h += 360;

    const s = max === 0 ? 0 : (d / max) * 100;
    const v = max * 100;
    return { h, s, v };
  }

  function computeQuantification(r, g, b, matrixKey) {
    const { h, s, v } = rgbToHsv(r, g, b);
    const br = r > 0 ? b / r : 0;
    const deltaS = Math.max(0, BLANK_REF.s - s);
    const extractPpb = deltaS * CALIBRATION_SLOPE;
    const finalPpb = extractPpb * MATRICES[matrixKey].factor;

    return {
      r: Math.round(r),
      g: Math.round(g),
      b: Math.round(b),
      h,
      s,
      v,
      br,
      deltaS,
      extractPpb,
      finalPpb,
    };
  }

  function evaluateSemaphore(matrixKey, concPpb) {
    if (matrixKey === 'water') {
      if (concPpb < 5) {
        return {
          level: 'green',
          tone: 'ok',
          label: 'VERDE — SIN CONTAMINACIÓN AGUDA',
          shortLabel: 'Verde',
          message:
            'Sin contaminación aguda detectada (< 5 ppb). La prueba finaliza en Nivel 1 ahorrando tiempo y reactivos. (Para certificación legal NB 512 a 1 ppb, enviar dentro del 5% de auditoría a laboratorio).',
          normRef: 'Normativa: NB 512 (1 ppb potable) • Ley 1333 RMCH (1–2 ppb cuerpos de agua y descargas).',
        };
      }
      if (concPpb <= 20) {
        return {
          level: 'yellow',
          tone: 'mid',
          label: 'AMARILLO — ALERTA AMBIENTAL',
          shortLabel: 'Amarillo',
          message: 'Alerta Ambiental (5–20 ppb) — Supera límite RMCH Bolivia (1–2 ppb). Monitorear fuente.',
          normRef: 'Normativa: Ley 1333 RMCH Bolivia (1–2 ppb). Nivel 2 (UV-C) habilitado para efluentes críticos.',
        };
      }
      return {
        level: 'red',
        tone: 'bad',
        label: 'ROJO — PELIGRO CRÍTICO',
        shortLabel: 'Rojo',
        message: 'Peligro Crítico (> 20 ppb) — Descarga severa. Envío obligatorio a laboratorio acreditado (CV-AAS/ICP-MS).',
        normRef: 'Normativa: Supera ampliamente Ley 1333 RMCH (1–2 ppb) y NB 512 (1 ppb). Nivel 2 habilitado.',
      };
    }

    // Lodo / Sedimento (CCME Canadá: ISQG 170 ppb / PEL 486 ppb)
    if (concPpb < 50) {
      return {
        level: 'green',
        tone: 'ok',
        label: 'VERDE — BAJO RIESGO EN SEDIMENTO',
        shortLabel: 'Verde',
        message: 'Bajo riesgo en sedimento (< 50 ppb). La prueba finaliza en Nivel 1.',
        normRef: 'Referencia: CCME Canadá (ISQG: 170 ppb | PEL efecto probable: 486 ppb base seca).',
      };
    }
    if (concPpb <= 170) {
      return {
        level: 'yellow',
        tone: 'mid',
        label: 'AMARILLO — ALERTA EN SEDIMENTO',
        shortLabel: 'Amarillo',
        message: 'Alerta en sedimento (50–170 ppb) — Activar Nivel 2 (UV-C 254 nm) para verificar metilación.',
        normRef: 'Referencia: CCME Canadá (umbral ISQG: 170 ppb base seca).',
      };
    }
    const pelExtra =
      concPpb > 486
        ? ' Supera además el umbral de efecto probable CCME PEL (486 ppb base seca).'
        : ' Umbral de efecto probable CCME PEL: 486 ppb base seca.';
    return {
      level: 'red',
      tone: 'bad',
      label: 'ROJO — PELIGRO CRÍTICO EN LODO',
      shortLabel: 'Rojo',
      message:
        'Peligro Crítico en lodo (supera umbral CCME 170 ppb) — Activar Nivel 2 (UV-C) y enviar a laboratorio acreditado.',
      normRef: 'Referencia: CCME Canadá (ISQG: 170 ppb).' + pelExtra,
    };
  }

  // ---------- Señal Acústica / Háptica Suave para Activación Nivel 2 ----------

  function triggerLevel2AlertSignal(severity) {
    // 1. Vibración móvil (si el navegador/dispositivo la soporta)
    try {
      if (navigator.vibrate) {
        navigator.vibrate(severity === 'red' ? [140, 80, 180] : [110, 70, 110]);
      }
    } catch (_) {
      // Ignorar si no está soportado
    }

    // 2. Doble tono institucional suave vía Web Audio API
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const freqs = severity === 'red' ? [660, 880] : [523.25, 659.25];

      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(f, now + idx * 0.16);
        gain.gain.setValueAtTime(0.001, now + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.16 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.16);
        osc.stop(now + idx * 0.16 + 0.15);
      });
    } catch (_) {
      // Sin audio si el navegador bloquea reproducción automática
    }
  }

  // ---------- Procesamiento Real en HTML5 Canvas ----------

  function drawEmptyCanvas(tubeKey) {
    const canvas = tubeKey === 'A' ? dom.canvasA : dom.canvasC;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#1F1D1A';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Retícula cartográfica sutil
    ctx.strokeStyle = 'rgba(233, 228, 216, 0.08)';
    ctx.lineWidth = 1;
    for (let x = 20; x < CANVAS_W; x += 20) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CANVAS_H);
      ctx.stroke();
    }
    for (let y = 20; y < CANVAS_H; y += 20) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(CANVAS_W, y);
      ctx.stroke();
    }

    const rx = Math.floor((CANVAS_W - ROI_SIZE) / 2);
    const ry = Math.floor((CANVAS_H - ROI_SIZE) / 2);
    drawRoiOverlay(ctx, rx, ry);

    ctx.fillStyle = '#E9E4D8';
    ctx.font = '600 12px "Segoe UI", Roboto, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      tubeKey === 'A' ? 'Tubo A (Tapa Amarilla) — Esperando captura' : 'Tubo C (Tapa Naranja) — Esperando captura',
      CANVAS_W / 2,
      40
    );

    ctx.fillStyle = '#A8A295';
    ctx.font = '400 11px "Segoe UI", Roboto, sans-serif';
    ctx.fillText('Centra el líquido dentro del recuadro verde 50×50 px', CANVAS_W / 2, CANVAS_H - 32);
  }

  function drawRoiOverlay(ctx, x, y) {
    ctx.save();
    ctx.strokeStyle = 'rgba(29, 27, 24, 0.65)';
    ctx.lineWidth = 3.5;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(x + 0.5, y + 0.5, ROI_SIZE, ROI_SIZE);

    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(x + 0.5, y + 0.5, ROI_SIZE, ROI_SIZE);

    const cx = x + ROI_SIZE / 2;
    const cy = y + ROI_SIZE / 2;
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.85)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy);
    ctx.lineTo(cx + 5, cy);
    ctx.moveTo(cx, cy - 5);
    ctx.lineTo(cx, cy + 5);
    ctx.stroke();
    ctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function buildSyntheticVialCanvas(tubeKey, demoTube) {
    const off = document.createElement('canvas');
    off.width = CANVAS_W;
    off.height = CANVAS_H;
    const ctx = off.getContext('2d');

    ctx.fillStyle = '#2B2824';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Tarjeta blanca difusora de referencia detrás del tubo
    ctx.fillStyle = '#F3EFE7';
    roundRect(ctx, 72, 16, 176, 188, 6);
    ctx.fill();

    const vialW = 104;
    const vialX = (CANVAS_W - vialW) / 2;
    const vialTop = 34;
    const vialH = 164;

    // Tapa (Amarilla para Tubo A, Naranja para Tubo C)
    const capColor = tubeKey === 'A' ? '#D49300' : '#D95D1E';
    const capDark = tubeKey === 'A' ? '#8A6410' : '#963B0A';
    const capGrad = ctx.createLinearGradient(vialX, 0, vialX + vialW, 0);
    capGrad.addColorStop(0, capDark);
    capGrad.addColorStop(0.5, capColor);
    capGrad.addColorStop(1, capDark);
    ctx.fillStyle = capGrad;
    roundRect(ctx, vialX + 4, 18, vialW - 8, 24, 4);
    ctx.fill();

    // Cuerpo de vidrio
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    roundRect(ctx, vialX, vialTop, vialW, vialH, 14);
    ctx.fill();

    // Columna de líquido (color RGB exacto en el centro 50×50 px para lectura real getImageData)
    const liqX = vialX + 5;
    const liqY = 58;
    const liqW = vialW - 10;
    const liqH = 134;
    const { r, g, b } = demoTube;

    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    roundRect(ctx, liqX, liqY, liqW, liqH, 10);
    ctx.fill();

    // Menisco superior (fuera de ROI)
    ctx.fillStyle = `rgba(${Math.min(255, r + 14)}, ${Math.min(255, g + 14)}, ${Math.min(255, b + 14)}, 0.85)`;
    ctx.beginPath();
    ctx.ellipse(CANVAS_W / 2, liqY + 2, liqW / 2 - 2, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Brillos laterales fuera de ROI (x = 135..185 queda completamente limpio)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    roundRect(ctx, vialX + 6, vialTop + 10, 8, vialH - 22, 4);
    ctx.fill();

    ctx.fillStyle = 'rgba(29, 27, 24, 0.08)';
    roundRect(ctx, vialX + vialW - 12, vialTop + 10, 6, vialH - 22, 3);
    ctx.fill();

    ctx.strokeStyle = 'rgba(79, 75, 67, 0.55)';
    ctx.lineWidth = 1.5;
    roundRect(ctx, vialX, vialTop, vialW, vialH, 14);
    ctx.stroke();

    ctx.fillStyle = '#4F4B43';
    ctx.font = '600 10px Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(demoTube.label || `Tubo ${tubeKey}`, 10, 18);

    return off;
  }

  function loadImageFileToTube(tubeKey, file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const off = document.createElement('canvas');
        off.width = CANVAS_W;
        off.height = CANVAS_H;
        const ctx = off.getContext('2d');

        const imgRatio = img.width / img.height;
        const canvasRatio = CANVAS_W / CANVAS_H;
        let sx = 0, sy = 0, sw = img.width, sh = img.height;

        if (imgRatio > canvasRatio) {
          sw = img.height * canvasRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / canvasRatio;
          sy = (img.height - sh) / 2;
        }

        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, CANVAS_W, CANVAS_H);

        state.originMode = 'real';
        const tube = state.tubes[tubeKey];
        tube.id = Date.now();
        tube.sourceCanvas = off;
        tube.hasImage = true;
        tube.roiX = Math.floor((CANVAS_W - ROI_SIZE) / 2);
        tube.roiY = Math.floor((CANVAS_H - ROI_SIZE) / 2);

        analyzeTubeCanvas(tubeKey, true);
        showToast(`Foto real analizada en Tubo ${tubeKey}`);
      };
      img.onerror = () => showToast('No se pudo leer la imagen seleccionada.');
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  function analyzeTubeCanvas(tubeKey, allowSignal = false) {
    const tube = state.tubes[tubeKey];
    const canvas = tubeKey === 'A' ? dom.canvasA : dom.canvasC;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    if (!tube.hasImage || !tube.sourceCanvas) {
      drawEmptyCanvas(tubeKey);
      return;
    }

    // 1. Dibujar imagen fuente limpia
    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.drawImage(tube.sourceCanvas, 0, 0);

    // 2. Extraer promedio REAL de R, G, B dentro de la ROI 50×50 px
    const imgData = ctx.getImageData(tube.roiX, tube.roiY, ROI_SIZE, ROI_SIZE);
    const data = imgData.data;
    const totalPixels = ROI_SIZE * ROI_SIZE;

    let sumR = 0, sumG = 0, sumB = 0;
    for (let i = 0; i < data.length; i += 4) {
      sumR += data[i];
      sumG += data[i + 1];
      sumB += data[i + 2];
    }

    // 3. Dibujar guía verde punteada encima
    drawRoiOverlay(ctx, tube.roiX, tube.roiY);

    // 4. Cuantificar
    tube.metrics = computeQuantification(sumR / totalPixels, sumG / totalPixels, sumB / totalPixels, state.matrix);

    const defaultX = Math.floor((CANVAS_W - ROI_SIZE) / 2);
    const defaultY = Math.floor((CANVAS_H - ROI_SIZE) / 2);
    const centerBtn = tubeKey === 'A' ? dom.centerRoiA : dom.centerRoiC;
    const isOffCenter = Math.abs(tube.roiX - defaultX) > 2 || Math.abs(tube.roiY - defaultY) > 2;
    centerBtn.classList.toggle('hidden', !isOffCenter);

    // 5. Emitir señal de activación Nivel 2 si Tubo A da Amarillo o Rojo
    if (tubeKey === 'A' && allowSignal) {
      const ev = evaluateSemaphore(state.matrix, tube.metrics.finalPpb);
      if ((ev.level === 'yellow' || ev.level === 'red') && state.lastSignaledTubeAId !== tube.id) {
        state.lastSignaledTubeAId = tube.id;
        triggerLevel2AlertSignal(ev.level);
      }
    }

    updateAllUI();
  }

  // ---------- Navegación de Vistas y Pasos ----------

  function switchView(viewName) {
    state.view = viewName;
    dom.navMeasure.classList.toggle('is-active', viewName === 'measure');
    dom.navHistory.classList.toggle('is-active', viewName === 'history');
    dom.navProtocol.classList.toggle('is-active', viewName === 'protocol');

    dom.viewMeasure.classList.toggle('is-active', viewName === 'measure');
    dom.viewHistory.classList.toggle('is-active', viewName === 'history');
    dom.viewProtocol.classList.toggle('is-active', viewName === 'protocol');

    const titles = {
      measure: [
        'Medición Guiada por Niveles',
        'Protocolo Plug & Play en 2 niveles: Tamizaje Hg²⁺ (5 min) y Especiación UV-C CH₃Hg⁺ (+5–8 min).',
      ],
      history: [
        'Historial de Cuencas y Exportación CSV',
        'Registros almacenados localmente en el dispositivo con filtros por matriz y estado del semáforo.',
      ],
      protocol: [
        'Calibración Óptica, Normativa y EPPs',
        'Curva lineal AgNPs (R² = 0.992), umbrales NB 512 / Ley 1333 RMCH / CCME y guía de bioseguridad.',
      ],
    };

    dom.topbarTitle.textContent = titles[viewName][0];
    dom.topbarSub.textContent = titles[viewName][1];

    if (viewName === 'protocol') {
      renderCalibrationChart();
    }
  }

  function goToStep(stepIndex) {
    const mA = state.tubes.A.metrics;
    const level1Eval = mA ? evaluateSemaphore(state.matrix, mA.finalPpb) : null;
    const level2Unlocked = Boolean(
      level1Eval && (level1Eval.level === 'yellow' || level1Eval.level === 'red' || state.level2ManualUnlock || state.tubes.C.metrics)
    );

    if (stepIndex === 2 && !level2Unlocked) {
      showToast('Nivel 2 solo se habilita ante un positivo Amarillo/Rojo en Nivel 1 (o desbloqueo manual).');
      return;
    }
    if (stepIndex === 3 && !mA) {
      showToast('Primero completa el Tamizaje de Nivel 1 (Tubo A).');
      return;
    }

    state.step = stepIndex;
    updateAllUI();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- Sincronización de Interfaz ----------

  function updateAllUI() {
    const mat = MATRICES[state.matrix];

    // Topbar Badges
    dom.headerMatrixPill.textContent = mat.pillText;
    dom.originBadge.className = `origin ${state.originMode === 'demo' ? 'origin--demo' : 'origin--real'}`;
    dom.originBadge.textContent = state.originMode === 'demo' ? 'Escenario Demo' : 'Modo Campo';

    // Selector Matriz (Paso 0)
    dom.btnMatrixWater.classList.toggle('is-selected', state.matrix === 'water');
    dom.btnMatrixWater.setAttribute('aria-checked', String(state.matrix === 'water'));
    dom.btnMatrixSludge.classList.toggle('is-selected', state.matrix === 'sludge');
    dom.btnMatrixSludge.setAttribute('aria-checked', String(state.matrix === 'sludge'));
    dom.sludgeReminder.classList.toggle('hidden', state.matrix !== 'sludge');

    // Recalcular métricas activas si cambió matriz
    ['A', 'C'].forEach((k) => {
      const tube = state.tubes[k];
      if (tube.metrics) {
        tube.metrics = computeQuantification(tube.metrics.r, tube.metrics.g, tube.metrics.b, state.matrix);
      }
      renderTubeTelemetry(k);
    });

    const mA = state.tubes.A.metrics;
    const mC = state.tubes.C.metrics;
    const level1Eval = mA ? evaluateSemaphore(state.matrix, mA.finalPpb) : null;
    const isPositiveL1 = Boolean(level1Eval && (level1Eval.level === 'yellow' || level1Eval.level === 'red'));
    const level2Unlocked = Boolean(isPositiveL1 || state.level2ManualUnlock || mC);

    // Mostrar/ocultar paneles de pasos
    dom.stepPanel0.classList.toggle('hidden', state.step !== 0);
    dom.stepPanel1.classList.toggle('hidden', state.step !== 1);
    dom.stepPanel2.classList.toggle('hidden', state.step !== 2);
    dom.stepPanel3.classList.toggle('hidden', state.step !== 3);

    // Estado del Stepper
    dom.stepTab0.className = `step-tab ${state.step === 0 ? 'is-current' : 'is-done'}`;
    dom.stepTab1.className = `step-tab ${state.step === 1 ? 'is-current' : mA ? 'is-done' : ''}`;

    dom.stepTab2.disabled = !level2Unlocked;
    const shouldPulseTab2 = isPositiveL1 && !mC && state.step !== 2;
    dom.stepTab2.className = `step-tab ${
      state.step === 2
        ? 'is-current'
        : mC
          ? 'is-done'
          : shouldPulseTab2
            ? 'is-alert-pulse'
            : ''
    }`;
    dom.stepTab2Sub.textContent = mC
      ? 'Completado (UV-C)'
      : isPositiveL1
        ? '¡SEÑAL ACTIVA! (+5–8 min)'
        : level2Unlocked
          ? 'Desbloqueado manual'
          : mA
            ? 'No requerido (Verde)'
            : 'Solo positivos (+ / ++)';

    dom.stepTab3.disabled = !mA;
    dom.stepTab3.className = `step-tab ${state.step === 3 ? 'is-current' : ''}`;

    // Banner de Señal Nivel 2 (visible cuando Nivel 1 dio Amarillo/Rojo y aún no se completa Tubo C)
    if (isPositiveL1 && !mC && state.step !== 2) {
      dom.level2SignalBanner.classList.remove('hidden', 'is-yellow');
      if (level1Eval.level === 'yellow') {
        dom.level2SignalBanner.classList.add('is-yellow');
      }
      const colorWord = level1Eval.level === 'red' ? 'ROJO (Peligro Crítico)' : 'AMARILLO (Alerta)';
      dom.signalKicker.textContent = `SEÑAL DE ACTIVACIÓN NIVEL 2 — POSITIVO ${colorWord} CONFIRMADO`;
      dom.signalText.textContent =
        state.matrix === 'sludge'
          ? `Nivel 1 detectó ${mA.finalPpb.toFixed(1)} ppb en lodo/sedimento. Se habilitó el Nivel 2 (Cámara UV-C 254 nm, +5 a 8 min) para confirmar metilmercurio (CH₃Hg⁺).`
          : `Nivel 1 detectó ${mA.finalPpb.toFixed(1)} ppb de Hg²⁺ en agua. Se habilitó el Nivel 2 (Cámara UV-C 254 nm) para especiación en efluentes críticos y envío a laboratorio.`;
      dom.btnSignalGoLevel2.className = `btn ${level1Eval.level === 'red' ? 'btn--bad' : 'btn--gold'}`;
    } else {
      dom.level2SignalBanner.classList.add('hidden');
    }

    // Panel Nivel 2 Lock / Signal highlight
    dom.stepPanel2.classList.toggle('is-locked', !level2Unlocked);
    dom.stepPanel2.classList.toggle('is-signaled', isPositiveL1 && !mC);

    // Compuerta Nivel 1 dentro de Paso 1
    updateLevel1Gate(mA, mC, level1Eval, level2Unlocked);

    // Dictamen Paso 3
    if (mA) {
      updateResultPanel(mA, mC, level1Eval);
    }

    // Gráfico de calibración SVG en vivo
    renderCalibrationChart();
  }

  function renderTubeTelemetry(tubeKey) {
    const tube = state.tubes[tubeKey];
    const mat = MATRICES[state.matrix];
    const isA = tubeKey === 'A';

    const emptyBox = isA ? dom.telemetryEmptyA : dom.telemetryEmptyC;
    const panel = isA ? dom.telemetryA : dom.telemetryC;

    if (!tube.metrics) {
      emptyBox.classList.remove('hidden');
      panel.classList.add('hidden');
      return;
    }

    emptyBox.classList.add('hidden');
    panel.classList.remove('hidden');

    const m = tube.metrics;
    (isA ? dom.swatchA : dom.swatchC).style.background = `rgb(${m.r}, ${m.g}, ${m.b})`;
    (isA ? dom.rgbTextA : dom.rgbTextC).textContent = `RGB(${m.r}, ${m.g}, ${m.b})`;
    (isA ? dom.hsvTextA : dom.hsvTextC).textContent = `${m.h.toFixed(0)}° / ${m.s.toFixed(1)}% / ${m.v.toFixed(0)}%`;
    (isA ? dom.brTextA : dom.brTextC).textContent = m.br.toFixed(3);
    (isA ? dom.deltaSTextA : dom.deltaSTextC).textContent = `${m.deltaS.toFixed(1)}%`;
    (isA ? dom.concLabelA : dom.concLabelC).textContent = isA ? `Hg²⁺ (${mat.unitShort})` : `Hg Total (${mat.unitShort})`;
    (isA ? dom.concTextA : dom.concTextC).textContent = `${m.finalPpb.toFixed(1)} ${mat.unitShort}`;
  }

  function updateLevel1Gate(mA, mC, level1Eval, level2Unlocked) {
    if (!mA || !level1Eval) {
      dom.level1GateBanner.classList.add('hidden');
      dom.btnUnlockLevel2.classList.add('hidden');
      dom.btnNextFromLevel1.classList.add('hidden');
      return;
    }

    dom.level1GateBanner.className = `gate-box gate-box--${level1Eval.tone}`;
    dom.gateActions.innerHTML = '';

    if (level1Eval.level === 'green') {
      dom.gateTitle.textContent = '✅ Tamizaje Nivel 1 Limpio (Verde) — La prueba finaliza aquí';
      dom.gateDesc.textContent =
        'No se requiere activar Nivel 2 (UV-C), ahorrando tiempo (+5 a 8 min) y reactivos. Puedes pasar directamente al Dictamen y Registro.';

      dom.btnUnlockLevel2.classList.toggle('hidden', level2Unlocked);
      dom.btnNextFromLevel1.classList.remove('hidden');
      dom.btnNextFromLevel1.textContent = 'Ir al Dictamen Final (Paso 3) →';
      dom.btnNextFromLevel1.className = 'btn btn--ok';
      dom.btnNextFromLevel1.dataset.nextStep = '3';
    } else {
      const icon = level1Eval.level === 'red' ? '🚨' : '⚠️';
      dom.gateTitle.textContent = `${icon} Positivo ${level1Eval.shortLabel} Confirmado — Nivel 2 (UV-C) Habilitado`;
      dom.gateDesc.textContent =
        state.matrix === 'sludge'
          ? 'Se emitió la señal para activar la cámara UV-C (254 nm) en Nivel 2 y cuantificar metilmercurio (CH₃Hg⁺) en el sedimento.'
          : 'Se emitió la señal para activar el Nivel 2 (UV-C 254 nm) si se trata de un efluente crítico, o avanzar al Dictamen para envío a laboratorio.';

      const btnJumpL2 = document.createElement('button');
      btnJumpL2.type = 'button';
      btnJumpL2.className = `btn ${level1Eval.level === 'red' ? 'btn--bad' : 'btn--purple'}`;
      btnJumpL2.textContent = 'Ir a Nivel 2 (UV-C 254 nm) →';
      btnJumpL2.addEventListener('click', () => goToStep(2));
      dom.gateActions.appendChild(btnJumpL2);

      dom.btnUnlockLevel2.classList.add('hidden');
      dom.btnNextFromLevel1.classList.remove('hidden');
      dom.btnNextFromLevel1.textContent = mC ? 'Ir al Dictamen Final →' : 'Continuar a Nivel 2 (UV-C) →';
      dom.btnNextFromLevel1.className = 'btn btn--purple';
      dom.btnNextFromLevel1.dataset.nextStep = mC ? '3' : '2';
    }
  }

  function updateResultPanel(mA, mC, level1Eval) {
    const mat = MATRICES[state.matrix];
    const hg2 = mA.finalPpb;
    const hgTotal = mC ? mC.finalPpb : null;
    const methylHg = hgTotal !== null ? Math.max(0, hgTotal - hg2) : null;
    const evalConc = hgTotal !== null ? Math.max(hgTotal, hg2) : hg2;
    const finalEval = evaluateSemaphore(state.matrix, evalConc);

    dom.resultLevelBadge.textContent = hgTotal !== null ? 'Nivel 1 + Nivel 2 (UV-C)' : 'Nivel 1 (Tamizaje)';
    dom.resultTitle.textContent = `Dictamen Normativo — ${mat.shortName}`;

    dom.semaphoreBanner.className = `semaphore-card semaphore-card--${finalEval.tone}`;
    dom.semaphoreBadge.textContent = finalEval.label;
    dom.semaphoreMessage.textContent = finalEval.message;
    dom.semaphoreNormRef.textContent = finalEval.normRef;

    dom.bulbRed.classList.toggle('is-lit', finalEval.level === 'red');
    dom.bulbYellow.classList.toggle('is-lit', finalEval.level === 'yellow');
    dom.bulbGreen.classList.toggle('is-lit', finalEval.level === 'green');

    dom.kpiHg2.textContent = hg2.toFixed(1);
    dom.kpiHgTotal.textContent = hgTotal !== null ? hgTotal.toFixed(1) : '—';
    dom.kpiMethyl.textContent = methylHg !== null ? methylHg.toFixed(1) : '—';

    dom.kpiUnit1.textContent = mat.unit;
    dom.kpiUnit2.textContent =
      hgTotal !== null ? mat.unit : level1Eval.level === 'green' ? 'No requerido (Verde)' : 'Pendiente Nivel 2';
    dom.kpiUnit3.textContent =
      methylHg !== null ? mat.unit : level1Eval.level === 'green' ? 'No requerido (Verde)' : 'Pendiente Nivel 2';

    if (hgTotal !== null && hgTotal > 0) {
      const effectiveTotal = Math.max(hgTotal, hg2);
      const inorgPct = Math.min(100, (hg2 / effectiveTotal) * 100);
      const methylPct = Math.max(0, 100 - inorgPct);

      dom.speciationBarWrap.classList.remove('hidden');
      dom.barInorganic.style.width = `${inorgPct.toFixed(1)}%`;
      dom.barMethyl.style.width = `${methylPct.toFixed(1)}%`;
      dom.speciationPctLabel.textContent = `Hg²⁺ ${inorgPct.toFixed(0)}% • CH₃Hg⁺ ${methylPct.toFixed(0)}%`;
    } else {
      dom.speciationBarWrap.classList.add('hidden');
    }
  }

  // ---------- Gráfico SVG de Calibración (Estética Institucional) ----------

  function renderCalibrationChart() {
    const svg = dom.calibrationChart;
    if (!svg) return;

    const w = 360, h = 190;
    const padL = 44, padR = 18, padT = 16, padB = 32;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxX = 85, maxY = 125;

    const xOf = (ds) => padL + (Math.min(maxX, Math.max(0, ds)) / maxX) * plotW;
    const yOf = (c) => padT + plotH - (Math.min(maxY, Math.max(0, c)) / maxY) * plotH;

    const stdPoints = [
      { ds: 0, c: 0 },
      { ds: 10, c: 14.2 },
      { ds: 20, c: 29.8 },
      { ds: 35, c: 49.5 },
      { ds: 50, c: 73.1 },
      { ds: 70, c: 101.8 },
      { ds: 82.8, c: 120.0 },
    ];

    let markup = '';

    [0, 30, 60, 90, 120].forEach((val) => {
      const y = yOf(val);
      markup += `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="#DCD5C7" stroke-width="1"/>`;
      markup += `<text x="${padL - 7}" y="${y + 3}" text-anchor="end" font-size="9.5" fill="#7C776C" font-family="monospace">${val}</text>`;
    });

    [0, 20, 40, 60, 80].forEach((val) => {
      const x = xOf(val);
      markup += `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + plotH}" stroke="#DCD5C7" stroke-width="1"/>`;
      markup += `<text x="${x}" y="${h - 15}" text-anchor="middle" font-size="9.5" fill="#7C776C" font-family="monospace">${val}</text>`;
    });

    markup += `<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="#1D1B18" stroke-width="1.4"/>`;
    markup += `<line x1="${padL}" y1="${padT + plotH}" x2="${w - padR}" y2="${padT + plotH}" stroke="#1D1B18" stroke-width="1.4"/>`;

    markup += `<text x="${padL + plotW / 2}" y="${h - 2}" text-anchor="middle" font-size="10" font-weight="700" fill="#4F4B43">ΔS (%) = 87.2 − S_muestra</text>`;
    markup += `<text x="12" y="${padT + plotH / 2}" text-anchor="middle" font-size="10" font-weight="700" fill="#4F4B43" transform="rotate(-90 12 ${padT + plotH / 2})">Extracto (ppb)</text>`;

    markup += `<line x1="${xOf(0)}" y1="${yOf(0)}" x2="${xOf(82.8)}" y2="${yOf(120)}" stroke="#1F4E9C" stroke-width="2" stroke-dasharray="5 3"/>`;

    stdPoints.forEach((p) => {
      markup += `<circle cx="${xOf(p.ds)}" cy="${yOf(p.c)}" r="2.8" fill="#7C776C" opacity="0.7"/>`;
    });

    const mA = state.tubes.A.metrics;
    const mC = state.tubes.C.metrics;

    if (mA) {
      const cx = xOf(mA.deltaS);
      const cy = yOf(mA.extractPpb);
      markup += `<circle cx="${cx}" cy="${cy}" r="5.5" fill="#B07D14" stroke="#1D1B18" stroke-width="1.5"/>`;
      markup += `<text x="${Math.min(w - 42, cx + 8)}" y="${Math.max(padT + 10, cy - 5)}" font-size="10" font-weight="700" fill="#8A6410">Tubo A</text>`;
    }

    if (mC) {
      const cx = xOf(mC.deltaS);
      const cy = yOf(mC.extractPpb);
      markup += `<circle cx="${cx}" cy="${cy}" r="5.5" fill="#B6490F" stroke="#1D1B18" stroke-width="1.5"/>`;
      markup += `<text x="${Math.min(w - 42, cx + 8)}" y="${Math.min(padT + plotH - 4, cy + 13)}" font-size="10" font-weight="700" fill="#B6490F">Tubo C</text>`;
    }

    svg.innerHTML = markup;
  }

  // ---------- Escenarios Demo y Reinicio ----------

  function loadDemoScenario(key) {
    const demo = DEMO_SCENARIOS[key];
    if (!demo) return;

    switchView('measure');
    state.originMode = 'demo';
    state.matrix = demo.matrix;
    state.level2ManualUnlock = false;
    state.lastSignaledTubeAId = null;
    state.tubes.A = createEmptyTubeState();
    state.tubes.C = createEmptyTubeState();

    state.tubes.A.id = Date.now();
    state.tubes.A.sourceCanvas = buildSyntheticVialCanvas('A', demo.tubeA);
    state.tubes.A.hasImage = true;
    analyzeTubeCanvas('A', !demo.tubeC);

    if (demo.tubeC) {
      state.tubes.C.id = Date.now() + 1;
      state.tubes.C.sourceCanvas = buildSyntheticVialCanvas('C', demo.tubeC);
      state.tubes.C.hasImage = true;
      analyzeTubeCanvas('C', false);
    } else {
      drawEmptyCanvas('C');
    }

    dom.inputLocation.value = demo.location;
    dom.inputNotes.value = demo.notes;

    state.step = demo.targetStep;
    updateAllUI();
    showToast(`Escenario Demo cargado: ${demo.location}`);
  }

  function resetMeasurementSession() {
    state.originMode = 'real';
    state.step = 0;
    state.level2ManualUnlock = false;
    state.lastSignaledTubeAId = null;
    state.tubes.A = createEmptyTubeState();
    state.tubes.C = createEmptyTubeState();
    dom.cameraInputA.value = '';
    dom.uploadInputA.value = '';
    dom.cameraInputC.value = '';
    dom.uploadInputC.value = '';
    dom.inputLocation.value = '';
    dom.inputNotes.value = '';
    drawEmptyCanvas('A');
    drawEmptyCanvas('C');
    updateAllUI();
    showToast('Ensayo reiniciado. Comienza en Paso 0 (Matriz y EPP).');
  }

  // ---------- Interacción de ROI sobre Canvas ----------

  function attachCanvasRoiPicker(tubeKey, canvasEl) {
    canvasEl.addEventListener('click', (e) => {
      const tube = state.tubes[tubeKey];
      if (!tube.hasImage) return;

      const rect = canvasEl.getBoundingClientRect();
      const scaleX = CANVAS_W / rect.width;
      const scaleY = CANVAS_H / rect.height;
      const clickX = (e.clientX - rect.left) * scaleX;
      const clickY = (e.clientY - rect.top) * scaleY;

      tube.roiX = Math.max(0, Math.min(CANVAS_W - ROI_SIZE, Math.round(clickX - ROI_SIZE / 2)));
      tube.roiY = Math.max(0, Math.min(CANVAS_H - ROI_SIZE, Math.round(clickY - ROI_SIZE / 2)));
      analyzeTubeCanvas(tubeKey, false);
    });
  }

  function recenterRoi(tubeKey) {
    const tube = state.tubes[tubeKey];
    if (!tube.hasImage) return;
    tube.roiX = Math.floor((CANVAS_W - ROI_SIZE) / 2);
    tube.roiY = Math.floor((CANVAS_H - ROI_SIZE) / 2);
    analyzeTubeCanvas(tubeKey, false);
  }

  // ---------- Historial (localStorage) y Exportación CSV ----------

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          state.history = parsed;
          return;
        }
      }
    } catch (_) {
      // Fallback
    }
    state.history = DEFAULT_HISTORY.map((item) => ({ ...item }));
    persistHistory();
  }

  function persistHistory() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.history));
    } catch (_) {
      showToast('No se pudo guardar en almacenamiento local.');
    }
  }

  function handleSaveMeasurement(e) {
    e.preventDefault();
    const mA = state.tubes.A.metrics;
    if (!mA) {
      showToast('Primero completa el análisis del Tubo A (Nivel 1).');
      return;
    }

    const location = dom.inputLocation.value.trim();
    if (!location) {
      dom.inputLocation.focus();
      showToast('Ingresa la ubicación o punto de muestreo.');
      return;
    }

    const mC = state.tubes.C.metrics;
    const hg2 = Number(mA.finalPpb.toFixed(1));
    const hgTotal = mC ? Number(mC.finalPpb.toFixed(1)) : null;
    const methylHg = hgTotal !== null ? Number(Math.max(0, hgTotal - hg2).toFixed(1)) : null;
    const evalConc = hgTotal !== null ? Math.max(hgTotal, hg2) : hg2;
    const sem = evaluateSemaphore(state.matrix, evalConc);

    state.history.unshift({
      id: `meas-${Date.now()}`,
      dateISO: new Date().toISOString(),
      location,
      matrix: state.matrix,
      hg2,
      hgTotal,
      methylHg,
      level2Used: hgTotal !== null,
      semaphore: sem.level,
      notes: dom.inputNotes.value.trim(),
    });

    persistHistory();
    renderHistory();
    showToast('Medición registrada en el historial local.');
  }

  function deleteHistoryItem(id) {
    state.history = state.history.filter((item) => item.id !== id);
    persistHistory();
    renderHistory();
    showToast('Registro eliminado.');
  }

  function restoreDemoHistory() {
    const existingIds = new Set(state.history.map((r) => r.id));
    let added = 0;
    DEFAULT_HISTORY.forEach((demoRec) => {
      if (!existingIds.has(demoRec.id)) {
        state.history.push({ ...demoRec });
        added++;
      }
    });
    if (added === 0) {
      state.history = DEFAULT_HISTORY.map((r) => ({ ...r }));
    }
    persistHistory();
    renderHistory();
    showToast('Datos referenciales de cuencas de Bolivia restaurados.');
  }

  function formatDateDisplay(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('es-BO', {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderHistory() {
    dom.historyCountBadge.textContent = String(state.history.length);

    const total = state.history.length;
    const reds = state.history.filter((r) => r.semaphore === 'red').length;
    const yellows = state.history.filter((r) => r.semaphore === 'yellow').length;
    const greens = state.history.filter((r) => r.semaphore === 'green').length;

    dom.historySummary.innerHTML = `
      <span class="stat-chip">Total: ${total}</span>
      <span class="stat-chip" style="color:var(--ok)">Verde: ${greens}</span>
      <span class="stat-chip" style="color:var(--mid)">Amarillo: ${yellows}</span>
      <span class="stat-chip" style="color:var(--bad)">Rojo: ${reds}</span>
    `;

    const filtered = state.history.filter((item) => {
      if (state.filter === 'water') return item.matrix === 'water';
      if (state.filter === 'sludge') return item.matrix === 'sludge';
      if (state.filter === 'red') return item.semaphore === 'red';
      return true;
    });

    if (filtered.length === 0) {
      dom.historyList.innerHTML = '<div class="telemetry-empty">No hay mediciones registradas para este filtro.</div>';
      return;
    }

    const toneMap = { green: 'ok', yellow: 'mid', red: 'bad' };
    const labelMap = { green: 'Verde', yellow: 'Amarillo', red: 'Rojo' };

    dom.historyList.innerHTML = filtered
      .map((item) => {
        const mat = MATRICES[item.matrix] || MATRICES.water;
        const tone = toneMap[item.semaphore] || 'ok';
        const matTag = item.matrix === 'sludge' ? 'tag--cap-red' : 'tag--blue';
        const hgTotalText = item.hgTotal !== null && item.hgTotal !== undefined ? `${item.hgTotal.toFixed(1)} ppb` : 'N/A (Nivel 1)';
        const methylText = item.methylHg !== null && item.methylHg !== undefined ? `${item.methylHg.toFixed(1)} ppb` : 'N/A';

        return `
          <article class="history-card history-card--${tone}">
            <div class="history-card__top">
              <div>
                <div class="history-card__loc">${escapeHtml(item.location)}</div>
                <span class="history-card__date">${escapeHtml(formatDateDisplay(item.dateISO))}</span>
              </div>
              <div class="badge-row">
                <span class="tag ${matTag}">${escapeHtml(mat.shortName)}</span>
                <span class="semaphore-pill" style="margin:0;background:var(--${tone})">${labelMap[item.semaphore] || item.semaphore}</span>
              </div>
            </div>

            <div class="history-card__metrics">
              <div>
                <small>Hg²⁺ Inorgánico</small>
                <strong class="mono">${item.hg2.toFixed(1)} ppb</strong>
              </div>
              <div>
                <small>Hg Total (UV-C)</small>
                <strong class="mono">${hgTotalText}</strong>
              </div>
              <div>
                <small>CH₃Hg⁺ Metilmercurio</small>
                <strong class="mono">${methylText}</strong>
              </div>
            </div>

            ${item.notes ? `<p class="small" style="margin:10px 0 0;color:var(--ink-2)">${escapeHtml(item.notes)}</p>` : ''}

            <div class="history-card__foot">
              <span>Unidad: ${mat.unit}</span>
              <button type="button" class="btn-link-del" data-delete-id="${escapeHtml(item.id)}">Eliminar</button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function exportHistoryToCsv() {
    if (state.history.length === 0) {
      showToast('No hay registros para exportar.');
      return;
    }

    const headers = [
      'Fecha_ISO',
      'Ubicacion',
      'Matriz',
      'Factor_Dilucion',
      'Unidad',
      'Hg2_Inorganico_ppb',
      'Hg_Total_UVC_ppb',
      'CH3Hg_Metilmercurio_ppb',
      'Nivel_2_UVC',
      'Semaforo',
      'Observaciones',
    ];

    const semMap = { green: 'VERDE', yellow: 'AMARILLO', red: 'ROJO' };
    const csvEscape = (val) => {
      const s = val === null || val === undefined ? '' : String(val);
      return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const rows = state.history.map((item) => {
      const mat = MATRICES[item.matrix] || MATRICES.water;
      return [
        item.dateISO,
        item.location,
        mat.shortName,
        mat.factor,
        mat.unit,
        item.hg2.toFixed(1),
        item.hgTotal !== null && item.hgTotal !== undefined ? item.hgTotal.toFixed(1) : '',
        item.methylHg !== null && item.methylHg !== undefined ? item.methylHg.toFixed(1) : '',
        item.level2Used ? 'SI' : 'NO',
        semMap[item.semaphore] || item.semaphore,
        item.notes || '',
      ]
        .map(csvEscape)
        .join(',');
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hgsense_agnps_historial_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(`CSV exportado (${state.history.length} registros).`);
  }

  // ---------- Toast ----------

  let toastTimer = null;
  function showToast(msg) {
    dom.toast.textContent = msg;
    dom.toast.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.toast.classList.remove('is-show'), 3000);
  }

  // ---------- Eventos ----------

  function bindEvents() {
    // Navegación lateral
    [dom.navMeasure, dom.navHistory, dom.navProtocol].forEach((link) => {
      link.addEventListener('click', (e) => {
        e.preventDefault();
        switchView(link.dataset.view);
      });
    });

    // Escenarios Demo y Reinicio
    dom.demoButtons.forEach((btn) => {
      btn.addEventListener('click', () => loadDemoScenario(btn.dataset.demo));
    });
    dom.btnResetSession.addEventListener('click', resetMeasurementSession);

    // Stepper
    dom.stepTab0.addEventListener('click', () => goToStep(0));
    dom.stepTab1.addEventListener('click', () => goToStep(1));
    dom.stepTab2.addEventListener('click', () => goToStep(2));
    dom.stepTab3.addEventListener('click', () => goToStep(3));

    // Señal Nivel 2 CTA
    dom.btnSignalGoLevel2.addEventListener('click', () => goToStep(2));

    // Matriz (Paso 0)
    dom.btnMatrixWater.addEventListener('click', () => {
      state.matrix = 'water';
      updateAllUI();
    });
    dom.btnMatrixSludge.addEventListener('click', () => {
      state.matrix = 'sludge';
      updateAllUI();
    });
    dom.btnGoStep1.addEventListener('click', () => goToStep(1));

    // Captura de imágenes
    dom.cameraInputA.addEventListener('change', (e) => loadImageFileToTube('A', e.target.files[0]));
    dom.uploadInputA.addEventListener('change', (e) => loadImageFileToTube('A', e.target.files[0]));
    dom.cameraInputC.addEventListener('change', (e) => loadImageFileToTube('C', e.target.files[0]));
    dom.uploadInputC.addEventListener('change', (e) => loadImageFileToTube('C', e.target.files[0]));

    attachCanvasRoiPicker('A', dom.canvasA);
    attachCanvasRoiPicker('C', dom.canvasC);
    dom.centerRoiA.addEventListener('click', () => recenterRoi('A'));
    dom.centerRoiC.addEventListener('click', () => recenterRoi('C'));

    // Botones de navegación entre pasos
    dom.btnBackStep0.addEventListener('click', () => goToStep(0));
    dom.btnUnlockLevel2.addEventListener('click', () => {
      state.level2ManualUnlock = true;
      updateAllUI();
      goToStep(2);
      showToast('Nivel 2 (UV-C) desbloqueado manualmente.');
    });
    dom.btnNextFromLevel1.addEventListener('click', () => {
      const next = Number(dom.btnNextFromLevel1.dataset.nextStep || 3);
      goToStep(next);
    });
    dom.btnBackStep1.addEventListener('click', () => goToStep(1));
    dom.btnGoStep3.addEventListener('click', () => goToStep(3));
    dom.btnBackFromResult.addEventListener('click', () => {
      goToStep(state.tubes.C.metrics ? 2 : 1);
    });
    dom.btnNewMeasurement.addEventListener('click', resetMeasurementSession);

    // Guardar historial
    dom.saveForm.addEventListener('submit', handleSaveMeasurement);

    // Filtros e historial
    dom.filterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.filter = btn.dataset.filter;
        dom.filterButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
        renderHistory();
      });
    });

    dom.historyList.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-delete-id]');
      if (btn) deleteHistoryItem(btn.dataset.deleteId);
    });

    dom.btnExportCsv.addEventListener('click', exportHistoryToCsv);
    dom.btnRestoreDemoHistory.addEventListener('click', restoreDemoHistory);
  }

  // ---------- Inicialización ----------
  function init() {
    loadHistory();
    drawEmptyCanvas('A');
    drawEmptyCanvas('C');
    bindEvents();
    updateAllUI();
    renderHistory();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
