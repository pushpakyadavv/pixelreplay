/* history.js — undo/redo stacks, stroke grouping, replay log, persistence */
const History = (() => {
  const STORAGE_KEY = 'pixelreplay-state';

  // ── DATA STRUCTURES ────────────────────────────────────────
  /**
   * undoStack: array of stroke objects.
   *   A stroke is { type: 'stroke', cells: [{ index, prev, next }, ...] }
   *   - index: 0..255 grid cell index
   *   - prev:  previous color (null if empty)
   *   - next:  new color (null if erased)
   *
   * redoStack: same shape as undoStack (popped from undoStack).
   *
   * replayLog: array of atomic actions { index, color, t }
   *   - t: timestamp (performance.now()) for ordering
   *   Every cell paint during a stroke pushes one entry here.
   *   This is what replay reads — NOT undoStack, because a stroke
   *   groups multiple cells and replay needs per-cell timing.
   */
  const undoStack = [];
  let redoStack = [];
  let replayLog = [];

  // ── EVENT EMITTER ──────────────────────────────────────────
  const listeners = { change: [] };
  function on(ev, cb) { listeners[ev]?.push(cb); }
  function emit(ev, payload) { listeners[ev]?.forEach(cb => cb(payload)); }

  // ── STROKE RECORDING ───────────────────────────────────────
  /**
   * Start a new stroke. Called on pointerdown.
   * Returns a stroke builder that collects cells until endStroke().
   */
  function beginStroke() {
    const cells = [];
    let ended = false;

    return {
      /**
       * Record a cell paint. Deduplicates by index — if the same cell
       * is painted twice in one stroke, only the FIRST paint is recorded
       * (its `prev` is the original color before the drag started).
       */
      paint(index, prevColor, nextColor) {
        if (ended) return;
        if (cells.some(c => c.index === index)) return; // ← dedupe within stroke
        cells.push({ index, prev: prevColor, next: nextColor });
      },

      /**
       * Finalize the stroke. Pushes to undoStack, clears redoStack,
       * appends atomic actions to replayLog.
       */
      end() {
        if (ended || cells.length === 0) return null;
        ended = true;
        const stroke = { type: 'stroke', cells };
        undoStack.push(stroke);
        redoStack = [];                          // ← clear redo branch
        // append atomic actions to replayLog
        const t = performance.now();
        for (const c of cells) {
          replayLog.push({ index: c.index, color: c.next, t });
        }
        emit('change', { undoCount: undoStack.length, redoCount: 0 });
        return stroke;
      },
    };
  }

  // ── UNDO / REDO ────────────────────────────────────────────
  function undo() {
    if (undoStack.length === 0) return null;
    const stroke = undoStack.pop();
    redoStack.push(stroke);
    // replayLog is NOT modified — undo/redo are view operations;
    // replay always reads the full historical log.
    emit('change', { undoCount: undoStack.length, redoCount: redoStack.length });
    return stroke;   // caller applies `prev` colors to cells
  }

  function redo() {
    if (redoStack.length === 0) return null;
    const stroke = redoStack.pop();
    undoStack.push(stroke);
    emit('change', { undoCount: undoStack.length, redoCount: redoStack.length });
    return stroke;   // caller applies `next` colors to cells
  }

  // ── CLEAR ──────────────────────────────────────────────────
  function clearAll() {
    undoStack.length = 0;
    redoStack = [];
    replayLog = [];
    emit('change', { undoCount: 0, redoCount: 0 });
  }

  // ── REPLAY LOG ACCESS ──────────────────────────────────────
  function getReplayLog() { return replayLog.slice(); }
  function getUndoCount() { return undoStack.length; }
  function getRedoCount() { return redoStack.length; }

  // ── PERSISTENCE ────────────────────────────────────────────
  /**
   * Save: board state (256 colors) + undoStack + redoStack + replayLog.
   * Called by app.js after every change (debounced).
   */
  function save(board) {
    try {
      const payload = {
        board,
        undoStack,
        redoStack,
        replayLog,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {
      console.warn('[history] save failed', e);
    }
  }

  /**
   * Load: returns { board, undoStack, redoStack, replayLog } or null.
   * Called once on init.
   */
  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      // validate shape
      if (!Array.isArray(data.board) || data.board.length !== 256) return null;
      undoStack.length = 0;
      undoStack.push(...(data.undoStack || []));
      redoStack = data.redoStack || [];
      replayLog = data.replayLog || [];
      return {
        board: data.board,
        undoCount: undoStack.length,
        redoCount: redoStack.length,
      };
    } catch (e) {
      console.warn('[history] load failed', e);
      return null;
    }
  }

  // ── PUBLIC API ─────────────────────────────────────────────
  return {
    beginStroke,
    undo,
    redo,
    clearAll,
    getReplayLog,
    getUndoCount,
    getRedoCount,
    save,
    load,
    on,
  };
})();
