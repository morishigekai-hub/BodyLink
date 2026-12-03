// Prints how bodylink.js does on each pretend motion (for tuning; the tests check the numbers).
import { simulate, measure } from "./world.js";
import { BodySolver } from "../../web/bodylink.js";
const scenes = process.argv[2] ? process.argv[2].split(",") : ["still", "punches", "reach", "turn", "look", "cross", "mixed"];
const settings = JSON.parse(process.argv[3] || "{}");
for (const scene of scenes) {
  const sim = simulate({ scene, seconds: scene === "mixed" ? 36 : 12, seed: 3 });
  const solver = new BodySolver({ height: 1.78, handScale: 1.07, ...settings });
  const r = measure(sim, solver, { skip: 2 });
  const f = (j) => `${j.rmsCm}cm/${j.maxCm}max ${j.shakeMm}mm-shake ${j.lagMs}ms`;
  console.log(scene.padEnd(8), "ready", (r.ready * 100).toFixed(0) + "%", "seen L/R", (r.seen.left * 100).toFixed(0) + "/" + (r.seen.right * 100).toFixed(0), "swaps", r.swapFrames + "/" + r.bothFrames);
  console.log("   wrist ", f(r.wrist), "| centre", f(r.centre));
  console.log("   elbow ", f(r.elbow), "| shoulder", f(r.shoulder), "| tip", f(r.tip));
  console.log("   camYaw", (solver.cam.yaw * 57.3).toFixed(1), "mirror", solver.mirror, "gameOff", (solver.gameAlign.offset * 57.3).toFixed(1));
}
