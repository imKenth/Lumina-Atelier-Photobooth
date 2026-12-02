import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { getStoredTemplates, saveStoredTemplates } from '../../data/templatesData.js';
import { exportCompositionImage } from '../../services/canvasExportEngine.js';
import {
  markRepairRun,
  repairInvalidCompositions,
  shouldRunCompositionRepair,
} from '../../services/compositionRepair.js';
import {
  buildCompositionFingerprint,
  isLosslessPngComposition,
} from '../../services/compositionState.js';
import { dbBridge } from '../../services/databaseBridge.js';
import { runSingleFlight } from '../../services/singleFlight.js';
import {
  isActiveSessionInScope,
  mergeRecoveredTemplate,
  preserveActiveSessionTemplate,
  restoreCapturedPhotoSlots,
} from '../../services/sessionRecovery.js';
import {
  createEditorHistory,
  editorHistoryReducer,
  getCurrentEditorConfig,
} from '../../services/editorHistory.js';
import {
  normalizeTemplate,
  reconcileCapturedSlots,
  templateFingerprint,
} from '../../services/templateLayout.js';

const BoothSessionContext = createContext(null);

export const DEFAULT_ADJUSTMENTS = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  exposure: 0,
  blur: 0,
};

export const DEFAULT_EDITOR_CONFIG = {
  backgroundId: 'ivory',
  frameId: 'gold-filigree',
  filterId: 'original',
  adjustments: { ...DEFAULT_ADJUSTMENTS },
  globalRotate: 0,
  globalFlipH: false,
  globalZoom: 1,
  photoTransforms: {},
  showEventBanner: true,
  customCaption: 'Lumina Studio Showcase',
  eventDate: new Date().toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }),
  fontFamily: 'Cinzel, Georgia, serif',
  fontSize: 28,
  textColor: '#064E3B',
  textAlign: 'center',
  showWatermark: true,
  // No sticker is added automatically. Customers add decorations in the editor.
  stickers: [],
};

const DEFAULT_PRINT_CONFIG = {
  paperSize: '4x6',
  orientation: 'Portrait',
  copies: 1,
};

function buildBaseEditorConfig(businessSettings, eventConfig = null) {
  const baseConfig = {
    ...DEFAULT_EDITOR_CONFIG,
    adjustments: { ...DEFAULT_ADJUSTMENTS },
    photoTransforms: {},
    eventFooterPhotoPath: null,
    stickers: DEFAULT_EDITOR_CONFIG.stickers.map((sticker) => ({ ...sticker })),
    customCaption: businessSettings?.eventName || DEFAULT_EDITOR_CONFIG.customCaption,
    eventDate: businessSettings?.eventDate || DEFAULT_EDITOR_CONFIG.eventDate,
  };
  if (!eventConfig) return baseConfig;

  return {
    ...baseConfig,
    eventId: eventConfig.eventId || null,
    eventFooterPhotoPath: eventConfig.eventFooterPhotoPath || null,
    eventName: eventConfig.eventName || '',
    eventType: eventConfig.eventType || '',
    eventDate: eventConfig.eventDate || '',
    eventLocation: eventConfig.eventLocation || '',
    eventDescription: eventConfig.eventDescription || '',
  };
}

