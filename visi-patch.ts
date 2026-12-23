// Small changes to visi-react (MIT, github.com/joshkim456/visi) made as it is built:
// dark shiny eyes and pink cheeks, so the face reads on a white body, a round
// marshmallow figure of Baymax's own, and a
// few hooks: one hands out each frame's numbers, so the bow can sit on the head,
// and two let src/emotion.ts move the eyes and stretch the face.
// Every change must find its place, or the build stops and says so.
import { createHash } from "node:crypto";
import type { Plugin } from "vite";

type Change = [find: string, put: string];

const SHADER: Change[] = [
  ["uniform vec2 uGaze; ", "uniform vec3 uShine;     // the glints in the eyes: shift across and up as shares of the eye, and size\nuniform vec2 uGaze; "],
  [
    `      headColor = mix(headColor, vec3(1.0), clamp(glow * 0.75, 0.0, 1.0));
      headColor = mix(headColor, vec3(1.0), core);`,
    `      // Cheeks: a soft pink oval below and outside each eye.
      vec2 cheekL = (spun.xy / eyeScale - eyeLeft - uHead.x * vec2(-0.16, -0.27)) / (uHead.x * vec2(0.2, 0.125));
      vec2 cheekR = (spun.xy / eyeScale - eyeRight - uHead.x * vec2(0.16, -0.27)) / (uHead.x * vec2(0.2, 0.125));
      float blush = exp(-dot(cheekL, cheekL)) + exp(-dot(cheekR, cheekR));
      headColor = mix(headColor, vec3(1.0, 0.45, 0.6), clamp(0.62 * blush * facing, 0.0, 1.0));
      headColor = mix(headColor, vec3(0.17, 0.1, 0.15), core);
      // A big and a small glint in each eye, gone while it is shut.
      vec2 own = uEye.zw * uEyeSize * uEyeForm.xy;
      float bead = min(own.x, own.y);
      vec2 gl = spun.xy / eyeScale - eyeLeft;
      vec2 gr = spun.xy / eyeScale - eyeRight;
      vec2 big = (vec2(-0.3, 0.34) + uShine.xy) * own;
      vec2 tiny = (vec2(0.32, -0.3) + 0.6 * uShine.xy) * own;
      bead *= uShine.z;
      float glint = max(
        smoothstep(0.7, 1.0, uOpen.x) * max(1.0 - smoothstep(-aa, aa, length(gl - big) - 0.32 * bead), 0.8 - 0.8 * smoothstep(-aa, aa, length(gl - tiny) - 0.15 * bead)),
        smoothstep(0.7, 1.0, uOpen.y) * max(1.0 - smoothstep(-aa, aa, length(gr - big) - 0.32 * bead), 0.8 - 0.8 * smoothstep(-aa, aa, length(gr - tiny) - 0.15 * bead)));
      headColor = mix(headColor, vec3(1.0), glint * core * smoothstep(0.1, 0.5, uLids.z));`,
  ],
  ["      float glow = max(left.y, right.y) * uGlow * facing;\n", ""],
  // A big smile pushes the lower lids up in a curve, so the eyes turn into happy arches.
  [
    "  float blend = 0.25 * min(own.x, rise);",
    "  lower += rise * 0.62 * (1.0 - out_ * out_) * (1.0 - smoothstep(0.1, 0.5, uLids.z)) * awake;\n  float blend = 0.25 * min(own.x, rise);",
  ],
  // The crown stays solid white, and the head turns pink towards its outline, so it looks round and puffy.
  ["headAlpha *= 1.0 - 0.45 * (1.0 - rooted)", "headColor = mix(headColor, vec3(0.97, 0.76, 0.85), 0.6 * rim * rim);\n    headAlpha *= 1.0 - 0.12 * (1.0 - rooted)"],
  // The same for the body, with a soft shadow under the chin.
  [
    "  return vec4(bodyColor * bodyAlpha, bodyAlpha);",
    `  float puff = exp(min(bd, 0.0) / 0.03);
  float under = 1.0 - smoothstep(0.85, 1.4, length((p - headAt.xy) / uHead.xy));
  bodyColor = mix(bodyColor, vec3(0.97, 0.76, 0.85), clamp(0.5 * puff + 0.75 * under, 0.0, 1.0) * (1.0 - rise));
  return vec4(bodyColor * bodyAlpha, bodyAlpha);`,
  ],
];

