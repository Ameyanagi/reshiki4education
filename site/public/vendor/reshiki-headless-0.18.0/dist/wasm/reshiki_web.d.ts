/* tslint:disable */
/* eslint-disable */

/**
 * A native drawing and the warnings reported while importing it.
 */
export class ReadResult {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    drawing: string;
    warnings: string[];
}

/**
 * One calculation's molecule and orbitals, with their meshes: the headless
 * package's scenes ([`orbital_scene::Scene`]). The JavaScript wrapper keeps
 * them in the rendering worker and passes requests as JSON.
 */
export class Scene {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Build a path's next orbital sample, up to `ahead` samples past the
     * frame drawn last's, keeping those within `keep`;
     * [`orbital_scene::Progress`] as JSON.
     */
    build(ahead: number, keep: number): string;
    /**
     * [`orbital_scene::Info`] as JSON.
     */
    info(): string;
    /**
     * The SVG at a JSON [`orbital_scene::View`].
     */
    render(view: string): string;
    /**
     * Show the orbitals of a JSON list of [`orbital_scene::Shown`].
     */
    show(shown: string): void;
}

/**
 * Add a TrueType or OpenType font (or collection) for figures and previews.
 * Text whose own font lacks a glyph, such as Japanese, falls back to it.
 * Returns how many faces it holds.
 */
export function addFont(bytes: Uint8Array): number;

/**
 * Convert `data` read as `from` into the format `to`. The formats are those of
 * [`reshiki_io::formats`]; `svg_text` is `outline` (the default) or `live`.
 */
export function convert(data: Uint8Array, from: string, to: string, svg_text_mode?: string | null): Promise<Uint8Array>;

/**
 * The standard InChI of `data` read as `format`.
 */
export function inchi(data: Uint8Array, format: string): Promise<string>;

/**
 * Open calculation `result` (by default the first with orbital
 * coefficients) of a native drawing (`rsk`) or a Molden file (`molden`) as
 * a scene.
 */
export function openScene(data: Uint8Array, format: string, result?: number | null): Scene;

/**
 * Predict one molecule's NMR shifts, serialized as the CLI's result without
 * its session revision. The JS wrapper parses this into an ordinary object.
 */
export function predictNmr(data: Uint8Array, format: string, nucleus: any): Promise<string>;

/**
 * Read `data` as `format`, keeping the native drawing and import warnings.
 */
export function read(data: Uint8Array, format: string): Promise<ReadResult>;

/**
 * Draw a density cube with an ESP cube on a fixed colour scale.
 */
export function renderEsp(density: Uint8Array, esp: Uint8Array, options: string): string;

/**
 * The editor's PNG preview of `data` read as `format`, within
 * `max_width` × `max_height` (1600 × 1000 when not given).
 */
export function renderPng(data: Uint8Array, format: string, max_width?: number | null, max_height?: number | null): Promise<Uint8Array>;

/**
 * The editor's SVG preview of `data` read as `format`; `svg_text` is
 * `outline` (the default) or `live`, `theme` `light` or `dark` (the
 * editor's dark canvas) in place of the drawing's own, and `id_prefix` the
 * prefix of its IDs (see [`scene::inline_ids`]).
 */
export function renderSvg(data: Uint8Array, format: string, svg_text_mode?: string | null, theme?: string | null, id_prefix?: string | null): Promise<string>;

/**
 * The SMILES of `data` read as `format`.
 */
export function smiles(data: Uint8Array, format: string): Promise<string>;

/**
 * Report panics on the console; the browser build aborts on them.
 */
export function start(): void;

/**
 * The ReShiki release version, shared with the application and npm package.
 */
export function version(): string;

/**
 * The exact compiled module initialized by this package, cloned into a worker
 * with independent memory by the JavaScript transport.
 */
export function workerModule(): any;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_get_readresult_drawing: (a: number, b: number) => void;
    readonly __wbg_get_readresult_warnings: (a: number, b: number) => void;
    readonly __wbg_readresult_free: (a: number, b: number) => void;
    readonly __wbg_scene_free: (a: number, b: number) => void;
    readonly __wbg_set_readresult_drawing: (a: number, b: number, c: number) => void;
    readonly __wbg_set_readresult_warnings: (a: number, b: number, c: number) => void;
    readonly addFont: (a: number, b: number, c: number) => void;
    readonly convert: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number) => number;
    readonly inchi: (a: number, b: number, c: number, d: number) => number;
    readonly openScene: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly predictNmr: (a: number, b: number, c: number, d: number, e: number) => number;
    readonly read: (a: number, b: number, c: number, d: number) => number;
    readonly renderEsp: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly renderPng: (a: number, b: number, c: number, d: number, e: number, f: number) => number;
    readonly renderSvg: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => number;
    readonly scene_build: (a: number, b: number, c: number, d: number) => void;
    readonly scene_info: (a: number, b: number) => void;
    readonly scene_render: (a: number, b: number, c: number, d: number) => void;
    readonly scene_show: (a: number, b: number, c: number, d: number) => void;
    readonly smiles: (a: number, b: number, c: number, d: number) => number;
    readonly start: () => void;
    readonly version: (a: number) => void;
    readonly workerModule: () => number;
    readonly __wasm_bindgen_func_elem_3753: (a: number, b: number, c: number, d: number) => void;
    readonly __wasm_bindgen_func_elem_3783: (a: number, b: number, c: number, d: number) => void;
    readonly __wbindgen_export: (a: number, b: number) => number;
    readonly __wbindgen_export2: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_export3: (a: number) => void;
    readonly __wbindgen_export4: (a: number, b: number) => void;
    readonly __wbindgen_export5: (a: number, b: number, c: number) => void;
    readonly __wbindgen_add_to_stack_pointer: (a: number) => number;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
