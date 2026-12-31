import * as APGames from "@abstractplay/gameslib";
import APRender from "@abstractplay/renderer";
import showdown from "showdown";
import {
    getRoundsForLayout,
    resolveMoveTableDensity,
} from "./move-table-display.mjs";
import {
    STORAGE as simStorage,
    applySeatSubmit,
    buildMaskedPartialMove,
    clearActiveSeatSlot,
    clearRoundBuffer,
    ensureRoundBuffer,
    formatRoundStatus,
    getPartialMoveSeat,
    getStoredSeat,
    isGodMode,
    isSeatMode,
    loadPartialMove,
    loadToMove,
    maskPartialMoveForSeat,
    resetRoundBufferForNewPosition,
    savePartialMove,
    saveToMove,
    serializeAfterCommit,
    serializeForLiveView,
    setStoredSeat,
    setViewMode,
    shouldStripHiddenOnSave,
    shouldStripForLiveView,
    engineSupportsPlayerStrip,
    liveStripPlayer,
    isGodViewMode,
    isLiveViewMode,
    mergeOmniscientRenderOpts,
    splitPartialRow,
    isSeatEliminated,
} from "./playgroundSimultaneous.mjs";

function assertAPGamesLoaded() {
    return true;
}

// Helper to create a unique ID for SVG elements
function generateUniqueSvgId(base = "") {
    const suffix = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 9);
    return `${base}_${suffix}`;
}

let currentRenderRep = null;
/** @type {import('@abstractplay/gameslib').IHandleClickUi | undefined} */
let lastHandleClickUi = undefined;

function clickBoardContextFromDisplayRep(displayRep) {
    const board = displayRep?.board;
    if (!board || board.style == null) {
        return undefined;
    }
    return {
        boardStyle: String(board.style),
        width: board.width,
        height: board.height,
    };
}

/**
 * Board context for handleClick ui from a render rep (single frame, frame stack, or composite).
 * @param {unknown} rep
 */
function displayRepForPlaygroundClickContext(rep) {
    if (rep && typeof rep === "object" && rep.kind === "composite" && rep.panels?.length) {
        return rep.panels[0]?.render ?? rep;
    }
    if (Array.isArray(rep) && rep.length > 0) {
        return rep[rep.length - 1];
    }
    return rep;
}

function buildHandleClickUi(panelId, board, inputMode) {
    const hasPanel = panelId != null && panelId !== "";
    const hasInputMode =
        inputMode !== undefined &&
        inputMode !== null &&
        String(inputMode) !== "";
    if (!hasPanel && board == null && !hasInputMode) {
        return undefined;
    }
    return {
        ...(hasPanel ? { panelId: String(panelId) } : {}),
        ...(board != null ? { board } : {}),
        ...(hasInputMode ? { inputMode: String(inputMode) } : {}),
    };
}

let currentRenderFrames = null;
let currentRenderFrameIndex = 0;
let skipFrameRefresh = false;
let currentPlaygroundGame = null;
let currentPlaygroundGamename = null;

function getActiveSeat(game) {
    return getStoredSeat(game?.numplayers ?? 2);
}

function getRenderPerspective(game, gamename) {
    if (gameIsSimultaneous(game, gamename)) {
        return getActiveSeat(game);
    }
    return game.currplayer;
}

function playgroundRenderOpts(game, gamename, base = {}) {
    const merged = { ...base };
    if (!Object.prototype.hasOwnProperty.call(merged, "hideLayer")) {
        const saved = readPlaygroundHideLayer(gamename);
        if (saved !== undefined) {
            merged.hideLayer = saved;
        }
    }
    return mergeOmniscientRenderOpts(
        game,
        getRenderOptions({
            ...merged,
            perspective: getRenderPerspective(game, gamename),
        }),
    );
}

function validateMoveForPlayground(game, gamename, moveStr) {
    if (gameIsSimultaneous(game, gamename)) {
        const seat = getPartialMoveSeat(game, getActiveSeat(game));
        if (isSeatMode() || moveStr === "" || !moveStr.includes(",")) {
            try {
                return game.validateMove(moveStr, seat);
            } catch {
                return game.validateMove(moveStr);
            }
        }
    }
    return game.validateMove(moveStr);
}

function getCommittedStateString() {
    const full = window.localStorage.getItem(simStorage.stateFull);
    if (full) {
        return full;
    }
    return window.localStorage.getItem("state");
}

const playgroundHideLayerKey = (gamename) => `playgroundHideLayer:${gamename}`;

function readPlaygroundHideLayer(gamename) {
    if (!gamename) {
        return undefined;
    }
    const raw = window.localStorage.getItem(playgroundHideLayerKey(gamename));
    if (raw === null || raw === "") {
        return undefined;
    }
    const n = parseInt(raw, 10);
    return Number.isNaN(n) ? undefined : n;
}

function writePlaygroundHideLayer(gamename, hideLayer) {
    if (!gamename) {
        return;
    }
    if (hideLayer === undefined) {
        window.localStorage.removeItem(playgroundHideLayerKey(gamename));
    } else {
        window.localStorage.setItem(playgroundHideLayerKey(gamename), String(hideLayer));
    }
}

function clearPlaygroundHideLayer(gamename) {
    writePlaygroundHideLayer(gamename, undefined);
}

function createEngineFromCommitted(gamename) {
    const state = getCommittedStateString();
    if (!state || !gamename) {
        return undefined;
    }
    return APGames.GameFactory(gamename, state);
}

function createEngineForView(gamename, perspectiveSeat) {
    const engine = createEngineFromCommitted(gamename);
    if (!engine) {
        return undefined;
    }
    const seat = perspectiveSeat ?? getRenderPerspective(engine, gamename);
    if (!shouldStripForLiveView(engine)) {
        return engine;
    }
    const simultaneous = gameIsSimultaneous(engine, gamename);
    const player = liveStripPlayer(engine, simultaneous, seat);
    return APGames.GameFactory(gamename, serializeForLiveView(engine, player));
}

function clearInterimRenderCache() {
    window.localStorage.removeItem("interim");
    window.localStorage.removeItem(simStorage.interimPerspective);
}

function applyInterimPartialRender(gamename, maskedPartial, renderOpts, preludePartials) {
    const preview = createEngineForView(gamename, renderOpts.perspective);
    if (!preview) {
        return;
    }
    const steps = [];
    if (Array.isArray(preludePartials)) {
        for (const step of preludePartials) {
            if (step && String(step).trim().length > 0) {
                steps.push(step);
            }
        }
    }
    if (maskedPartial && String(maskedPartial).trim().length > 0) {
        steps.push(maskedPartial);
    }
    for (const step of steps) {
        preview.move(step, { partial: true, trusted: true });
    }
    // Partial moves mutate live board/hands but do not push stack; re-loading from
    // serialize() would drop in-progress placement (e.g. Thricewise compound @coords).
    const render = preview.render(renderOpts);
    window.localStorage.setItem("interim", JSON.stringify(Array.isArray(render) ? render : [render]));
    window.localStorage.setItem(
        simStorage.interimPerspective,
        String(renderOpts.perspective ?? ""),
    );
}

function persistCommittedState(game, gamename, engineAfterCommit) {
    const seat = getActiveSeat(game);
    const stripOnSave = isSeatMode() && shouldStripHiddenOnSave();
    const fullSerialized = engineAfterCommit.serialize();
    if (stripOnSave) {
        window.localStorage.setItem(simStorage.stateFull, fullSerialized);
        window.localStorage.setItem(
            "state",
            serializeAfterCommit(engineAfterCommit, seat, true),
        );
    } else {
        window.localStorage.removeItem(simStorage.stateFull);
        window.localStorage.setItem("state", fullSerialized);
    }
}

function isActiveSeatEliminated(gamename) {
    const engine = createEngineFromCommitted(gamename);
    if (!engine) {
        return false;
    }
    return isSeatEliminated(engine, getActiveSeat(engine));
}

function isSeatModeSubmitBlocked(gamename) {
    if (!isSeatMode()) {
        return false;
    }
    const engine = createEngineFromCommitted(gamename);
    if (!engine || !gameIsSimultaneous(engine, gamename)) {
        return false;
    }
    const seat = getActiveSeat(engine);
    if (isSeatEliminated(engine, seat)) {
        return true;
    }
    const toMove = loadToMove(engine);
    return !toMove[seat - 1];
}

function randomMoveForActiveSeat(game, gamename) {
    const seat = getActiveSeat(game);
    if (
        gameFlagsInclude(game, gamename, "custom-randomization") &&
        typeof game.randomMove === "function"
    ) {
        const full = game.randomMove();
        if (typeof full === "string" && full.length > 0) {
            if (full.includes(",")) {
                const parts = splitPartialRow(full, game.numplayers);
                return parts[seat - 1] || full;
            }
            return full;
        }
    }
    if (typeof game.moves === "function") {
        let legal;
        try {
            legal = game.moves(seat);
        } catch {
            legal = game.moves();
        }
        if (Array.isArray(legal) && legal.length > 0) {
            return legal[Math.floor(Math.random() * legal.length)];
        }
    }
    if (typeof game.randomMove === "function") {
        const full = game.randomMove();
        if (typeof full === "string" && full.includes(",")) {
            const parts = splitPartialRow(full, game.numplayers);
            return parts[seat - 1] || full;
        }
        return full;
    }
    return undefined;
}

function updateSimultaneousControls(game, gamename) {
    const container = document.getElementById("simultaneousControls");
    const seatPanel = document.getElementById("seatModePanel");
    const seatPicker = document.getElementById("seatPicker");
    const roundStatus = document.getElementById("roundStatus");
    const roundBuffer = document.getElementById("roundBufferDisplay");
    if (!container) {
        return;
    }
    const simultaneous = Boolean(gamename && gameIsSimultaneous(game, gamename));
    container.style.display = simultaneous ? "block" : "none";
    if (!simultaneous || !game) {
        return;
    }

    ensureRoundBuffer(game);

    const godRadio = document.querySelector('input[name="playgroundSimMode"][value="god"]');
    const seatRadio = document.querySelector('input[name="playgroundSimMode"][value="seat"]');
    if (godRadio && seatRadio) {
        godRadio.checked = isGodMode();
        seatRadio.checked = isSeatMode();
    }
    if (seatPanel) {
        seatPanel.style.display = isSeatMode() ? "block" : "none";
    }

    if (seatPicker) {
        seatPicker.innerHTML = "";
        const active = getActiveSeat(game);
        const committed = createEngineFromCommitted(gamename);
        for (let p = 1; p <= game.numplayers; p++) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.textContent = `P${p}`;
            btn.className = "seat-picker-btn" + (p === active ? " seat-picker-active" : "");
            const eliminated =
                committed && isSeatEliminated(committed, p);
            if (eliminated) {
                btn.classList.add("seat-picker-eliminated");
                btn.title = "Eliminated (perspective only)";
            }
            if (isSeatMode() && !eliminated) {
                const toMove = loadToMove(committed ?? game);
                if (!toMove[p - 1]) {
                    btn.classList.add("seat-picker-submitted");
                    btn.title = "Submitted this round";
                }
            }
            btn.addEventListener("click", () => {
                setStoredSeat(p);
                clearInterimRenderCache();
                renderGame();
            });
            seatPicker.appendChild(btn);
        }
    }

    if (roundStatus) {
        roundStatus.textContent = formatRoundStatus(game, gamename, getPlayerNamesForStatus);
    }

    if (roundBuffer && isSeatMode()) {
        const partial = loadPartialMove();
        const seat = getActiveSeat(game);
        if (partial === undefined) {
            roundBuffer.textContent = "(empty)";
        } else {
            roundBuffer.textContent = maskPartialMoveForSeat(partial, seat, game.numplayers);
        }
    }

    const stripCheckbox = document.getElementById("stripHiddenOnSave");
    if (stripCheckbox) {
        stripCheckbox.checked = shouldStripHiddenOnSave();
    }
}

function updateHiddenViewControls(game, gamename) {
    const container = document.getElementById("hiddenViewControls");
    const hint = document.getElementById("hiddenViewHint");
    if (!container) {
        return;
    }
    const probe =
        (gamename && createEngineFromCommitted(gamename)) ?? game;
    const supportsStrip = probe && engineSupportsPlayerStrip(probe);
    container.style.display = supportsStrip ? "block" : "none";
    if (!supportsStrip || !probe) {
        if (hint) {
            hint.textContent = "";
        }
        return;
    }

    const godRadio = document.querySelector(
        'input[name="playgroundViewMode"][value="god"]',
    );
    const liveRadio = document.querySelector(
        'input[name="playgroundViewMode"][value="live"]',
    );
    if (godRadio && liveRadio) {
        godRadio.checked = isGodViewMode();
        liveRadio.checked = isLiveViewMode();
    }

    if (hint) {
        if (isLiveViewMode() && !probe.gameover) {
            const seat = getRenderPerspective(probe, gamename);
            const simultaneous = gameIsSimultaneous(probe, gamename);
            const player = liveStripPlayer(probe, simultaneous, seat);
            hint.textContent = `Showing player ${player} view (${
                simultaneous ? "active seat" : "current player"
            }).`;
        } else if (isLiveViewMode() && probe.gameover) {
            hint.textContent = "Game over — full state shown.";
        } else {
            hint.textContent = "Full state (nothing stripped).";
        }
    }
}

function isSoloGame(info) {
    return Boolean(
        info &&
        Array.isArray(info.playercounts) &&
        info.playercounts.length === 1 &&
        info.playercounts[0] === 1,
    );
}

function formatGameOverMessage(game) {
    if (typeof game.getSoloOutcomeMeta === "function") {
        const solo = game.getSoloOutcomeMeta();
        if (solo && game.gameover) {
            const score = typeof game.getPlayerScore === "function" ? game.getPlayerScore(1) : undefined;
            const grade = typeof game.getPlayerGrade === "function" ? game.getPlayerGrade(1) : undefined;
            let msg = `<p style="color: #0a0; font-weight: bold;">Game Over! Score: ${score ?? "?"}`;
            if (grade) {
                msg += ` (grade: ${grade})`;
            }
            msg += "</p>";
            return msg;
        }
    }
    const winnerStr = game.winner.length > 0 ? game.winner.join(", ") : "none";
    return `<p style="color: #0a0; font-weight: bold;">Game Over! Winner: Player ${winnerStr}</p>`;
}

function updateFrameControls() {
    const controls = document.getElementById("frameControls");
    const label = document.getElementById("frameLabel");
    if (!controls || !label) {
        return;
    }
    if (currentRenderFrames && currentRenderFrames.length > 1) {
        controls.hidden = false;
        let labelText = `${currentRenderFrameIndex + 1} / ${currentRenderFrames.length}`;
        if (
            currentPlaygroundGame &&
            currentPlaygroundGamename === "elOso" &&
            typeof currentPlaygroundGame.frameCaptionLines === "function" &&
            typeof APGames.formatChatLogEntries === "function"
        ) {
            const logNames = currentPlaygroundGame.numplayers === 1
                ? [PREDEFINED_LOG_NAMES[0]]
                : PREDEFINED_LOG_NAMES;
            const lines = currentPlaygroundGame.frameCaptionLines(currentRenderFrameIndex);
            if (lines.length > 0) {
                const formatted = APGames.formatChatLogEntries(
                    [{ timestamp: "", lines }],
                    logNames,
                    playgroundTranslate,
                );
                if (formatted.length > 0) {
                    labelText += " — " + formatted.join(" ");
                }
            }
        }
        label.textContent = labelText;
        const atStart = currentRenderFrameIndex === 0;
        const atEnd = currentRenderFrameIndex === currentRenderFrames.length - 1;
        const frameFirst = document.getElementById("frameFirst");
        const framePrev = document.getElementById("framePrev");
        const frameNext = document.getElementById("frameNext");
        const frameLast = document.getElementById("frameLast");
        if (frameFirst) {
            frameFirst.disabled = atStart;
        }
        if (framePrev) {
            framePrev.disabled = atStart;
        }
        if (frameNext) {
            frameNext.disabled = atEnd;
        }
        if (frameLast) {
            frameLast.disabled = atEnd;
        }
    } else {
        controls.hidden = true;
        label.textContent = "1 / 1";
    }
}

function cacheRenderFrames(reps) {
    if (Array.isArray(reps) && reps.length > 0) {
        currentRenderFrames = reps;
        currentRenderFrameIndex = reps.length - 1;
    } else {
        currentRenderFrames = null;
        currentRenderFrameIndex = 0;
    }
    updateFrameControls();
}

function activeRenderFrame(reps) {
    if (currentRenderFrames && currentRenderFrames.length > 0) {
        return currentRenderFrames[currentRenderFrameIndex];
    }
    if (Array.isArray(reps)) {
        return reps[reps.length - 1];
    }
    return reps;
}

function renderGameFrames(game, renderOpts) {
    const reps = game.render(renderOpts);
    cacheRenderFrames(reps);
    return activeRenderFrame(reps);
}

function createFreshGame(uid, playerCount, variants, challengeSeed) {
    const trimmedSeed = (challengeSeed || "").trim();
    if (trimmedSeed && isSoloGame(APGames.gameinfo.get(uid))) {
        // Solo engines take (state?, challengeSeed?); GameFactory forwards create(...args).
        return APGames.GameFactory(uid, undefined, trimmedSeed);
    }
    return APGames.GameFactory(
        uid,
        playerCount,
        variants && variants.length > 0 ? variants : undefined,
    );
}

function updateChallengeSeedPanel(info) {
    const container = document.getElementById("challengeSeedContainer");
    const input = document.getElementById("challengeSeedInput");
    if (!container || !input) {
        return;
    }
    if (isSoloGame(info)) {
        container.style.display = "block";
        const saved = window.localStorage.getItem("challengeSeed");
        if (saved) {
            input.value = saved;
        }
    } else {
        container.style.display = "none";
        input.value = "";
    }
}

function renderChallengeSeedStatus(game, playerInfoDisplay) {
    if (!playerInfoDisplay || typeof game.getChallengeSeed !== "function") {
        return;
    }
    const seed = game.getChallengeSeed();
    if (!seed) {
        return;
    }
    const existing = document.getElementById("challengeSeedStatus");
    if (existing) {
        existing.textContent = `Challenge seed: ${seed}`;
        return;
    }
    const line = document.createElement("p");
    line.id = "challengeSeedStatus";
    line.style.fontSize = "0.9em";
    line.style.color = "#666";
    line.textContent = `Challenge seed: ${seed}`;
    playerInfoDisplay.appendChild(line);
}

function goToRenderFrame(index) {
    if (!currentRenderFrames || currentRenderFrames.length <= 1) {
        return;
    }
    const next = Math.max(
        0,
        Math.min(currentRenderFrames.length - 1, index),
    );
    if (next === currentRenderFrameIndex) {
        return;
    }
    currentRenderFrameIndex = next;
    updateFrameControls();
    skipFrameRefresh = true;
    renderGame();
    skipFrameRefresh = false;
}

function shiftRenderFrame(delta) {
    goToRenderFrame(currentRenderFrameIndex + delta);
}

function applyPlaygroundClickResult(game, gamename, result) {
    var movebox = document.getElementById("moveEntry");
    const priorMove = movebox.value;
    movebox.value = result.move;
    var colour = "#f00";
    if (result.valid) {
        if (result.complete === -1) {
            colour = "#ff9900";
        } else if (result.complete === 0) {
            colour = "#4caf50";
        } else {
            colour = "#2196f3";
        }
    }
    var resultStr = '<p style="color: '+ colour +'">' + formatValidationMessage(result.message) + '</p>';
    var statusbox = document.getElementById("clickstatus");
    statusbox.innerHTML = resultStr;
    movebox.classList.remove("move-incomplete", "move-ready");
    if (result.complete === -1) {
        movebox.classList.add("move-incomplete");
    } else if (result.complete === 0) {
        movebox.classList.add("move-ready");
    }
    if (
        result.valid &&
        result.opts &&
        Object.prototype.hasOwnProperty.call(result.opts, "hideLayer")
    ) {
        writePlaygroundHideLayer(gamename, result.opts.hideLayer);
    }
    if ( ( (result.hasOwnProperty("canrender")) && (result.canrender === true) ) || (result.complete >= 0) ) {
        // a click result's opts are meant for render(), as on the live site
        let renderOpts = playgroundRenderOpts(game, gamename, result.opts);
        applyPlaygroundDisplayRenderOpts(renderOpts);
        const dotClearPartial =
            result.valid &&
            result.move === "" &&
            typeof result.autocomplete === "string" &&
            result.autocomplete.startsWith("!");
        const partialForRender = dotClearPartial ? result.autocomplete : result.move;
        const preludeForRender = dotClearPartial ? [priorMove] : undefined;
        applyInterimPartialRender(gamename, partialForRender, renderOpts, preludeForRender);
    } else {
        clearInterimRenderCache();
    }
    renderGame();
    updateGameStatusPanel(game, gamename);
    if (result.complete === 1 && document.getElementById("autoSubmit").checked) {
        document.getElementById("moveBtn").click();
    }
}

