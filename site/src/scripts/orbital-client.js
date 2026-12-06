// Orbital surfaces from a small pool of workers. Urgent requests (what is on screen now) go to
// the first worker, ahead of its queue; background requests (frames ahead of playback) are spread.
const size = Math.max(1, Math.min(3, (navigator.hardwareConcurrency ?? 2) - 1));
const workers = [];
const pending = new Map(); // id -> { resolve, reject }
const meshes = new Map(); // key -> mesh or promise
const MESH_LIMIT = 160;
let nextId = 0, turn = 0;

function worker(i) {
  if (!workers[i]) {
    workers[i] = new Worker(new URL("./orbital-worker.js", import.meta.url), { type: "module" });
    workers[i].onmessage = ({ data }) => {
      const p = pending.get(data.id);
      pending.delete(data.id);
      if (data.error) p.reject(new Error(data.error));
      else p.resolve(data.mesh ?? null);
    };
  }
  return workers[i];
}

const keyOf = (job) => `${job.url}#${job.track ?? ""}/${job.ibo ?? ""}:${job.sample ?? job.orbital}@${job.iso}`;

export function cached(job) {
  const hit = meshes.get(keyOf(job));
  return hit && !(hit instanceof Promise) ? hit : null;
}

// Resolves with { pos, neg }, each { vertices, normals, faces } in Å, or null if the job was cancelled.
export function orbitalMesh(job, { urgent = false } = {}) {
  const key = keyOf(job);
  const hit = meshes.get(key);
  if (hit && !(urgent && hit instanceof Promise)) return Promise.resolve(hit);
  const id = nextId++;
  const promise = new Promise((resolve, reject) => pending.set(id, { resolve, reject })).then(
    (mesh) => {
      if (mesh) {
        meshes.set(key, mesh);
        if (meshes.size > MESH_LIMIT) meshes.delete(meshes.keys().next().value);
      } else if (meshes.get(key) === promise) meshes.delete(key);
      return mesh;
    },
    (err) => {
      if (meshes.get(key) === promise) meshes.delete(key);
      throw err;
    },
  );
  if (!hit) meshes.set(key, promise);
  worker(urgent ? 0 : turn++ % size).postMessage({ ...job, url: new URL(job.url, location.href).href, id, urgent });
  return promise;
}

// Drop one owner's background work that has not started (its selection changed).
export function cancelBackground(owner) {
  workers.forEach((w) => w.postMessage({ cancel: true, owner }));
  for (const [key, hit] of meshes) if (hit instanceof Promise) meshes.delete(key);
}
