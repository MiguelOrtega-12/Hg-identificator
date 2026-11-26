/* ==========================================================================
   HgSense AgNPs — Motor Integral de Campo, Riesgo 3×3 y Priorización
   Vanilla JS | HTML5 Canvas (Zona + ROI 50×50 px) | Calibración R²=0.992
   ========================================================================== */

(() => {
  'use strict';

  // ---------- Constantes Ópticas, Calibración y Tarifas ----------
  const BLANK_REF = { r: 235, g: 195, b: 30, s: 87.2 };
  const CALIBRATION_SLOPE = 1.45; // Conc_extracto_ppb = Delta_S * 1.45 (R² = 0.992)
  const ROI_SIZE = 50;
  const CANVAS_W = 320;
  const CANVAS_H = 220;
  const ZONE_W = 360;
  const ZONE_H = 240;
  const STORAGE_KEY = 'hgsense_agnps_history_v2';
  const LEGACY_STORAGE_KEY = 'hgsense_agnps_history_v1';

  const MATRICES = {
    water: {
      key: 'water',
      name: 'Agua (Puntos calientes / Efluentes)',
      shortName: 'Agua',
      factor: 1,
      unit: 'ppb (µg/L)',
      unitShort: 'ppb',
      massFactor: 0.001, // Vol (m³) × ppb × 0.001 = gramos Hg
      remediationRateUsd: 15, // $15 / m³ agua
    },
    sludge: {
      key: 'sludge',
      name: 'Lodo / Sedimento (Frasco 0 - Tapa Roja)',
      shortName: 'Lodo / Sedimento',
      factor: 10,
      unit: 'ppb (µg/kg base seca)',
      unitShort: 'ppb',
      massFactor: 0.0014, // Vol (m³) × ppb × 0.0014 (densidad ~1.4 t/m³) = gramos Hg
      remediationRateUsd: 85, // $85 / m³ lodo
    },
  };

  // Costos referenciales de monitoreo (USD / muestra) para cálculo de ahorro AgNPs vs Laboratorio
  const LAB_COST_L1_USD = 120;
  const LAB_COST_L2_USD = 240;
  const AGNPS_COST_L1_USD = 6;
  const AGNPS_COST_L2_USD = 12;

  // ---------- Escenarios Demo Realistas (Zona + AgNPs) ----------
  const DEMO_SCENARIOS = {
    clean_water: {
      matrix: 'water',
      targetStep: 1,
      zone: { length: 8, width: 5, depth: 0.5, refSize: 1.0, refName: 'Vara/Pala 1.0 m' }, // 20 m³
      location: 'Río Alto Beni — Zona de Cabecera',
      notes: 'Tamizaje Nivel 1 limpio (< 5 ppb). Prueba finalizada ahorrando reactivos (Demo).',
      tubeA: { r: 234, g: 194, b: 32, label: 'Tubo A • Agua Limpia' },
      tubeC: null,
    },
    mine_effluent: {
      matrix: 'water',
      targetStep: 1,
      zone: { length: 18, width: 10, depth: 0.5, refSize: 1.0, refName: 'Vara/Pala 1.0 m' }, // 90 m³
      location: 'Efluente Minero — Quebrada Mapiri',
      notes: 'Descarga minera severa confirmada en Nivel 1 (> 20 ppb). Señal Nivel 2 activada (Demo).',
      tubeA: { r: 235, g: 212, b: 102, label: 'Tubo A • Efluente Minero' },
      tubeC: null,
    },
    anoxic_sludge: {
      matrix: 'sludge',
      targetStep: 3,
      zone: { length: 30, width: 22, depth: 1.0, refSize: 1.0, refName: 'Vara/Pala 1.0 m' }, // 660 m³
      location: 'Poza Minera Anóxica — Cuenca Tipuani',
      notes: 'Sedimento anóxico con foco activo de metilación confirmado por UV-C 254 nm (Demo).',
      tubeA: { r: 235, g: 204, b: 64, label: 'Tubo A • Lodo 10×' },
      tubeC: { r: 235, g: 216, b: 120, label: 'Tubo C • Post UV-C 254 nm' },
    },
  };

  // ---------- 4 Sitios Demo Precargados de Bolivia (Volúmenes realistas 30–1,200 m³) ----------
  const DEFAULT_HISTORY = [
    {
      id: 'demo-bo-1',
      dateISO: '2026-11-20T09:15:00',
      location: 'Río Beni — Sector Rurrenabaque (Control)',
      matrix: 'water',
      lengthM: 10,
      widthM: 7,
      depthM: 0.5,
      areaM2: 70,
      volumeM3: 35,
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
      lengthM: 20,
      widthM: 18,
      depthM: 0.5,
      areaM2: 360,
      volumeM3: 180,
      hg2: 14.8,
      hgTotal: null,
      methylHg: null,
      level2Used: false,
      semaphore: 'yellow',
      notes: 'Alerta temprana de descarga Hg²⁺ (supera RMCH 1–2 ppb). Monitoreo continuo.',
    },
    {
      id: 'demo-bo-4',
      dateISO: '2026-11-24T16:05:00',
      location: 'Lago Titicaca — Bahía Cohana (Sedimento)',
      matrix: 'sludge',
      lengthM: 30,
      widthM: 28,
      depthM: 0.5,
      areaM2: 840,
      volumeM3: 420,
      hg2: 86.2,
      hgTotal: 129.4,
      methylHg: 43.2,
      level2Used: true,
      semaphore: 'yellow',
      notes: 'Sedimento lacustre con metilación confirmada en Nivel 2 UV-C.',
    },
    {
      id: 'demo-bo-3',
      dateISO: '2026-11-23T11:20:00',
      location: 'Mapiri — Poza de Relave Anóxica #2',
      matrix: 'sludge',
      lengthM: 46,
      widthM: 25,
      depthM: 1.0,
      areaM2: 1150,
      volumeM3: 1150,
      hg2: 209.3,
      hgTotal: 554.8,
      methylHg: 345.5,
      level2Used: true,
      semaphore: 'red',
      notes: 'Supera umbral CCME (170 ppb) y PEL (486 ppb). Foco crítico de CH₃Hg⁺.',
    },
  ];

  // ---------- Configuración Matriz de Riesgos 3×3 ----------
  // Filas (Eje Y): high, medium, low | Columnas (Eje X): small (<50), medium (50-500), large (>500)
  const RISK_CELLS_DEF = [
    { sev: 'high', vol: 'small', tier: 'high', tierLabel: 'ALTO', action: 'Contención focalizada del punto caliente, señalización de peligro y confirmación inmediata en laboratorio acreditado (CV-AAS/ICP-MS).' },
    { sev: 'high', vol: 'medium', tier: 'high', tierLabel: 'ALTO', action: 'Restringir uso del agua/pesca, activar plan de mitigación de metilmercurio y programar remoción o estabilización de lodos.' },
    { sev: 'high', vol: 'large', tier: 'critical', tierLabel: 'CRÍTICO', action: 'Intervención urgente prioritaria: cierre de descarga, remediación in situ de gran volumen, alerta sanitaria comunitaria y auditoría ambiental.' },

    { sev: 'medium', vol: 'small', tier: 'moderate', tierLabel: 'MODERADO', action: 'Monitoreo periódico quincenal con AgNPs e inspección de la fuente de descarga aguas arriba.' },
    { sev: 'medium', vol: 'medium', tier: 'moderate', tierLabel: 'MODERADO', action: 'Activar vigilancia ambiental continua, verificar cumplimiento Ley 1333 RMCH y evaluar trampas de sedimentación.' },
    { sev: 'medium', vol: 'large', tier: 'high', tierLabel: 'ALTO', action: 'Por el alto volumen afectado (> 500 m³), priorizar muestreo compuesto y medidas preventivas antes de que escale la metilación.' },

    { sev: 'low', vol: 'small', tier: 'low', tierLabel: 'BAJO', action: 'Sin contaminación aguda detectada. Mantener control rutinario y lote de 5% auditoría NB 512.' },
    { sev: 'low', vol: 'medium', tier: 'low', tierLabel: 'BAJO', action: 'Riesgo bajo. Conservar punto como línea base de cuenca y repetir tamizaje estacional.' },
    { sev: 'low', vol: 'large', tier: 'moderate', tierLabel: 'MODERADO', action: 'Concentración baja en gran volumen; mantener vigilancia preventiva por potencial arrastre de sedimentos en época de lluvias.' },
  ];

  // ---------- Estado Global ----------
  const state = {
    view: 'measure', // 'measure' | 'risks' | 'priorities'
    step: 0, // 0: Zona y Volumen, 1: Nivel 1, 2: Nivel 2, 3: Dictamen
    matrix: 'water',
    originMode: 'real',
    level2ManualUnlock: false,
    lastSignaledTubeAId: null,
    priorityFilter: 'all',
    selectedRiskCellKey: 'high-large',
    selectedRiskSiteId: 'demo-bo-3',
    zone: {
      hasPhoto: false,
      isDemoPhoto: false,
      photoCanvas: null,
      refSize: 1.0,
      refName: 'Vara/Pala 1.0 m',
      lengthM: 8,
      widthM: 5,
      depthM: 0.5,
    },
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

  // ---------- Referencias DOM ----------
  const dom = {
    navMeasure: document.getElementById('navMeasure'),
    navRisks: document.getElementById('navRisks'),
    navPriorities: document.getElementById('navPriorities'),
    topTabMeasure: document.getElementById('topTabMeasure'),
    topTabRisks: document.getElementById('topTabRisks'),
    topTabPriorities: document.getElementById('topTabPriorities'),
    sitesCountBadge: document.getElementById('sitesCountBadge'),

    topbarTitle: document.getElementById('topbarTitle'),
    topbarSub: document.getElementById('topbarSub'),
    headerMatrixPill: document.getElementById('headerMatrixPill'),
    originBadge: document.getElementById('originBadge'),

    viewMeasure: document.getElementById('viewMeasure'),
    viewRisks: document.getElementById('viewRisks'),
    viewPriorities: document.getElementById('viewPriorities'),

    btnResetSession: document.getElementById('btnResetSession'),
    demoButtons: document.querySelectorAll('.demo-btn'),

    stepTab0: document.getElementById('stepTab0'),
    stepTab0Sub: document.getElementById('stepTab0Sub'),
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

    // Zona y Volumen
    cameraZoneInput: document.getElementById('cameraZoneInput'),
    uploadZoneInput: document.getElementById('uploadZoneInput'),
    btnLoadDemoZone: document.getElementById('btnLoadDemoZone'),
    canvasZone: document.getElementById('canvasZone'),
    zoneCanvasCaption: document.getElementById('zoneCanvasCaption'),
    zoneCanvasDimLabel: document.getElementById('zoneCanvasDimLabel'),
    refButtons: document.querySelectorAll('[data-ref]'),
    refEquivalenceHint: document.getElementById('refEquivalenceHint'),
    zoneLengthRange: document.getElementById('zoneLengthRange'),
    zoneLengthNum: document.getElementById('zoneLengthNum'),
    zoneWidthRange: document.getElementById('zoneWidthRange'),
    zoneWidthNum: document.getElementById('zoneWidthNum'),
    depthButtons: document.querySelectorAll('[data-depth]'),
    zoneDepthManual: document.getElementById('zoneDepthManual'),
    zoneAreaOut: document.getElementById('zoneAreaOut'),
    zoneVolumeOut: document.getElementById('zoneVolumeOut'),
    zoneCostPreviewOut: document.getElementById('zoneCostPreviewOut'),
    btnGoStep1: document.getElementById('btnGoStep1'),

    // Tubo A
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

    // Tubo C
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

    // Dictamen Paso 3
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
    kpiVolume: document.getElementById('kpiVolume'),
    kpiAreaSub: document.getElementById('kpiAreaSub'),
    kpiHgMass: document.getElementById('kpiHgMass'),
    kpiMassFormula: document.getElementById('kpiMassFormula'),
    kpiRemediationCost: document.getElementById('kpiRemediationCost'),
    kpiCostRate: document.getElementById('kpiCostRate'),
    speciationBarWrap: document.getElementById('speciationBarWrap'),
    speciationPctLabel: document.getElementById('speciationPctLabel'),
    barInorganic: document.getElementById('barInorganic'),
    barMethyl: document.getElementById('barMethyl'),
    saveForm: document.getElementById('saveMeasurementForm'),
    inputLocation: document.getElementById('inputLocation'),
    inputNotes: document.getElementById('inputNotes'),
    btnBackFromResult: document.getElementById('btnBackFromResult'),
    btnJumpToMatrix: document.getElementById('btnJumpToMatrix'),
    btnNewMeasurement: document.getElementById('btnNewMeasurement'),
    calibrationChart: document.getElementById('calibrationChart'),

    // Pestaña 2: Matriz de Riesgos
    riskPortfolioKpis: document.getElementById('riskPortfolioKpis'),
    riskMatrixGrid: document.getElementById('riskMatrixGrid'),
    riskDetailPanel: document.getElementById('riskDetailPanel'),

    // Pestaña 3: Prioritarios
    btnRestoreDemoHistory: document.getElementById('btnRestoreDemoHistory'),
    btnExportPriorityCsv: document.getElementById('btnExportPriorityCsv'),
    prioritySummaryKpis: document.getElementById('prioritySummaryKpis'),
    priorityFilterButtons: document.querySelectorAll('#viewPriorities .filter-btn'),
    priorityList: document.getElementById('priorityList'),

    toast: document.getElementById('toast'),
  };

  // ---------- Cálculos Científicos, Volumen, Carga Hg, Costo y Prioridad ----------

  function rgbToHsv(r, g, b) {
    const rn = r / 255, gn = g / 255, bn = b / 255;
    const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === rn) h = 60 * (((gn - bn) / d) % 6);
      else if (max === gn) h = 60 * ((bn - rn) / d + 2);
      else h = 60 * ((rn - gn) / d + 4);
    }
    if (h < 0) h += 360;
    return { h, s: max === 0 ? 0 : (d / max) * 100, v: max * 100 };
  }

  function computeQuantification(r, g, b, matrixKey) {
    const { h, s, v } = rgbToHsv(r, g, b);
    const br = r > 0 ? b / r : 0;
    const deltaS = Math.max(0, BLANK_REF.s - s);
    const extractPpb = deltaS * CALIBRATION_SLOPE;
    const finalPpb = extractPpb * MATRICES[matrixKey].factor;
    return { r: Math.round(r), g: Math.round(g), b: Math.round(b), h, s, v, br, deltaS, extractPpb, finalPpb };
  }

  function getZoneMetrics() {
    const lengthM = Math.max(0.5, Number(state.zone.lengthM) || 1);
    const widthM = Math.max(0.5, Number(state.zone.widthM) || 1);
    const depthM = Math.max(0.05, Number(state.zone.depthM) || 0.2);
    const areaM2 = lengthM * widthM;
    const volumeM3 = areaM2 * depthM;
    return { lengthM, widthM, depthM, areaM2, volumeM3 };
  }

  function computeImpactMetrics(matrixKey, volumeM3, concTotalPpb, level2Used) {
    const mat = MATRICES[matrixKey] || MATRICES.water;
    const vol = Math.max(0, Number(volumeM3) || 0);
    const conc = Math.max(0, Number(concTotalPpb) || 0);
    const hgMassGrams = vol * conc * mat.massFactor;
    const remediationCostUsd = vol * mat.remediationRateUsd;
    const monitoringSavingsUsd = level2Used
      ? LAB_COST_L2_USD - AGNPS_COST_L2_USD
      : LAB_COST_L1_USD - AGNPS_COST_L1_USD;
    return { hgMassGrams, remediationCostUsd, monitoringSavingsUsd };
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
          normRef: 'Normativa: Ley 1333 RMCH Bolivia (1–2 ppb). Nivel 2 (UV-C) habilitado.',
        };
      }
      return {
        level: 'red',
        tone: 'bad',
        label: 'ROJO — PELIGRO CRÍTICO',
        shortLabel: 'Rojo',
        message: 'Peligro Crítico (> 20 ppb) — Descarga severa. Envío obligatorio a laboratorio acreditado (CV-AAS/ICP-MS).',
        normRef: 'Normativa: Supera ampliamente Ley 1333 RMCH (1–2 ppb) y NB 512 (1 ppb).',
      };
    }

    if (concPpb < 50) {
      return {
        level: 'green',
        tone: 'ok',
        label: 'VERDE — BAJO RIESGO EN SEDIMENTO',
        shortLabel: 'Verde',
        message: 'Bajo riesgo en sedimento (< 50 ppb). La prueba finaliza en Nivel 1.',
        normRef: 'Referencia: CCME Canadá (ISQG: 170 ppb | PEL: 486 ppb base seca).',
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
        ? ' Supera además el nivel de efecto probable CCME PEL (486 ppb base seca).'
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

  /**
   * Clasifica un sitio en la Matriz de Riesgos 3×3 y calcula su Índice de Prioridad (0–100).
   */
  function enrichSiteRecord(item) {
    const mat = MATRICES[item.matrix] || MATRICES.water;
    const volumeM3 = Math.max(1, Number(item.volumeM3) || (item.matrix === 'sludge' ? 250 : 60));
    const areaM2 = Number(item.areaM2) || volumeM3 * 2;
    const depthM = Number(item.depthM) || (areaM2 > 0 ? volumeM3 / areaM2 : 0.5);
    const concTotal =
      item.hgTotal !== null && item.hgTotal !== undefined
        ? Math.max(Number(item.hgTotal), Number(item.hg2) || 0)
        : Number(item.hg2) || 0;
    const methyl = item.methylHg !== null && item.methylHg !== undefined ? Math.max(0, Number(item.methylHg)) : 0;

    // 1. Ejes Matriz 3×3
    // Eje Y (Severidad): Alta (Rojo o presencia de CH₃Hg⁺ > 0), Media (Amarillo), Baja (Verde)
    const sevAxis = item.semaphore === 'red' || methyl > 0 ? 'high' : item.semaphore === 'yellow' ? 'medium' : 'low';
    // Eje X (Magnitud / Volumen): Pequeño (<50), Mediano (50–500), Grande (>500)
    const volAxis = volumeM3 < 50 ? 'small' : volumeM3 <= 500 ? 'medium' : 'large';
    const cellKey = `${sevAxis}-${volAxis}`;
    const cellDef = RISK_CELLS_DEF.find((c) => c.sev === sevAxis && c.vol === volAxis) || RISK_CELLS_DEF[8];

    // 2. Carga Total de Hg (g) y Costos (USD)
    const impact = computeImpactMetrics(item.matrix, volumeM3, concTotal, Boolean(item.level2Used));

    // 3. Índice de Prioridad (0 a 100):
    //    45% Concentración total de Hg (severidad normativa)
    //    30% Presencia de Metilmercurio CH₃Hg⁺ (riesgo sanitario/bioacumulación)
    //    25% Volumen afectado (m³)
    let concPts = 0;
    if (item.matrix === 'water') {
      if (concTotal < 5) concPts = (concTotal / 5) * 12;
      else if (concTotal <= 20) concPts = 12 + ((concTotal - 5) / 15) * 18;
      else concPts = 30 + Math.min(1, (concTotal - 20) / 40) * 15;
    } else {
      if (concTotal < 50) concPts = (concTotal / 50) * 12;
      else if (concTotal <= 170) concPts = 12 + ((concTotal - 50) / 120) * 16;
      else concPts = 28 + Math.min(1, (concTotal - 170) / 330) * 17;
    }

    let methylPts = 0;
    if (methyl > 0) {
      const refCap = item.matrix === 'sludge' ? 250 : 20;
      methylPts = 10 + Math.min(1, methyl / refCap) * 20;
    }

    let volPts = 0;
    if (volumeM3 < 50) volPts = (volumeM3 / 50) * 8;
    else if (volumeM3 <= 500) volPts = 8 + ((volumeM3 - 50) / 450) * 10;
    else volPts = 18 + Math.min(1, (volumeM3 - 500) / 700) * 7;

    const priorityScore = Math.min(100, Math.round(concPts + methylPts + volPts));
    let priorityTier = 'low';
    let priorityLabel = 'BAJO';
    if (priorityScore >= 75) {
      priorityTier = 'critical';
      priorityLabel = 'CRÍTICO';
    } else if (priorityScore >= 50) {
      priorityTier = 'high';
      priorityLabel = 'ALTO';
    } else if (priorityScore >= 25) {
      priorityTier = 'moderate';
      priorityLabel = 'MODERADO';
    }

    return {
      ...item,
      mat,
      volumeM3,
      areaM2,
      depthM,
      concTotal,
      methyl,
      sevAxis,
      volAxis,
      cellKey,
      riskTier: cellDef.tier,
      riskTierLabel: cellDef.tierLabel,
      recommendedAction: cellDef.action,
      hgMassGrams: impact.hgMassGrams,
      remediationCostUsd: impact.remediationCostUsd,
      monitoringSavingsUsd: impact.monitoringSavingsUsd,
      scoreBreakdown: {
        concPts: Math.round(concPts),
        methylPts: Math.round(methylPts),
        volPts: Math.round(volPts),
      },
      priorityScore,
      priorityTier,
      priorityLabel,
    };
  }

  // ---------- Formato Numérico ----------

  function fmtUsd(amount) {
    return `$${Math.round(amount).toLocaleString('en-US')} USD`;
  }

  function fmtGrams(g) {
    if (g >= 100) return `${g.toFixed(0)} g`;
    if (g >= 10) return `${g.toFixed(1)} g`;
    return `${g.toFixed(2)} g`;
  }

  // ---------- Canvas de Foto de Zona y Volumen ----------

  function buildSyntheticZoneCanvas(matrixKey, refName) {
    const off = document.createElement('canvas');
    off.width = ZONE_W;
    off.height = ZONE_H;
    const ctx = off.getContext('2d');

    // Cielo / ribera minera boliviana (luz difusa sin contraluz)
    const sky = ctx.createLinearGradient(0, 0, 0, 74);
    sky.addColorStop(0, '#B9C7D4');
    sky.addColorStop(1, '#E2DDD1');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, ZONE_W, 74);

    // Terreno / grava minera
    ctx.fillStyle = matrixKey === 'sludge' ? '#7E7262' : '#968B78';
    ctx.fillRect(0, 70, ZONE_W, ZONE_H - 70);

    // Orilla irregular
    ctx.fillStyle = matrixKey === 'sludge' ? '#585046' : '#7B7263';
    ctx.beginPath();
    ctx.moveTo(0, 88);
    ctx.quadraticCurveTo(95, 72, 185, 84);
    ctx.quadraticCurveTo(285, 95, ZONE_W, 78);
    ctx.lineTo(ZONE_W, ZONE_H);
    ctx.lineTo(0, ZONE_H);
    ctx.closePath();
    ctx.fill();

    // Poza / cuerpo de agua o lodo anóxico (vista inclinada ~45°)
    const bodyGrad = ctx.createLinearGradient(0, 95, 0, 220);
    if (matrixKey === 'sludge') {
      bodyGrad.addColorStop(0, '#443E37');
      bodyGrad.addColorStop(0.6, '#302C27');
      bodyGrad.addColorStop(1, '#23201C');
    } else {
      bodyGrad.addColorStop(0, '#6B8899');
      bodyGrad.addColorStop(0.55, '#4A6E82');
      bodyGrad.addColorStop(1, '#365668');
    }
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(64, 112);
    ctx.bezierCurveTo(130, 92, 245, 94, 306, 118);
    ctx.bezierCurveTo(334, 152, 316, 206, 250, 214);
    ctx.bezierCurveTo(155, 222, 54, 212, 38, 174);
    ctx.bezierCurveTo(28, 146, 42, 122, 64, 112);
    ctx.closePath();
    ctx.fill();

    // Objeto de referencia colocado en el borde izquierdo (visible)
    ctx.save();
    ctx.fillStyle = '#F3EFE7';
    ctx.strokeStyle = '#B3261E';
    ctx.lineWidth = 2;
    if (refName.includes('Botella')) {
      ctx.fillRect(24, 154, 10, 24);
      ctx.strokeRect(24, 154, 10, 24);
    } else {
      // Vara/Pala 1.0 m o marca de paso
      ctx.fillStyle = '#D49300';
      ctx.fillRect(18, 134, 6, 56);
      ctx.strokeStyle = '#1F1D1A';
      ctx.strokeRect(18, 134, 6, 56);
    }
    ctx.fillStyle = '#1F1D1A';
    ctx.fillRect(12, 194, 96, 18);
    ctx.fillStyle = '#F3E7C6';
    ctx.font = '700 9.5px Consolas, monospace';
    ctx.fillText(`REF: ${refName}`, 16, 206);
    ctx.restore();

    // Etiqueta esquina superior
    ctx.fillStyle = 'rgba(31, 29, 26, 0.78)';
    ctx.fillRect(8, 8, 195, 20);
    ctx.fillStyle = '#F6F1E6';
    ctx.font = '600 10px Consolas, monospace';
    ctx.fillText(
      matrixKey === 'sludge' ? 'DEMO ZONA • POZA LODO ANÓXICO' : 'DEMO ZONA • CAUCE / EFLUENTE',
      14,
      21
    );

    return off;
  }

  function renderZoneCanvas() {
    const canvas = dom.canvasZone;
    const ctx = canvas.getContext('2d');
    const { lengthM, widthM, depthM } = getZoneMetrics();

    if (state.zone.hasPhoto && state.zone.photoCanvas) {
      ctx.clearRect(0, 0, ZONE_W, ZONE_H);
      ctx.drawImage(state.zone.photoCanvas, 0, 0);
    } else {
      // Fondo guía limpio si aún no cargan foto
      ctx.fillStyle = '#2B2824';
      ctx.fillRect(0, 0, ZONE_W, ZONE_H);
      ctx.strokeStyle = 'rgba(233, 228, 216, 0.08)';
      for (let x = 24; x < ZONE_W; x += 24) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, ZONE_H);
        ctx.stroke();
      }
      for (let y = 24; y < ZONE_H; y += 24) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(ZONE_W, y);
        ctx.stroke();
      }
      ctx.fillStyle = '#CFC9BB';
      ctx.font = '600 12px "Segoe UI", Roboto, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Toma/sube foto de la zona o carga la Imagen Demo', ZONE_W / 2, 34);
      ctx.textAlign = 'left';
    }

    // Superposición interactiva del polígono de medición (responde a los 2 deslizadores Largo/Ancho)
    const normL = Math.min(1, Math.max(0.18, lengthM / 55));
    const normW = Math.min(1, Math.max(0.2, widthM / 45));

    const bottomW = 110 + normL * 195;
    const topW = bottomW * 0.72;
    const boxH = 44 + normW * 96;
    const cx = ZONE_W / 2 + 12;
    const bottomY = Math.min(ZONE_H - 18, 128 + boxH / 2);
    const topY = Math.max(54, bottomY - boxH);

    ctx.save();
    ctx.fillStyle = 'rgba(176, 125, 20, 0.22)';
    ctx.strokeStyle = '#F3E7C6';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([7, 4]);

    ctx.beginPath();
    ctx.moveTo(cx - topW / 2, topY);
    ctx.lineTo(cx + topW / 2, topY);
    ctx.lineTo(cx + bottomW / 2, bottomY);
    ctx.lineTo(cx - bottomW / 2, bottomY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Etiquetas en vivo sobre el polígono
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(31, 29, 26, 0.86)';
    const labelW = 148;
    ctx.fillRect(cx - labelW / 2, (topY + bottomY) / 2 - 14, labelW, 28);
    ctx.strokeStyle = '#B07D14';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - labelW / 2, (topY + bottomY) / 2 - 14, labelW, 28);

    ctx.fillStyle = '#F6F1E6';
    ctx.font = '700 11px Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`${lengthM.toFixed(1)}m × ${widthM.toFixed(1)}m × ${depthM.toFixed(1)}m`, cx, (topY + bottomY) / 2 + 4);
    ctx.restore();
  }

  function loadZoneImageFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const off = document.createElement('canvas');
        off.width = ZONE_W;
        off.height = ZONE_H;
        const ctx = off.getContext('2d');

        const imgRatio = img.width / img.height;
        const cRatio = ZONE_W / ZONE_H;
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        if (imgRatio > cRatio) {
          sw = img.height * cRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / cRatio;
          sy = (img.height - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, ZONE_W, ZONE_H);

        state.zone.hasPhoto = true;
        state.zone.isDemoPhoto = false;
        state.zone.photoCanvas = off;
        renderZoneCanvas();
        showToast('Foto de zona cargada. Ajusta los deslizadores de largo y ancho.');
      };
      img.onerror = () => showToast('No se pudo leer la foto de zona.');
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  function loadDemoZonePhoto() {
    state.zone.hasPhoto = true;
    state.zone.isDemoPhoto = true;
    state.zone.photoCanvas = buildSyntheticZoneCanvas(state.matrix, state.zone.refName);
    renderZoneCanvas();
    showToast('Imagen demo de zona cargada en el lienzo.');
  }

  // ---------- Señal Acústica / Háptica Nivel 2 ----------

  function triggerLevel2AlertSignal(severity) {
    try {
      if (navigator.vibrate) {
        navigator.vibrate(severity === 'red' ? [140, 80, 180] : [110, 70, 110]);
      }
    } catch (_) {
      // Ignorar
    }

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
      // Ignorar
    }
  }

  // ---------- Canvas ROI 50×50 px (Tubo A y Tubo C) ----------

  function drawEmptyCanvas(tubeKey) {
    const canvas = tubeKey === 'A' ? dom.canvasA : dom.canvasC;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#1F1D1A';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    ctx.strokeStyle = 'rgba(233, 228, 216, 0.08)';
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

    drawRoiOverlay(ctx, Math.floor((CANVAS_W - ROI_SIZE) / 2), Math.floor((CANVAS_H - ROI_SIZE) / 2));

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

    ctx.fillStyle = '#F3EFE7';
    roundRect(ctx, 72, 16, 176, 188, 6);
    ctx.fill();

    const vialW = 104, vialX = (CANVAS_W - vialW) / 2, vialTop = 34, vialH = 164;
    const capColor = tubeKey === 'A' ? '#D49300' : '#D95D1E';
    const capDark = tubeKey === 'A' ? '#8A6410' : '#963B0A';
    const capGrad = ctx.createLinearGradient(vialX, 0, vialX + vialW, 0);
    capGrad.addColorStop(0, capDark);
    capGrad.addColorStop(0.5, capColor);
    capGrad.addColorStop(1, capDark);
    ctx.fillStyle = capGrad;
    roundRect(ctx, vialX + 4, 18, vialW - 8, 24, 4);
    ctx.fill();

    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    roundRect(ctx, vialX, vialTop, vialW, vialH, 14);
    ctx.fill();

    const { r, g, b } = demoTube;
    ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
    roundRect(ctx, vialX + 5, 58, vialW - 10, 134, 10);
    ctx.fill();

    ctx.fillStyle = `rgba(${Math.min(255, r + 14)}, ${Math.min(255, g + 14)}, ${Math.min(255, b + 14)}, 0.85)`;
    ctx.beginPath();
    ctx.ellipse(CANVAS_W / 2, 60, (vialW - 10) / 2 - 2, 5, 0, 0, Math.PI * 2);
    ctx.fill();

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
        const cRatio = CANVAS_W / CANVAS_H;
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        if (imgRatio > cRatio) {
          sw = img.height * cRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / cRatio;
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

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx.drawImage(tube.sourceCanvas, 0, 0);

    const imgData = ctx.getImageData(tube.roiX, tube.roiY, ROI_SIZE, ROI_SIZE);
    const data = imgData.data;
    const totalPixels = ROI_SIZE * ROI_SIZE;
    let sumR = 0, sumG = 0, sumB = 0;
    for (let i = 0; i < data.length; i += 4) {
      sumR += data[i];
      sumG += data[i + 1];
      sumB += data[i + 2];
    }

    drawRoiOverlay(ctx, tube.roiX, tube.roiY);
    tube.metrics = computeQuantification(sumR / totalPixels, sumG / totalPixels, sumB / totalPixels, state.matrix);

    const defaultX = Math.floor((CANVAS_W - ROI_SIZE) / 2);
    const defaultY = Math.floor((CANVAS_H - ROI_SIZE) / 2);
    const centerBtn = tubeKey === 'A' ? dom.centerRoiA : dom.centerRoiC;
    centerBtn.classList.toggle('hidden', Math.abs(tube.roiX - defaultX) <= 2 && Math.abs(tube.roiY - defaultY) <= 2);

    if (tubeKey === 'A' && allowSignal) {
      const ev = evaluateSemaphore(state.matrix, tube.metrics.finalPpb);
      if ((ev.level === 'yellow' || ev.level === 'red') && state.lastSignaledTubeAId !== tube.id) {
        state.lastSignaledTubeAId = tube.id;
        triggerLevel2AlertSignal(ev.level);
      }
    }

    updateAllUI();
  }

  // ---------- Navegación entre 3 Pestañas y 4 Pasos ----------

  function switchView(viewName) {
    state.view = viewName;
    const pairs = [
      ['measure', dom.navMeasure, dom.topTabMeasure, dom.viewMeasure],
      ['risks', dom.navRisks, dom.topTabRisks, dom.viewRisks],
      ['priorities', dom.navPriorities, dom.topTabPriorities, dom.viewPriorities],
    ];
    pairs.forEach(([key, sideEl, topEl, viewEl]) => {
      const active = key === viewName;
      sideEl.classList.toggle('is-active', active);
      topEl.classList.toggle('is-active', active);
      viewEl.classList.toggle('is-active', active);
    });

    const titles = {
      measure: [
        'Medición Guiada — Zona y AgNPs',
        'Paso Inicial (Foto de Zona y Volumen) → Nivel 1 Hg²⁺ (5 min) → Nivel 2 UV-C CH₃Hg⁺ (+5–8 min).',
      ],
      risks: [
        'Matriz de Riesgos 3×3 (Severidad vs. Volumen)',
        'Evaluación visual interactiva de concentración, metilación CH₃Hg⁺ y magnitud del volumen afectado (m³).',
      ],
      priorities: [
        'Sitios Prioritarios — Ranking y Valor en Sitio',
        'Índice de prioridad 0–100, costo estimado de remediación (USD), ahorro AgNPs vs Lab y exportación CSV.',
      ],
    };
    dom.topbarTitle.textContent = titles[viewName][0];
    dom.topbarSub.textContent = titles[viewName][1];

    if (viewName === 'risks') renderRiskMatrixView();
    if (viewName === 'priorities') renderPrioritiesView();
    window.scrollTo({ top: 0, behavior: 'smooth' });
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

  // ---------- Sincronización General de UI ----------

  function updateAllUI() {
    const mat = MATRICES[state.matrix];
    const z = getZoneMetrics();

    // Topbar & Badge Zona
    dom.headerMatrixPill.textContent = `${mat.shortName} (${mat.factor}×) • ${z.volumeM3.toFixed(0)} m³`;
    dom.originBadge.className = `origin ${state.originMode === 'demo' ? 'origin--demo' : 'origin--real'}`;
    dom.originBadge.textContent = state.originMode === 'demo' ? 'Escenario Demo' : 'Modo Campo';

    // Matriz Selector
    dom.btnMatrixWater.classList.toggle('is-selected', state.matrix === 'water');
    dom.btnMatrixWater.setAttribute('aria-checked', String(state.matrix === 'water'));
    dom.btnMatrixSludge.classList.toggle('is-selected', state.matrix === 'sludge');
    dom.btnMatrixSludge.setAttribute('aria-checked', String(state.matrix === 'sludge'));
    dom.sludgeReminder.classList.toggle('hidden', state.matrix !== 'sludge');

    // Zona y Volumen en tiempo real
    const previewCost = z.volumeM3 * mat.remediationRateUsd;
    dom.zoneAreaOut.textContent = `${z.areaM2.toFixed(1)} m²`;
    dom.zoneVolumeOut.textContent = `${z.volumeM3.toFixed(1)} m³`;
    dom.zoneCostPreviewOut.textContent = fmtUsd(previewCost);
    dom.zoneCanvasDimLabel.textContent = `${z.lengthM.toFixed(1)} m × ${z.widthM.toFixed(1)} m`;
    dom.stepTab0Sub.textContent = `${z.volumeM3.toFixed(0)} m³ • ${mat.shortName}`;

    const refUnitsL = (z.lengthM / state.zone.refSize).toFixed(1);
    const refUnitsW = (z.widthM / state.zone.refSize).toFixed(1);
    dom.refEquivalenceHint.textContent = `Referencia (${state.zone.refName}): ~${refUnitsL}× largo y ~${refUnitsW}× ancho`;

    if (state.zone.isDemoPhoto) {
      state.zone.photoCanvas = buildSyntheticZoneCanvas(state.matrix, state.zone.refName);
    }
    renderZoneCanvas();

    // Recalcular métricas ópticas si cambió matriz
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

    // Visibilidad de pasos
    dom.stepPanel0.classList.toggle('hidden', state.step !== 0);
    dom.stepPanel1.classList.toggle('hidden', state.step !== 1);
    dom.stepPanel2.classList.toggle('hidden', state.step !== 2);
    dom.stepPanel3.classList.toggle('hidden', state.step !== 3);

    // Stepper
    dom.stepTab0.className = `step-tab ${state.step === 0 ? 'is-current' : 'is-done'}`;
    dom.stepTab1.className = `step-tab ${state.step === 1 ? 'is-current' : mA ? 'is-done' : ''}`;
    dom.stepTab2.disabled = !level2Unlocked;
    const shouldPulseTab2 = isPositiveL1 && !mC && state.step !== 2;
    dom.stepTab2.className = `step-tab ${
      state.step === 2 ? 'is-current' : mC ? 'is-done' : shouldPulseTab2 ? 'is-alert-pulse' : ''
    }`;
    dom.stepTab2Sub.textContent = mC
      ? 'Completado (UV-C)'
      : isPositiveL1
        ? '¡SEÑAL ACTIVA!'
        : level2Unlocked
          ? 'Manual'
          : mA
            ? 'No requerido'
            : 'Solo positivos';
    dom.stepTab3.disabled = !mA;
    dom.stepTab3.className = `step-tab ${state.step === 3 ? 'is-current' : ''}`;

    // Señal Nivel 2
    if (isPositiveL1 && !mC && state.step !== 2) {
      dom.level2SignalBanner.classList.remove('hidden', 'is-yellow');
      if (level1Eval.level === 'yellow') dom.level2SignalBanner.classList.add('is-yellow');
      const colorWord = level1Eval.level === 'red' ? 'ROJO (Peligro Crítico)' : 'AMARILLO (Alerta)';
      dom.signalKicker.textContent = `SEÑAL DE ACTIVACIÓN NIVEL 2 — POSITIVO ${colorWord} CONFIRMADO`;
      dom.signalText.textContent =
        state.matrix === 'sludge'
          ? `Nivel 1 detectó ${mA.finalPpb.toFixed(1)} ppb en lodo (${z.volumeM3.toFixed(0)} m³). Habilitado Nivel 2 (Cámara UV-C 254 nm) para cuantificar CH₃Hg⁺.`
          : `Nivel 1 detectó ${mA.finalPpb.toFixed(1)} ppb de Hg²⁺ en agua (${z.volumeM3.toFixed(0)} m³). Nivel 2 (UV-C) habilitado para efluente crítico.`;
      dom.btnSignalGoLevel2.className = `btn ${level1Eval.level === 'red' ? 'btn--bad' : 'btn--gold'}`;
    } else {
      dom.level2SignalBanner.classList.add('hidden');
    }

    dom.stepPanel2.classList.toggle('is-locked', !level2Unlocked);
    dom.stepPanel2.classList.toggle('is-signaled', isPositiveL1 && !mC);

    updateLevel1Gate(mA, mC, level1Eval, level2Unlocked);
    if (mA) updateResultPanel(mA, mC, level1Eval);

    renderCalibrationChart();
    dom.sitesCountBadge.textContent = String(state.history.length);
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
        'No se requiere activar Nivel 2 (UV-C), ahorrando tiempo (+5 a 8 min) y reactivos. Puedes pasar al Dictamen y Carga Total.';
      dom.btnUnlockLevel2.classList.toggle('hidden', level2Unlocked);
      dom.btnNextFromLevel1.classList.remove('hidden');
      dom.btnNextFromLevel1.textContent = 'Ir al Dictamen Final →';
      dom.btnNextFromLevel1.className = 'btn btn--ok';
      dom.btnNextFromLevel1.dataset.nextStep = '3';
    } else {
      const icon = level1Eval.level === 'red' ? '🚨' : '⚠️';
      dom.gateTitle.textContent = `${icon} Positivo ${level1Eval.shortLabel} Confirmado — Nivel 2 (UV-C) Habilitado`;
      dom.gateDesc.textContent =
        'Se emitió la señal para activar la cámara UV-C (254 nm) en Nivel 2 y evaluar metilmercurio (CH₃Hg⁺).';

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
    const z = getZoneMetrics();
    const hg2 = mA.finalPpb;
    const hgTotal = mC ? mC.finalPpb : null;
    const methylHg = hgTotal !== null ? Math.max(0, hgTotal - hg2) : null;
    const evalConc = hgTotal !== null ? Math.max(hgTotal, hg2) : hg2;
    const finalEval = evaluateSemaphore(state.matrix, evalConc);
    const impact = computeImpactMetrics(state.matrix, z.volumeM3, evalConc, hgTotal !== null);

    dom.resultLevelBadge.textContent = hgTotal !== null ? 'Nivel 1 + Nivel 2 (UV-C)' : 'Nivel 1 (Tamizaje)';
    dom.resultTitle.textContent = `Dictamen Normativo e Impacto — ${mat.shortName}`;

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
    dom.kpiUnit2.textContent = hgTotal !== null ? mat.unit : level1Eval.level === 'green' ? 'No requerido' : 'Pendiente UV-C';
    dom.kpiUnit3.textContent = methylHg !== null ? mat.unit : level1Eval.level === 'green' ? 'No requerido' : 'Pendiente UV-C';

    // Volumen, Carga Total de Hg (g) y Costo Estimado de Remediación (USD)
    dom.kpiVolume.textContent = `${z.volumeM3.toFixed(1)} m³`;
    dom.kpiAreaSub.textContent = `Área: ${z.areaM2.toFixed(1)} m² (Prof. ${z.depthM.toFixed(1)} m)`;
    dom.kpiHgMass.textContent = fmtGrams(impact.hgMassGrams);
    dom.kpiMassFormula.textContent =
      state.matrix === 'sludge'
        ? `Vol × ${evalConc.toFixed(1)} ppb × 0.0014 (ρ ≈ 1.4 t/m³)`
        : `Vol × ${evalConc.toFixed(1)} ppb × 0.001`;
    dom.kpiRemediationCost.textContent = fmtUsd(impact.remediationCostUsd);
    dom.kpiCostRate.textContent = `Tarifa ref.: $${mat.remediationRateUsd}/m³ (${mat.shortName})`;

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

  // ---------- Pestaña 2: Matriz de Riesgos 3×3 Interactiva ----------

  function renderRiskMatrixView() {
    const sites = state.history.map(enrichSiteRecord);

    // KPIs de portafolio
    const totalVol = sites.reduce((s, x) => s + x.volumeM3, 0);
    const totalHgG = sites.reduce((s, x) => s + x.hgMassGrams, 0);
    const totalCost = sites.reduce((s, x) => s + x.remediationCostUsd, 0);
    const criticalOrHigh = sites.filter((x) => x.riskTier === 'critical' || x.riskTier === 'high').length;

    dom.riskPortfolioKpis.innerHTML = `
      <div class="kpi"><span class="kpi__label">Sitios Monitoreados</span><strong class="kpi__val mono">${sites.length}</strong><span class="kpi__unit">${criticalOrHigh} en Riesgo Alto/Crítico</span></div>
      <div class="kpi"><span class="kpi__label">Volumen Total Afectado</span><strong class="kpi__val mono">${totalVol.toLocaleString('en-US', { maximumFractionDigits: 0 })} m³</strong><span class="kpi__unit">Agua y sedimentos</span></div>
      <div class="kpi kpi--bad"><span class="kpi__label">Carga Acumulada de Hg</span><strong class="kpi__val mono">${fmtGrams(totalHgG)}</strong><span class="kpi__unit">Masa total estimada</span></div>
      <div class="kpi kpi--gold"><span class="kpi__label">Remediación Total Ref.</span><strong class="kpi__val mono">${fmtUsd(totalCost)}</strong><span class="kpi__unit">$15/m³ agua • $85/m³ lodo</span></div>
    `;

    // Render de las 9 celdas (3×3)
    const dotColors = { green: 'var(--ok)', yellow: 'var(--mid)', red: 'var(--bad)' };
    dom.riskMatrixGrid.innerHTML = RISK_CELLS_DEF.map((cell) => {
      const key = `${cell.sev}-${cell.vol}`;
      const cellSites = sites.filter((s) => s.cellKey === key);
      const isSelected = state.selectedRiskCellKey === key;

      const pinsHtml = cellSites
        .map((s) => {
          const isPinActive = state.selectedRiskSiteId === s.id;
          const shortName = s.location.split('—')[0].trim();
          return `
            <button type="button" class="site-pin ${isPinActive ? 'is-active' : ''}" data-pin-site="${escapeHtml(s.id)}" data-pin-cell="${key}" title="${escapeHtml(s.location)}">
              <span class="site-pin__dot" style="background:${dotColors[s.semaphore] || 'var(--unk)'}"></span>
              <span class="site-pin__name">${escapeHtml(shortName)}</span>
            </button>
          `;
        })
        .join('');

      return `
        <div class="risk-cell risk-cell--${cell.tier} ${isSelected ? 'is-selected' : ''}" data-cell-key="${key}" role="gridcell" tabindex="0">
          <div class="risk-cell__tier">
            <span>${cell.tierLabel}</span>
            <span class="mono">${cellSites.length}</span>
          </div>
          <div class="risk-pins">${pinsHtml}</div>
        </div>
      `;
    }).join('');

    renderRiskDetailPanel(sites);
  }

  function renderRiskDetailPanel(sites) {
    const selectedSite = sites.find((s) => s.id === state.selectedRiskSiteId);
    const cellDef = RISK_CELLS_DEF.find((c) => `${c.sev}-${c.vol}` === state.selectedRiskCellKey) || RISK_CELLS_DEF[2];

    if (selectedSite) {
      const methylDisplay = selectedSite.methyl > 0 ? `${selectedSite.methyl.toFixed(1)} ppb` : '0.0 ppb / No detectado';
      dom.riskDetailPanel.innerHTML = `
        <div class="badge-row" style="margin-bottom:8px">
          <span class="tier-pill tier-pill--${selectedSite.riskTier}">Riesgo ${selectedSite.riskTierLabel}</span>
          <span class="tag ${selectedSite.matrix === 'sludge' ? 'tag--cap-red' : 'tag--blue'}">${escapeHtml(selectedSite.mat.shortName)}</span>
          <span class="tag tag--gold">Prioridad: ${selectedSite.priorityScore}/100</span>
        </div>
        <h2>${escapeHtml(selectedSite.location)}</h2>
        <p class="small muted" style="margin:3px 0 12px">${escapeHtml(formatDateDisplay(selectedSite.dateISO))}</p>

        <div class="metrics-grid">
          <div class="metric-cell">
            <span>Volumen Afectado</span>
            <strong class="mono">${selectedSite.volumeM3.toLocaleString('en-US', { maximumFractionDigits: 1 })} m³</strong>
          </div>
          <div class="metric-cell">
            <span>Hg²⁺ Inorgánico</span>
            <strong class="mono">${selectedSite.hg2.toFixed(1)} ppb</strong>
          </div>
          <div class="metric-cell">
            <span>CH₃Hg⁺ Metilmercurio</span>
            <strong class="mono">${methylDisplay}</strong>
          </div>
          <div class="metric-cell metric-cell--primary">
            <span>Carga Total de Hg</span>
            <strong class="mono">${fmtGrams(selectedSite.hgMassGrams)}</strong>
          </div>
        </div>

        <div class="value-box" style="margin-top:10px">
          <small>Costo Estimado de Remediación en Sitio</small>
          <strong class="mono">${fmtUsd(selectedSite.remediationCostUsd)}</strong>
        </div>

        <div class="action-callout action-callout--${selectedSite.riskTier}">
          <strong style="display:block;margin-bottom:3px">Acción Recomendada (${selectedSite.riskTierLabel}):</strong>
          ${escapeHtml(selectedSite.recommendedAction)}
        </div>
        ${selectedSite.notes ? `<p class="small muted" style="margin:10px 0 0"><strong>Notas:</strong> ${escapeHtml(selectedSite.notes)}</p>` : ''}
      `;
      return;
    }

    // Celda vacía seleccionada
    const sevLabels = { high: 'Alta (Rojo / CH₃Hg⁺)', medium: 'Media (Amarillo)', low: 'Baja (Verde)' };
    const volLabels = { small: 'Pequeño (< 50 m³)', medium: 'Mediano (50–500 m³)', large: 'Grande (> 500 m³)' };
    const cellSites = sites.filter((s) => s.cellKey === state.selectedRiskCellKey);

    dom.riskDetailPanel.innerHTML = `
      <div class="badge-row" style="margin-bottom:8px">
        <span class="tier-pill tier-pill--${cellDef.tier}">Cuadrante ${cellDef.tierLabel}</span>
      </div>
      <h2>Severidad ${sevLabels[cellDef.sev]} × Volumen ${volLabels[cellDef.vol]}</h2>
      <p class="small muted" style="margin:6px 0 10px">${cellSites.length === 0 ? 'No hay sitios registrados actualmente en este cuadrante.' : `${cellSites.length} sitio(s) en este cuadrante.`}</p>
      <div class="action-callout action-callout--${cellDef.tier}">
        <strong style="display:block;margin-bottom:3px">Protocolo Recomendado del Cuadrante:</strong>
        ${escapeHtml(cellDef.action)}
      </div>
    `;
  }

  // ---------- Pestaña 3: Prioritarios (Ranking 0–100 y Valor en el Lugar) ----------

  function renderPrioritiesView() {
    const allEnriched = state.history.map(enrichSiteRecord).sort((a, b) => b.priorityScore - a.priorityScore);
    dom.sitesCountBadge.textContent = String(allEnriched.length);

    const totalCost = allEnriched.reduce((s, x) => s + x.remediationCostUsd, 0);
    const totalSavings = allEnriched.reduce((s, x) => s + x.monitoringSavingsUsd, 0);
    const totalHgG = allEnriched.reduce((s, x) => s + x.hgMassGrams, 0);
    const topScore = allEnriched.length > 0 ? allEnriched[0].priorityScore : 0;

    dom.prioritySummaryKpis.innerHTML = `
      <div class="kpi kpi--bad"><span class="kpi__label">Máxima Prioridad</span><strong class="kpi__val mono">${topScore}/100</strong><span class="kpi__unit">${allEnriched[0] ? escapeHtml(allEnriched[0].location.split('—')[0].trim()) : 'Sin datos'}</span></div>
      <div class="kpi"><span class="kpi__label">Carga Total de Hg</span><strong class="kpi__val mono">${fmtGrams(totalHgG)}</strong><span class="kpi__unit">${allEnriched.length} sitios evaluados</span></div>
      <div class="kpi kpi--gold"><span class="kpi__label">Remediación Total Sitio</span><strong class="kpi__val mono">${fmtUsd(totalCost)}</strong><span class="kpi__unit">Valorización estimada</span></div>
      <div class="kpi" style="background:var(--ok-soft);border-color:var(--ok-line)"><span class="kpi__label">Ahorro Monitoreo AgNPs</span><strong class="kpi__val mono" style="color:var(--ok)">${fmtUsd(totalSavings)}</strong><span class="kpi__unit">vs. Lab (CV-AAS/ICP-MS)</span></div>
    `;

    const filtered = allEnriched.filter((s) => {
      if (state.priorityFilter === 'critical') return s.priorityTier === 'critical' || s.priorityTier === 'high';
      if (state.priorityFilter === 'water') return s.matrix === 'water';
      if (state.priorityFilter === 'sludge') return s.matrix === 'sludge';
      return true;
    });

    if (filtered.length === 0) {
      dom.priorityList.innerHTML = '<div class="telemetry-empty">No hay sitios registrados para este filtro.</div>';
      return;
    }

    dom.priorityList.innerHTML = filtered
      .map((s, idx) => {
        const rankNum = idx + 1;
        const methylText = s.methyl > 0 ? `${s.methyl.toFixed(1)} ppb` : '0.0 ppb';
        const matTag = s.matrix === 'sludge' ? 'tag--cap-red' : 'tag--blue';

        return `
          <article class="priority-card priority-card--${s.priorityTier}">
            <div class="priority-card__top">
              <div class="rank-cluster">
                <div class="rank-badge">#${rankNum}</div>
                <div>
                  <div class="badge-row" style="margin-bottom:4px">
                    <span class="tag ${matTag}">${escapeHtml(s.mat.shortName)}</span>
                    <span class="tag">Matriz 3×3: ${s.riskTierLabel}</span>
                  </div>
                  <h2 style="font-size:16.5px">${escapeHtml(s.location)}</h2>
                  <span class="small muted">${escapeHtml(formatDateDisplay(s.dateISO))}</span>
                </div>
              </div>

              <div class="priority-score-box">
                <span class="tier-pill tier-pill--${s.priorityTier}">${s.priorityLabel}</span>
                <span class="score-num mono">${s.priorityScore}/100</span>
              </div>
            </div>

            <div class="score-breakdown mono">
              <span><strong>45% Hg Total:</strong> ${s.scoreBreakdown.concPts}/45</span>
              <span><strong>30% CH₃Hg⁺:</strong> ${s.scoreBreakdown.methylPts}/30</span>
              <span><strong>25% Volumen:</strong> ${s.scoreBreakdown.volPts}/25</span>
            </div>

            <div class="priority-metrics">
              <div class="pm-cell">
                <small>Volumen Estimado</small>
                <strong class="mono">${s.volumeM3.toLocaleString('en-US', { maximumFractionDigits: 1 })} m³</strong>
              </div>
              <div class="pm-cell">
                <small>Hg²⁺ / CH₃Hg⁺</small>
                <strong class="mono">${s.hg2.toFixed(1)} / ${methylText}</strong>
              </div>
              <div class="pm-cell">
                <small>Hg Total Eval.</small>
                <strong class="mono">${s.concTotal.toFixed(1)} ppb</strong>
              </div>
              <div class="pm-cell" style="background:var(--bad-soft);border-color:var(--bad-line)">
                <small>Carga Total Hg</small>
                <strong class="mono" style="color:var(--bad)">${fmtGrams(s.hgMassGrams)}</strong>
              </div>
            </div>

            <div class="value-strip">
              <div class="value-box">
                <small>Valor / Costo Estimado Remediación en Sitio</small>
                <strong class="mono">${fmtUsd(s.remediationCostUsd)} <span class="small muted">($${s.mat.remediationRateUsd}/m³)</span></strong>
              </div>
              <div class="value-box value-box--savings">
                <small>Ahorro Monitoreo AgNPs vs. Laboratorio</small>
                <strong class="mono" style="color:var(--ok)">+${fmtUsd(s.monitoringSavingsUsd)} <span class="small muted">(${s.level2Used ? 'Nivel 1+2' : 'Nivel 1'})</span></strong>
              </div>
            </div>

            ${s.notes ? `<p class="small" style="margin:10px 0 0;color:var(--ink-2)">${escapeHtml(s.notes)}</p>` : ''}

            <div class="priority-card__foot">
              <button type="button" class="btn btn--sm" data-open-risk-site="${escapeHtml(s.id)}" data-open-risk-cell="${s.cellKey}">
                Ubicar en Matriz 3×3 →
              </button>
              <button type="button" class="btn-link-del" data-delete-id="${escapeHtml(s.id)}">Eliminar sitio</button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  // ---------- Gráfico SVG de Calibración ----------

  function renderCalibrationChart() {
    const svg = dom.calibrationChart;
    if (!svg) return;

    const w = 360, h = 190;
    const padL = 44, padR = 18, padT = 16, padB = 32;
    const plotW = w - padL - padR, plotH = h - padT - padB;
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
      const cx = xOf(mA.deltaS), cy = yOf(mA.extractPpb);
      markup += `<circle cx="${cx}" cy="${cy}" r="5.5" fill="#B07D14" stroke="#1D1B18" stroke-width="1.5"/>`;
      markup += `<text x="${Math.min(w - 42, cx + 8)}" y="${Math.max(padT + 10, cy - 5)}" font-size="10" font-weight="700" fill="#8A6410">Tubo A</text>`;
    }
    if (mC) {
      const cx = xOf(mC.deltaS), cy = yOf(mC.extractPpb);
      markup += `<circle cx="${cx}" cy="${cy}" r="5.5" fill="#B6490F" stroke="#1D1B18" stroke-width="1.5"/>`;
      markup += `<text x="${Math.min(w - 42, cx + 8)}" y="${Math.min(padT + plotH - 4, cy + 13)}" font-size="10" font-weight="700" fill="#B6490F">Tubo C</text>`;
    }
    svg.innerHTML = markup;
  }

  // ---------- Escenarios Demo y Reinicio ----------

  function applyZoneValues(lengthM, widthM, depthM, refSize, refName) {
    state.zone.lengthM = lengthM;
    state.zone.widthM = widthM;
    state.zone.depthM = depthM;
    if (refSize) state.zone.refSize = refSize;
    if (refName) state.zone.refName = refName;

    dom.zoneLengthNum.value = String(lengthM);
    dom.zoneLengthRange.value = String(Math.min(60, Math.max(1, lengthM)));
    dom.zoneWidthNum.value = String(widthM);
    dom.zoneWidthRange.value = String(Math.min(50, Math.max(1, widthM)));
    dom.zoneDepthManual.value = String(depthM);

    dom.depthButtons.forEach((b) => {
      b.classList.toggle('is-active', Math.abs(Number(b.dataset.depth) - depthM) < 0.01);
    });
    dom.refButtons.forEach((b) => {
      b.classList.toggle('is-active', Math.abs(Number(b.dataset.ref) - state.zone.refSize) < 0.01);
    });
  }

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

    // Cargar zona demo + volumen
    applyZoneValues(demo.zone.length, demo.zone.width, demo.zone.depth, demo.zone.refSize, demo.zone.refName);
    state.zone.hasPhoto = true;
    state.zone.isDemoPhoto = true;
    state.zone.photoCanvas = buildSyntheticZoneCanvas(demo.matrix, state.zone.refName);

    // Cargar Tubo A
    state.tubes.A.id = Date.now();
    state.tubes.A.sourceCanvas = buildSyntheticVialCanvas('A', demo.tubeA);
    state.tubes.A.hasImage = true;
    analyzeTubeCanvas('A', !demo.tubeC);

    // Cargar Tubo C si aplica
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
    showToast(`Escenario cargado: ${demo.location}`);
  }

  function resetMeasurementSession() {
    state.originMode = 'real';
    state.step = 0;
    state.level2ManualUnlock = false;
    state.lastSignaledTubeAId = null;
    state.zone.hasPhoto = false;
    state.zone.isDemoPhoto = false;
    state.zone.photoCanvas = null;
    applyZoneValues(8, 5, 0.5, 1.0, 'Vara/Pala 1.0 m');

    state.tubes.A = createEmptyTubeState();
    state.tubes.C = createEmptyTubeState();
    dom.cameraZoneInput.value = '';
    dom.uploadZoneInput.value = '';
    dom.cameraInputA.value = '';
    dom.uploadInputA.value = '';
    dom.cameraInputC.value = '';
    dom.uploadInputC.value = '';
    dom.inputLocation.value = '';
    dom.inputNotes.value = '';

    drawEmptyCanvas('A');
    drawEmptyCanvas('C');
    updateAllUI();
    showToast('Ensayo reiniciado. Comienza en Paso Inicial (Zona y Volumen).');
  }

  // ---------- Persistencia localStorage & Exportación CSV Completa ----------

  function loadHistory() {
    try {
      const rawV2 = localStorage.getItem(STORAGE_KEY);
      if (rawV2) {
        const parsed = JSON.parse(rawV2);
        if (Array.isArray(parsed)) {
          state.history = parsed;
          return;
        }
      }
      // Migración suave de registros custom de v1 si existían
      const rawV1 = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (rawV1) {
        const old = JSON.parse(rawV1);
        if (Array.isArray(old)) {
          const customOld = old
            .filter((r) => !String(r.id || '').startsWith('demo-bo-'))
            .map((r) => ({
              ...r,
              volumeM3: r.volumeM3 || (r.matrix === 'sludge' ? 280 : 75),
              areaM2: r.areaM2 || (r.matrix === 'sludge' ? 280 : 150),
              depthM: r.depthM || (r.matrix === 'sludge' ? 1.0 : 0.5),
            }));
          state.history = [...customOld, ...DEFAULT_HISTORY.map((x) => ({ ...x }))];
          persistHistory();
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

    const z = getZoneMetrics();
    const mC = state.tubes.C.metrics;
    const hg2 = Number(mA.finalPpb.toFixed(1));
    const hgTotal = mC ? Number(mC.finalPpb.toFixed(1)) : null;
    const methylHg = hgTotal !== null ? Number(Math.max(0, hgTotal - hg2).toFixed(1)) : null;
    const evalConc = hgTotal !== null ? Math.max(hgTotal, hg2) : hg2;
    const sem = evaluateSemaphore(state.matrix, evalConc);

    const newRec = {
      id: `meas-${Date.now()}`,
      dateISO: new Date().toISOString(),
      location,
      matrix: state.matrix,
      lengthM: Number(z.lengthM.toFixed(1)),
      widthM: Number(z.widthM.toFixed(1)),
      depthM: Number(z.depthM.toFixed(2)),
      areaM2: Number(z.areaM2.toFixed(1)),
      volumeM3: Number(z.volumeM3.toFixed(1)),
      hg2,
      hgTotal,
      methylHg,
      level2Used: hgTotal !== null,
      semaphore: sem.level,
      notes: dom.inputNotes.value.trim(),
    };

    state.history.unshift(newRec);
    persistHistory();

    const enriched = enrichSiteRecord(newRec);
    state.selectedRiskCellKey = enriched.cellKey;
    state.selectedRiskSiteId = enriched.id;

    updateAllUI();
    renderRiskMatrixView();
    renderPrioritiesView();
    showToast(`Sitio guardado en Matriz (${enriched.riskTierLabel}) y Prioritarios (${enriched.priorityScore}/100).`);
  }

  function deleteSiteById(id) {
    state.history = state.history.filter((item) => item.id !== id);
    if (state.selectedRiskSiteId === id) {
      state.selectedRiskSiteId = state.history[0] ? state.history[0].id : null;
    }
    persistHistory();
    updateAllUI();
    renderRiskMatrixView();
    renderPrioritiesView();
    showToast('Sitio eliminado del registro.');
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
    updateAllUI();
    renderRiskMatrixView();
    renderPrioritiesView();
    showToast('4 sitios referenciales de Bolivia restaurados.');
  }

  function exportCompleteReportCsv() {
    if (state.history.length === 0) {
      showToast('No hay sitios registrados para exportar.');
      return;
    }

    const ranked = state.history.map(enrichSiteRecord).sort((a, b) => b.priorityScore - a.priorityScore);

    const headers = [
      'Ranking_Prioridad',
      'Indice_Prioridad_0_100',
      'Nivel_Prioridad',
      'Pts_Hg_45',
      'Pts_CH3Hg_30',
      'Pts_Volumen_25',
      'Matriz_Riesgo_3x3',
      'Severidad_EjeY',
      'Magnitud_Volumen_EjeX',
      'Fecha_ISO',
      'Ubicacion',
      'Matriz',
      'Area_m2',
      'Profundidad_m',
      'Volumen_m3',
      'Hg2_Inorganico_ppb',
      'Hg_Total_ppb',
      'CH3Hg_Metilmercurio_ppb',
      'Carga_Total_Hg_gramos',
      'Costo_Remediacion_USD',
      'Ahorro_Monitoreo_AgNPs_USD',
      'Semaforo',
      'Accion_Recomendada',
      'Observaciones',
    ];

    const sevEs = { high: 'ALTA', medium: 'MEDIA', low: 'BAJA' };
    const volEs = { small: 'PEQUENO (<50 m3)', medium: 'MEDIANO (50-500 m3)', large: 'GRANDE (>500 m3)' };
    const semEs = { green: 'VERDE', yellow: 'AMARILLO', red: 'ROJO' };

    const csvEscape = (val) => {
      const s = val === null || val === undefined ? '' : String(val);
      return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
    };

    const rows = ranked.map((s, idx) =>
      [
        idx + 1,
        s.priorityScore,
        s.priorityLabel,
        s.scoreBreakdown.concPts,
        s.scoreBreakdown.methylPts,
        s.scoreBreakdown.volPts,
        s.riskTierLabel,
        sevEs[s.sevAxis],
        volEs[s.volAxis],
        s.dateISO,
        s.location,
        s.mat.shortName,
        s.areaM2.toFixed(1),
        s.depthM.toFixed(2),
        s.volumeM3.toFixed(1),
        s.hg2.toFixed(1),
        s.concTotal.toFixed(1),
        s.methyl.toFixed(1),
        s.hgMassGrams.toFixed(2),
        Math.round(s.remediationCostUsd),
        s.monitoringSavingsUsd,
        semEs[s.semaphore] || s.semaphore,
        s.recommendedAction,
        s.notes || '',
      ]
        .map(csvEscape)
        .join(',')
    );

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `hgsense_prioritarios_matriz_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(`Reporte completo CSV exportado (${ranked.length} sitios).`);
  }

  // ---------- Helpers ----------

  function formatDateDisplay(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('es-BO', { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function showToast(msg) {
    dom.toast.textContent = msg;
    dom.toast.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => dom.toast.classList.remove('is-show'), 3000);
  }

  // ---------- ROI Picker ----------

  function attachCanvasRoiPicker(tubeKey, canvasEl) {
    canvasEl.addEventListener('click', (e) => {
      const tube = state.tubes[tubeKey];
      if (!tube.hasImage) return;
      const rect = canvasEl.getBoundingClientRect();
      const clickX = (e.clientX - rect.left) * (CANVAS_W / rect.width);
      const clickY = (e.clientY - rect.top) * (CANVAS_H / rect.height);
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

  // ---------- Eventos ----------

  function bindEvents() {
    // 3 Pestañas (barra lateral + pestañas superiores móviles)
    [dom.navMeasure, dom.navRisks, dom.navPriorities].forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        switchView(el.dataset.view);
      });
    });
    [dom.topTabMeasure, dom.topTabRisks, dom.topTabPriorities].forEach((el) => {
      el.addEventListener('click', () => switchView(el.dataset.view));
    });

    // Demos y Reinicio
    dom.demoButtons.forEach((btn) => btn.addEventListener('click', () => loadDemoScenario(btn.dataset.demo)));
    dom.btnResetSession.addEventListener('click', resetMeasurementSession);

    // Stepper
    dom.stepTab0.addEventListener('click', () => goToStep(0));
    dom.stepTab1.addEventListener('click', () => goToStep(1));
    dom.stepTab2.addEventListener('click', () => goToStep(2));
    dom.stepTab3.addEventListener('click', () => goToStep(3));
    dom.btnSignalGoLevel2.addEventListener('click', () => goToStep(2));

    // Matriz
    dom.btnMatrixWater.addEventListener('click', () => {
      state.matrix = 'water';
      updateAllUI();
    });
    dom.btnMatrixSludge.addEventListener('click', () => {
      state.matrix = 'sludge';
      updateAllUI();
    });

    // Foto de Zona y Controles de Volumen
    dom.cameraZoneInput.addEventListener('change', (e) => loadZoneImageFile(e.target.files[0]));
    dom.uploadZoneInput.addEventListener('change', (e) => loadZoneImageFile(e.target.files[0]));
    dom.btnLoadDemoZone.addEventListener('click', loadDemoZonePhoto);

    dom.refButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.zone.refSize = Number(btn.dataset.ref);
        state.zone.refName = btn.dataset.refName;
        dom.refButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
        updateAllUI();
      });
    });

    dom.zoneLengthRange.addEventListener('input', (e) => {
      state.zone.lengthM = Number(e.target.value);
      dom.zoneLengthNum.value = e.target.value;
      updateAllUI();
    });
    dom.zoneLengthNum.addEventListener('input', (e) => {
      const val = Math.max(0.5, Number(e.target.value) || 0.5);
      state.zone.lengthM = val;
      dom.zoneLengthRange.value = String(Math.min(60, Math.max(1, val)));
      updateAllUI();
    });

    dom.zoneWidthRange.addEventListener('input', (e) => {
      state.zone.widthM = Number(e.target.value);
      dom.zoneWidthNum.value = e.target.value;
      updateAllUI();
    });
    dom.zoneWidthNum.addEventListener('input', (e) => {
      const val = Math.max(0.5, Number(e.target.value) || 0.5);
      state.zone.widthM = val;
      dom.zoneWidthRange.value = String(Math.min(50, Math.max(1, val)));
      updateAllUI();
    });

    dom.depthButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = Number(btn.dataset.depth);
        state.zone.depthM = d;
        dom.zoneDepthManual.value = String(d);
        dom.depthButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
        updateAllUI();
      });
    });
    dom.zoneDepthManual.addEventListener('input', (e) => {
      const d = Math.max(0.05, Number(e.target.value) || 0.1);
      state.zone.depthM = d;
      dom.depthButtons.forEach((b) => b.classList.toggle('is-active', Math.abs(Number(b.dataset.depth) - d) < 0.01));
      updateAllUI();
    });

    dom.btnGoStep1.addEventListener('click', () => goToStep(1));

    // Tubo A y Tubo C
    dom.cameraInputA.addEventListener('change', (e) => loadImageFileToTube('A', e.target.files[0]));
    dom.uploadInputA.addEventListener('change', (e) => loadImageFileToTube('A', e.target.files[0]));
    dom.cameraInputC.addEventListener('change', (e) => loadImageFileToTube('C', e.target.files[0]));
    dom.uploadInputC.addEventListener('change', (e) => loadImageFileToTube('C', e.target.files[0]));

    attachCanvasRoiPicker('A', dom.canvasA);
    attachCanvasRoiPicker('C', dom.canvasC);
    dom.centerRoiA.addEventListener('click', () => recenterRoi('A'));
    dom.centerRoiC.addEventListener('click', () => recenterRoi('C'));

    // Navegación pasos
    dom.btnBackStep0.addEventListener('click', () => goToStep(0));
    dom.btnUnlockLevel2.addEventListener('click', () => {
      state.level2ManualUnlock = true;
      updateAllUI();
      goToStep(2);
      showToast('Nivel 2 (UV-C) desbloqueado manualmente.');
    });
    dom.btnNextFromLevel1.addEventListener('click', () => goToStep(Number(dom.btnNextFromLevel1.dataset.nextStep || 3)));
    dom.btnBackStep1.addEventListener('click', () => goToStep(1));
    dom.btnGoStep3.addEventListener('click', () => goToStep(3));
    dom.btnBackFromResult.addEventListener('click', () => goToStep(state.tubes.C.metrics ? 2 : 1));
    dom.btnJumpToMatrix.addEventListener('click', () => switchView('risks'));
    dom.btnNewMeasurement.addEventListener('click', resetMeasurementSession);

    dom.saveForm.addEventListener('submit', handleSaveMeasurement);

    // Interacción Matriz de Riesgos 3×3 (delegación de clic en pin o celda)
    dom.riskMatrixGrid.addEventListener('click', (e) => {
      const pin = e.target.closest('[data-pin-site]');
      if (pin) {
        state.selectedRiskSiteId = pin.dataset.pinSite;
        state.selectedRiskCellKey = pin.dataset.pinCell;
        renderRiskMatrixView();
        return;
      }
      const cell = e.target.closest('[data-cell-key]');
      if (cell) {
        const key = cell.dataset.cellKey;
        state.selectedRiskCellKey = key;
        const firstInCell = state.history.map(enrichSiteRecord).find((s) => s.cellKey === key);
        state.selectedRiskSiteId = firstInCell ? firstInCell.id : null;
        renderRiskMatrixView();
      }
    });

    // Pestaña Prioritarios (filtros, abrir en matriz, eliminar, exportar CSV)
    dom.priorityFilterButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.priorityFilter = btn.dataset.filter;
        dom.priorityFilterButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
        renderPrioritiesView();
      });
    });

    dom.priorityList.addEventListener('click', (e) => {
      const openBtn = e.target.closest('[data-open-risk-site]');
      if (openBtn) {
        state.selectedRiskSiteId = openBtn.dataset.openRiskSite;
        state.selectedRiskCellKey = openBtn.dataset.openRiskCell;
        switchView('risks');
        return;
      }
      const delBtn = e.target.closest('[data-delete-id]');
      if (delBtn) deleteSiteById(delBtn.dataset.deleteId);
    });

    dom.btnRestoreDemoHistory.addEventListener('click', restoreDemoHistory);
    dom.btnExportPriorityCsv.addEventListener('click', exportCompleteReportCsv);
  }

  // ---------- Inicialización ----------

  function init() {
    loadHistory();
    drawEmptyCanvas('A');
    drawEmptyCanvas('C');
    bindEvents();
    updateAllUI();
    renderRiskMatrixView();
    renderPrioritiesView();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