function boardClick(arg0, arg1, arg2, arg3) {
    let row;
    let col;
    let piece;
    let panelId;
    if (arg3 !== undefined) {
        panelId = arg0;
        row = arg1;
        col = arg2;
        piece = arg3;
    } else {
        row = arg0;
        col = arg1;
        piece = arg2;
    }
    console.log("Row: " + row + ", Col: " + col + ", Piece: " + piece);
    var state = getCommittedStateString();
    var gamename = window.localStorage.getItem("gamename");
    let panelRep = displayRepForPlaygroundClickContext(currentRenderRep);
    if (
        panelId !== undefined &&
        currentRenderRep &&
        typeof currentRenderRep === "object" &&
        currentRenderRep.kind === "composite" &&
        Array.isArray(currentRenderRep.panels)
    ) {
        const hit = currentRenderRep.panels.find((p) => String(p.id) === String(panelId));
        panelRep = hit?.render ?? panelRep;
    }
    lastHandleClickUi = buildHandleClickUi(
        panelId,
        clickBoardContextFromDisplayRep(panelRep),
        effectivePlaygroundInputModeUid(gamename),
    );
    var game = APGames.GameFactory(gamename, state);
    if (game.gameover) {
        return;
    }
    var movebox = document.getElementById("moveEntry");
    var result = game.handleClick(movebox.value, row, col, piece, lastHandleClickUi);
    applyPlaygroundClickResult(game, gamename, result);
}

function boardClickSimultaneous(arg0, arg1, arg2, arg3) {
    let row;
    let col;
    let piece;
    let panelId;
    if (arg3 !== undefined) {
        panelId = arg0;
        row = arg1;
        col = arg2;
        piece = arg3;
    } else {
        row = arg0;
        col = arg1;
        piece = arg2;
    }
    console.log("Row: " + row + ", Col: " + col + ", Piece: " + piece);
    var state = getCommittedStateString();
    var gamename = window.localStorage.getItem("gamename");
    let panelRep = displayRepForPlaygroundClickContext(currentRenderRep);
    if (
        panelId !== undefined &&
        currentRenderRep &&
        typeof currentRenderRep === "object" &&
        currentRenderRep.kind === "composite" &&
        Array.isArray(currentRenderRep.panels)
    ) {
        const hit = currentRenderRep.panels.find((p) => String(p.id) === String(panelId));
        panelRep = hit?.render ?? panelRep;
    }
    lastHandleClickUi = buildHandleClickUi(
        panelId,
        clickBoardContextFromDisplayRep(panelRep),
        effectivePlaygroundInputModeUid(gamename),
    );
    var game = APGames.GameFactory(gamename, state);
    const activeSeat = getActiveSeat(game);
    if (isSeatMode() && isSeatEliminated(game, activeSeat)) {
        return;
    }
    const partialSeat = getPartialMoveSeat(game, activeSeat);
    var movebox = document.getElementById("moveEntry");
    var result = game.handleClickSimultaneous(
        movebox.value,
        row,
        col,
        partialSeat,
        piece,
    );
    movebox.value = result.move;
    var colour = "#f00";
    if (result.valid) {
        if (result.complete === -1) {
            colour = "#ff9900";  // Orange for incomplete
        } else if (result.complete === 0) {
            colour = "#4caf50";  // Softer green for ready
        } else {
            colour = "#2196f3"; // Soft blue for auto-submit
        }
    }
    var resultStr = '<p style="color: '+ colour +'">' + formatValidationMessage(result.message) + '</p>';
    var statusbox = document.getElementById("clickstatus");
    statusbox.innerHTML = resultStr;
    movebox.classList.remove("move-incomplete", "move-ready");
    if (result.complete === -1) {
        movebox.classList.add("move-incomplete");
    } else if (result.complete === 0) {
        movebox.classList.add("move-ready");
    }
    if ( ( (result.hasOwnProperty("canrender")) && (result.canrender === true) ) || (result.complete >= 0) ) {
        let renderOpts = playgroundRenderOpts(game, gamename);
        applyPlaygroundDisplayRenderOpts(renderOpts);
        const masked = buildMaskedPartialMove(
            partialSeat,
            result.move,
            game.numplayers,
        );
        applyInterimPartialRender(gamename, masked, renderOpts);
    } else {
        window.localStorage.removeItem("interim");
    }
    renderGame();
    updateGameStatusPanel(game, gamename);
    if (result.complete === 1 && document.getElementById("autoSubmit").checked) {
        document.getElementById("moveBtn").click();
    }
}

function boardClickVolcano(row, col, piece) {
    renderGame(col, row);
}

// --- Customization Management ---
const defaultCustomizationsLight = {
    colourContext: { background: "#fff", strokes: "#000", borders: "#000", labels: "#000", annotations: "#000", fill: "#000" },
    palette: [],
    glyphmap: [],
};
const defaultCustomizationsDark = {
    colourContext: { background: "#222", strokes: "#6d6d6d", borders: "#000", labels: "#009fbf", annotations: "#99cccc", fill: "#e6f2f2" },
    palette: [],
    glyphmap: [],
};
let customizations = JSON.parse(JSON.stringify(defaultCustomizationsLight));
let draggedColor = null;
let settingsDirty = false;

function isDarkModeEnabled() {
    return window.localStorage.getItem("darkMode") === "true";
}

function defaultCustomizationsForTheme(isDark) {
    return isDark ? defaultCustomizationsDark : defaultCustomizationsLight;
}

function readStoredCustomizations() {
    const stored = window.localStorage.getItem("customizations");
    if (!stored) {
        return null;
    }
    try {
        return JSON.parse(stored);
    } catch (e) {
        console.error("Error loading customizations:", e);
        return null;
    }
}

function colourContextForTheme(stored, isDark) {
    const defaults = defaultCustomizationsForTheme(isDark).colourContext;
    const themed = isDark ? stored?.colourContextDark : stored?.colourContextLight;
    if (themed && typeof themed === "object") {
        return sanitizePlaygroundColourContext({ ...defaults, ...themed });
    }
    // Legacy single `colourContext` only applies in light mode (older saved settings).
    if (!isDark && stored?.colourContext && typeof stored.colourContext === "object") {
        return sanitizePlaygroundColourContext({ ...defaults, ...stored.colourContext });
    }
    return { ...defaults };
}

/** Drop `board` when it matches `background` (same rule as prod `omitRedundantBoardFromColourContext`). */
function sanitizePlaygroundColourContext(colourContext) {
    if (!colourContext || typeof colourContext !== "object") {
        return colourContext;
    }
    const { board, background } = colourContext;
    if (board === undefined || background === undefined || board !== background) {
        return { ...colourContext };
    }
    const { board: _removed, ...rest } = colourContext;
    return rest;
}

function getRenderOptions(baseOpts = {}) {
    const opts = { ...baseOpts };
    if (!opts.hasOwnProperty("colourContext")) {
        opts.colourContext = sanitizePlaygroundColourContext({ ...customizations.colourContext });
    } else {
        opts.colourContext = sanitizePlaygroundColourContext({ ...opts.colourContext });
    }
    // Match prod: unset `board` → `_context_board` uses each game's `custom` default; explicit `board` overrides.
    opts.contextGlobal = opts.colourContext.board === undefined;
    opts.coloursGlobal = false;
    if (customizations.palette && customizations.palette.length > 0) {
        if (!opts.hasOwnProperty("colours")) {
            opts.colours = [...customizations.palette];
        }
    }
    if (customizations.glyphmap && customizations.glyphmap.length > 0) {
        if (!opts.hasOwnProperty("glyphmap")) {
            opts.glyphmap = customizations.glyphmap;
        }
    }
    return opts;
}

function loadCustomizations() {
    const isDark = isDarkModeEnabled();
    const stored = readStoredCustomizations();
    if (stored) {
        customizations = {
            colourContext: colourContextForTheme(stored, isDark),
            palette: Array.isArray(stored.palette) ? stored.palette : [],
            glyphmap: Array.isArray(stored.glyphmap) ? stored.glyphmap : [],
        };
    } else {
        customizations = JSON.parse(JSON.stringify(defaultCustomizationsForTheme(isDark)));
    }
}

function saveCustomizations() {
    const isDark = isDarkModeEnabled();
    const stored = readStoredCustomizations() || {};
    const payload = {
        palette: customizations.palette,
        glyphmap: customizations.glyphmap,
        colourContextLight: stored.colourContextLight,
        colourContextDark: stored.colourContextDark,
    };
    if (isDark) {
        payload.colourContextDark = { ...customizations.colourContext };
    } else {
        payload.colourContextLight = { ...customizations.colourContext };
    }
    window.localStorage.setItem("customizations", JSON.stringify(payload));
    settingsDirty = false;
}

function showCustomizeModal() {
    const modal = document.getElementById("customizeModal");
    if (modal) {
        updateCustomizeModalContents();
        modal.style.display = "block";
        document.body.style.overflow = 'hidden';
        renderCustomizePreview();
    }
}

function hideCustomizeModal() {
    const modal = document.getElementById("customizeModal");
    if (modal) {
        modal.style.display = "none";
        document.body.style.overflow = '';
    }
}

function updateCustomizeModalContents() {
    // This function would populate all the inputs in the modal
    // with current values from the `customizations` object by calling the sync function.
    syncCustomizeUI();
}

function syncCustomizeUI() {
    // Render the preview first, in case other updates are slow.
    renderCustomizePreview();
    // Then update all the individual UI controls.
    updatePaletteDisplay();
    updateContextDisplay();
    updateGlyphMapDisplay();
    updateSettingsJSON();
}

function renderCustomizePreview() {
    const previewDiv = document.getElementById("customizePreview");
    if (!previewDiv) return;
    previewDiv.innerHTML = "";

    var state = getCommittedStateString();
    if (!state) {
        previewDiv.innerHTML = "<p>No game loaded to preview.</p>";
        return;
    }
    var gamename = window.localStorage.getItem("gamename");
    var game = createEngineForView(gamename) ?? APGames.GameFactory(gamename, state);

    const renderOpts = playgroundRenderOpts(game, gamename);
    const uniqueid = "customizePreviewSvg_" + Date.now();
    const options = { ...renderOpts,
        svgid: uniqueid,
        prefix: uniqueid, // Ensure internal IDs are unique to avoid conflicts with the main board
    };
    previewDiv.style.backgroundColor = options.colourContext.background;

    try {
        // Always re-render for the preview to ensure all options (including glyphmap) are applied
        let data = game.render(renderOpts);
        if (Array.isArray(data)) {
            data = data[data.length - 1];
        }
        data = prepareRenderRep(data, game, gamename);
        const svgString = APRender.renderStatic(data, options);
        previewDiv.innerHTML = svgString;
    } catch (e) {
        previewDiv.innerHTML = `<div style="color: red; padding: 1em;">${e.message}</div>`;
    }
}

function updatePaletteDisplay() {
    const container = document.getElementById("customizePaletteColors");
    if (!container) return;
    container.innerHTML = "";
    customizations.palette.forEach((color, index) => {
        const swatch = document.createElement('span');
        swatch.className = 'color-swatch';
        swatch.draggable = true;
        swatch.style.cursor = "move";
        if (color === null) {
            swatch.style.background = "linear-gradient(to top right, transparent calc(50% - 1px), red, transparent calc(50% + 1px))";
            swatch.style.backgroundColor = "white";
            swatch.title = "Default (will use the renderer's default for this player number)";
        } else {
            swatch.style.backgroundColor = color;
            swatch.title = color;
        }

        swatch.addEventListener('click', (e) => { if (e.target.className === "remove-tag") return; const picker = document.getElementById("customizePaletteColor"); if (picker) { picker.color = color || "#ffffff"; } document.getElementById("customizePaletteHex").value = color || "#ffffff"; });
        swatch.addEventListener('dragstart', (e) => handleDragStart(e, index));
        swatch.addEventListener('dragover', handleDragOver);
        swatch.addEventListener('drop', (e) => handleDrop(e, index));

        const del = document.createElement("span");
        del.className = "remove-tag";
        del.innerHTML = "&times;";
        del.title = "Remove color";
        del.onclick = () => {
            customizations.palette.splice(index, 1);
            settingsDirty = true;
            syncCustomizeUI();
        };
        swatch.appendChild(del);
        container.appendChild(swatch);
    });
}

function handleDragStart(e, index) {
    e.dataTransfer.setData("text/plain", index);
    e.dataTransfer.effectAllowed = "move";
}

function handleDragOver(e) {
    e.preventDefault();
}

function handleDrop(e, index) {
    e.preventDefault();
    const draggedIndex = parseInt(e.dataTransfer.getData("text/plain"), 10);
    if (draggedIndex !== index && !isNaN(draggedIndex)) {
        const [draggedItem] = customizations.palette.splice(draggedIndex, 1);
        customizations.palette.splice(index, 0, draggedItem);
        settingsDirty = true;
        syncCustomizeUI();
    }
}

function updateContextDisplay() {
    const prop = document.getElementById("customizeContextProp").value;
    const colorPicker = document.getElementById("customizeContextColor");
    const hexInput = document.getElementById("customizeContextHex");
    if (colorPicker && hexInput) {
        const val = customizations.colourContext[prop] || "#000000";
        colorPicker.color = val;
        hexInput.value = val;
    }
}

function updateGlyphMapDisplay() {
    const container = document.getElementById("customizeGlyphMapTags");
    if (!container) return;
    container.innerHTML = "";
    customizations.glyphmap.forEach((p, i) => {
        const tag = document.createElement('span');
        tag.className = "glyph-tag";
        let scaleTxt = "";
        if (p[2] !== undefined && p[2] !== 1) {
            scaleTxt = ` (@ ${p[2]}x)`;
        }
        tag.innerHTML = `${p[0]} &rarr; ${p[1]}${scaleTxt}`;
        const del = document.createElement("span");
        del.className = "remove-tag";
        del.innerHTML = "&times;";
        del.title = "Remove mapping";
        del.onclick = () => {
            customizations.glyphmap.splice(i, 1);
            settingsDirty = true;
            syncCustomizeUI();
        };
        tag.appendChild(del);
        container.appendChild(tag);
    });

    const glyphSelect = document.getElementById("customizeOriginalGlyph");
    if (glyphSelect) {
        const currentVal = glyphSelect.value;
        glyphSelect.innerHTML = `<option value="">-- Select Original --</option>`;
        const game = APGames.GameFactory(window.localStorage.getItem("gamename"), window.localStorage.getItem("state"));
        if (game) {
            const data = game.render();
            const names = new Set();
            const processGlyph = (g) => {
                if (typeof g === "string") {
                    names.add(g);
                } else if (typeof g === "object" && g !== null) {
                    if (g.name) names.add(g.name);
                }
            };
            Object.values(data.legend).forEach((val) => {
                if (Array.isArray(val)) {
                    val.forEach((v) => processGlyph(v));
                } else {
                    processGlyph(val);
                }
            });
            [...names].sort().forEach(g => {
                const opt = document.createElement("option");
                opt.value = g;
                opt.textContent = g;
                glyphSelect.appendChild(opt);
            });
            glyphSelect.value = currentVal;
        }
    }
}

function updateSettingsJSON() {
    const textarea = document.getElementById("customizeSettingsJson");
    if (textarea && document.activeElement !== textarea) {
        textarea.value = JSON.stringify(customizations, null, 2);
    }
}

function addCustomizeStyles() {
    if (document.getElementById("customize-styles")) return;
    const style = document.createElement('style');
    style.id = 'customize-styles';
    style.innerHTML = `
        .color-swatch .remove-tag, .glyph-tag .remove-tag {
            display: none;
            position: absolute;
            top: -7px;
            right: -7px;
            background: #c00;
            color: white;
            border-radius: 50%;
            width: 18px;
            height: 18px;
            line-height: 16px;
            text-align: center;
            font-size: 16px;
            cursor: pointer;
            font-weight: bold;
            border: 1px solid white;
        }
        .color-swatch:hover .remove-tag, .glyph-tag:hover .remove-tag {
            display: block;
        }
        .glyph-tag {
            position: relative;
            display: inline-block;
            background-color: #f5f5f5;
            padding: .35em .65em;
            font-size: .9em;
            font-weight: 700;
            line-height: 1;
            color: #4a4a4a;
            text-align: center;
            white-space: nowrap;
            vertical-align: baseline;
            border-radius: 4px;
            margin: 0.25rem;
        }
        .preset-swatch-container {
            display: flex; flex-wrap: wrap; gap: 5px; margin: 0.5em 0;
        }
        .preset-swatch {
            width: 22px; height: 22px; border: 1px solid #ccc; border-radius: 3px; cursor: pointer; padding: 0;
        }
        .preset-swatch:hover { border-color: #333; transform: scale(1.1); }
        .customize-button-group {
            display: flex;
            flex-wrap: wrap;
            gap: 0.5em;
            margin-top: 0.5em;
        }
        .customize-button-group button {
            flex-grow: 0;
        }
    `;
    document.head.appendChild(style);
}

function populateGameSelect() {
    const select = document.getElementById("selectGame");
    if (!select || select.dataset.gamesPopulated === "true") {
        return;
    }
    if (!APGames || !APGames.gameinfoSorted || APGames.gameinfoSorted.length === 0) {
        return;
    }
    APGames.gameinfoSorted.forEach((g) => {
        const opt = document.createElement("option");
        opt.value = g.uid;
        opt.textContent = g.name;
        select.appendChild(opt);
    });
    select.dataset.gamesPopulated = "true";
}

function bindHexColorPicker(picker, hexInput, onColorChange) {
    if (!picker || !hexInput) {
        return;
    }
    picker.addEventListener("color-changed", (e) => {
        hexInput.value = e.detail.value;
        if (onColorChange) {
            onColorChange(e.detail.value);
        }
    });
    hexInput.addEventListener("input", () => {
        if (/^#[0-9A-Fa-f]{6}$/.test(hexInput.value) && "color" in picker) {
            picker.color = hexInput.value;
        }
    });
}