// Baymax's own figure, "marshmallow": a wide round head on a small soft body.
const HEADS: Change[] = [
  [
    "export const HEADS = {\n",
    `export const HEADS = {
    puff: head({ name: "Puff", half: 0.15, wide: 0.182, mid: -0.18, low: 2.25, high: 2.05, depth: DEPTH, pivot: -0.38, eyes: { fx: 0.46, fy: -0.13, w: 0.056, h: 0.07, tilt: 0, pill: 0, swing: 0 } }),
`,
  ],
];
const BODIES: Change[] = [
  [
    "export const BODIES = {\n",
    `export const BODIES = {
    marshmallow: body("Marshmallow", [[0, 0.055], [0.02, 0.075], [0.06, 0.165], [0.14, 0.235], [0.28, 0.275], [0.45, 0.285], [0.7, 0.27]]),
`,
  ],
];
const FIGURES: Change[] = [["export const FIGURES = {\n", `export const FIGURES = {\n    marshmallow: { head: "puff", body: "marshmallow", sink: 0.035 },\n`]];

// The resting smile leaves the eyes round, a big one makes arches, and the pastels vary and drift less, so they stay pink.
const FEELINGS: Change[] = [
  ["        lidBottom: 0.3,\n        lidBottomLean: 0.2,\n        headWide: 1.05,\n", "        lidBottom: 0.85,\n        lidBottomLean: 0,\n        headWide: 1.05,\n"],
  ["        lidBottom: 0.05,\n        lidBottomLean: 0.3,\n        headWide: 1.1,\n", "        lidBottom: 0.1,\n        lidBottomLean: 0,\n        headWide: 1.1,\n"],
  ["const PATCH_SHADE = [0, 0.12, 0.12, -0.04, 0, 0.1, -0.08, 0.06, -0.06, 0];", "const PATCH_SHADE = [0, 0.04, 0.04, -0.01, 0, 0.03, -0.01, 0.02, -0.01, 0];"],
];
const DATA: Change[] = [["export const DRIFT = { swing: 24,", "export const DRIFT = { swing: 9,"]];

const RENDER: Change[] = [
  // Thinking, listening and working turn the colours a little, towards lilac and never to yellow.
  ["DRIFT.swing, ramp, feel.hue)", "DRIFT.swing, ramp, -0.35 * Math.abs(feel.hue))"],
  ["DRIFT.swing, body, feel.hue)", "DRIFT.swing, body, -0.35 * Math.abs(feel.hue))"],
  [
    `        program.set("uRes", width, height);\n`,
    `        program.set("uShine", ...(canvas.beforeVisiFrame?.(visi.state, dt, made?.live.voice ?? null) ?? [0, 0, 1]));
        program.set("uRes", width, height);\n`,
  ],
  [
    "    const program = createProgram(gl);\n",
    `    const program = createProgram(gl);
    const pose = {};
    const setUniform = program.set;
    program.set = (name, ...given) => {
        const values = canvas.adjustVisi?.(name, given) ?? given;
        pose[name] = values;
        setUniform(name, ...values);
    };
`,
  ],
  ["        gl.drawArrays(gl.TRIANGLES, 0, 3);\n", "        gl.drawArrays(gl.TRIANGLES, 0, 3);\n        canvas.onVisiFrame?.(pose, dt);\n"],
];

const FILES: Record<string, Change[]> = {
  "shader/shader.js": SHADER,
  "render.js": RENDER,
  "parts/heads.js": HEADS,
  "parts/bodies.js": BODIES,
  "parts/figure.js": FIGURES,
  "feelings.js": FEELINGS,
  "data.js": DATA,
};

const version = createHash("sha1").update(JSON.stringify(FILES)).digest("hex").slice(0, 10);

function apply(code: string, changes: Change[], file: string) {
  for (const [find, put] of changes) {
    if (code.split(find).length !== 2) throw new Error(`visi-patch: could not find its place in ${file}. Was visi-react updated? Looked for: ${find.trim().slice(0, 70)}`);
    code = code.replace(find, () => put);
  }
  return code;
}

export function visiPatch(): Plugin {
  return {
    name: "baymax-visi-patch",
    enforce: "pre",
    // Served file by file in dev, so the changes below reach it.
    // The version changes with the changes, or the browser keeps using its old copy.
    config: () => ({ optimizeDeps: { exclude: ["visi-react", `visi-patch-${version}`] } }),
    transform(code, id) {
      const file = id.split("?")[0].replace(/\\/g, "/");
      const changes = Object.entries(FILES).find(([name]) => file.endsWith(`visi-react/dist/core/${name}`))?.[1];
      if (changes) return { code: apply(code, changes, file), map: null };
    },
  };
}