export function BoothSessionProvider({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [templates, setTemplates] = useState(() => getStoredTemplates());
  const [selectedTemplateId, setSelectedTemplateIdRaw] = useState(() => {
    const list = getStoredTemplates();
    return list[0]?.id || 'tpl-2x2';
  });

  const [businessSettings, setBusinessSettings] = useState(null);
  const [activeDbSession, setActiveDbSession] = useState(null);
  const [selectedEventId, setSelectedEventId] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);
  const [compositionPath, setCompositionPath] = useState(null);

  const [countdownSeconds, setCountdownSeconds] = useState(3);
  const [capturedSlots, setCapturedSlotsRaw] = useState([]);

  const [historyState, dispatchHistory] = useReducer(
    editorHistoryReducer,
    buildBaseEditorConfig(null),
    createEditorHistory
  );
  const editorConfig = getCurrentEditorConfig(historyState);

  const [printConfig, setPrintConfig] = useState(DEFAULT_PRINT_CONFIG);
  const [exportState, setExportState] = useState({
    dataUrl: null,
    fingerprint: null,
    format: null,
  });
  const finalExportedImage = exportState.dataUrl;

  const selectedTemplate =
    templates.find((template) => template.id === selectedTemplateId) || templates[0];

  const templatesRef = useRef(templates);
  const selectedTemplateIdRef = useRef(selectedTemplateId);
  const selectedTemplateRef = useRef(selectedTemplate);
  const activeDbSessionRef = useRef(activeDbSession);
  const selectedEventIdRef = useRef(selectedEventId);
  const selectedCustomerIdRef = useRef(selectedCustomerId);
  const capturedSlotsRef = useRef(capturedSlots);
  const editorConfigRef = useRef(editorConfig);
  const userSelectedTemplateRef = useRef(false);
  const userEditedRef = useRef(false);
  const exportTokenRef = useRef(0);
  const sessionCreationRef = useRef(null);
  const templateFingerprintRef = useRef(null);
  const ensureDbSessionRef = useRef(async () => null);
  const restoredSessionRef = useRef(null);
  const restoreOperationRef = useRef(null);
  const recoveryPendingRef = useRef(false);

  templatesRef.current = templates;
  selectedTemplateIdRef.current = selectedTemplateId;
  selectedTemplateRef.current = selectedTemplate;
  activeDbSessionRef.current = activeDbSession;
  selectedEventIdRef.current = selectedEventId;
  selectedCustomerIdRef.current = selectedCustomerId;
  capturedSlotsRef.current = capturedSlots;
  editorConfigRef.current = editorConfig;
  recoveryPendingRef.current = Boolean(location.state?.resumeSession);

  const compositionFingerprint = useMemo(
    () =>
      buildCompositionFingerprint({
        template: selectedTemplate,
        capturedSlots,
        editorConfig,
        sessionId: activeDbSession?.id,
      }),
    [activeDbSession?.id, capturedSlots, editorConfig, selectedTemplate]
  );
  const compositionFingerprintRef = useRef(compositionFingerprint);
  compositionFingerprintRef.current = compositionFingerprint;

  const setFinalExportedImage = useCallback((dataUrl, options = {}) => {
    const meta = typeof options === 'string' ? { fingerprint: options } : options || {};
    setExportState({
      dataUrl: dataUrl || null,
      fingerprint: meta.fingerprint || (dataUrl ? compositionFingerprintRef.current : null),
      format: meta.format || (dataUrl ? 'image/png' : null),
    });
  }, []);

  const invalidateExport = useCallback(() => {
    exportTokenRef.current += 1;
    setFinalExportedImage(null);
    // A composition path describes a previous export. Drop it with the image so
    // print never saves a job against an outdated composition.
    setCompositionPath(null);
  }, [setFinalExportedImage]);

  const finalExportIsCurrent = Boolean(
    finalExportedImage &&
      exportState.fingerprint === compositionFingerprint &&
      isLosslessPngComposition(exportState.format)
  );

  const clearSessionArtifacts = useCallback(() => {
    invalidateExport();
    capturedSlotsRef.current = [];
    setCapturedSlotsRaw([]);
    activeDbSessionRef.current = null;
    setActiveDbSession(null);
    setCompositionPath(null);
    sessionCreationRef.current = null;
  }, [invalidateExport]);

  const resetEditorHistory = useCallback((config) => {
    editorConfigRef.current = config;
    dispatchHistory({ type: 'RESET', config });
    userEditedRef.current = false;
  }, []);

  // A template change keeps photos whose shot numbers still fit the new
  // layout. It never keeps the old database session, because that session is
  // tied to the previous template.
  const applyTemplateChange = useCallback(
    (nextTemplate) => {
      const template = normalizeTemplate(nextTemplate);
      if (!template) return;

      const reconciled = reconcileCapturedSlots(capturedSlotsRef.current, template);
      capturedSlotsRef.current = reconciled;
      setCapturedSlotsRaw(reconciled);
      invalidateExport();
      activeDbSessionRef.current = null;
      setActiveDbSession(null);
      sessionCreationRef.current = null;
    },
    [invalidateExport]
  );

  const syncPreservedPhotosToDb = useCallback(async (template) => {
    if (!dbBridge.isAvailable()) return;

    const preserved = capturedSlotsRef.current.filter(
      (slot) => slot && typeof slot.dataUrl === 'string' && slot.dataUrl.length > 0
    );
    if (preserved.length === 0) return;

    try {
      const session = await ensureDbSessionRef.current(template);
      if (!session?.id) return;

      for (let index = 0; index < capturedSlotsRef.current.length; index += 1) {
        const slot = capturedSlotsRef.current[index];
        if (!slot || typeof slot.dataUrl !== 'string' || slot.dataUrl.length === 0) continue;
        await dbBridge.saveSessionPhoto({
          sessionId: session.id,
          photoOrder: index,
          dataUrl: slot.dataUrl,
        });
      }
    } catch (err) {
      console.warn('Could not rebind preserved photos to the new template session:', err);
    }
  }, []);

  const refreshFromDatabase = useCallback(async () => {
    if (!dbBridge.isAvailable()) return;
    try {
      const [dbTemplates, settings] = await Promise.all([
        dbBridge.listTemplates(),
        dbBridge.getSettings(),
      ]);

      // Recovery owns the template list until the restored session is active.
      // Afterward, keep the active session's template even if it was removed
      // from the database so the restored slot identity cannot be lost.
      if (
        !recoveryPendingRef.current &&
        Array.isArray(dbTemplates) &&
        dbTemplates.length > 0
      ) {
        const normalized = preserveActiveSessionTemplate(
          dbTemplates.map(normalizeTemplate).filter(Boolean),
          activeDbSessionRef.current
        );
        templatesRef.current = normalized;
        setTemplates(normalized);
        saveStoredTemplates(normalized);

        const currentId = selectedTemplateIdRef.current;
        const current = normalized.find((template) => template.id === currentId);
        if (!userSelectedTemplateRef.current && (!current || current.active === false)) {
          const fallbackId = normalized.find((template) => template.active)?.id || normalized[0].id;
          selectedTemplateIdRef.current = fallbackId;
          setSelectedTemplateIdRaw(fallbackId);
          clearSessionArtifacts();
          resetEditorHistory(buildBaseEditorConfig(settings));
        }
      }

      if (settings) {
        setBusinessSettings(settings);
        setPrintConfig((prev) => ({
          ...prev,
          paperSize: settings.defaultPaperSize || prev.paperSize,
        }));
        // A database refresh must never overwrite text the customer already edited.
        if (!userEditedRef.current) {
          const base = editorConfigRef.current || {};
          const next = {
            ...base,
            customCaption: settings.eventName || base.customCaption,
            eventDate: settings.eventDate || base.eventDate,
          };
          editorConfigRef.current = next;
          dispatchHistory({ type: 'LIVE_UPDATE', config: next });
          invalidateExport();
        }
      }
    } catch (err) {
      console.warn('Could not load initial booth data from SQLite:', err);
    }
  }, [clearSessionArtifacts, invalidateExport, resetEditorHistory]);

  useEffect(() => {
    refreshFromDatabase();
  }, [refreshFromDatabase]);

  useEffect(() => {
    const recovery = location.state?.resumeSession;
    if (!recovery?.session?.id || restoredSessionRef.current === recovery.session.id) return;

    let cancelled = false;
    async function restoreSession() {
      try {
        const recoveredTemplate = normalizeTemplate(recovery.session.template);
        if (!recoveredTemplate || recoveredTemplate.templateKey !== recovery.session.template.templateKey) {
          throw new Error('The saved session template is invalid or incompatible.');
        }
        if (restoreOperationRef.current?.sessionId !== recovery.session.id) {
          restoreOperationRef.current = {
            sessionId: recovery.session.id,
            promise: restoreCapturedPhotoSlots(recoveredTemplate, recovery.photos),
          };
        }
        const slots = await restoreOperationRef.current.promise;
        if (cancelled) return;

        // The recovered session must keep its own validated slot layout even
        // when the template was edited after the session started.
        const nextTemplates = mergeRecoveredTemplate(
          templatesRef.current,
          recoveredTemplate
        );
        templatesRef.current = nextTemplates;
        setTemplates(nextTemplates);
        selectedTemplateIdRef.current = recoveredTemplate.id;
        selectedTemplateRef.current = recoveredTemplate;
        userSelectedTemplateRef.current = true;
        setSelectedTemplateIdRaw(recoveredTemplate.id);
        activeDbSessionRef.current = {
          ...recovery.session,
          templateKey: recovery.session.template.templateKey,
        };
        setActiveDbSession(activeDbSessionRef.current);
        selectedEventIdRef.current = recovery.session.eventId
          ? String(recovery.session.eventId)
          : '';
        setSelectedEventId(selectedEventIdRef.current);
        selectedCustomerIdRef.current = recovery.session.customerId || null;
        setSelectedCustomerId(selectedCustomerIdRef.current);
        capturedSlotsRef.current = slots;
        setCapturedSlotsRaw(slots);
        setCompositionPath(null);
        invalidateExport();
        restoredSessionRef.current = recovery.session.id;
        restoreOperationRef.current = null;
        toast.success(`Session ${recovery.session.sessionCode} restored with its original photos.`);
      } catch (error) {
        if (cancelled) return;
        restoreOperationRef.current = null;
        toast.error(error.message || 'Could not restore the interrupted session.');
        navigate('/admin/sessions', { replace: true, state: null });
        return;
      }
      if (!cancelled) navigate(location.pathname, { replace: true, state: null });
    }

    restoreSession();
    return () => {
      cancelled = true;
    };
  }, [invalidateExport, location.pathname, location.state, navigate]);

  const selectTemplate = useCallback(
    (templateId) => {
      const nextId =
        typeof templateId === 'function' ? templateId(selectedTemplateIdRef.current) : templateId;
      if (!nextId || nextId === selectedTemplateIdRef.current) return;

      const found = templatesRef.current.find(
        (template) => template.id === nextId || template.templateKey === nextId
      );
      if (!found) return;

      const nextTemplate = normalizeTemplate(found);
      userSelectedTemplateRef.current = true;
      selectedTemplateIdRef.current = nextTemplate.id;
      selectedTemplateRef.current = nextTemplate;
      setSelectedTemplateIdRaw(nextTemplate.id);

      applyTemplateChange(nextTemplate);
      syncPreservedPhotosToDb(nextTemplate);
    },
    [applyTemplateChange, syncPreservedPhotosToDb]
  );

  const updateTemplatesList = useCallback((newTemplates) => {
    const normalized = (Array.isArray(newTemplates) ? newTemplates : [])
      .map(normalizeTemplate)
      .filter(Boolean);
    templatesRef.current = normalized;
    setTemplates(normalized);
    saveStoredTemplates(normalized);
  }, []);

  const ensureDbSession = useCallback(async (templateOverride) => {
    if (!dbBridge.isAvailable()) return null;

    const template = normalizeTemplate(templateOverride || selectedTemplateRef.current);
    const expectedKey = template?.templateKey || template?.id || 'tpl-2x2';
    const expectedCustomerId = selectedCustomerIdRef.current
      ? Number(selectedCustomerIdRef.current)
      : null;
    const expectedEventId = selectedEventIdRef.current
      ? Number(selectedEventIdRef.current)
      : null;
    const scopeKey = JSON.stringify([
      expectedKey,
      expectedCustomerId,
      expectedEventId,
    ]);
    const active = activeDbSessionRef.current;
    if (
      isActiveSessionInScope(active, {
        templateKey: expectedKey,
        customerId: expectedCustomerId,
        eventId: expectedEventId,
      })
    ) {
      return active;
    }
    return runSingleFlight(sessionCreationRef, scopeKey, async () => {
      try {
        const created = await dbBridge.createSession({
          templateKey: expectedKey,
          customerId: expectedCustomerId,
          eventId: expectedEventId,
        });

        const currentScopeKey = JSON.stringify([
          normalizeTemplate(selectedTemplateRef.current)?.templateKey ||
            selectedTemplateIdRef.current,
          selectedCustomerIdRef.current ? Number(selectedCustomerIdRef.current) : null,
          selectedEventIdRef.current ? Number(selectedEventIdRef.current) : null,
        ]);
        if (currentScopeKey !== scopeKey) return null;

        const decorated = { ...created, templateKey: expectedKey };
        activeDbSessionRef.current = decorated;
        setActiveDbSession(decorated);
        return decorated;
      } catch (err) {
        throw new Error('Could not create the photo session. Captured photos remain in this booth session.', {
          cause: err,
        });
      }
    });
  }, []);

  ensureDbSessionRef.current = ensureDbSession;

  const updateCapturedSlots = useCallback(
    (updater) => {
      const template = selectedTemplateRef.current;
      setCapturedSlotsRaw((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        const reconciled = reconcileCapturedSlots(next, template);
        capturedSlotsRef.current = reconciled;
        return reconciled;
      });
      invalidateExport();
    },
    [invalidateExport]
  );

  const setEditorConfig = useCallback(
    (updater, recordHistory = true) => {
      userEditedRef.current = true;
      invalidateExport();

      const base = editorConfigRef.current || {};
      const next = typeof updater === 'function' ? updater(base) : { ...base, ...updater };
      editorConfigRef.current = next;
      dispatchHistory({ type: recordHistory ? 'COMMIT' : 'LIVE_UPDATE', config: next });
    },
    [invalidateExport]
  );

  const syncEventForComposition = useCallback(
    (event) => {
      const eventDetails = {
        eventId: event?.id == null ? null : String(event.id),
        eventFooterPhotoPath: event?.footerPhotoPath || null,
        eventName: event?.eventName || '',
        eventType: event?.eventType || '',
        eventDate: event?.eventDate ? new Date(event.eventDate).toLocaleDateString() : '',
        eventLocation: event?.location || '',
        eventDescription: event?.description || '',
      };
      const current = editorConfigRef.current || {};
      if (
        Object.keys(eventDetails).every(
          (key) => current[key] === eventDetails[key]
        )
      ) {
        return;
      }

      const next = { ...current, ...eventDetails };
      editorConfigRef.current = next;
      dispatchHistory({ type: 'LIVE_UPDATE', config: next });
      invalidateExport();
    },
    [invalidateExport]
  );

  const undo = useCallback(() => {
    if (historyState.index <= 0) return;
    const target = historyState.entries[historyState.index - 1];
    editorConfigRef.current = target;
    dispatchHistory({ type: 'UNDO' });
    invalidateExport();
  }, [historyState, invalidateExport]);

  const redo = useCallback(() => {
    if (historyState.index >= historyState.entries.length - 1) return;
    const target = historyState.entries[historyState.index + 1];
    editorConfigRef.current = target;
    dispatchHistory({ type: 'REDO' });
    invalidateExport();
  }, [historyState, invalidateExport]);

  const canUndo = historyState.index > 0;
  const canRedo = historyState.index < historyState.entries.length - 1;

  useEffect(() => {
    let cancelled = false;
    async function syncSelectedEvent() {
      if (!dbBridge.isAvailable()) {
        const activeEvent = activeDbSession?.event;
        if (
          !selectedEventId ||
          (activeEvent && String(activeEvent.id) === String(selectedEventId))
        ) {
          syncEventForComposition(activeEvent || null);
        } else {
          syncEventForComposition(null);
        }
        return;
      }

      try {
        const events = await dbBridge.listBoothEvents();
        if (cancelled) return;
        const event = selectedEventId
          ? events.find((item) => String(item.id) === String(selectedEventId)) ||
            (String(activeDbSession?.event?.id || '') === String(selectedEventId)
              ? activeDbSession.event
              : null)
          : events.find((item) => item.status === 'Active') ||
            events.find((item) => item.status === 'Upcoming') ||
            events[0];
        syncEventForComposition(event || null);
      } catch (error) {
        if (!cancelled) {
          console.warn('Could not load the selected event for the booth preview:', error);
          syncEventForComposition(null);
        }
      }
    }

    syncSelectedEvent();

    return () => {
      cancelled = true;
    };
  }, [
    activeDbSession?.event?.eventDate,
    activeDbSession?.event?.description,
    activeDbSession?.event?.eventName,
    activeDbSession?.event?.eventType,
    activeDbSession?.event?.footerPhotoPath,
    activeDbSession?.event?.id,
    activeDbSession?.event?.location,
    selectedEventId,
    syncEventForComposition,
  ]);

  const resetEdits = useCallback(() => {
    invalidateExport();
    resetEditorHistory(buildBaseEditorConfig(businessSettings, editorConfigRef.current));
  }, [businessSettings, invalidateExport, resetEditorHistory]);

  const resetSession = useCallback(() => {
    clearSessionArtifacts();
    setSelectedCustomerId(null);
    setPrintConfig({
      ...DEFAULT_PRINT_CONFIG,
      paperSize: businessSettings?.defaultPaperSize || '4x6',
    });
    resetEditorHistory(buildBaseEditorConfig(businessSettings, editorConfigRef.current));
  }, [businessSettings, clearSessionArtifacts, resetEditorHistory]);

  useEffect(() => {
    if (!selectedTemplate) return;
    const fingerprint = templateFingerprint(selectedTemplate);
    if (templateFingerprintRef.current && templateFingerprintRef.current !== fingerprint) {
      applyTemplateChange(selectedTemplate);
    }
    templateFingerprintRef.current = fingerprint;
  }, [applyTemplateChange, selectedTemplate]);

  // One safe, best-effort repair pass per app install/version. It only writes
  // new composition files and invalid markers; originals are never deleted.
  useEffect(() => {
    let cancelled = false;

    async function runRepair() {
      if (!dbBridge.isAvailable() || !shouldRunCompositionRepair()) return;
      try {
        const authSession = await dbBridge.getSession();
        if (!authSession?.authenticated) return;
        const [sessions, templates, settings] = await Promise.all([
          dbBridge.listSessions(),
          dbBridge.listTemplates(),
          dbBridge.getSettings(),
        ]);
        if (cancelled) return;

        const results = await repairInvalidCompositions({
          sessions,
          templates,
          editorConfig: buildBaseEditorConfig(settings),
          readImage: (storedPath) => dbBridge.readImage(storedPath),
          saveComposition: (payload) => dbBridge.saveSessionComposition(payload),
          exportComposition: (options) => exportCompositionImage(options),
          log: console,
        });
        if (!cancelled) markRepairRun(results);
      } catch (err) {
        console.warn('[CompositionRepair] skipped this run:', err);
      }
    }

    runRepair();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <BoothSessionContext.Provider
      value={{
        templates,
        updateTemplatesList,
        refreshFromDatabase,
        businessSettings,
        activeDbSession,
        setActiveDbSession,
        selectedEventId,
        setSelectedEventId,
        ensureDbSession,
        selectedCustomerId,
        setSelectedCustomerId,
        compositionPath,
        setCompositionPath,
        selectedTemplate,
        selectedTemplateId,
        setSelectedTemplateId: selectTemplate,
        selectTemplate,
        countdownSeconds,
        setCountdownSeconds,
        capturedSlots,
        setCapturedSlots: updateCapturedSlots,
        editorConfig,
        setEditorConfig,
        syncEventForComposition,
        undo,
        redo,
        canUndo,
        canRedo,
        resetEdits,
        printConfig,
        setPrintConfig,
        finalExportedImage,
        setFinalExportedImage,
        finalExportFingerprint: exportState.fingerprint,
        finalExportFormat: exportState.format,
        finalExportIsCurrent,
        compositionFingerprint,
        invalidateExport,
        resetSession,
      }}
    >
      {children}
    </BoothSessionContext.Provider>
  );
}

export function useBoothSession() {
  const ctx = useContext(BoothSessionContext);
  if (!ctx) {
    throw new Error('useBoothSession must be used inside BoothSessionProvider');
  }
  return ctx;
}