function createCustomizeModal() {
    if (document.getElementById("customizeModal")) return;

    const modal = document.createElement("div");
    modal.id = "customizeModal";
    modal.className = "modal";
    modal.innerHTML = `
        <div class="modal-content" style="width: 90%; max-width: 1200px;">
            <div class="modal-header">
                <h2>Customize Renderer</h2>
                <span class="modal-close" id="customizeModalCloseBtn">&times;</span>
            </div>
            <div class="modal-body">
                <div class="palette-modal-layout">
                    <div class="palette-edit-section">
                        <h3>Player Colours</h3>
                        <div class="field">
                            <label for="customizePaletteColor">Add Colour</label>
                            <div class="control color-add-group">
                                <hex-color-picker id="customizePaletteColor"></hex-color-picker>
                                <input id="customizePaletteHex" type="text" style="margin: 0.5em 0;" placeholder="#RRGGBB">
                                <div class="preset-swatch-container" id="customizePresetSwatches"></div>
                                <div class="customize-button-group">
                                    <button id="customizeAddColor">Add Selected Colour</button>
                                    <button id="customizeDefaultPalette">Load Default Palette</button>
                                    <button id="customizeColorblindPalette">Load Colourblind Palette</button>
                                    <button id="customizeClearPalette" class="secondary">Clear Palette</button>
                                </div>
                        </div>
                        <div class="tags" id="customizePaletteColors" style="margin-top: 1em;"></div>
                        <hr>
                        <h3>Board Colours</h3>
                        <div class="field">
                            <label for="customizeContextProp">Select Property</label>
                            <div class="control">
                                <select id="customizeContextProp">
                                    <option value="background">Background</option>
                                    <option value="board">Board</option>
                                    <option value="strokes">Strokes</option>
                                    <option value="borders">Borders</option>
                                    <option value="labels">Labels</option>
                                    <option value="annotations">Annotations</option>
                                    <option value="fill">Fill</option>
                                </select>
                            </div>
                        </div>
                        <div class="field">
                            <div class="control color-add-group">
                                <hex-color-picker id="customizeContextColor"></hex-color-picker>
                                <input id="customizeContextHex" type="text" style="margin-top: 0.5em; margin-bottom: 0.5em;" placeholder="#RRGGBB">
                            </div>
                        </div>
                        <hr>
                        <h3>Glyph Replacements</h3>
                        <div class="field">
                            <label for="customizeOriginalGlyph">Add Replacement</label>
                            <div class="control" style="display: flex; flex-wrap: wrap; gap: 0.5em; align-items: center;">
                                <select id="customizeOriginalGlyph"><option value="">-- Select Original --</option></select>
                                <span>with</span>
                                <select id="customizeSheet"></select>
                                <select id="customizeReplacementGlyph"><option value="">-- Select Replacement --</option></select>
                                <span>at scale</span>
                                <input type="number" step="0.1" value="1" id="customizeScale" style="width: 5em;">
                                <button id="customizeAddGlyphMap">Add</button>
                            </div>
                        </div>
                        <div class="tags" id="customizeGlyphMapTags" style="margin-top: 1em;"></div>
                    </div>
                    <div class="palette-list-section">
                        <h3>Preview</h3>
                        <div id="customizePreview" style="border: 1px solid #ccc; min-height: 200px; padding: 10px;"></div>
                    </div>
                </div>
                <div style="margin-top: 1.5em;">
                    <h3>Settings JSON</h3>
                    <div class="field">
                        <div class="control">
                            <textarea rows="8" id="customizeSettingsJson" style="width: 100%;"></textarea>
                        </div>
                    </div>
                </div>
            </div>
            <div class="modal-footer">
                <button id="customizeReset" class="secondary">Reset to Defaults</button>
                <button id="customizeSave" class="primary">Save and Close</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    addCustomizeStyles();

    // Add event listeners
    document.getElementById("customizeModalCloseBtn").addEventListener("click", hideCustomizeModal);
    modal.addEventListener("click", (event) => {
        if (event.target === modal) {
            hideCustomizeModal();
        }
    });

    // Palette
    const paletteColorPicker = document.getElementById("customizePaletteColor");
    const paletteHexInput = document.getElementById("customizePaletteHex");
    bindHexColorPicker(paletteColorPicker, paletteHexInput);
    document.getElementById("customizeAddColor").addEventListener("click", (e) => { e.preventDefault();
        const color = paletteColorPicker && "color" in paletteColorPicker
            ? paletteColorPicker.color
            : paletteHexInput.value;
        if (!color) {
            return;
        }
        customizations.palette.push(color);
        settingsDirty = true;
        syncCustomizeUI();
    });
    document.getElementById("customizeDefaultPalette").addEventListener("click", (e) => {
        e.preventDefault();
        customizations.palette = ["#e31a1c","#1f78b4","#33a02c","#ff7f00","#6a3d9a","#b15928","#ffff99","#fb9a99","#a6cee3","#b2df8a","#fdbf6f","#cab2d6"];
        settingsDirty = true;
        syncCustomizeUI();
    });
    document.getElementById("customizeColorblindPalette").addEventListener("click", (e) => {
        e.preventDefault();
        customizations.palette = ["#9f0162", "#8400cd", "#a40122", "#009f81", "#008df9", "#e20134", "#ff5aaf", "#00c2f9", "#ff6e3a", "#00fccf", "#ffb2fd", "#ffc33b"];
        settingsDirty = true;
        syncCustomizeUI();
    });
    document.getElementById("customizeClearPalette").addEventListener("click", (e) => {
        e.preventDefault();
        if (confirm("Are you sure you want to clear the palette?")) {
            customizations.palette = [];
            settingsDirty = true;
            syncCustomizeUI();
        }
    });

    // Context
    const contextProp = document.getElementById("customizeContextProp");
    const contextColorPicker = document.getElementById("customizeContextColor");
    const contextHexInput = document.getElementById("customizeContextHex");
    contextProp.addEventListener("change", updateContextDisplay);
    const contextUpdate = (val) => {
        customizations.colourContext[contextProp.value] = val;
        settingsDirty = true;
        syncCustomizeUI();
    };
    bindHexColorPicker(contextColorPicker, contextHexInput, contextUpdate);
    contextHexInput.addEventListener("input", () => {
        if (/^#[0-9A-Fa-f]{6}$/.test(contextHexInput.value)) {
            contextUpdate(contextHexInput.value);
        }
    });

    // Preset swatches
    const presetContainer = document.getElementById("customizePresetSwatches");
    const allPresets = [
        ...["#e31a1c","#1f78b4","#33a02c","#ff7f00","#6a3d9a","#b15928","#ffff99","#fb9a99","#a6cee3","#b2df8a","#fdbf6f","#cab2d6"],
        null, "#000000", "#ffffff", "#808080"
    ];
    allPresets.forEach(c => {
        const swatchBtn = document.createElement("button");
        swatchBtn.className = "preset-swatch";
        if (c === null) {
            swatchBtn.style.background = "linear-gradient(to top right, transparent calc(50% - 1px), red, transparent calc(50% + 1px))";
            swatchBtn.style.backgroundColor = "white";
            swatchBtn.title = "Add default placeholder";
        } else {
            swatchBtn.style.backgroundColor = c;
            swatchBtn.title = `Add ${c}`;
        }
        swatchBtn.onclick = (e) => {
            e.preventDefault();
            customizations.palette.push(c);
            settingsDirty = true;
            syncCustomizeUI();
        };
        presetContainer.appendChild(swatchBtn);
    });

    // Glyphs
    const sheetSelect = document.getElementById("customizeSheet");
    const replacementSelect = document.getElementById("customizeReplacementGlyph");
    if (APRender.sheets) {
        [...APRender.sheets.keys()].sort().forEach(s => {
            const opt = document.createElement("option");
            opt.value = s;
            opt.textContent = s;
            sheetSelect.appendChild(opt);
        });
    }
    sheetSelect.addEventListener("change", () => {
        replacementSelect.innerHTML = `<option value="">-- Select Replacement --</option>`;
        const sheet = APRender.sheets.get(sheetSelect.value);
        if (sheet) {
            [...sheet.glyphs.keys()].sort().forEach(g => {
                const opt = document.createElement("option");
                opt.value = g;
                opt.textContent = g;
                replacementSelect.appendChild(opt);
            });
        }
    });
    sheetSelect.dispatchEvent(new Event("change"));
    document.getElementById("customizeAddGlyphMap").addEventListener("click", () => {
        const original = document.getElementById("customizeOriginalGlyph").value;
        const replacement = document.getElementById("customizeReplacementGlyph").value;
        const scale = parseFloat(document.getElementById("customizeScale").value);
        if (original && replacement) {
            const newMap = customizations.glyphmap;
            const idx = newMap.findIndex((p) => p[0] === original);
            const finalScale = isNaN(scale) ? 1 : scale;
            if (idx >= 0) {
                newMap[idx] = [original, replacement, finalScale];
            } else {
                newMap.push([original, replacement, finalScale]);
            }
            customizations.glyphmap = newMap;
            settingsDirty = true;
            syncCustomizeUI();
        }
    });

    // Settings JSON
    document.getElementById("customizeSettingsJson").addEventListener("input", (e) => {
        try {
            const parsed = JSON.parse(e.target.value);
            customizations = parsed;
            settingsDirty = true;
            syncCustomizeUI();
        } catch (err) {
            // ignore parse errors while typing
        }
    });

    // Footer buttons
    document.getElementById("customizeSave").addEventListener("click", () => {
        saveCustomizations();
        hideCustomizeModal();
        renderGame();
    });
    document.getElementById("customizeReset").addEventListener("click", () => {
        const isDark = isDarkModeEnabled();
        customizations = JSON.parse(JSON.stringify(defaultCustomizationsForTheme(isDark)));
        window.localStorage.removeItem("customizations");
        settingsDirty = false;
        syncCustomizeUI();
    });
}

// --- End Customization Management ---

const PREDEFINED_LOG_NAMES = ["Alice", "Bob", "Charlie", "Dave", "Eve", "Frank", "Grace", "Heidi", "Ivan", "Judy"];

/** Variant uids for flag resolution (engine state, UI selection, or serialized variants). */
function playgroundVariantUids(game, gamename) {
    if (game) {
        if (typeof game.getVariants === "function") {
            const fromEngine = game.getVariants();
            if (Array.isArray(fromEngine) && fromEngine.length > 0) {
                return [...fromEngine];
            }
        }
        if (Array.isArray(game.variants) && game.variants.length > 0) {
            return [...game.variants];
        }
        if (typeof game.state === "function") {
            try {
                const snapshot = game.state();
                if (
                    snapshot?.variants &&
                    Array.isArray(snapshot.variants) &&
                    snapshot.variants.length > 0
                ) {
                    return [...snapshot.variants];
                }
            } catch {
                /* ignore */
            }
        }
    }
    const storedGamename = window.localStorage.getItem("gamename");
    const uid = gamename || game?.uid;
    if (uid && (uid === storedGamename || uid === currentGameInfo?.uid)) {
        const fromUi = collectActiveVariantUids();
        if (fromUi.length > 0) {
            return fromUi;
        }
    }
    return [];
}

/** Player count for `resolveGameFlags` before an engine exists. */
function playgroundPlayerCount(game, gamename) {
    if (game && typeof game.numplayers === "number") {
        return game.numplayers;
    }
    const info = gamename ? APGames.gameinfo.get(gamename) : null;
    if (info?.playercounts?.length === 1) {
        return info.playercounts[0];
    }
    const pcSelect = document.getElementById("playerCountSelect");
    if (pcSelect) {
        const parsed = parseInt(pcSelect.value, 10);
        if (Number.isFinite(parsed)) {
            return parsed;
        }
    }
    const saved = window.localStorage.getItem("playerCount");
    if (saved) {
        const parsed = parseInt(saved, 10);
        if (Number.isFinite(parsed)) {
            return parsed;
        }
    }
    return 2;
}

function playgroundSessionContext(game, gamename) {
    return {
        variants: playgroundVariantUids(game, gamename),
        numplayers: playgroundPlayerCount(game, gamename),
    };
}

/** Effective flags for an active engine, or resolveGameFlags / static gameinfo. */
function effectiveGameFlags(game, gamename) {
    if (game && typeof game.getFlags === "function") {
        return game.getFlags();
    }
    const uid = gamename || game?.uid;
    if (uid && typeof APGames.resolveGameFlags === "function") {
        return APGames.resolveGameFlags(uid, playgroundSessionContext(game, gamename));
    }
    const meta = gamename ? APGames.gameinfo.get(gamename) : null;
    return meta?.flags ?? [];
}

function gameFlagsInclude(game, gamename, flag) {
    return effectiveGameFlags(game, gamename).includes(flag);
}

function getPlayerNamesForStatus(game, gamename) {
    let playerNames = [];
    if (typeof game.getPlayerNames === "function") {
        playerNames = game.getPlayerNames();
    } else if (gameFlagsInclude(game, gamename, "shared-pieces")) {
        if (typeof game.player2seat === "function") {
            for (let i = 1; i <= game.numplayers; i++) {
                playerNames.push(game.player2seat(i));
            }
        } else {
            for (let i = 1; i <= game.numplayers; i++) {
                playerNames.push(`P${i}`);
            }
        }
    } else {
        for (let i = 1; i <= game.numplayers; i++) {
            if (i - 1 < PREDEFINED_LOG_NAMES.length) {
                playerNames.push(PREDEFINED_LOG_NAMES[i - 1]);
            } else {
                playerNames.push(`Player ${i}`);
            }
        }
    }
    return playerNames;
}

function prepareRenderRep(rep, game, gamename) {
    if (!rep || typeof rep !== "object" || !APGames?.resolveRenderLabels) {
        return rep;
    }
    return APGames.resolveRenderLabels(
        rep,
        getPlayerNamesForStatus(game, gamename),
        playgroundTranslate,
    );
}

/** @typedef {"sequential" | "simultaneous" | "sequenced" | "skip-turn"} TurnModel */

/** Simultaneous submit / partial-move routing (`getFlags` / `resolveGameFlags` only). */
function gameIsSimultaneous(game, gamename) {
    const uid = gamename || game?.uid;
    if (!uid) {
        return false;
    }
    if (typeof APGames.sessionIsSimultaneous === "function") {
        return APGames.sessionIsSimultaneous(
            game ?? undefined,
            uid,
            playgroundSessionContext(game, gamename),
        );
    }
    return gameFlagsInclude(game, gamename, "simultaneous");
}

function effectiveTurnModel({ game, engine, gameRec, gamename }) {
    const fromHeader = gameRec?.header?.["turn-model"];
    if (
        fromHeader === "sequential" ||
        fromHeader === "simultaneous" ||
        fromHeader === "sequenced" ||
        fromHeader === "skip-turn"
    ) {
        return fromHeader;
    }
    if (typeof engine?.turnModel === "function") {
        const fromEngine = engine.turnModel();
        if (
            fromEngine === "sequential" ||
            fromEngine === "simultaneous" ||
            fromEngine === "sequenced" ||
            fromEngine === "skip-turn"
        ) {
            return fromEngine;
        }
    }
    if (gameIsSimultaneous(game, gamename)) {
        return "simultaneous";
    }
    return "sequential";
}

function resolveMoveTableLayout({ game, engine, gameRec, gamename }) {
    const model = effectiveTurnModel({ game, engine, gameRec, gamename });
    const headerFromRecord = gameRec?.header?.["turn-model"];
    const engineModel =
        typeof engine?.turnModel === "function" ? engine.turnModel() : undefined;

    const useRoundGrid =
        model === "skip-turn" ||
        (model === "sequenced" &&
            (headerFromRecord === "sequenced" || engineModel === "sequenced")) ||
        (model === "simultaneous" &&
            (headerFromRecord === "simultaneous" || engineModel === "simultaneous"));

    const legacySimulHeader = Boolean(gameIsSimultaneous(game, gamename) && !useRoundGrid);
    const numcolumns = legacySimulHeader ? 1 : game.numplayers;
    const density = resolveMoveTableDensity(model, useRoundGrid);

    return { model, numcolumns, useRoundGrid, legacySimulHeader, density };
}

function formatMoveHistoryCell(slot) {
    if (slot === null || slot === undefined) {
        return "";
    }
    if (typeof slot === "string") {
        return slot;
    }
    if (typeof slot === "object" && slot !== null && typeof slot.move === "string") {
        return slot.move;
    }
    return "";
}

function playgroundRecordForMoveLayout(game, gamename, playerNames) {
    if (!game.gameover || typeof game.genRecord !== "function") {
        return undefined;
    }
    try {
        return game.genRecord({
            uid: gamename,
            players: playerNames.map((name, i) => ({
                id: String(i + 1),
                name: name || `Player ${i + 1}`,
            })),
        });
    } catch (err) {
        console.warn("genRecord failed for move layout:", err);
        return undefined;
    }
}

function buildMoveHistoryTableHtml(game, gamename) {
    const playerNames = getPlayerNamesForStatus(game, gamename);
    const gameRec = playgroundRecordForMoveLayout(game, gamename, playerNames);
    const layout = resolveMoveTableLayout({
        game,
        engine: game,
        gameRec,
        gamename,
    });
    const { numcolumns, legacySimulHeader, useRoundGrid, model } = layout;

    let rows = null;
    if (useRoundGrid && typeof game.getRounds === "function") {
        try {
            rows = getRoundsForLayout(game, layout);
        } catch (err) {
            console.warn("getRoundsForLayout failed, falling back to moveHistory:", err);
        }
    }

    if (!Array.isArray(rows)) {
        if (typeof game.moveHistory !== "function") {
            return { kind: "unavailable" };
        }
        let movelst;
        try {
            movelst = game.moveHistory();
        } catch (err) {
            console.warn("moveHistory failed:", err);
            return { kind: "unavailable" };
        }
        if (!Array.isArray(movelst)) {
            return { kind: "unavailable" };
        }
        if (movelst.length === 0) {
            return { kind: "empty" };
        }
        if (legacySimulHeader) {
            rows = movelst.map((round) => {
                const text = Array.isArray(round)
                    ? round.filter(Boolean).join(", ")
                    : String(round ?? "");
                return [text];
            });
        } else {
            rows = movelst;
        }
    }

    if (!Array.isArray(rows) || rows.length === 0) {
        return { kind: "empty" };
    }

    let table =
        `<table class="striped hoverable move-history-table" data-turn-model="${model}"><thead><tr>`;
    table += "<th>Move</th>";
    if (legacySimulHeader) {
        table += `<th>${playerNames.join(", ")}</th>`;
    } else {
        for (let i = 0; i < numcolumns; i++) {
            table += `<th>${playerNames[i] || `Player ${i + 1}`}</th>`;
        }
    }
    table += "</tr></thead><tbody>";

    rows.forEach((round, index) => {
        if (index === rows.length - 1) {
            table += '<tr id="lastMoveInHistory">';
        } else {
            table += "<tr>";
        }
        table += `<td>${index + 1}</td>`;
        for (let i = 0; i < numcolumns; i++) {
            const slot = Array.isArray(round) ? round[i] : undefined;
            const move = formatMoveHistoryCell(slot);
            const emptyClass =
                useRoundGrid && (slot === null || slot === undefined)
                    ? ' class="move-history-empty"'
                    : "";
            table += `<td${emptyClass}>${move}</td>`;
        }
        table += "</tr>";
    });
    table += "</tbody></table>";

    return { kind: "table", html: table };
}

// Helper to format score (can be simple string or object)
function formatScore(score) {
    if (typeof score === 'object' && score !== null) {
        return JSON.stringify(score); // Or a more sophisticated formatting
    }
    return String(score);
}

function resolveSidebarLabel(label, playerNames) {
    if (APGames?.isStructuredRenderLabel?.(label)) {
        return APGames.resolveRenderLabel(label, playerNames, playgroundTranslate);
    }
    if (isI18nKey(label)) {
        return playgroundT(label);
    }
    return String(label);
}

function isSidebarStatusEntry(status) {
    return typeof status === 'object' && status !== null && Array.isArray(status.value);
}

function isPerPlayerStatusLabel(status) {
    return typeof status === 'string' || APGames?.isStructuredRenderLabel?.(status);
}

function formatSidebarScoreValue(value, playerNames, glyphRenderOptions) {
    if (Array.isArray(value)) {
        return value.map(v => formatSidebarStatusValue(v, playerNames, glyphRenderOptions)).join(" ");
    }
    if (APGames?.isStructuredRenderLabel?.(value)) {
        return APGames.resolveRenderLabel(value, playerNames, playgroundTranslate);
    }
    if (isI18nKey(value)) {
        return playgroundT(value);
    }
    return formatScore(value);
}

function metricNameIdSuffix(label, playerNames) {
    const display = resolveSidebarLabel(label, playerNames);
    const safe = display.replace(/\s+/g, "_").replace(/[^\w-]/g, "");
    return safe.length > 0 ? safe : "metric";
}

// Helper to format the content of a single stash item that represents a piece/glyph
function formatSingleStashItemContent(item, glyphRenderOptions) {
    let content = "";
    try {
        const glyphSvgId = generateUniqueSvgId();

        const localGlyphOpts = {
            ...glyphRenderOptions,
            svgid: glyphSvgId,
        };
        const glyphSvg = renderPlaygroundStashGlyph(item.glyph, localGlyphOpts);
        content += `${item.count} &times; <span class="stash-glyph-wrapper">${glyphSvg}</span>`;
        if (item.movePart) {
            content += ` <span class="stash-movepart">(${item.movePart})</span>`;
        }
    } catch (e) {
        console.error("Error rendering stash glyph item:", e, item);
        const glyphIdentifier =
            typeof item.glyph === "object" && item.glyph !== null && item.glyph.kind === "legend"
                ? "legend entry"
                : typeof item.glyph === "object" && item.glyph !== null && item.glyph.name
                  ? item.glyph.name
                  : String(item.glyph);
        content += `<span>${item.count} &times; [Error rendering ${glyphIdentifier}]</span>`;
        if (item.movePart) {
            content += ` (${item.movePart})`;
        }
    }
    return content;
}

// Helper to format stash (can be object or array)
function formatStash(stash, glyphRenderOptions) {
    let stashHTML = "";
    if (typeof stash === 'object' && stash !== null) {
        if (Array.isArray(stash)) { // Assumed to be an array of stashable items
            if (stash.length === 0) return "<p><em>Empty</em></p>";
            stashHTML += `<ul class="stash-list">`;
            stash.forEach(item => {
                if (typeof item === 'object' && item !== null && item.hasOwnProperty('glyph') && item.hasOwnProperty('count')) {
                    stashHTML += `<li class="stash-item">${formatSingleStashItemContent(item, glyphRenderOptions)}</li>`;
                } else if (typeof item === 'object' && item !== null) { // Fallback for other objects in array
                    stashHTML += `<li class="stash-item stash-item-json"><pre>${JSON.stringify(item, null, 2)}</pre></li>`;
                } else { // Primitive in array
                    stashHTML += `<li class="stash-item">${item}</li>`;
                }
            });
            stashHTML += `</ul>`;
        } else { // stash is an object but not an array (e.g., { "pieceA": 3, "pieceB": {...} })
            const keys = Object.keys(stash);
            if (keys.length === 0) return "<p><em>Empty</em></p>";

            // Check if the object itself is a single stashable item
            if (stash.hasOwnProperty('glyph') && stash.hasOwnProperty('count') && keys.filter(k => k !== 'glyph' && k !== 'count' && k !== 'movePart').length === 0) {
                 return `<div class="stash-item">${formatSingleStashItemContent(stash, glyphRenderOptions)}</div>`;
            }

            // Otherwise, treat as a map of piece types to counts or more complex definitions
            stashHTML += `<ul class="stash-map">`;
            for (const key in stash) {
                if (stash.hasOwnProperty(key)) {
                    const value = stash[key];
                    stashHTML += `<li class="stash-map-item"><strong>${key}:</strong> `;
                    if (typeof value === 'object' && value !== null && value.hasOwnProperty('glyph') && value.hasOwnProperty('count')) {
                        // Value is a stashable item definition
                        stashHTML += `<span class="stash-item-inline">${formatSingleStashItemContent(value, glyphRenderOptions)}</span>`;
                    } else if (typeof value === 'object' && value !== null) {
                        stashHTML += `<pre class="stash-item-json-inline">${JSON.stringify(value, null, 2)}</pre>`;
                    } else { // Primitive value (e.g., count)
                        stashHTML += value;
                    }
                    stashHTML += `</li>`;
                }
            }
            stashHTML += `</ul>`;
        }
    } else if (stash !== undefined && stash !== null && String(stash).trim() !== "") { // Primitive type stash
        stashHTML += `<p>${String(stash)}</p>`;
    }
    return stashHTML || "<p><em>Empty</em></p>";
}

// Helper function to render the "In Check" section
function _renderInCheckSection(game, playerNames) {
    let inCheckBlockHTML = "";
    const inCheckPlayerNumbers = game.inCheck(); // Assumed to return player numbers [1, 2, ...]
    if (Array.isArray(inCheckPlayerNumbers) && inCheckPlayerNumbers.length > 0) {
        const checkedPlayerNames = inCheckPlayerNumbers.map(pNum => playerNames[pNum - 1] || `Player ${pNum}`);
        inCheckBlockHTML += `<div class="in-check-section">`;
        inCheckBlockHTML += `<h3>In Check:</h3>`;
        inCheckBlockHTML += `<ul class="in-check-list">`;
        checkedPlayerNames.forEach(name => {
            inCheckBlockHTML += `<li>${name}</li>`;
        });
        inCheckBlockHTML += `</ul></div>`;
    }
    return inCheckBlockHTML;
}

function isPlaygroundSidebarGlyphValue(value) {
    if (typeof value !== "object" || value === null) {
        return false;
    }
    if (APGames?.isStructuredRenderLabel?.(value)) {
        return false;
    }
    if (value.kind === "sheet" || value.kind === "legend") {
        return true;
    }
    if (Object.prototype.hasOwnProperty.call(value, "glyph") && Object.prototype.hasOwnProperty.call(value, "colour")) {
        return true;
    }
    if (Object.prototype.hasOwnProperty.call(value, "piece")) {
        return true;
    }
    if (Array.isArray(value)) {
        return value.length > 0;
    }
    return typeof value.name === "string";
}

function normalizePlaygroundStashGlyph(glyph) {
    if (glyph === null || typeof glyph !== "object") {
        return glyph;
    }
    if (glyph.kind === "sheet" || glyph.kind === "legend") {
        return glyph;
    }
    if (Array.isArray(glyph) || Object.prototype.hasOwnProperty.call(glyph, "piece")) {
        return glyph;
    }
    if (typeof glyph.glyph === "string" && Object.prototype.hasOwnProperty.call(glyph, "colour")) {
        return glyph;
    }
    if (typeof glyph.name === "string" && glyph.colour !== undefined) {
        return { kind: "sheet", name: glyph.name, colour: glyph.colour };
    }
    return glyph;
}

/** Sheet glyph; older renderer builds may only expose `renderLegendGlyph`. */
function renderPlaygroundSheetGlyph(glyphName, colour, glyphRenderOptions) {
    const localGlyphOpts = {
        ...glyphRenderOptions,
        prefix: glyphRenderOptions?.prefix ?? generateUniqueSvgId(),
    };
    if (typeof APRender.renderSheetGlyph === "function") {
        return APRender.renderSheetGlyph(glyphName, colour, localGlyphOpts);
    }
    return APRender.renderLegendGlyph({ name: glyphName, colour }, localGlyphOpts);
}

function renderPlaygroundSidebarStatusGlyph(value, glyphRenderOptions) {
    const localGlyphOpts = {
        ...glyphRenderOptions,
        prefix: generateUniqueSvgId(),
    };
    if (value.kind === "sheet") {
        return renderPlaygroundSheetGlyph(value.name, value.colour, localGlyphOpts);
    }
    if (value.kind === "legend") {
        return APRender.renderLegendGlyph(value.entry, localGlyphOpts);
    }
    if (typeof value.glyph === "string" && Object.prototype.hasOwnProperty.call(value, "colour")) {
        return renderPlaygroundSheetGlyph(value.glyph, value.colour ?? 1, localGlyphOpts);
    }
    return APRender.renderLegendGlyph(value, localGlyphOpts);
}

function renderPlaygroundStashGlyph(glyph, glyphRenderOptions) {
    return renderPlaygroundSidebarStatusGlyph(
        normalizePlaygroundStashGlyph(glyph),
        glyphRenderOptions,
    );
}

// Helper to render a single IStatus value entry (string, glyph object, or i18n key)
function _formatStatusValue(value, glyphRenderOptions) {
    if (typeof value === "string") {
        if (isI18nKey(value)) {
            return playgroundT(value);
        }
        return value;
    }
    if (isPlaygroundSidebarGlyphValue(value)) {
        try {
            const glyphSVG = renderPlaygroundSidebarStatusGlyph(value, glyphRenderOptions);
            return `<span class="status-glyph" style="display:inline-flex;vertical-align:middle;max-height:1.25em;width:auto;">${glyphSVG}</span>`;
        } catch (e) {
            console.error("Error rendering status glyph:", e);
            return "";
        }
    }
    return String(value);
}

function formatSidebarStatusValue(value, playerNames, glyphRenderOptions) {
    if (APGames?.isStructuredRenderLabel?.(value)) {
        return APGames.resolveRenderLabel(value, playerNames, playgroundTranslate);
    }
    if (typeof value === 'string' && isI18nKey(value)) {
        return playgroundT(value);
    }
    return _formatStatusValue(value, glyphRenderOptions);
}

function renderStatusListItem(status, playerNames, glyphRenderOptions) {
    if (isSidebarStatusEntry(status)) {
        const values = status.value
            .map(v => formatSidebarStatusValue(v, playerNames, glyphRenderOptions))
            .join(" ");
        const label = resolveSidebarLabel(status.key, playerNames);
        return `<li><strong>${label}:</strong> ${values}</li>`;
    }
    return `<li>${resolveSidebarLabel(status, playerNames)}</li>`;
}

// Helper function to render the general statuses section
function _renderStatusesSection(game, playerNames, glyphRenderOptions) {
    let statusBlockHTML = "";
    if (typeof game.sidebarStatuses !== "function") {
        return statusBlockHTML;
    }
    const statuses = game.sidebarStatuses();
    let actualStatusContent = "";

    if (statuses) {
        if (Array.isArray(statuses)) {
            if (statuses.length > 0) {
                if (statuses.length === game.numplayers && statuses.every(isPerPlayerStatusLabel)) {
                    actualStatusContent += "<ul>";
                    statuses.forEach((s, idx) => {
                        actualStatusContent += `<li>${playerNames[idx] || `Player ${idx+1}`}: ${resolveSidebarLabel(s, playerNames)}</li>`;
                    });
                    actualStatusContent += "</ul>";
                } else {
                    actualStatusContent += "<ul>";
                    statuses.forEach(s => {
                        actualStatusContent += renderStatusListItem(s, playerNames, glyphRenderOptions);
                    });
                    actualStatusContent += "</ul>";
                }
            }
        } else if (typeof statuses === 'string' && statuses.trim() !== "") {
            actualStatusContent += `<p>${resolveSidebarLabel(statuses, playerNames)}</p>`;
        }
    }

    if (actualStatusContent !== "") {
        statusBlockHTML += "<h3>Current Status:</h3>";
        statusBlockHTML += actualStatusContent;
    }
    return statusBlockHTML;
}

// Helper function to render the scores/limited pieces section
function _renderScoresSection(game, gamename, playerNames, gameFlags, glyphRenderOptions, isDark) {
    let scoresBlockHTML = "";
    if (typeof game.sidebarScores === "function") {
        const metricsArray = game.sidebarScores();
        if (metricsArray !== undefined && metricsArray !== null && Array.isArray(metricsArray) && metricsArray.length > 0) {
            scoresBlockHTML += `<h3>Scores:</h3>`;

            metricsArray.forEach(metric => {
                if (typeof metric === 'object' && metric !== null && metric.hasOwnProperty('name') && metric.hasOwnProperty('scores') && Array.isArray(metric.scores)) {
                    const metricLabel = resolveSidebarLabel(metric.name, playerNames);
                    const metricId = metricNameIdSuffix(metric.name, playerNames);
                    scoresBlockHTML += `<h4>${metricLabel}:</h4>`;
                    metric.scores.forEach((playerScore, playerIndex) => {
                        const playerNum = playerIndex + 1;
                        const playerName = playerNames[playerIndex] || `Player ${playerNum}`;

                        const playerDiv = document.createElement('div');
                        playerDiv.style.display = 'flex';
                        playerDiv.style.alignItems = 'center';
                        playerDiv.style.marginBottom = '0.25em';

                        const swatch = document.createElement('span');
                        swatch.style.display = 'inline-flex';
                        swatch.style.alignItems = 'center';
                        swatch.style.justifyContent = 'center';
                        swatch.style.width = '20px';
                        swatch.style.height = '20px';
                        swatch.style.marginRight = '8px';
                        swatch.style.border = `1px solid ${isDark ? '#555' : '#ccc'}`;
                        swatch.style.borderRadius = '3px';
                        swatch.style.lineHeight = '0';
                        swatch.style.textAlign = 'center';
                        swatch.style.fontSize = '10px';

                        const sharedPiecesNoCustom =
                            gameFlags.includes("shared-pieces") && !gameFlags.includes("custom-colours");

                        if (sharedPiecesNoCustom) {
                            swatch.textContent = `P${playerNum}`;
                            swatch.title = `${playerName}: P${playerNum} (shared pieces)`;
                            swatch.style.backgroundColor = "transparent";
                            swatch.style.lineHeight = "20px";
                        } else {
                            let gc = null;
                            if (gameFlags.includes("custom-colours") && typeof game.getPlayerColour === "function") {
                                gc = game.getPlayerColour(playerNum);
                            }

                            const localGlyphOpts = {
                                ...glyphRenderOptions,
                                svgid: `scoreSwatchGlyph_${metricId}_${playerNum}`,
                                prefix: generateUniqueSvgId(),
                            };

                            try {
                                const glyphSVG = renderPlaygroundSheetGlyph(
                                    "piece",
                                    gc === null ? playerNum : gc,
                                    localGlyphOpts,
                                );
                                swatch.innerHTML = glyphSVG;
                                const svgElement = swatch.querySelector("svg");
                                if (svgElement) {
                                    svgElement.style.width = "100%";
                                    svgElement.style.height = "100%";
                                    svgElement.style.display = "block";
                                }
                                swatch.title = `${playerName}: P${playerNum}`;
                            } catch (e) {
                                console.error(`Error rendering glyph for player ${playerNum} in scores:`, e);
                                swatch.textContent = `P${playerNum}`;
                                swatch.style.lineHeight = "20px";
                                swatch.title = `${playerName}: P${playerNum} (render error)`;
                            }
                        }
                        playerDiv.appendChild(swatch);

                        const scoreTextSpan = document.createElement('span');
                        const scoreText = formatSidebarScoreValue(playerScore, playerNames, glyphRenderOptions);
                        if (Array.isArray(playerScore)) {
                            // A row of status values may hold glyph markup
                            scoreTextSpan.textContent = `${playerName}: `;
                            scoreTextSpan.insertAdjacentHTML('beforeend', scoreText);
                        } else {
                            scoreTextSpan.textContent = `${playerName}: ${scoreText}`;
                        }
                        playerDiv.appendChild(scoreTextSpan);
                        scoresBlockHTML += playerDiv.outerHTML;
                    });
                } else {
                    console.warn("Unexpected score metric format in metricsArray:", metric);
                    scoresBlockHTML += `<p><em>Data for a metric is in an unexpected format.</em></p>`;
                }
            });
        } else if (metricsArray !== undefined && metricsArray !== null && !Array.isArray(metricsArray)) {
            scoresBlockHTML += `<h3>Scores:</h3>`;
            scoresBlockHTML += `<p><em>Scores data is in an unrecognized format. Expected an array of metrics. Displaying raw: ${formatScore(metricsArray)}</em></p>`;
        }
    }
    return scoresBlockHTML;
}

// Helper function to render player stashes section
function _renderPlayerStashesSection(game, playerNames, glyphRenderOptions) {
    let stashesCombined = "";
    for (let i = 1; i <= game.numplayers; i++) {
        const stash = game.getPlayerStash(i);
        const playerName = playerNames[i-1] || `Player ${i}`;
        let stashDisplay = "";
        if (typeof stash === 'object' && stash !== null) {
            if (Array.isArray(stash) && stash.length > 0) {
                stashDisplay = formatStash(stash, glyphRenderOptions);
            } else if (!Array.isArray(stash) && Object.keys(stash).length > 0) {
                stashDisplay = formatStash(stash, glyphRenderOptions);
            }
        } else if (stash) {
             stashDisplay = formatStash(stash, glyphRenderOptions);
        }

        if (stashDisplay !== "<p><em>Empty</em></p>" && stashDisplay !== "") {
            stashesCombined += `<h4>${playerName}:</h4>${stashDisplay}`;
        }
    }
    if (stashesCombined !== "") {
        return "<h3>Player Stashes:</h3>" + stashesCombined;
    }
    return "";
}

// Helper function to render shared stash section
function _renderSharedStashSection(game, glyphRenderOptions) {
    let sharedStashHTML = "";
    const sharedStash = game.getSharedStash();
    if (sharedStash) {
        const sharedStashDisplay = formatStash(sharedStash, glyphRenderOptions);
        if (sharedStashDisplay !== "<p><em>Empty</em></p>" && sharedStashDisplay !== "") {
            sharedStashHTML += "<h3>Shared Stash:</h3>";
            sharedStashHTML += sharedStashDisplay;
        }
    }
    return sharedStashHTML;
}

function formatCustomButtonLabel(label) {
    const translated = playgroundT(label);
    if (translated !== label && !isI18nKey(translated)) {
        return translated;
    }
    return label;
}

function updateCustomButtons(game, gamename) {
    const container = document.getElementById("customButtons");
    if (!container) {
        return;
    }
    container.replaceChildren();
    if (!game || typeof game.getButtons !== "function") {
        container.style.display = "none";
        return;
    }
    const gameFlags = effectiveGameFlags(game, gamename);
    if (!gameFlags.includes("custom-buttons")) {
        container.style.display = "none";
        return;
    }
    const buttons = game.getButtons();
    if (!buttons || buttons.length === 0) {
        container.style.display = "none";
        return;
    }
    container.style.display = "inline-flex";
    container.style.gap = "0.35em";
    container.style.flexWrap = "wrap";
    for (const btn of buttons) {
        const el = document.createElement("button");
        el.type = "button";
        el.textContent = formatCustomButtonLabel(btn.label);
        el.addEventListener("click", () => {
            const movebox = document.getElementById("moveEntry");
            if (!movebox) {
                return;
            }
            movebox.value = btn.move;
            refreshClickStatusMessage();
        });
        container.appendChild(el);
    }
}

function updateGameStatusPanel(game, gamename) {
    const panel = document.getElementById("gameStatusPanel");
    const inCheckPanel = document.getElementById("inCheckPanel");
    if (!panel || !inCheckPanel) {
        return;
    }

    if (!game || !gamename) {
        panel.innerHTML = "";
        panel.style.display = 'none'; // Hide if no game/gamename
        inCheckPanel.innerHTML = ""; // Clear inCheckPanel
        inCheckPanel.style.display = 'none'; // Hide inCheckPanel
        return;
    }

    const gameMetaInfo = APGames.gameinfo.get(gamename);
    if (!gameMetaInfo) {
        panel.innerHTML = "";
        panel.style.display = 'none'; // Hide if no meta info
        inCheckPanel.innerHTML = ""; // Clear inCheckPanel
        inCheckPanel.style.display = 'none'; // Hide inCheckPanel
        return;
    }

    let content = "";
    let inCheckBlockHTML = "";

    const gameFlags = effectiveGameFlags(game, gamename);
    const playerNames = getPlayerNamesForStatus(game, gamename);

    const isDark = window.localStorage.getItem("darkMode") === "true";
    const glyphRenderOptions = getRenderOptions();

    // In Check Status
    if (gameFlags.includes("check") && typeof game.inCheck === "function") {
        inCheckBlockHTML = _renderInCheckSection(game, playerNames);
    }

    // Populate inCheckPanel
    if (inCheckBlockHTML !== "") {
        inCheckPanel.innerHTML = inCheckBlockHTML;
        inCheckPanel.style.display = 'block'; // Or its default display type
    } else {
        inCheckPanel.innerHTML = "";
        inCheckPanel.style.display = 'none';
    }

    // General Statuses from game.sidebarStatuses()
    if (typeof game.sidebarStatuses === "function") {
        content += _renderStatusesSection(game, playerNames, glyphRenderOptions);
    }

    // Scores
    if (game.sidebarScores().length > 0) {
        content += _renderScoresSection(game, gamename, playerNames, gameFlags, glyphRenderOptions, isDark);
    }

    // Player Stashes
    if (gameFlags.includes("player-stashes")) {
        if (typeof game.getPlayerStash === "function") {
            content += _renderPlayerStashesSection(game, playerNames, glyphRenderOptions);
        }
    }

    // Shared Stash
    if (gameFlags.includes("shared-stash")) {
        if (typeof game.getSharedStash === "function") {
            content += _renderSharedStashSection(game, glyphRenderOptions);
        }
    }

    if (content.trim() === "") {
        panel.innerHTML = ""; // Ensure it's empty
        panel.style.display = 'none';
    } else {
        panel.innerHTML = content;
        panel.style.display = 'block'; // Or its default display type
    }
}

// Utility for showing a temporary status message in a modal
function showModalStatus(id, msg, isError = false) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('error', isError);
    el.classList.remove('fade');
    setTimeout(() => { el.classList.add('fade'); }, 1800);
    setTimeout(() => { el.textContent = ""; el.classList.remove('error', 'fade'); }, 2400);
}

function renderGame(...args) {
    var myNode = document.getElementById("drawing");
    while (myNode.lastChild) {
        myNode.removeChild(myNode.lastChild);
    }
    var options = getRenderOptions(args[2] || {});
    options.divid = "drawing";
    myNode.style.backgroundColor = options.colourContext?.background || "#fff";

    var rotval = parseInt(document.getElementById("rotation").value, 10);
    if ( (rotval !== undefined) && (rotval !== null) && (!isNaN(rotval)) && (rotval !== 0) ) {
        options.rotate = rotval;
    }
    if (document.getElementById("annotate").checked) {
        options.showAnnotations = true;
    } else {
        options.showAnnotations = false;
    }
    options.boardClick = boardClick;
    options.height = "100%";
    options.width = "100%";
    options.preserveAspectRatio = "xMidYMid meet";
    var state = getCommittedStateString();
        const displayOptionsContainer = document.getElementById("displayOptionsContainer");
        const inputModeOptionsContainer = document.getElementById("inputModeOptionsContainer");
        const clickStatusBox = document.getElementById("clickstatus");
        const playerInfoDisplay = document.getElementById("playerInfoDisplay");

    if (state !== null) {
        var gamename = window.localStorage.getItem("gamename");
        const isVolcanoFamily = (gamename === "volcano") || (gamename === "mvolcano");
        const isExpandingDisplay = isExpandingStackDisplaySelected();

        if (isVolcanoFamily && !isExpandingDisplay) {
            options.boardHover = boardClickVolcano;
        } else if (isVolcanoFamily && isExpandingDisplay) {
            const hoverWarning = document.createElement('p');
            hoverWarning.style.color = "#ff9900";
            hoverWarning.textContent = "Note: Hover effect is disabled for the 'expanding' view in Volcano games.";
            if (!clickStatusBox.querySelector('.volcano-hover-warning')) {
                hoverWarning.classList.add('volcano-hover-warning');
                clickStatusBox.insertBefore(hoverWarning, clickStatusBox.firstChild);
            }
        } else {
            const existingWarning = clickStatusBox.querySelector('.volcano-hover-warning');
            if (existingWarning) {
                clickStatusBox.removeChild(existingWarning);
            }
        }

        var game = createEngineForView(gamename) ?? APGames.GameFactory(gamename, state);
        options.boardClick = gameIsSimultaneous(game, gamename)
            ? boardClickSimultaneous
            : boardClick;
        currentPlaygroundGame = game;
        currentPlaygroundGamename = gamename;
        const isDark = window.localStorage.getItem("darkMode") === "true";

        if (game.gameover && clickStatusBox) {
            clickStatusBox.innerHTML = formatGameOverMessage(game);
        }

        if (playerInfoDisplay) {
            playerInfoDisplay.innerHTML = ""; // Clear previous content

            // Add the heading for player info
            const playerInfoHeading = document.createElement('h3');
            playerInfoHeading.textContent = game.numplayers === 1 ? "Player" : "Players:";
            playerInfoDisplay.appendChild(playerInfoHeading);

            const numPlayers = game.numplayers;
            let playerNames = [];
            const hasSharedPieces = gameFlagsInclude(game, gamename, "shared-pieces");
            const hasCustomColours = gameFlagsInclude(game, gamename, "custom-colours");

            if (typeof game.getPlayerNames === "function") {
                playerNames = game.getPlayerNames();
            } else {
                // Fallback to predefined names or Player X, regardless of shared-pieces for naming
                for (let i = 1; i <= numPlayers; i++) {
                    if (i - 1 < PREDEFINED_LOG_NAMES.length) {
                        playerNames.push(`Player ${i}: ${PREDEFINED_LOG_NAMES[i - 1]}`);
                    } else {
                        playerNames.push(`Player ${i}`);
                    }
                }
            }

            for (let p = 1; p <= numPlayers; p++) {
                const playerName = playerNames[p-1] || `Player ${p}`;

                const playerDiv = document.createElement('div');
                playerDiv.style.display = 'flex';
                playerDiv.style.alignItems = 'center';
                playerDiv.style.marginBottom = '0.25em';

                const swatch = document.createElement('span');
                swatch.style.display = 'inline-flex'; // Use flex for centering content
                swatch.style.alignItems = 'center';
                swatch.style.justifyContent = 'center';
                swatch.style.width = '20px';
                swatch.style.height = '20px';
                swatch.style.marginRight = '8px';
                swatch.style.border = `1px solid ${isDark ? '#555' : '#ccc'}`;
                swatch.style.borderRadius = '3px';
                swatch.style.lineHeight = '0'; // Important for SVG alignment
                swatch.style.textAlign = 'center'; // For text fallback
                swatch.style.fontSize = '10px'; // For text fallback

                if (hasSharedPieces) {
                    swatch.textContent = `P${p}`;
                    swatch.title = `${playerName}: P${p} (shared pieces)`;
                    swatch.style.backgroundColor = 'transparent'; // Ensure no bg color from previous states
                    swatch.style.lineHeight = '20px'; // Vertically center text
                } else {
                    let gc = null;
                    if (hasCustomColours && typeof game.getPlayerColour === 'function') {
                        gc = game.getPlayerColour(p);
                    }

                    const glyphOpts = getRenderOptions({svgid: `playerSwatchGlyph_${p}`, prefix: generateUniqueSvgId()});
                    // The following properties are not used by renderSheetGlyph and should be removed to avoid confusion
                    delete glyphOpts.divid;
                    delete glyphOpts.divelem;
                    delete glyphOpts.target;
                    delete glyphOpts.width;
                    delete glyphOpts.height;
                    delete glyphOpts.boardClick;
                    delete glyphOpts.boardHover;

                    try {
                        let glyphSVG = renderPlaygroundSheetGlyph("piece", gc === null ? p : gc, glyphOpts);
                        swatch.innerHTML = glyphSVG;
                        // Ensure the SVG inside the swatch scales correctly
                        const svgElement = swatch.querySelector('svg');
                        if (svgElement) {
                            svgElement.style.width = '100%';
                            svgElement.style.height = '100%';
                            svgElement.style.display = 'block';
                        }
                        swatch.title = `${playerName}: P${p}`;
                    } catch (e) {
                        console.error(`Error rendering glyph for player ${p}:`, e);
                        swatch.textContent = `P${p}`;
                        swatch.style.lineHeight = '20px'; // Vertically center text
                        swatch.title = `${playerName}: P${p} (render error)`;
                    }
                }
                const nameSpan = document.createElement('span');
                nameSpan.textContent = playerName;

                playerDiv.appendChild(swatch);
                playerDiv.appendChild(nameSpan);
                playerInfoDisplay.appendChild(playerDiv);
            }
            renderChallengeSeedStatus(game, playerInfoDisplay);
        }

        updateGameStatusPanel(game, gamename);
        updateSimultaneousControls(game, gamename);
        updateHiddenViewControls(game, gamename);
        updateCustomButtons(game, gamename);

        if (displayOptionsContainer && displayOptionsContainer.children.length > 0) {
            displayOptionsContainer.style.display = 'block';
        }
        if (inputModeOptionsContainer && inputModeOptionsContainer.children.length > 0) {
            inputModeOptionsContainer.style.display = "block";
        }

        let interim = null;
        try {
            interim = JSON.parse(window.localStorage.getItem("interim"));
        } catch {
            interim = null;
        }
        const currentPerspective = String(getRenderPerspective(game, gamename));
        const interimPerspective = window.localStorage.getItem(simStorage.interimPerspective);
        if (interim !== null && interimPerspective !== currentPerspective) {
            clearInterimRenderCache();
            interim = null;
        }
        // A move in progress pages through its own frames; paging reuses the cached ones.
        let data = null;
        if (interim !== null) {
            if (skipFrameRefresh && currentRenderFrames && currentRenderFrames.length > 0) {
                data = currentRenderFrames[currentRenderFrameIndex];
            } else {
                cacheRenderFrames(interim);
                data = activeRenderFrame(interim);
            }
        }

        let renderOpts = playgroundRenderOpts(game, gamename);
        applyPlaygroundDisplayRenderOpts(renderOpts);
        if (data === null) {
            if (skipFrameRefresh && currentRenderFrames && currentRenderFrames.length > 0) {
                data = currentRenderFrames[currentRenderFrameIndex];
            } else {
                data = renderGameFrames(game, renderOpts);
            }
        }
        currentRenderRep = data;
        data = prepareRenderRep(data, game, gamename);
        lastHandleClickUi = buildHandleClickUi(
            undefined,
            clickBoardContextFromDisplayRep(displayRepForPlaygroundClickContext(data)),
            effectivePlaygroundInputModeUid(gamename),
        );
        var canvas;
        try {
            canvas = APRender.render(data, options);
        } catch (e) {
            console.error("Render error:", e);
            console.log("Render data:", data, "Options:", options);
            let errorMsg = "Error rendering game board. See console for details.";
            if (
                e &&
                typeof e.message === "string" &&
                e.message.match(/colou?rs? provided is not long enough/i)
            ) {
                errorMsg = `
                <div style="
                    background: #fff3f3;
                    border: 2px solid #e53935;
                    color: #b71c1c;
                    border-radius: 8px;
                    padding: 1.2em 1em 1em 3.2em;
                    margin: 2em 0 1em 0;
                    font-size: 1.08em;
                    font-weight: 500;
                    position: relative;
                    box-shadow: 0 2px 8px rgba(229,57,53,0.08);
                ">
                    <span style="
                        position: absolute;
                        left: 1em;
                        top: 1.1em;
                        font-size: 1.5em;
                        font-weight: bold;
                        color: #e53935;
                    ">!</span>
                    The selected palette does not have enough colours for this game.<br>
                    <span style="font-size:0.97em;font-weight:400;">
                        Please choose or create a palette with at least as many colours as there are players.
                    </span>
                </div>
                `;
            }
            myNode.innerHTML = errorMsg;
            return;
        }

        const moveHistoryDiv = document.getElementById("moveHistory");
        const moveHistoryResult = buildMoveHistoryTableHtml(game, gamename);
        if (moveHistoryResult.kind === "unavailable") {
            moveHistoryDiv.innerHTML = "[move history unavailable]";
        } else if (moveHistoryResult.kind === "empty") {
            moveHistoryDiv.innerHTML = "<p>No moves have been made yet.</p>";
        } else {
            moveHistoryDiv.innerHTML = moveHistoryResult.html;
            requestAnimationFrame(() => {
                const lastRow = document.getElementById("lastMoveInHistory");
                if (lastRow) {
                    lastRow.scrollIntoView({ behavior: "auto", block: "end" });
                }
            });
        }

        var status = "";
        var logNames = PREDEFINED_LOG_NAMES;
        if (game.numplayers === 1) {
            logNames = [PREDEFINED_LOG_NAMES[0]];
        }
        if (typeof APGames.formatChatLogEntryNodes === "function") {
            var t = (APGames.i18n && typeof APGames.i18n.t === "function")
                ? APGames.i18n.t.bind(APGames.i18n)
                : function (key) { return key; };
            var nodes = APGames.formatChatLogEntryNodes(game.chatLogEntries(logNames), logNames, t);
            var results = nodes.reverse().map(function (e) { return e.join(" "); });
            if (results.length > 0) {
                status += "\n\n* " + results.join("\n* ");
            }
        } else if (typeof game.resultsHistory === "function") {
            var results = game.resultsHistory().reverse();
            if (results.length > 0) {
                status += "\n\n* " + results.map((x) => { return JSON.stringify(x); }).join("\n* ");
            }
        }
        var statusbox = document.getElementById("status");
        var converter = new showdown.Converter();
        statusbox.innerHTML = converter.makeHtml(status);
    } else {
        currentPlaygroundGame = null;
        currentPlaygroundGamename = null;
        currentRenderRep = null;
        if (displayOptionsContainer) {
            displayOptionsContainer.style.display = 'none';
        }
        if (inputModeOptionsContainer) {
            inputModeOptionsContainer.style.display = "none";
        }
        if (playerInfoDisplay) {
            playerInfoDisplay.innerHTML = '<p style="font-style: italic; color: #888;">No game loaded.</p>';
        }
        updateGameStatusPanel(null, null);
        updateSimultaneousControls(null, null);
        updateHiddenViewControls(null, null);
        updateCustomButtons(null, null);
    }

    return false;
}

// Redo stack management
function getRedoStack() {
    const stackJSON = window.localStorage.getItem("redoStack");
    return stackJSON ? JSON.parse(stackJSON) : [];
}

function setRedoStack(stack) {
    window.localStorage.setItem("redoStack", JSON.stringify(stack));
}

function clearRedoStack() {
    window.localStorage.removeItem("redoStack");
}

var textFile = null,
makeTextFile = function (text) {
    var data = new Blob([text], {type: 'text/plain'});
    if (textFile !== null) {
        window.URL.revokeObjectURL(textFile);
    }
    textFile = window.URL.createObjectURL(data);
    return textFile;
};

function setDarkMode(isDark) {
    const sidebar = document.querySelector('.sidebar');
    const scrollPosition = sidebar.scrollTop;

    window.localStorage.setItem("darkMode", isDark ? "true" : "false");
    document.body.setAttribute('data-theme', isDark ? 'dark' : 'light');
    loadCustomizations();
    renderGame();
    document.getElementById("darkMode").textContent = isDark ? "Light Mode" : "Dark Mode";

    sidebar.scrollTop = scrollPosition;
}

// Global state for selected variants
let selectedGroupVariants = {};
let selectedNonGroupVariants = {};
let currentGameInfo = null;
let currentAllVariants = [];

function collectActiveVariantUids() {
    const uids = [];
    Object.values(selectedGroupVariants).forEach((uid) => {
        if (!uid.startsWith("#")) {
            uids.push(uid);
        }
    });
    Object.keys(selectedNonGroupVariants).forEach((uid) => {
        if (selectedNonGroupVariants[uid]) {
            uids.push(uid);
        }
    });
    return uids;
}

function applySanitizedVariantSelection(sanitized) {
    const sanitizedSet = new Set(sanitized);
    for (const group of Object.keys(selectedGroupVariants)) {
        const member = sanitized.find((uid) => {
            const def = currentAllVariants.find((v) => v.uid === uid);
            return def?.group === group;
        });
        selectedGroupVariants[group] = member ?? `#${group}`;
        const radio = document.getElementById(`variant_${selectedGroupVariants[group]}`);
        if (radio) {
            radio.checked = true;
        }
    }
    for (const uid of Object.keys(selectedNonGroupVariants)) {
        selectedNonGroupVariants[uid] = sanitizedSet.has(uid);
        const checkbox = document.getElementById(uid);
        if (checkbox) {
            checkbox.checked = selectedNonGroupVariants[uid];
        }
    }
}

