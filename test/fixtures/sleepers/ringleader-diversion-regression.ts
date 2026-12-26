import type { BoardAgent } from "../../../src/games/sleepers/agents.js";

/** Board after recruit@a2, currplayer 2 (before wake@f8 ply). */
export const beforeRingleaderPlyBoard = new Map<string, BoardAgent>([
    ["e5", { uid: "1/immigration/1", owner: 1, faceUp: false }],
    ["e7", { uid: "2/scientist/0", owner: 2, type: "scientist", faceUp: false }],
    ["f4", { uid: "1/scientist/2", owner: 1, faceUp: false }],
    ["f6", { uid: "2/scientist/5", owner: 2, type: "scientist", faceUp: false }],
    ["g4", { uid: "1/scientist/4", owner: 1, faceUp: false }],
    ["f5", { uid: "2/militia/0", owner: 2, type: "militia", faceUp: true }],
    ["e6", { uid: "1/militia/4", owner: 1, faceUp: false }],
    ["e4", { uid: "1/scientist/3", owner: 1, faceUp: false }],
    ["d3", { uid: "2/police/0", owner: 2, type: "police", faceUp: false }],
    ["h4", { uid: "1/disguise/1", owner: 1, faceUp: false }],
    ["e8", { uid: "2/informant/1", owner: 2, type: "informant", faceUp: false }],
    ["d6", { uid: "1/police/0", owner: 1, faceUp: false }],
    ["d8", { uid: "2/diversion/1", owner: 2, type: "diversion", faceUp: false }],
    ["f3", { uid: "1/ringleader/0", owner: 1, faceUp: false }],
    ["f7", { uid: "2/disguise/1", owner: 2, type: "disguise", faceUp: false }],
    ["b2", { uid: "1/militia/1", owner: 1, faceUp: false }],
    ["d7", { uid: "2/scientist/4", owner: 2, type: "scientist", faceUp: false }],
    ["g3", { uid: "1/diversion/1", owner: 1, faceUp: false }],
    ["f8", { uid: "2/ringleader/1", owner: 2, type: "ringleader", faceUp: false }],
    ["a2", { uid: "1/militia/2", owner: 1, faceUp: false }],
]);