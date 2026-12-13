import { join } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { renderEsp } from "../site/public/vendor/reshiki-headless-0.18.0/src/index.js";

const [, , dir, out] = process.argv;
const cube = (file: string) => readFileSync(join(dir, file));
const { svg } = await renderEsp(cube("density.cube"), cube("esp.cube"), { iso: 0.002, rangeEhPerE: 0.02 });
writeFileSync(out, svg);