function refreshVariantAvailability() {
    if (!currentAllVariants || currentAllVariants.length === 0) {
        return;
    }
    const active = collectActiveVariantUids();
    const availability = APGames.evaluateAvailability(currentAllVariants, active);
    for (const v of currentAllVariants) {
        if (v.uid.startsWith("#")) {
            continue;
        }
        const input = document.getElementById(v.group ? `variant_${v.uid}` : v.uid);
        if (!input) {
            continue;
        }
        const entry = availability.get(v.uid);
        const selectable = entry === undefined || entry.selectable;
        input.disabled = !selectable;
    }
}

function syncVariantConstraints() {
    if (!currentAllVariants || currentAllVariants.length === 0) {
        return;
    }
    const raw = collectActiveVariantUids();
    const sanitized = APGames.sanitizeVariantSelection(currentAllVariants, raw);
    const same =
        raw.length === sanitized.length &&
        raw.every((uid, index) => uid === sanitized[index]);
    if (!same) {
        applySanitizedVariantSelection(sanitized);
    }
    refreshVariantAvailability();
    const pick = document.getElementById("selectGame");
    const pickedUid = pick?.value || currentGameInfo?.uid;
    if (pickedUid) {
        const state = getCommittedStateString();
        const activeGame = state ? createEngineForView(pickedUid) : null;
        updateSimultaneousControls(activeGame, pickedUid);
    }
}

