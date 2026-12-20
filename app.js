/* app.js — event delegation, painting, replay loop, UI wiring */
(() => {
  // ── CONSTANTS ──────────────────────────────────────────────
  const GRID_SIZE = 16;
  const CELL_COUNT = GRID_SIZE * GRID_SIZE;       // 256
  const BASE_REPLAY_DELAY = 80;                   // ms between actions at 1×

  // ── DOM ────────────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);
  const grid       = $('grid');
  const swatchesEl = $('swatches');
  const customColor = $('customColor');
  const btnEraser  = $('btnEraser');
  const btnUndo    = $('btnUndo');
  const btnRedo    = $('btnRedo');
  const btnReplay  = $('btnReplay');
  const btnStop    = $('btnStopReplay');
  const speedSelect = $('speedSelect');
  const btnClear   = $('btnClear');
  const statusText = $('statusText');
  const actionCount = $('actionCount');

  // ── STATE ──────────────────────────────────────────────────
  let board = new Array(CELL_COUNT).fill(null);    // 256 colors (null = empty)
  let activeColor = '#111111';
  let eraserMode = false;
  let isPainting = false;
  let currentStroke = null;
  let lastPaintedIndex = -1;
  let replayTimer = null;
  let replayActive = false;
  let replayIndex = 0;
  let replayLogSnapshot = null;

  // cell elements cache (for fast lookup)
  const cells = [];

  // ── INIT ───────────────────────────────────────────────────
  function init() {
    buildGrid();
    restoreFromStorage();
    bindToolbar();
    bindGrid();
    bindKeyboard();
    bindHistoryEvents();
    updateStatus();
    updateActionCount();
  }

  // ── GRID CONSTRUCTION (256 cells ONCE) ─────────────────────
  function buildGrid() {
    grid.innerHTML = '';
    const frag = document.createDocumentFragment();
    for (let i = 0; i < CELL_COUNT; i++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset.index = i;
      cell.setAttribute('role', 'gridcell');
      cell.setAttribute('aria-label', `cell ${i}`);
      frag.appendChild(cell);
      cells.push(cell);
    }
    grid.appendChild(frag);
  }

  // ── RESTORE FROM LOCALSTORAGE ──────────────────────────────
  function restoreFromStorage() {
    const data = History.load();
    if (!data) return;
    board = data.board;
    // paint each cell from board
    for (let i = 0; i < CELL_COUNT; i++) {
      cells[i].style.background = board[i] || '';
    }
    updateHistoryButtons();
    statusText.textContent = 'Restored from storage';
  }

  // ── TOOLBAR WIRING ─────────────────────────────────────────
  function bindToolbar() {
    // palette swatches
    swatchesEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.swatch');
      if (!btn) return;
      selectColor(btn.dataset.color);
      swatchesEl.querySelectorAll('.swatch').forEach(s => s.classList.remove('active'));
      btn.classList.add('active');
    });

    // custom color
    customColor.addEventListener('input', () => {
      selectColor(customColor.value);
      // deactivate swatches
      swatchesEl.querySelectorAll('.swatch').forEach(s => s.classList.remove('active'));
    });

    // eraser
    btnEraser.addEventListener('click', () => {
      eraserMode = !eraserMode;
      btnEraser.setAttribute('aria-pressed', String(eraserMode));
      btnEraser.classList.toggle('accent', eraserMode);
      statusText.textContent = eraserMode ? 'Eraser mode' : `Painting ${activeColor}`;
    });

    // undo / redo
    btnUndo.addEventListener('click', performUndo);
    btnRedo.addEventListener('click', performRedo);

    // replay
    btnReplay.addEventListener('click', startReplay);
    btnStop.addEventListener('click', stopReplay);
    speedSelect.addEventListener('change', () => {
      // speed change during replay: restart timer with new delay
      if (replayActive) {
        clearTimeout(replayTimer);
        scheduleNextReplayStep();
      }
    });

    // clear
    btnClear.addEventListener('click', () => {
      if (!confirm('Clear the board and all history?')) return;
      stopReplay();                 // stop replay if running
      board.fill(null);
      for (const c of cells) c.style.background = '';
      History.clearAll();
      History.save(board);
      updateHistoryButtons();
      updateActionCount();
      statusText.textContent = 'Board cleared';
    });
  }

  function selectColor(color) {
    activeColor = color;
    eraserMode = false;
    btnEraser.setAttribute('aria-pressed', 'false');
    btnEraser.classList.remove('accent');
    statusText.textContent = `Painting ${color}`;
    // also update custom color input
    customColor.value = color;
  }

  // ── GRID EVENT DELEGATION (ONE LISTENER SET) ───────────────
  function bindGrid() {
    // pointerdown: start stroke
    grid.addEventListener('pointerdown', (e) => {
      if (replayActive) return;                      // locked during replay
      const cell = e.target.closest('.cell');
      if (!cell) return;
      e.preventDefault();
      grid.setPointerCapture(e.pointerId);           // capture so moves outside grid still fire
      isPainting = true;
      currentStroke = History.beginStroke();
      lastPaintedIndex = -1;
      paintCell(Number(cell.dataset.index));
    });

    // pointermove: continue stroke (only if isPainting)
    grid.addEventListener('pointermove', (e) => {
      if (!isPainting || replayActive) return;
      const cell = e.target.closest('.cell');
      if (!cell) return;
      const idx = Number(cell.dataset.index);
      if (idx === lastPaintedIndex) return;          // same cell, skip
      paintCell(idx);
    });

    // pointerup / pointercancel: end stroke
    const endStroke = (e) => {
      if (!isPainting) return;
      isPainting = false;
      if (currentStroke) {
        const stroke = currentStroke.end();
        currentStroke = null;
        if (stroke) {
          History.save(board);
          updateHistoryButtons();
          updateActionCount();
        }
      }
      lastPaintedIndex = -1;
    };
    grid.addEventListener('pointerup', endStroke);
    grid.addEventListener('pointercancel', endStroke);

    // Also end stroke if pointer leaves the window entirely
    window.addEventListener('pointerup', endStroke);
    window.addEventListener('blur', endStroke);
  }

  /**
   * Paint a single cell.
   * - Reads the previous color from `board[index]`.
   * - Writes the new color (null if eraser).
   * - Records into currentStroke (deduped inside History).
   */
  function paintCell(index) {
    const prevColor = board[index];
    const nextColor = eraserMode ? null : activeColor;

    // no-op if same color
    if (prevColor === nextColor) return;

    board[index] = nextColor;
    cells[index].style.background = nextColor || '';

    currentStroke.paint(index, prevColor, nextColor);
    lastPaintedIndex = index;
  }

  // ── UNDO / REDO APPLICATION ────────────────────────────────
  function performUndo() {
    if (replayActive) return;
    const stroke = History.undo();
    if (!stroke) return;
    // apply `prev` colors in reverse order
    for (let i = stroke.cells.length - 1; i >= 0; i--) {
      const c = stroke.cells[i];
      board[c.index] = c.prev;
      cells[c.index].style.background = c.prev || '';
    }
    History.save(board);
    updateHistoryButtons();
    statusText.textContent = `Undid ${stroke.cells.length} cell(s)`;
  }

  function performRedo() {
    if (replayActive) return;
    const stroke = History.redo();
    if (!stroke) return;
    // apply `next` colors in forward order
    for (const c of stroke.cells) {
      board[c.index] = c.next;
      cells[c.index].style.background = c.next || '';
    }
    History.save(board);
    updateHistoryButtons();
    statusText.textContent = `Redid ${stroke.cells.length} cell(s)`;
  }

  // ── KEYBOARD SHORTCUTS ─────────────────────────────────────
  function bindKeyboard() {
    document.addEventListener('keydown', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        performUndo();
      } else if (e.key.toLowerCase() === 'y' ||
                 (e.key.toLowerCase() === 'z' && e.shiftKey)) {
        e.preventDefault();
        performRedo();
      }
    });
  }

  // ── HISTORY BUTTON STATE ───────────────────────────────────
  function updateHistoryButtons() {
    btnUndo.disabled = History.getUndoCount() === 0 || replayActive;
    btnRedo.disabled = History.getRedoCount() === 0 || replayActive;
  }

  function updateActionCount() {
    const log = History.getReplayLog();
    actionCount.textContent = `${log.length} action${log.length === 1 ? '' : 's'}`;
  }

  function updateStatus() {
    statusText.textContent = 'Ready';
  }

  // ── REPLAY ─────────────────────────────────────────────────
  /**
   * Time-Lapse Replay:
   * - Snapshot the replayLog (atomic actions in chronological order).
   * - Clear the board visually.
   * - Lock the grid (add .replaying class, disable buttons).
   * - Step through each action with setTimeout, painting one cell at a time.
   * - Speed selector maps to delay: 1×=80ms, 2×=40ms, 4×=20ms.
   * - Changing speed mid-replay clears the timer and reschedules.
   * - Clear Board / Stop Replay calls stopReplay() which clears timer and unlocks.
   */
  function startReplay() {
    if (replayActive) return;
    const log = History.getReplayLog();
    if (log.length === 0) {
      statusText.textContent = 'Nothing to replay';
      return;
    }

    replayActive = true;
    replayIndex = 0;
    replayLogSnapshot = log;

    // visually clear board
    board.fill(null);
    for (const c of cells) c.style.background = '';

    // lock UI
    grid.classList.add('replaying');
    btnReplay.disabled = true;
    btnStop.disabled = false;
    btnUndo.disabled = true;
    btnRedo.disabled = true;
    btnClear.disabled = true;
    statusText.textContent = 'Replaying…';

    scheduleNextReplayStep();
  }

  function scheduleNextReplayStep() {
    if (!replayActive) return;
    if (replayIndex >= replayLogSnapshot.length) {
      finishReplay();
      return;
    }
    const speed = Number(speedSelect.value);         // 1, 2, or 4
    const delay = BASE_REPLAY_DELAY / speed;         // 80, 40, or 20 ms

    replayTimer = setTimeout(() => {
      const action = replayLogSnapshot[replayIndex++];
      // paint the cell
      board[action.index] = action.color;
      cells[action.index].style.background = action.color || '';

      // update progress
      statusText.textContent = `Replaying… ${replayIndex}/${replayLogSnapshot.length}`;

      scheduleNextReplayStep();
    }, delay);
  }

  function finishReplay() {
    replayActive = false;
    clearTimeout(replayTimer);
    replayTimer = null;

    // unlock UI
    grid.classList.remove('replaying');
    btnReplay.disabled = false;
    btnStop.disabled = true;
    btnClear.disabled = false;
    updateHistoryButtons();
    statusText.textContent = 'Replay complete';
    History.save(board);   // save final state (which equals the replay end)
  }

  function stopReplay() {
    if (!replayActive) return;
    replayActive = false;
    clearTimeout(replayTimer);
    replayTimer = null;
    grid.classList.remove('replaying');
    btnReplay.disabled = false;
    btnStop.disabled = true;
    btnClear.disabled = false;
    updateHistoryButtons();
    statusText.textContent = 'Replay stopped';
    // Note: board is left as-is (partially replayed). History still has full log.
    // User can click Replay again to start from scratch.
    History.save(board);
  }

  // ── HISTORY CHANGE LISTENER ────────────────────────────────
  function bindHistoryEvents() {
    History.on('change', () => {
      updateHistoryButtons();
      updateActionCount();
    });
  }

  // ── GO ─────────────────────────────────────────────────────
  init();
})();
