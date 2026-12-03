// Records a pretend session (tests/sim) as the app's messages, one per line: "<seconds> <json>", for the pretend app.
import { simulate } from "../sim/world.js";
import { writeFileSync, mkdirSync } from "node:fs";
const out = process.argv[2] || "build/replay.txt";
mkdirSync(out.replace(/\/[^/]*$/, ""), { recursive: true });
const sim = simulate({ scene: process.argv[3] || "mixed", seconds: Number(process.argv[4] || 36), seed: 4 });
writeFileSync(out, sim.messages.map(({ recv, m }) => recv.toFixed(4) + " " + JSON.stringify(m)).join("\n") + "\n");
console.log("wrote", sim.messages.length, "looks to", out);