function playgroundT(key) {
    const inst = APGames.i18n;
    if (inst && inst.isInitialized && typeof inst.t === "function") {
        return inst.t(key);
    }
    return key;
}

function playgroundTranslate(key, params) {
    const inst = APGames.i18n;
    if (inst && inst.isInitialized && typeof inst.t === "function") {
        return inst.t(key, params);
    }
    return key;
}

function formatValidationMessage(message) {
    return (message !== undefined && message !== null) ? message : "";
}

function playgroundLocalesReady(inst) {
    return Boolean(
        inst?.isInitialized &&
        typeof inst.hasLoadedNamespace === "function" &&
        inst.hasLoadedNamespace("apgames") &&
        inst.hasLoadedNamespace("apresults"),
    );
}

function whenPlaygroundLocalesReady(inst, callback) {
    const run = () => {
        if (playgroundLocalesReady(inst)) {
            callback();
        }
    };
    run();
    inst.on("initialized", run);
    inst.on("loaded", run);
}

function applyInterimPreviewForMoveFragment(gamename, game, fragment) {
    const trimmed = (fragment ?? "").trim();
    if (!trimmed) {
        return false;
    }
    const result = validateMoveForPlayground(game, gamename, trimmed);
    if (!((result.hasOwnProperty("canrender") && result.canrender === true) || result.complete >= 0)) {
        return false;
    }
    if (!result.valid) {
        return false;
    }
    if (result.complete === 1) {
        return false;
    }
    let renderOpts = playgroundRenderOpts(game, gamename);
    applyPlaygroundDisplayRenderOpts(renderOpts);
    if (gameIsSimultaneous(game, gamename)) {
        const seat = getPartialMoveSeat(game, getActiveSeat(game));
        const masked = buildMaskedPartialMove(seat, trimmed, game.numplayers);
        applyInterimPartialRender(gamename, masked, renderOpts);
    } else {
        applyInterimPartialRender(gamename, trimmed, renderOpts);
    }
    return true;
}

function refreshClickStatusMessage() {
    const gamename = window.localStorage.getItem("gamename");
    const movebox = document.getElementById("moveEntry");
    const statusbox = document.getElementById("clickstatus");
    if (!gamename || !movebox || !statusbox) {
        return;
    }
    const state = getCommittedStateString();
    const game = createEngineFromCommitted(gamename);
    if (!game) {
        return;
    }
    const moveStr = movebox.value || "";
    const result = validateMoveForPlayground(game, gamename, moveStr);
    let colour = "#f00";
    if (result.valid) {
        if (result.complete === -1) {
            colour = "#ff9900";
        } else if (result.complete === 0) {
            colour = "#4caf50";
        } else {
            colour = "#2196f3";
        }
    }
    statusbox.innerHTML =
        '<p style="color: ' + colour + '">' + formatValidationMessage(result.message) + "</p>";
    movebox.classList.remove("move-incomplete", "move-ready");
    if (result.complete === -1) {
        movebox.classList.add("move-incomplete");
    } else if (result.complete === 0) {
        movebox.classList.add("move-ready");
    }
    if (moveStr.trim() === "") {
        clearInterimRenderCache();
        renderGame();
        return;
    }
    if (applyInterimPreviewForMoveFragment(gamename, game, moveStr)) {
        renderGame();
    }
    if (
        result.valid &&
        result.complete === 1 &&
        document.getElementById("autoSubmit")?.checked
    ) {
        document.getElementById("moveBtn")?.click();
    }
}

const PLAYGROUND_LOCALE_PROBE_KEY = "apgames:variants.archimedes.8x10.name";
const PLAYGROUND_ROLL_PROBE_KEY = "apresults:ROLL.elOso";

function warnIfPlaygroundLocalesMissing() {
    const inst = APGames.i18n;
    if (!inst?.isInitialized || typeof inst.t !== "function") {
        return;
    }
    const probe = inst.t(PLAYGROUND_LOCALE_PROBE_KEY);
    if (probe.startsWith("variants.")) {
        console.warn(
            "gameslib: locale bundles not loaded — serve dist/ over HTTP and ensure locales/ is beside playground.html",
        );
    }
    const rollProbe = inst.t(PLAYGROUND_ROLL_PROBE_KEY, { dice: "1" });
    if (rollProbe.includes("ROLL.elOso") || rollProbe === PLAYGROUND_ROLL_PROBE_KEY) {
        console.warn(
            "gameslib: apresults ROLL.elOso missing — bear dice rolls will not display in the chat log",
        );
    }
}

function isI18nKey(key) {
    return typeof key === "string" && (key.includes(":") || (key.includes(".") && !key.includes(" ")));
}

