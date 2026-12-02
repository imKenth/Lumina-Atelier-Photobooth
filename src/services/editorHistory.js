/**
 * Predictable editor history state.
 *
 * Kept dependency-free so undo/redo behavior can be tested directly under
 * Node. React updater functions stay pure: all decisions happen in this
 * reducer before dispatch, never inside another state updater.
 *
 * `draft` is the currently displayed config. Rapid slider changes update only
 * the draft, so dragging does not spam history. The final commit appends one
 * entry to `entries`, which keeps undo/redo deterministic even in StrictMode.
 */

function serialize(value) {
  return JSON.stringify(value);
}

export function createEditorHistory(config) {
  return { entries: [config], index: 0, draft: config };
}

export function getCurrentEditorConfig(state) {
  if (!state || !Array.isArray(state.entries) || state.entries.length === 0) return null;
  if (state.draft !== undefined) return state.draft;
  const index = Math.min(Math.max(state.index || 0, 0), state.entries.length - 1);
  return state.entries[index];
}

/**
 * Actions:
 * - LIVE_UPDATE: rapid edit; updates the draft without adding a history entry.
 * - COMMIT: final edit; appends one entry and clears any redo history.
 * - UNDO / REDO: move the history cursor and restore that snapshot.
 * - RESET: restore the base config and rebuild history.
 */
export function editorHistoryReducer(state, action) {
  if (!state || !Array.isArray(state.entries) || state.entries.length === 0) {
    return createEditorHistory(action?.config || {});
  }

  const index = Math.min(Math.max(state.index || 0, 0), state.entries.length - 1);

  switch (action?.type) {
    case 'RESET':
      return createEditorHistory(action.config ?? {});

    case 'LIVE_UPDATE':
      return { ...state, draft: action.config };

    case 'COMMIT': {
      const entries = state.entries.slice(0, index + 1);
      const last = entries[entries.length - 1];
      if (last && serialize(last) === serialize(action.config)) {
        // Slider drag + commit often produce the same value. Do not record it twice.
        return { entries, index: entries.length - 1, draft: action.config };
      }
      return {
        entries: [...entries, action.config],
        index: entries.length,
        draft: action.config,
      };
    }

    case 'UNDO': {
      const nextIndex = Math.max(0, index - 1);
      return { ...state, index: nextIndex, draft: state.entries[nextIndex] };
    }

    case 'REDO': {
      const nextIndex = Math.min(state.entries.length - 1, index + 1);
      return { ...state, index: nextIndex, draft: state.entries[nextIndex] };
    }

    default:
      return state;
  }
}