// Tooltip for variant info
function showVariantTooltip(variantUid, anchorElem) {
    let tooltip = document.getElementById("variantTooltip");
    if (!tooltip) {
        tooltip = document.createElement("div");
        tooltip.id = "variantTooltip";
        tooltip.style.position = "fixed";
        tooltip.style.zIndex = 2000;
        tooltip.style.pointerEvents = "none";
        tooltip.style.background = "rgba(30,30,30,0.97)";
        tooltip.style.color = "#fff";
        tooltip.style.borderRadius = "6px";
        tooltip.style.padding = "10px 14px";
        tooltip.style.boxShadow = "0 2px 8px rgba(0,0,0,0.25)";
        tooltip.style.fontSize = "0.98em";
        tooltip.style.maxWidth = "320px";
        tooltip.style.lineHeight = "1.4";
        tooltip.style.display = "none";
        tooltip.style.transition = "opacity 0.1s";
        document.body.appendChild(tooltip);
    }

    if (!currentGameInfo || !variantUid) {
        tooltip.style.display = "none";
        return;
    }

    const gameUid = currentGameInfo.uid;
    const allVariants = currentGameInfo.variants || [];
    let variant = allVariants.find(v => v.uid === variantUid);
    if (!variant && variantUid.startsWith("#")) {
        const groupName = variantUid.substring(1);
        variant = {
            uid: variantUid,
            name: `Default ${groupName}`,
            group: groupName,
            description: ""
        };
    }

    if (variant) {
        const t = (APGames.i18n && typeof APGames.i18n.t === "function")
            ? APGames.i18n.t.bind(APGames.i18n)
            : (key) => key;

        const nameKey = `variants.${gameUid}.${variantUid}.name`;
        const descriptionKey = `variants.${gameUid}.${variantUid}.description`;

        let vname = t(nameKey);
        if (vname === nameKey) vname = variant.name || variantUid;

        let vdesc = t(descriptionKey);
        if (vdesc === descriptionKey) vdesc = variant.description || "";

        let content = `<strong>${vname}</strong> <span style="color:#bbb;font-size:0.92em;">(${variantUid})</span>`;
        if (vdesc !== "") {
            content += `<br><span style="font-size:0.96em;">${vdesc}</span>`;
        }

        tooltip.innerHTML = content;

        const rect = anchorElem.getBoundingClientRect();
        let top = rect.top + window.scrollY;
        let left = rect.right + 12 + window.scrollX;
        tooltip.style.display = "block";
        tooltip.style.opacity = "1";
        setTimeout(() => {
            const tRect = tooltip.getBoundingClientRect();
            if (left + tRect.width > window.innerWidth - 10) {
                left = rect.left + window.scrollX - tRect.width - 12;
            }
            if (left < 4) left = 4;
            if (top + tRect.height > window.innerHeight - 8) {
                top = window.innerHeight - tRect.height - 8;
            }
            tooltip.style.left = `${left}px`;
            tooltip.style.top = `${top}px`;
        }, 0);
    } else {
        tooltip.style.display = "none";
    }
}

function hideVariantTooltip() {
    const tooltip = document.getElementById("variantTooltip");
    if (tooltip) {
        tooltip.style.display = "none";
        tooltip.innerHTML = "";
    }
}

// Display options for alternative board renderings (matches gameslib display groups: radio per group, checkboxes when ungrouped).
function looksLikeUntranslatedI18nKey(value, key) {
    if (value === undefined || value === null || value === "") {
        return true;
    }
    if (value === key) {
        return true;
    }
    if (typeof value === "string" && value.startsWith("displays.")) {
        return true;
    }
    return false;
}

/** Resolve display copy from playground i18n (same keys as apgames), not the engine singleton timing. */
function playgroundDisplayCopy(gameUid, disp) {
    const nameKey = `displays.${gameUid}.${disp.uid}.name`;
    const descKey = `displays.${gameUid}.${disp.uid}.description`;
    let name = playgroundT(nameKey);
    if (looksLikeUntranslatedI18nKey(name, nameKey)) {
        name = disp.name;
    }
    if (looksLikeUntranslatedI18nKey(name, nameKey)) {
        name = disp.uid;
    }
    let description = playgroundT(descKey);
    if (looksLikeUntranslatedI18nKey(description, descKey)) {
        description = disp.description;
    }
    if (looksLikeUntranslatedI18nKey(description, descKey)) {
        description = undefined;
    }
    return { name, description };
}

/** Radio value for group sentinels (#projection, #layout, …) → default renderer. */
function displayOptionRadioValue(disp) {
    if (disp.uid.startsWith("#")) {
        return "default";
    }
    return disp.uid;
}

function partitionAlternativeDisplays(displays) {
    const groups = new Map();
    const ungrouped = [];
    for (const disp of displays) {
        if (disp.group !== undefined) {
            const list = groups.get(disp.group) ?? [];
            list.push(disp);
            groups.set(disp.group, list);
        } else {
            ungrouped.push(disp);
        }
    }
    for (const list of groups.values()) {
        list.sort((a, b) => {
            const aSent = a.uid.startsWith("#");
            const bSent = b.uid.startsWith("#");
            if (aSent && !bSent) {
                return -1;
            }
            if (!aSent && bSent) {
                return 1;
            }
            return a.uid.localeCompare(b.uid);
        });
    }
    return { groups, ungrouped };
}

function readPlaygroundDisplaySelection() {
    const active = [];
    document.querySelectorAll('input[data-display-kind="group"]:checked').forEach((el) => {
        if (el.value !== "default") {
            active.push(el.value);
        }
    });
    document.querySelectorAll('input[data-display-kind="toggle"]:checked').forEach((el) => {
        active.push(el.value);
    });
    return active;
}

function applyPlaygroundDisplayRenderOpts(renderOpts) {
    const active = readPlaygroundDisplaySelection();
    if (active.length === 1) {
        renderOpts.altDisplay = active[0];
    } else if (active.length > 1) {
        renderOpts.altDisplays = active;
    }
}

function isExpandingStackDisplaySelected() {
    const active = readPlaygroundDisplaySelection();
    return active.includes("expanding");
}

function appendDisplayOptionRow(fieldset, inputEl, copy) {
    const row = document.createElement("div");
    row.className = "display-option-row";
    const control = document.createElement("div");
    control.className = "display-option-control";
    const label = document.createElement("label");
    label.htmlFor = inputEl.id;
    label.textContent = ` ${copy.name}`;
    control.appendChild(inputEl);
    control.appendChild(label);
    row.appendChild(control);
    if (copy.description) {
        const help = document.createElement("div");
        help.className = "display-option-help";
        help.textContent = copy.description;
        row.appendChild(help);
    }
    fieldset.appendChild(row);
}

function restorePlaygroundDisplaySelection(groups, ungrouped) {
    let savedRadio = window.localStorage.getItem("selectedDisplay") || "default";
    if (savedRadio.startsWith("#")) {
        savedRadio = "default";
    }
    let restoredRadio = false;
    for (const el of document.querySelectorAll('input[data-display-kind="group"]')) {
        if (el.value === savedRadio) {
            el.checked = true;
            restoredRadio = true;
        }
    }
    if (!restoredRadio) {
        const fallback = document.querySelector('input[data-display-kind="group"][value="default"]')
            ?? document.querySelector('input[data-display-kind="group"]');
        if (fallback) {
            fallback.checked = true;
            window.localStorage.setItem("selectedDisplay", fallback.value);
        }
    }
    for (const radioName of new Set(
        [...document.querySelectorAll('input[data-display-kind="group"]')].map((el) => el.name),
    )) {
        const inGroup = document.querySelectorAll(`input[data-display-kind="group"][name="${radioName}"]`);
        if (inGroup.length > 0 && ![...inGroup].some((el) => el.checked)) {
            const def = document.querySelector(`input[data-display-kind="group"][name="${radioName}"][value="default"]`)
                ?? inGroup[0];
            if (def) {
                def.checked = true;
            }
        }
    }

    let savedToggles = [];
    try {
        const raw = window.localStorage.getItem("selectedDisplays");
        if (raw) {
            savedToggles = JSON.parse(raw);
        }
    } catch {
        savedToggles = [];
    }
    if (!Array.isArray(savedToggles)) {
        savedToggles = [];
    }
    document.querySelectorAll('input[data-display-kind="toggle"]').forEach((el) => {
        el.checked = savedToggles.includes(el.value);
    });
}

function updateDisplayOptions(gameEngine) {
    const displayOptionsContainer = document.getElementById("displayOptionsContainer");
    displayOptionsContainer.innerHTML = "";
    displayOptionsContainer.style.display = 'none';

    if (typeof gameEngine?.alternativeDisplays === 'function') {
        const gameUid = gameEngine.constructor?.gameinfo?.uid ?? "";
        const displays = gameEngine.alternativeDisplays();
        if (displays && displays.length > 0) {
            const { groups, ungrouped } = partitionAlternativeDisplays(displays);
            const fieldset = document.createElement('fieldset');
            const legend = document.createElement('legend');
            legend.textContent = 'Display Options';
            fieldset.appendChild(legend);

            const singleGroupOnly = groups.size === 1 && ungrouped.length === 0;
            for (const [groupName, members] of groups) {
                const radioName = singleGroupOnly ? "displayOption" : `displayOption_${groupName}`;
                for (const disp of members) {
                    const value = displayOptionRadioValue(disp);
                    const radio = document.createElement('input');
                    radio.type = 'radio';
                    radio.name = radioName;
                    radio.value = value;
                    radio.dataset.displayKind = "group";
                    radio.id = singleGroupOnly
                        ? `display_${value}`
                        : `display_${groupName}_${value}`;
                    appendDisplayOptionRow(fieldset, radio, playgroundDisplayCopy(gameUid, disp));
                }
            }

            for (const disp of ungrouped) {
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.value = disp.uid;
                checkbox.id = `display_toggle_${disp.uid}`;
                checkbox.dataset.displayKind = "toggle";
                appendDisplayOptionRow(fieldset, checkbox, playgroundDisplayCopy(gameUid, disp));
            }

            displayOptionsContainer.appendChild(fieldset);
            restorePlaygroundDisplaySelection(groups, ungrouped);
            displayOptionsContainer.style.display = 'block';
        }
    }
    updatePlaygroundInputModeOptions(gameEngine);
}

const playgroundInputModeStorageKey = "playgroundInputModes";

function readStoredPlaygroundInputModeUids() {
    try {
        const raw = window.localStorage.getItem(playgroundInputModeStorageKey);
        if (!raw) {
            return [];
        }
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function writeStoredPlaygroundInputModeUids(uids) {
    window.localStorage.setItem(playgroundInputModeStorageKey, JSON.stringify(uids));
}

function partitionInputModes(modes) {
    const groups = new Map();
    const ungrouped = [];
    for (const m of modes) {
        if (m.group !== undefined) {
            const list = groups.get(m.group) ?? [];
            list.push(m);
            groups.set(m.group, list);
        } else {
            ungrouped.push(m);
        }
    }
    for (const list of groups.values()) {
        list.sort((a, b) => {
            const aSent = a.uid.startsWith("#");
            const bSent = b.uid.startsWith("#");
            if (aSent && !bSent) {
                return -1;
            }
            if (!aSent && bSent) {
                return 1;
            }
            return a.uid.localeCompare(b.uid);
        });
    }
    return { groups, ungrouped };
}

/** Challenge variant groups: #${group} first when declared in gameinfo; keep engine order for the rest. */
function orderGroupedVariantsForUi(groupVariants, groupName) {
    const sentinelUid = `#${groupName}`;
    const idx = groupVariants.findIndex((v) => v.uid === sentinelUid);
    if (idx > 0) {
        const [sentinel] = groupVariants.splice(idx, 1);
        groupVariants.unshift(sentinel);
    }
    return groupVariants;
}

/** @returns {string[]} */
function readPlaygroundInputModeSelection() {
    const active = [];
    document.querySelectorAll('input[data-input-mode-kind="group"]:checked').forEach((el) => {
        if (el.value !== "default") {
            active.push(el.value);
        }
    });
    document.querySelectorAll('input[data-input-mode-kind="toggle"]:checked').forEach((el) => {
        active.push(el.value);
    });
    return active;
}

function restorePlaygroundInputModeSelection(groups, defs) {
    let saved = readStoredPlaygroundInputModeUids();
    if (!Array.isArray(saved) || saved.length === 0) {
        saved = APGames.sanitizeInputModeSelection(defs, []);
    } else {
        saved = APGames.sanitizeInputModeSelection(defs, saved);
    }
    let restoredRadio = false;
    for (const el of document.querySelectorAll('input[data-input-mode-kind="group"]')) {
        if (saved.includes(el.value)) {
            el.checked = true;
            restoredRadio = true;
        }
    }
    if (!restoredRadio && groups.size > 0) {
        const fallback = document.querySelector('input[data-input-mode-kind="group"][value="default"]')
            ?? document.querySelector('input[data-input-mode-kind="group"]');
        if (fallback) {
            fallback.checked = true;
        }
    }
    for (const radioName of new Set(
        [...document.querySelectorAll('input[data-input-mode-kind="group"]')].map((el) => el.name),
    )) {
        const inGroup = document.querySelectorAll(`input[data-input-mode-kind="group"][name="${radioName}"]`);
        if (inGroup.length > 0 && ![...inGroup].some((el) => el.checked)) {
            const def = document.querySelector(`input[data-input-mode-kind="group"][name="${radioName}"][value="default"]`)
                ?? inGroup[0];
            if (def) {
                def.checked = true;
            }
        }
    }

    document.querySelectorAll('input[data-input-mode-kind="toggle"]').forEach((el) => {
        el.checked = saved.includes(el.value);
    });
}

function appendInputModeOptionRow(fieldset, inputEl, copy) {
    const row = document.createElement("div");
    row.className = "display-option-row";
    const control = document.createElement("div");
    control.className = "display-option-control";
    const label = document.createElement("label");
    label.htmlFor = inputEl.id;
    label.textContent = ` ${copy.name}`;
    control.appendChild(inputEl);
    control.appendChild(label);
    row.appendChild(control);
    if (copy.description) {
        const help = document.createElement("div");
        help.className = "display-option-help";
        help.textContent = copy.description;
        row.appendChild(help);
    }
    fieldset.appendChild(row);
}

function playgroundInputModeCopy(gameUid, mode) {
    const nameKey = `inputModes.${gameUid}.${mode.uid}.name`;
    const descKey = `inputModes.${gameUid}.${mode.uid}.description`;
    let name = playgroundT(nameKey);
    if (looksLikeUntranslatedI18nKey(name, nameKey)) {
        name = mode.name;
    }
    if (looksLikeUntranslatedI18nKey(name, nameKey)) {
        name = mode.uid;
    }
    let description = playgroundT(descKey);
    if (looksLikeUntranslatedI18nKey(description, descKey)) {
        description = mode.description;
    }
    if (looksLikeUntranslatedI18nKey(description, descKey)) {
        description = undefined;
    }
    return { name, description };
}

function inputModeOptionRadioValue(mode) {
    if (mode.uid.startsWith("#")) {
        return "default";
    }
    return mode.uid;
}

function clearPlaygroundPartialOnInputModeChange(gamename) {
    window.localStorage.removeItem("interim");
    window.localStorage.removeItem(simStorage.interimPerspective);
    var movebox = document.getElementById("moveEntry");
    if (movebox) {
        movebox.value = "";
        movebox.classList.remove("move-incomplete", "move-ready");
    }
    var clickstatus = document.getElementById("clickstatus");
    if (clickstatus && gamename) {
        try {
            const game = createEngineFromCommitted(gamename);
            if (game) {
                var result = validateMoveForPlayground(game, gamename, "");
                var resultStr = '<p style="color: #888">' + formatValidationMessage(result.message) + '</p>';
                clickstatus.innerHTML = resultStr;
            }
        } catch {
            // ignore
        }
    }
}

function effectivePlaygroundInputModeUid(gamename) {
    const defs = gamename ? APGames.gameinfo.get(gamename)?.inputModes : undefined;
    if (!defs?.length) {
        return undefined;
    }
    const container = document.getElementById("inputModeOptionsContainer");
    let active = [];
    if (container && container.style.display !== "none" && container.children.length > 0) {
        active = readPlaygroundInputModeSelection();
    } else {
        active = readStoredPlaygroundInputModeUids();
    }
    const sanitized = APGames.sanitizeInputModeSelection(defs, active);
    return APGames.sanitizeInputModeForGame(defs, sanitized[0]);
}

function updatePlaygroundInputModeOptions(gameEngine) {
    const container = document.getElementById("inputModeOptionsContainer");
    if (!container) {
        return;
    }
    container.innerHTML = "";
    container.style.display = "none";

    const gameUid = gameEngine?.constructor?.gameinfo?.uid ?? "";
    const defs = gameUid ? APGames.gameinfo.get(gameUid)?.inputModes : undefined;
    if (!defs?.length) {
        writeStoredPlaygroundInputModeUids([]);
        return;
    }
    let rootModes = [];
    try {
        rootModes = typeof gameEngine.inputModes === "function" ? gameEngine.inputModes() : [];
    } catch {
        rootModes = [];
    }
    if (!rootModes?.length) {
        writeStoredPlaygroundInputModeUids([]);
        return;
    }

    const fieldset = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = playgroundTranslate("apgames:inputModes.section");
    fieldset.appendChild(legend);
    const intro = document.createElement("p");
    intro.className = "display-option-help";
    intro.textContent = playgroundTranslate("apgames:inputModes.description");
    fieldset.appendChild(intro);

    const { groups, ungrouped } = partitionInputModes(rootModes);

    const singleGroupOnly = groups.size === 1 && ungrouped.length === 0;
    for (const [groupName, members] of groups) {
        const radioName = singleGroupOnly ? "inputModeOption" : `inputModeOption_${groupName}`;
        for (const mode of members) {
            const value = inputModeOptionRadioValue(mode);
            const radio = document.createElement("input");
            radio.type = "radio";
            radio.name = radioName;
            radio.value = value;
            radio.dataset.inputModeKind = "group";
            radio.id = singleGroupOnly
                ? `inputMode_${value}`
                : `inputMode_${groupName}_${value}`;
            appendInputModeOptionRow(fieldset, radio, playgroundInputModeCopy(gameUid, mode));
        }
    }

    for (const mode of ungrouped) {
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.value = mode.uid;
        checkbox.id = `inputMode_toggle_${mode.uid}`;
        checkbox.dataset.inputModeKind = "toggle";
        appendInputModeOptionRow(fieldset, checkbox, playgroundInputModeCopy(gameUid, mode));
    }

    container.appendChild(fieldset);
    restorePlaygroundInputModeSelection(groups, defs);
    writeStoredPlaygroundInputModeUids(readPlaygroundInputModeSelection());
    container.style.display = "block";
}

document.addEventListener("DOMContentLoaded", function(event) {
    if (!assertAPGamesLoaded()) {
        return;
    }

    populateGameSelect();

    const i18n = APGames.addResource("en");
    let playgroundStarted = false;
    const startPlayground = function() {
    if (playgroundStarted) {
        return;
    }

    populateGameSelect();

    const autoSubmitCheckbox = document.getElementById("autoSubmit");
    const savedAutoSubmit = window.localStorage.getItem("autoSubmit");
    if (autoSubmitCheckbox && savedAutoSubmit !== null) {
        autoSubmitCheckbox.checked = savedAutoSubmit === "true";
    }

    const rotationInput = document.getElementById("rotation");
    const savedRotation = window.localStorage.getItem("rotation");
    if (rotationInput && savedRotation !== null) {
        rotationInput.value = savedRotation;
    }

    const annotateCheckbox = document.getElementById("annotate");
    const savedAnnotate = window.localStorage.getItem("annotate");
    if (annotateCheckbox && savedAnnotate !== null) {
        annotateCheckbox.checked = savedAnnotate === "true";
    }

    const detailsElements = document.querySelectorAll('.sidebar details');
    detailsElements.forEach(details => {
        const savedOpenState = window.localStorage.getItem(`detailsOpen_${details.id}`);
        if (savedOpenState !== null) {
            details.open = savedOpenState === "true";
        }
    });

    var select = document.getElementById("selectGame");
    var variantsContainer = document.getElementById("variantsContainer");
    var varInfo = document.getElementById("varInfo");
    var playerCountContainer = document.getElementById("playerCountContainer");

    if (!select || !variantsContainer || !varInfo || !playerCountContainer) {
        console.error("Playground game-selection elements are missing from the page.");
        return;
    }

    autoSubmitCheckbox?.addEventListener("change", () => {
        window.localStorage.setItem("autoSubmit", autoSubmitCheckbox.checked);
    });

    const renderSettings = document.getElementById("details-render-settings");
    const customizeBtn = document.createElement("button");
    customizeBtn.id = "customizeBtn";
    customizeBtn.textContent = "Customize Renderer...";
    customizeBtn.className = "button is-small";
    customizeBtn.style.marginTop = "0.5em";
    customizeBtn.addEventListener("click", showCustomizeModal);
    const existingContent = renderSettings?.querySelector(".render-settings-content");
    if (existingContent) {
        existingContent.innerHTML = "";
        existingContent.appendChild(customizeBtn);
    }

    rotationInput?.addEventListener("input", () => {
        window.localStorage.setItem("rotation", rotationInput.value);
        renderGame();
    });

    annotateCheckbox?.addEventListener("change", () => {
        window.localStorage.setItem("annotate", annotateCheckbox.checked);
        renderGame();
    });

    detailsElements.forEach(details => {
        details.addEventListener("toggle", () => {
            window.localStorage.setItem(`detailsOpen_${details.id}`, details.open);
        });
    });

    const savedPlayerCount = window.localStorage.getItem("playerCount");
    let currentPlayerCount = savedPlayerCount ? parseInt(savedPlayerCount, 10) : 2;

    select.addEventListener("change", (e) => {
        var infobox = document.getElementById("gameInfo");
        varInfo.innerHTML = "";
        variantsContainer.innerHTML = "";
        selectedGroupVariants = {};
        selectedNonGroupVariants = {};
        playerCountContainer.innerHTML = "";

        const gameUid = select.value;
        currentGameInfo = APGames.gameinfo.get(gameUid);

        if (!currentGameInfo) {
            infobox.innerHTML = "";
            currentAllVariants = [];
            return;
        }

        var converter = new showdown.Converter();
        infobox.innerHTML = converter.makeHtml(playgroundT(currentGameInfo.description));

        let gameEngine;
        try {
            if (currentGameInfo.playercounts.length > 1) {
                gameEngine = APGames.GameFactory(gameUid, 2);
            } else {
                gameEngine = APGames.GameFactory(gameUid);
            }
        } catch (error) {
            console.error("Failed to instantiate game engine for variants:", error);
            return;
        }

        if (typeof gameEngine.allvariants !== 'function') {
            console.log("Game engine does not support allvariants method.");
            currentGameInfo.variants = [];
            return;
        }

        let allVariants = gameEngine.challengeVariants() || [];
        currentGameInfo.variants = allVariants;
        currentAllVariants = allVariants;

        const groups = {};
        const nonGrouped = [];

        allVariants.forEach(v => {
            if (v.group) {
                if (!groups[v.group]) {
                    groups[v.group] = [];
                }
                groups[v.group].push(v);
            } else if (!v.uid.startsWith("#")) {
                nonGrouped.push(v);
            }
        });

        Object.keys(groups).forEach(groupName => {
            const groupVariants = groups[groupName];
            const fieldset = document.createElement('fieldset');
            const legend = document.createElement('legend');
            legend.textContent = `Group: ${groupName}`;
            fieldset.appendChild(legend);

            let defaultVariantExists = groupVariants.some(v => v.uid === `#${groupName}`);
            if (!defaultVariantExists) {
                groupVariants.unshift({
                    uid: `#${groupName}`,
                    name: `Default ${groupName}`,
                    group: groupName,
                    description: ""
                });
            }
            orderGroupedVariantsForUi(groupVariants, groupName);

            let defaultCheckedUid = `#${groupName}`;
            const explicitDefault = groupVariants.find(v => v.default === true);
            if (explicitDefault) {
                defaultCheckedUid = explicitDefault.uid;
            }

            selectedGroupVariants[groupName] = defaultCheckedUid;

            groupVariants.forEach(variant => {
                const div = document.createElement('div');
                const radio = document.createElement('input');
                radio.type = 'radio';
                radio.name = groupName;
                radio.value = variant.uid;
                radio.id = `variant_${variant.uid}`;
                if (variant.uid === defaultCheckedUid) {
                    radio.checked = true;
                }

                const label = document.createElement('label');
                label.htmlFor = radio.id;
                const nameKey = `variants.${gameUid}.${variant.uid}.name`;
                let vname = playgroundT(nameKey);
                if (vname === nameKey) vname = variant.name || variant.uid;
                label.textContent = ` ${vname}`;

                const updateFunc = () => {
                    selectedGroupVariants[groupName] = radio.value;
                    syncVariantConstraints();
                };
                radio.addEventListener('change', updateFunc);
                radio.addEventListener('focus', updateFunc);

                radio.addEventListener('mouseenter', (ev) => showVariantTooltip(radio.value, radio));
                radio.addEventListener('mouseleave', hideVariantTooltip);
                label.addEventListener('mouseenter', (ev) => showVariantTooltip(radio.value, label));
                label.addEventListener('mouseleave', hideVariantTooltip);

                div.appendChild(radio);
                div.appendChild(label);
                fieldset.appendChild(div);
            });
            variantsContainer.appendChild(fieldset);
        });

        if (nonGrouped.length > 0) {
            const fieldset = document.createElement('fieldset');
            const legend = document.createElement('legend');
            legend.textContent = 'Optional Variants';
            fieldset.appendChild(legend);

            nonGrouped.forEach(variant => {
                const defaultChecked = variant.default === true;
                selectedNonGroupVariants[variant.uid] = defaultChecked;

                const div = document.createElement('div');
                const checkbox = document.createElement('input');
                checkbox.type = 'checkbox';
                checkbox.value = variant.uid;
                checkbox.id = `variant_${variant.uid}`;
                checkbox.checked = defaultChecked;

                const label = document.createElement('label');
                label.htmlFor = checkbox.id;
                const nameKey = `variants.${gameUid}.${variant.uid}.name`;
                let vname = playgroundT(nameKey);
                if (vname === nameKey) vname = variant.name || variant.uid;
                label.textContent = ` ${vname}`;

                const updateFunc = () => {
                    selectedNonGroupVariants[variant.uid] = checkbox.checked;
                    syncVariantConstraints();
                };
                checkbox.addEventListener('change', updateFunc);
                checkbox.addEventListener('focus', updateFunc);

                checkbox.addEventListener('mouseenter', (ev) => showVariantTooltip(checkbox.value, checkbox));
                checkbox.addEventListener('mouseleave', hideVariantTooltip);
                label.addEventListener('mouseenter', (ev) => showVariantTooltip(checkbox.value, label));
                label.addEventListener('mouseleave', hideVariantTooltip);

                div.appendChild(checkbox);
                div.appendChild(label);
                fieldset.appendChild(div);
            });
            variantsContainer.appendChild(fieldset);
        }

        if (currentGameInfo && Array.isArray(currentGameInfo.playercounts) && currentGameInfo.playercounts.length > 1) {
            const label = document.createElement('label');
            label.textContent = "Player count: ";
            label.setAttribute("for", "playerCountSelect");
            label.style.marginRight = "0.5em";
            const selectPC = document.createElement('select');
            selectPC.id = "playerCountSelect";
            selectPC.style.width = "auto";
            currentGameInfo.playercounts.forEach(pc => {
                const opt = document.createElement('option');
                opt.value = pc;
                opt.textContent = pc;
                selectPC.appendChild(opt);
            });
            let pcToSelect = currentPlayerCount;
            if (!currentGameInfo.playercounts.includes(pcToSelect)) {
                pcToSelect = currentGameInfo.playercounts[0];
            }
            selectPC.value = pcToSelect;
            currentPlayerCount = pcToSelect;
            selectPC.addEventListener("change", () => {
                currentPlayerCount = parseInt(selectPC.value, 10);
                window.localStorage.setItem("playerCount", currentPlayerCount);
            });
            playerCountContainer.appendChild(label);
            playerCountContainer.appendChild(selectPC);
            playerCountContainer.style.display = "block";
        } else {
            playerCountContainer.style.display = "none";
        }
        syncVariantConstraints();
        updateChallengeSeedPanel(currentGameInfo);
    });

    const displayOptionsContainer = document.getElementById("displayOptionsContainer");
    if (displayOptionsContainer) {
        displayOptionsContainer.addEventListener('change', (event) => {
            const target = event.target;
            if (target.dataset.displayKind === "group" && target.type === "radio") {
                window.localStorage.removeItem("interim");
                window.localStorage.setItem("selectedDisplay", target.value);
                renderGame();
            } else if (target.dataset.displayKind === "toggle" && target.type === "checkbox") {
                window.localStorage.removeItem("interim");
                const active = readPlaygroundDisplaySelection();
                window.localStorage.setItem("selectedDisplays", JSON.stringify(active));
                renderGame();
            }
        });
    }

    const inputModeOptionsContainer = document.getElementById("inputModeOptionsContainer");
    if (inputModeOptionsContainer) {
        inputModeOptionsContainer.addEventListener("change", (event) => {
            const target = event.target;
            if (
                target.dataset.inputModeKind === "group" &&
                target.type === "radio"
            ) {
                const gamename = window.localStorage.getItem("gamename");
                const defs = gamename ? APGames.gameinfo.get(gamename)?.inputModes : undefined;
                if (!defs?.length) {
                    return;
                }
                const prev = JSON.stringify(readStoredPlaygroundInputModeUids());
                const active = readPlaygroundInputModeSelection();
                writeStoredPlaygroundInputModeUids(active);
                if (prev !== JSON.stringify(active)) {
                    clearPlaygroundPartialOnInputModeChange(gamename);
                }
                renderGame();
            } else if (
                target.dataset.inputModeKind === "toggle" &&
                target.type === "checkbox"
            ) {
                const gamename = window.localStorage.getItem("gamename");
                const defs = gamename ? APGames.gameinfo.get(gamename)?.inputModes : undefined;
                if (!defs?.length) {
                    return;
                }
                const prev = JSON.stringify(readStoredPlaygroundInputModeUids());
                const active = readPlaygroundInputModeSelection();
                writeStoredPlaygroundInputModeUids(active);
                if (prev !== JSON.stringify(active)) {
                    clearPlaygroundPartialOnInputModeChange(gamename);
                }
                renderGame();
            }
        });
    }

    document.getElementById("launch").addEventListener("click", () => {
        const gameUid = select.value;
        if (!gameUid) {
            alert("Please select a game first.");
            return;
        }
        const info = APGames.gameinfo.get(gameUid);
        if (!info) return;

        let playerCount = 2;
        if (info.playercounts.length > 1) {
            const pcSelect = document.getElementById("playerCountSelect");
            if (pcSelect) {
                playerCount = parseInt(pcSelect.value, 10);
                window.localStorage.setItem("playerCount", playerCount);
            }
        }

        let finalVariants = [];
        Object.values(selectedGroupVariants).forEach(uid => {
            if (!uid.startsWith("#")) {
                finalVariants.push(uid);
            }
        });
        Object.keys(selectedNonGroupVariants).forEach(uid => {
            if (selectedNonGroupVariants[uid]) {
                finalVariants.push(uid);
            }
        });

        let game;
        try {
            const seedInput = document.getElementById("challengeSeedInput");
            const challengeSeed = seedInput ? seedInput.value : "";
            if (challengeSeed.trim()) {
                window.localStorage.setItem("challengeSeed", challengeSeed.trim());
            } else {
                window.localStorage.removeItem("challengeSeed");
            }
            game = createFreshGame(
                gameUid,
                info.playercounts.length > 1 ? playerCount : undefined,
                finalVariants,
                challengeSeed,
            );
        } catch (error) {
            alert(`Failed to launch game: ${error.message}`);
            console.error(error);
            return;
        }

        window.localStorage.removeItem(simStorage.stateFull);
        window.localStorage.setItem("state", game.serialize());
        window.localStorage.setItem("gamename", gameUid);
        clearInterimRenderCache();
        resetRoundBufferForNewPosition(game);
        setStoredSeat(1);
        clearRedoStack();
        window.localStorage.setItem("selectedDisplay", "default");

        updateDisplayOptions(game);

        var movebox = document.getElementById("moveEntry");
        movebox.value = "";
        movebox.classList.remove("move-incomplete", "move-ready");
        var result = validateMoveForPlayground(game, gameUid, "");
        var resultStr = '<p style="color: #888">' + formatValidationMessage(result.message) + '</p>';
        var statusbox = document.getElementById("clickstatus");
        statusbox.innerHTML = resultStr;
        const isDark = window.localStorage.getItem("darkMode") === "true";
        if (isDark) {
            setDarkMode(true);
        } else {
            renderGame();
        }
        updateGameStatusPanel(game, gameUid);
        updateSimultaneousControls(game, gameUid);
    }, false);

    loadCustomizations();
    try {
        createCustomizeModal();
    } catch (err) {
        console.error("Customize modal setup failed; playground will continue without it:", err);
    }
    try {
        const isDark = window.localStorage.getItem("darkMode") === "true";
        setDarkMode(isDark);
    } catch (err) {
        console.error("Dark mode setup failed; playground will continue without it:", err);
    }

    playgroundStarted = true;

    document.getElementById("inject").addEventListener("click", () => {
        const field = document.getElementById("stateInject");
        const state = field.value;
        if (state.length > 0) {
            try {
                const parsed = JSON.parse(state);
                if ("game" in parsed) {
                    const meta = parsed.game;
                    let injectedPlayerCount = 2;
                    if (parsed.numplayers) {
                        injectedPlayerCount = parseInt(parsed.numplayers, 10);
                        window.localStorage.setItem("playerCount", injectedPlayerCount);
                        currentPlayerCount = injectedPlayerCount;
                    }
                    const game = APGames.GameFactory(meta, state);
                    if (game !== undefined) {
                        field.value = "";
                        window.localStorage.removeItem(simStorage.stateFull);
                        window.localStorage.setItem("state", game.serialize());
                        window.localStorage.setItem("gamename", meta);
                        clearInterimRenderCache();
                        resetRoundBufferForNewPosition(game);
                        clearRedoStack();
                        window.localStorage.setItem("selectedDisplay", "default");

                        const selectElement = document.getElementById("selectGame");
                        if (selectElement.value !== meta) {
                            selectElement.value = meta;
                            selectElement.dispatchEvent(new Event('change'));
                        }

                        updateDisplayOptions(game);

                        var movebox = document.getElementById("moveEntry");
                        movebox.value = "";
                        movebox.classList.remove("move-incomplete", "move-ready");
                        var result = validateMoveForPlayground(game, meta, "");
                        var resultStr = '<p style="color: #888">' + formatValidationMessage(result.message) + '</p>';
                        var statusbox = document.getElementById("clickstatus");
                        statusbox.innerHTML = resultStr;
                        renderGame();
                        updateGameStatusPanel(game, meta);
                        updateSimultaneousControls(game, meta);
                    } else {
                        alert("Failed to hydrate injected state.")
                    }
                } else {
                    alert("Injected state missing 'game' property.");
                }
            } catch (e) {
                alert("Failed to parse injected state JSON: " + e.message);
            }
        }
    }, false);

    document.getElementById("moveBtn").addEventListener("click", () => {
        var movebox = document.getElementById("moveEntry");
        var state = getCommittedStateString();
        if (state !== null) {
            var gamename = window.localStorage.getItem("gamename");
            var game = createEngineFromCommitted(gamename);
            var waserror = false;
            const simultaneous = gameIsSimultaneous(game, gamename);
            const seatModeSubmit = simultaneous && isSeatMode();

            let redoStack = getRedoStack();
            let submittedMove = movebox.value;
            if (redoStack.length > 0 && redoStack[redoStack.length - 1] === submittedMove) {
                redoStack.pop();
                setRedoStack(redoStack);
                console.log("Submitted move matched redo stack top. Popped.");
            } else {
                clearRedoStack();
            }

            try {
                if (seatModeSubmit) {
                    if (isSeatModeSubmitBlocked(gamename)) {
                        const seat = getActiveSeat(game);
                        const msg = isSeatEliminated(game, seat)
                            ? "This seat is eliminated and cannot submit a move."
                            : "You have already submitted your move for this round.";
                        throw new Error(msg);
                    }
                    const seatIndex = getActiveSeat(game) - 1;
                    const fragment = submittedMove.trim();
                    const submitResult = applySeatSubmit({
                        engine: game,
                        numPlayers: game.numplayers,
                        seatIndex,
                        move: fragment,
                        partialMove: loadPartialMove(),
                        toMove: loadToMove(game),
                    });
                    savePartialMove(submitResult.partialMove);
                    saveToMove(submitResult.toMove);
                    if (submitResult.committed) {
                        persistCommittedState(game, gamename, game);
                        clearPlaygroundHideLayer(gamename);
                        resetRoundBufferForNewPosition(
                            createEngineFromCommitted(gamename),
                        );
                        clearInterimRenderCache();
                    } else {
                        const renderOpts = playgroundRenderOpts(game, gamename);
                        applyInterimPartialRender(
                            gamename,
                            submitResult.partialMove,
                            renderOpts,
                        );
                    }
                } else {
                    const trimmed = submittedMove.trim();
                    const validation = validateMoveForPlayground(game, gamename, trimmed);
                    if (!validation.valid) {
                        waserror = true;
                        var statusbox = document.getElementById("clickstatus");
                        statusbox.innerHTML =
                            '<p style="color: #f00">' + formatValidationMessage(validation.message) + "</p>";
                        movebox.classList.remove("move-incomplete", "move-ready");
                    } else {
                        game.move(trimmed);
                        if (simultaneous) {
                            clearRoundBuffer();
                        }
                        persistCommittedState(game, gamename, game);
                        clearPlaygroundHideLayer(gamename);
                        clearInterimRenderCache();
                    }
                }
            } catch (err) {
                waserror = true;
                if (err.name === "UserFacingError") {
                    var resultStr = '<p style="color: #f00">ERROR: ' + err.client + '</p>';
                    var statusbox = document.getElementById("clickstatus");
                    statusbox.innerHTML = resultStr;
                } else {
                    console.log(err);
                    alert("An error occurred: " + err.message);
                }
                console.log("Game state: "+state);
            }
            if (! waserror) {
                movebox.value = "";
                var statusbox = document.getElementById("clickstatus");
                const gameForStatus = createEngineFromCommitted(gamename);
                if (gameForStatus.gameover) {
                    statusbox.innerHTML = formatGameOverMessage(gameForStatus);
                } else {
                    var result = validateMoveForPlayground(gameForStatus, gamename, "");
                    var resultStr = '<p style="color: #888">' + formatValidationMessage(result.message) + '</p>';
                    statusbox.innerHTML = resultStr;
                }
            }
            renderGame();
            updateGameStatusPanel(
                createEngineForView(gamename),
                gamename,
            );
        }
    });

    document.getElementById("moveRandom").addEventListener("click", () => {
        var state = window.localStorage.getItem("state");
        if (state !== null) {
            var gamename = window.localStorage.getItem("gamename");
            var game = APGames.GameFactory(gamename, state);
            if (typeof game.moves !== 'function' && !gameFlagsInclude(game, gamename, "custom-randomization")) {
                alert("This game doesn't support random moves.")
                return;
            }

            const simultaneous = gameIsSimultaneous(game, gamename);
            if (simultaneous && isSeatMode()) {
                if (isSeatModeSubmitBlocked(gamename)) {
                    alert(
                        isActiveSeatEliminated(gamename)
                            ? "This seat is eliminated and cannot submit a move."
                            : "You have already submitted your move for this round.",
                    );
                    return;
                }
                const fragment = randomMoveForActiveSeat(game, gamename);
                if (fragment === undefined || fragment === null || fragment === "") {
                    alert("No random move available for this seat.");
                    return;
                }
                document.getElementById("moveEntry").value = fragment;
                document.getElementById("moveBtn").click();
                return;
            }

            let redoStack = getRedoStack();
            let generatedMove = null;

            try {
                generatedMove = game.randomMove();
                console.log(`Random move: ${generatedMove}`);

                if (generatedMove === undefined || generatedMove === null || generatedMove === "") {
                    alert("No random move available.");
                    return;
                }

                if (redoStack.length > 0 && redoStack[redoStack.length - 1] === generatedMove) {
                    redoStack.pop();
                    setRedoStack(redoStack);
                    console.log("Random move matched redo stack top. Popped.");
                } else {
                    clearRedoStack();
                }

                game.move(generatedMove);
                if (simultaneous) {
                    clearRoundBuffer();
                }
                console.log(JSON.stringify(game.board));
                var movebox = document.getElementById("moveEntry");
                movebox.value = "";
                movebox.classList.remove("move-incomplete", "move-ready");
                var statusbox = document.getElementById("clickstatus");
                if (game.gameover) {
                    statusbox.innerHTML = formatGameOverMessage(game);
                } else {
                    var result = validateMoveForPlayground(game, gamename, "");
                    var resultStr = '<p style="color: #888">' + formatValidationMessage(result.message) + '</p>';
                    statusbox.innerHTML = resultStr;
                }
            } catch (err) {
                if (err.name === "UserFacingError") {
                    var resultStr = '<p style="color: #f00">ERROR: ' + err.client + '</p>';
                    var statusbox = document.getElementById("clickstatus");
                    statusbox.innerHTML = resultStr;
                } else {
                    console.log(err);
                    alert("An error occurred: " + err.message);
                }
                console.log("Game state: "+state);
                return;
            }
            persistCommittedState(game, gamename, game);
            window.localStorage.removeItem("interim");
            renderGame();
            updateGameStatusPanel(game, gamename);
        }
    });

    const randomAllSeatsBtn = document.getElementById("randomAllSeats");
    if (randomAllSeatsBtn) {
        randomAllSeatsBtn.addEventListener("click", () => {
            const state = window.localStorage.getItem("state");
            const gamename = window.localStorage.getItem("gamename");
            if (!state || !gamename) {
                return;
            }
            const game = APGames.GameFactory(gamename, state);
            if (!gameIsSimultaneous(game, gamename)) {
                return;
            }
            let fullMove;
            if (typeof game.randomMove === "function") {
                fullMove = game.randomMove();
            } else {
                const parts = [];
                for (let p = 1; p <= game.numplayers; p++) {
                    setStoredSeat(p);
                    const frag = randomMoveForActiveSeat(
                        APGames.GameFactory(gamename, state),
                        gamename,
                    );
                    parts.push(frag ?? "");
                }
                setStoredSeat(1);
                fullMove = parts.join(",");
            }
            try {
                game.move(fullMove);
                clearRoundBuffer();
                persistCommittedState(game, gamename, game);
                window.localStorage.removeItem("interim");
                document.getElementById("moveEntry").value = "";
                renderGame();
                updateGameStatusPanel(game, gamename);
            } catch (err) {
                alert(err.message || String(err));
            }
        });
    }

    document.getElementById("moveClear").addEventListener("click", () => {
        window.localStorage.removeItem("interim");
        var movebox = document.getElementById("moveEntry");
        movebox.value = "";
        const state = window.localStorage.getItem("state");
        const gamename = window.localStorage.getItem("gamename");
        if (state && gamename) {
            const game = APGames.GameFactory(gamename, state);
            if (gameIsSimultaneous(game, gamename) && isSeatMode()) {
                clearActiveSeatSlot(game);
            }
        }
        renderGame();
    });

    document.getElementById("moveUndo").addEventListener("click", () => {
        var state = window.localStorage.getItem("state");
        if (state !== null) {
            var gamename = window.localStorage.getItem("gamename");
            var game = APGames.GameFactory(gamename, state);
            try {
                if (game.stack.length > 1) {
                    const moveToUndo = game.lastmove;

                    game.undo();
                    game.gameover = false;
                    game.winner = [];
                    window.localStorage.setItem("state", game.serialize());
                    window.localStorage.removeItem("interim");
                    resetRoundBufferForNewPosition(game);

                    if (typeof moveToUndo === 'string' && moveToUndo.length > 0) {
                        let redoStack = getRedoStack();
                        redoStack.push(moveToUndo);
                        setRedoStack(redoStack);
                    } else {
                        clearRedoStack();
                    }

                    var movebox = document.getElementById("moveEntry");
                    movebox.classList.remove("move-incomplete", "move-ready");
                    var result = game.validateMove("");
                    var resultStr = '<p style="color: #888">' + formatValidationMessage(result.message) + '</p>';
                    var statusbox = document.getElementById("clickstatus");
                    statusbox.innerHTML = resultStr;
                }
                renderGame();
            } catch (err) {
                console.error("Error during undo:", err);
                alert("Cannot undo: " + err.message);
            }
        }
    });

    document.getElementById("moveRedo").addEventListener("click", () => {
        var state = window.localStorage.getItem("state");
        if (state !== null) {
            let redoStack = getRedoStack();
            if (redoStack.length > 0) {
                const moveToRedo = redoStack.pop();
                setRedoStack(redoStack);

                var gamename = window.localStorage.getItem("gamename");
                var game = APGames.GameFactory(gamename, state);
                var waserror = false;
                try {
                    game.move(moveToRedo);
                } catch (err) {
                    waserror = true;
                    redoStack.push(moveToRedo);
                    setRedoStack(redoStack);
                    console.error("Error during redo game.move:", err);
                    if (err.name === "UserFacingError") {
                        var resultStr = '<p style="color: #f00">REDO ERROR: ' + err.client + '</p>';
                        var statusbox = document.getElementById("clickstatus");
                        statusbox.innerHTML = resultStr;
                    } else {
                        alert("An error occurred during redo: " + err.message);
                    }
                    console.log("Game state before failed redo: "+state);
                }
                if (! waserror) {
                    var movebox = document.getElementById("moveEntry");
                    movebox.value = "";
                    movebox.classList.remove("move-incomplete", "move-ready");
                    var statusbox = document.getElementById("clickstatus");
                    if (game.gameover) {
                        statusbox.innerHTML = formatGameOverMessage(game);
                    } else {
                        var result = game.validateMove("");
                        var resultStr = '<p style="color: #888">' + formatValidationMessage(result.message) + '</p>';
                        statusbox.innerHTML = resultStr;
                    }

                    window.localStorage.setItem("state", game.serialize());
                    window.localStorage.removeItem("interim");
                    renderGame();
                }
            }
        }
    });

    document.getElementById("saveSVG").addEventListener("click", () => {
        var state = window.localStorage.getItem("state");
        if (state !== null) {
            var gamename = window.localStorage.getItem("gamename");
            var drawingDiv = document.getElementById("drawing");
            var svgElement = drawingDiv.querySelector("svg");

            if (svgElement) {
                if (!svgElement.getAttribute('xmlns')) {
                    svgElement.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
                }
                if (!svgElement.getAttribute('xmlns:xlink')) {
                    svgElement.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
                }

                var serializer = new XMLSerializer();
                var svgString = serializer.serializeToString(svgElement);
                var blob = new Blob([svgString], {type: "image/svg+xml;charset=utf-8"});
                var url = URL.createObjectURL(blob);

                var link = document.createElement('a');
                link.setAttribute('href', url);
                link.setAttribute('download', gamename + '.svg');
                link.style.visibility = 'hidden';
                document.body.appendChild(link);

                link.click();

                document.body.removeChild(link);
                URL.revokeObjectURL(url);
            } else {
                alert("Could not find the SVG element to save.");
            }
        }
    });

    const modal = document.getElementById("dataModal");
    const modalTitle = document.getElementById("modalTitle");
    const modalContent = document.getElementById("modalContent");
    const modalSaveBtn = document.getElementById("modalSaveBtn");
    const modalCopyBtn = document.getElementById("modalCopyBtn");

    function showModal(title, jsonDataString, filenameBase) {
        modalTitle.textContent = title;
        modalContent.textContent = jsonDataString;
        modal.dataset.filename = filenameBase + ".json";
        modal.dataset.rawJson = jsonDataString;
        document.body.style.overflow = 'hidden';
        modal.style.display = "block";
    }

    function hideModal() {
        modal.style.display = "none";
        document.body.style.overflow = '';
    }

    document.getElementById("modalCloseBtn").addEventListener("click", hideModal);
    modal.addEventListener("click", (event) => {
        if (event.target === modal) {
            hideModal();
        }
    });

    modalCopyBtn.addEventListener("click", () => {
        if (navigator.clipboard && modal.dataset.rawJson) {
            navigator.clipboard.writeText(modal.dataset.rawJson).then(() => {
                showModalStatus("dataModalStatus", "Data copied to clipboard!");
            }).catch(err => {
                console.error("Failed to copy text: ", err);
                showModalStatus("dataModalStatus", "Failed to copy data. See console.", true);
            });
        } else {
            showModalStatus("dataModalStatus", "Clipboard API not available or no data to copy.", true);
        }
    });

    modalSaveBtn.addEventListener("click", () => {
        const jsonDataString = modal.dataset.rawJson;
        const filename = modal.dataset.filename;
        if (jsonDataString && filename) {
            const blob = new Blob([jsonDataString], { type: "application/json;charset=utf-8" });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.setAttribute('href', url);
            link.setAttribute('download', filename);
            link.style.visibility = 'hidden';
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
        } else {
            alert("No data available to save.");
        }
    });

    document.getElementById("dumpState").addEventListener("click", () => {
        var state = getCommittedStateString();
        if (state !== null) {
            try {
                const parsedState = JSON.parse(state);
                const prettyState = JSON.stringify(parsedState, null, 2);
                const gamename = window.localStorage.getItem("gamename") || "game";
                showModal("Game State", prettyState, `${gamename}-state`);
            } catch (e) {
                console.error("Error parsing state JSON:", e);
                alert("Could not parse game state JSON.");
            }
        } else {
            alert("No game state available to dump.");
        }
    });

    document.getElementById("dumpMoves").addEventListener("click", () => {
        var state = window.localStorage.getItem("state");
        if (state !== null) {
            var gamename = window.localStorage.getItem("gamename");
            var game = APGames.GameFactory(gamename, state);
            if (typeof game.moves === 'function') {
                try {
                    let moves;
                    const seat = getActiveSeat(game);
                    if (gameIsSimultaneous(game, gamename)) {
                        try {
                            moves = game.moves(seat);
                        } catch {
                            moves = game.moves();
                        }
                    } else {
                        moves = game.moves();
                    }
                    const prettyMoves = JSON.stringify({
                        perspectiveSeat: gameIsSimultaneous(game, gamename) ? seat : undefined,
                        currentPlayer: game.currplayer,
                        availableMoves: moves,
                    }, null, 2);
                    showModal("Available Moves", prettyMoves, `${gamename}-moves`);
                } catch (e) {
                    console.error("Error getting or stringifying moves:", e);
                    alert("Could not get or format available moves.");
                }
            } else {
                alert("This game doesn't support listing moves.");
                return;
            }
        } else {
            alert("No game loaded to dump moves from.");
        }
    });

    document.getElementById("dumpRenderRep").addEventListener("click", () => {
        if (currentRenderRep !== null) {
            try {
                const prettyRender = JSON.stringify(currentRenderRep, null, 2);
                const gamename = window.localStorage.getItem("gamename") || "game";
                showModal("APRenderRep", prettyRender, `${gamename}-render`);
            } catch (e) {
                console.error("Error stringifying render rep:", e);
                alert("Could not format render data.");
            }
        } else {
            alert("No render data available to dump.");
        }
    });

    const launchBtn = document.getElementById('launch');
    const moveBtn = document.getElementById('moveBtn');
    const moveRandomBtn = document.getElementById('moveRandom');
    const moveClear = document.getElementById('moveClear');
    const moveEntry = document.getElementById('moveEntry');
    const moveUndo = document.getElementById('moveUndo');
    const moveRedo = document.getElementById('moveRedo');

    moveEntry?.addEventListener("input", () => {
        refreshClickStatusMessage();
    });

    document.addEventListener('keypress', function(event) {
        // Disable shortcuts if any modal is open
        const modals = document.querySelectorAll('.modal');
        for (const m of modals) {
            if (m.style.display === "block") return;
        }

        if (event.key === 'Enter') {
            event.preventDefault();
            moveBtn.click();
        } else if (event.target.matches('input')) {
        } else if (event.key === 'r' || event.key === 'R') {
            event.preventDefault();
            moveRandomBtn.click();
        } else if (event.key === 'p' || event.key === 'P') {
            event.preventDefault();
            document.getElementById("passBtn").click();
        } else if (event.key === 'c' || event.key === 'C') {
            event.preventDefault();
            moveClear.click();
        } else if (event.key === 'l' || event.key === 'L') {
            event.preventDefault();
            launchBtn.click();
        } else if (event.key === 'u' || event.key === 'U') {
            event.preventDefault();
            moveUndo.click();
        } else if (event.key === 'y' || event.key === 'Y') {
            event.preventDefault();
            moveRedo.click();
        }
    });

    const sidebar = document.querySelector('.sidebar');
    const collapseBtn = document.querySelector('.collapse-button');
    const topBar = document.querySelector('.top-bar');
    const openSidebarBtn = document.getElementById('openSidebarBtn');

    // Function to set the sidebar state
    function setSidebarState(isCollapsed) {
        if (isCollapsed) {
            sidebar.classList.add('collapsed');
            topBar.classList.add('sidebar-collapsed');
            topBar.classList.remove('sidebar-expanded');
            collapseBtn.innerHTML = '▼'; // Or use an appropriate icon/character
            collapseBtn.setAttribute('aria-label', 'Expand Sidebar');
            // Adjust position if needed, though CSS might handle this
            // collapseBtn.style.right = '-25px';
        } else {
            sidebar.classList.remove('collapsed');
            topBar.classList.remove('sidebar-collapsed');
            topBar.classList.add('sidebar-expanded');
            collapseBtn.innerHTML = '▲'; // Or use an appropriate icon/character
            collapseBtn.setAttribute('aria-label', 'Collapse Sidebar');
            // Adjust position if needed
            // collapseBtn.style.right = '-15px';
        }
        window.localStorage.setItem("sidebarCollapsed", isCollapsed);
        // Ensure the edge detection class is removed when sidebar is open
        if (!isCollapsed) {
            collapseBtn.classList.remove('show-edge');
        }
    }

    // Initial setup
    const initiallyCollapsed = window.localStorage.getItem("sidebarCollapsed") === "true";
    setSidebarState(initiallyCollapsed);

    // Event listener for the original collapse button
    collapseBtn.addEventListener('click', () => {
        const isCurrentlyCollapsed = sidebar.classList.contains('collapsed');
        setSidebarState(!isCurrentlyCollapsed); // Toggle state
    });

    openSidebarBtn.addEventListener('click', () => {
        const isCurrentlyCollapsed = sidebar.classList.contains('collapsed');
        setSidebarState(!isCurrentlyCollapsed); // Toggle state
    });

    document.getElementById("darkMode").addEventListener("click", () => {
        const isDark = window.localStorage.getItem("darkMode") === "true";
        setDarkMode(!isDark);
    });

    document.querySelectorAll('input[name="playgroundSimMode"]').forEach((radio) => {
        radio.addEventListener("change", () => {
            if (radio.checked) {
                window.localStorage.setItem(simStorage.mode, radio.value);
                const state = window.localStorage.getItem("state");
                const gamename = window.localStorage.getItem("gamename");
                if (state && gamename) {
                    const game = APGames.GameFactory(gamename, state);
                    if (radio.value === "seat") {
                        resetRoundBufferForNewPosition(game);
                    } else {
                        clearRoundBuffer();
                    }
                }
                renderGame();
            }
        });
    });

    const stripHiddenCheckbox = document.getElementById("stripHiddenOnSave");
    if (stripHiddenCheckbox) {
        stripHiddenCheckbox.addEventListener("change", () => {
            window.localStorage.setItem(
                simStorage.stripHidden,
                stripHiddenCheckbox.checked ? "true" : "false",
            );
        });
    }

    document.querySelectorAll('input[name="playgroundViewMode"]').forEach((radio) => {
        radio.addEventListener("change", () => {
            if (radio.checked) {
                setViewMode(radio.value);
                clearInterimRenderCache();
                renderGame();
            }
        });
    });

    document.getElementById("passBtn").addEventListener("click", () => {
        const moveEntry = document.getElementById("moveEntry");
        const gamename = window.localStorage.getItem("gamename");
        const partial = moveEntry.value.trim();
        if (gamename === "elOso" && partial.length === 2 && partial.indexOf("-") === -1) {
            moveEntry.value = `${partial}-pass`;
            refreshClickStatusMessage();
            return;
        }
        const state = getCommittedStateString();
        if (gamename && state && typeof APGames.GameFactory === "function") {
            const game = APGames.GameFactory(gamename, state);
            if (game && typeof game.handleClick === "function") {
                const result = game.handleClick(moveEntry.value, -1, -1, "_btn_pass");
                applyPlaygroundClickResult(game, gamename, result);
                return;
            }
        }
        moveEntry.value = "pass";
        refreshClickStatusMessage();
    });

    const frameFirst = document.getElementById("frameFirst");
    const framePrev = document.getElementById("framePrev");
    const frameNext = document.getElementById("frameNext");
    const frameLast = document.getElementById("frameLast");
    if (frameFirst) {
        frameFirst.addEventListener("click", () => goToRenderFrame(0));
    }
    if (framePrev) {
        framePrev.addEventListener("click", () => shiftRenderFrame(-1));
    }
    if (frameNext) {
        frameNext.addEventListener("click", () => shiftRenderFrame(1));
    }
    if (frameLast) {
        frameLast.addEventListener("click", () => {
            if (currentRenderFrames) {
                goToRenderFrame(currentRenderFrames.length - 1);
            }
        });
    }

    document.addEventListener("keydown", function(event) {
        if (event.key === "," && currentRenderFrames && currentRenderFrames.length > 1) {
            shiftRenderFrame(-1);
            event.preventDefault();
            return;
        }
        if (event.key === "." && currentRenderFrames && currentRenderFrames.length > 1) {
            shiftRenderFrame(1);
            event.preventDefault();
            return;
        }
        if (event.key === "Escape") {
            let closed = false;
            if (modal.style.display === "block") {
                hideModal();
                closed = true;
            }
            const customizeModal = document.getElementById("customizeModal");
            if (customizeModal && customizeModal.style.display === "block") {
                hideCustomizeModal();
                closed = true;
            }
            if (closed) {
                event.preventDefault();
            }
        }
    });

    if (window.localStorage.getItem("gamename")) {
        const savedGameName = window.localStorage.getItem("gamename");
        const savedState = window.localStorage.getItem("state");
        select.value = savedGameName;
        select.dispatchEvent(new Event('change'));

        if (window.localStorage.getItem("playerCount")) {
            currentPlayerCount = parseInt(window.localStorage.getItem("playerCount"), 10);
            const pcSelect = document.getElementById("playerCountSelect");
            if (pcSelect) {
                pcSelect.value = currentPlayerCount;
            }
        }

        if (savedState && savedGameName) {
            try {
                const game = APGames.GameFactory(savedGameName, savedState);
                const activeVariantUIDs = game.variants || [];

                Object.keys(selectedNonGroupVariants).forEach(uid => {
                    const checkbox = document.getElementById(`variant_${uid}`);
                    if (checkbox) {
                        const isActive = activeVariantUIDs.includes(uid);
                        checkbox.checked = isActive;
                        selectedNonGroupVariants[uid] = isActive;
                    }
                });

                const activeGroupVariants = {};
                activeVariantUIDs.forEach(uid => {
                    const radio = document.getElementById(`variant_${uid}`);
                    if (radio && radio.type === 'radio') {
                        activeGroupVariants[radio.name] = uid;
                    }
                });

                Object.keys(selectedGroupVariants).forEach(groupName => {
                    const activeUIDInGroup = activeGroupVariants[groupName];
                    if (activeUIDInGroup) {
                        const radioToSelect = document.getElementById(`variant_${activeUIDInGroup}`);
                        if (radioToSelect) {
                            const currentSelectedRadio = document.querySelector(`input[name="${groupName}"]:checked`);
                            if (currentSelectedRadio) {
                                currentSelectedRadio.checked = false;
                            }
                            radioToSelect.checked = true;
                            selectedGroupVariants[groupName] = activeUIDInGroup;
                        }
                    }
                });

                updateDisplayOptions(game);
                syncVariantConstraints();

            } catch (error) {
                console.error("Error restoring game state or variants/display:", error);
            }
        }

        renderGame();
    } else {
        renderGame();
    }
    };

    try {
        startPlayground();
    } catch (err) {
        console.error("Playground startup failed:", err);
    }

    const refreshPlaygroundI18n = () => {
        const gameSelect = document.getElementById("selectGame");
        if (gameSelect && gameSelect.value) {
            gameSelect.dispatchEvent(new Event("change"));
        }
        renderGame();
    };
    const onPlaygroundI18nReady = () => {
        warnIfPlaygroundLocalesMissing();
        refreshPlaygroundI18n();
        if (currentPlaygroundGame) {
            updateDisplayOptions(currentPlaygroundGame);
        }
        refreshClickStatusMessage();
    };
    whenPlaygroundLocalesReady(i18n, onPlaygroundI18nReady);
});
