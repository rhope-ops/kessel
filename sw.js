// Offline copy worker (caching that an update cannot break).
// Rule 1: a file enters the cache only when the SHA-256 of its bytes matches the hash in its URL (?v=) or in the
//   build's file list (index.html, #release-files). While a host serves a stale file, the page gets that file,
//   as without a worker, but it is never stored: not in the copy, and not in the browser's own cache (no-store),
//   so the first load after the host is healed gets the right file.
// Rule 2: the page (index.html) always comes from the network when the network gives one, so a refresh loads the
//   newest build. Every request of the page is its own network request; the worker only adds a stored answer.
// Rule 3: the worker starts the app from the copy only when the page request fails, and only with the one build
//   in its record, and only when every Core file of that build is stored. The record names the build of the last page
//   the worker gave to a tab; when the worker cannot be sure of that, it removes the record, so that an older
//   build does not start after a newer one ran (saved progress may be newer than an older build).
//   Each page carries its build number (<meta name="kessel-build">, from the app version). The worker tracks the active
//   build floor so unrecorded newer builds and out-of-order earlier arrivals never regress offline start, while a valid
//   server release with a different manifest hash (including a legitimate rollback) replaces the record and updates the
//   floor cleanly.
// Rule 4: large/lazy data files (questions-B1..B5.json, scholar-B1..B5.json, glossary.json and source-links.json) are
//   optional and stored on demand or via 'fill-all'; a build is whole for offline start once its Core files are stored.
// Rule 5: a new worker waits; it takes over only when a page starts and tells it to ('activate' message), not as soon
//   as it is installed. It then serves every open tab of this scope, as the worker before it did.
// Storage that fails never holds a request, and storage that does not answer enters a 60 s cooldown before storage is
// tried again; during cooldown every request goes to the network.
// This file has no build-specific text: a release changes index.html, not this worker.
// Inputs: fetch and message events from the page, and the page's own file list (index.html, #release-files).
// Outputs: responses to those fetches (from the network, or from the stored copy when the page request fails)
// and a stored record of the last build. Run: the browser loads it as the offline
// worker (app.mjs registers ./sw.js).
// Network: only the site's own files, in this worker's scope (the page and the files its list names).
// Writes: the browser's Cache Storage, in two caches (kessel-assets-1 for files and kessel-release-1 for the build record and the build-number floor).
// Credentials: none.
// FILL_WORKERS = 6 matches the typical browser per-origin parallel connection limit without saturating page fetches.
const ASSETS = 'kessel-assets-1', META = 'kessel-release-1', STORAGE_MS = 3500, DEAD_COOLDOWN_MS = 60_000, FILL_WORKERS = 6;
const scope = self.registration.scope;
// Turn bytes into a lower-case hex string.
const hex = buffer => [...new Uint8Array(buffer)].map(b => b.toString(16).padStart(2, '0')).join('');
// The SHA-256 of the bytes, as a hex string.
const digest = async buffer => hex(await crypto.subtle.digest('SHA-256', buffer));
// Large/lazy data files stored on demand or via 'fill-all', not required for first-load offline start (rule 4).
const isOptional = name => name === 'source-links.json' || name === 'glossary.json' || /^(?:questions|scholar)-B[1-9]\d*\.json$/.test(name);
// Core files required for offline start: every listed file except optional data files.
const coreEntries = files => Object.entries(files).filter(([name]) => !isOptional(name));
// Optional files cached on demand or via 'fill-all'.
const optionalEntries = files => Object.entries(files).filter(([name]) => isOptional(name));
// The cache key of a file: its address in the scope with the hash as the ?v= tag.
const keyUrl = (name, hash) => `${scope}${name}?v=${hash}`;
// True when the value is a file list {name: 12-character hash} that includes app.mjs and has only safe names and hashes.
const validFiles = files => !!files && typeof files === 'object' && !!files['app.mjs'] &&
  Object.entries(files).every(([name, hash]) => /^[\w.-]+$/.test(name) && /^[0-9a-f]{12}$/.test(hash));
// True when two file lists hold the same names and hashes.
const sameFiles = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
// The build number of the page text (<meta name="kessel-build" content="N">), or 0 when the page has none or is not text (a damaged record).
const buildNumber = html => typeof html !== 'string' ? 0 : Number(html.match(/<meta name="kessel-build" content="(\d{1,15})">/)?.[1] ?? 0);
// Read the file list from the page text (the #release-files script); null when it is missing or not valid.
function listedFiles(html) {
  const found = html.match(/<script type="application\/json" id="release-files">(.*?)<\/script>/s);
  try { const files = JSON.parse(found[1]); return validFiles(files) ? files : null; } catch { return null; }
}

// Storage that did not answer enters a 60 s cooldown so one slow wake-up does not disable offline mode permanently.
let deadUntil = 0;
// True while storage is in cooldown after a timeout.
const isDead = () => Date.now() < deadUntil;
// {value} when the step ends in time, {failed: true} when it rejects, {late: true} when it does not answer.
async function timed(step, ms = STORAGE_MS) {
  let timer;
  const late = new Promise(resolve => { timer = setTimeout(() => resolve({ late: true }), ms); });
  const result = await Promise.race([Promise.resolve(step).then(value => ({ value }), () => ({ failed: true })), late]);
  clearTimeout(timer);
  if (result.late) deadUntil = Date.now() + DEAD_COOLDOWN_MS;
  return result;
}

// The record: {seen: {id, files, html, complete}, previous: file list of the whole build before it, kept for a
// tab that is still open on it}.
async function readRecord() {
  const hit = await (await caches.open(META)).match(`${scope}release`);
  try { return hit ? await hit.json() : null; } catch { return null; }
}
// Read-change-write steps on the record run one at a time (all tabs share this worker). A step that started
// before the record was removed does not write it back.
let turn = Promise.resolve(), epoch = 0;
// "Last" in rule 3 is the order in which page answers reach the worker; its own steps (hashing, storage) never
// reorder them. Each page answer gets the next number when it arrives, and the record never goes back to an earlier
// one, whichever hash finishes first. A removal of the record takes a number too, so a page that arrived before the
// removal cannot write the record back after it.
let arrivals = 0, newest = 0;
// Give the next arrival number to a page answer that skips the recording, so older arrivals cannot write the record later.
const passed = () => { newest = ++arrivals; };
// Run a step after the earlier steps on the record, one at a time; a failed step does not stop the next one.
const inTurn = step => { const run = turn.then(step, step); turn = run.catch(() => {}); return run; };
// Write the record unless the record was removed since the step started (its epoch changed); true when written.
async function writeRecord(record, started) {
  if (started !== epoch) return false;
  await (await caches.open(META)).put(`${scope}release`, new Response(JSON.stringify(record), { headers: { 'content-type': 'application/json' } }));
  return true;
}
// Only this scope's record: another copy of the app on the same origin keeps its own.
// The removal waits its turn, so a write that is already on its way cannot land after it.
// The floor first takes the build of the record that goes, so a removal never lowers it (a record from an older worker
// is the only trace of its build); a floor that cannot be stored still rises in memory.
const dropRecord = () => {
  epoch++;
  return inTurn(async () => {
    const record = await readRecord().catch(() => null);
    await raiseFloor(buildNumber(record?.seen?.html ?? '')).catch(() => {});
    return (await caches.open(META)).delete(`${scope}release`);
  });
};
// The floor: the active build floor (rule 3). Raised in memory for every page given to a tab and for a staging tab,
// and stored in its own entry so an unrecorded newer page never lets an older cached record start offline. A valid
// server release with a different manifest hash (including a legitimate rollback) updates the floor cleanly via setFloor.
let seenFloor = 0;
// The floor: the highest of the one in memory, the stored one and the build of the current record's page (a record
// that an older worker wrote came with no stored floor).
async function readFloor() {
  const hit = await (await caches.open(META)).match(`${scope}floor`);
  let stored = 0;
  try { const value = hit ? Number((await hit.json()).build) : 0; stored = Number.isFinite(value) ? value : 0; } catch { /* 0 */ }
  const record = await readRecord().catch(() => null);
  return Math.max(seenFloor, stored, buildNumber(record?.seen?.html ?? ''));
}
// Raise the floor to this build number (never lower it). Rejects when the stored entry cannot be written.
async function raiseFloor(build) {
  seenFloor = Math.max(seenFloor, build);
  const hit = await (await caches.open(META)).match(`${scope}floor`);
  let stored = 0;
  try { stored = hit ? Number((await hit.json()).build) || 0 : 0; } catch { /* 0 */ }
  if (build > stored) await (await caches.open(META)).put(`${scope}floor`, new Response(JSON.stringify({ build }), { headers: { 'content-type': 'application/json' } }));
}
// Set the floor to a newly recorded build (supports legitimate rollbacks with a valid new manifest hash).
async function setFloor(build) {
  seenFloor = build;
  const meta = await caches.open(META);
  if (build > 0) await meta.put(`${scope}floor`, new Response(JSON.stringify({ build }), { headers: { 'content-type': 'application/json' } }));
  else await meta.delete(`${scope}floor`);
}
// Delete stored files of this scope that are in neither the recorded build nor the one before it.
async function prune(record) {
  const keep = new Set([record.seen.files, record.previous || {}].flatMap(files => Object.entries(files)).map(([name, hash]) => keyUrl(name, hash)));
  const assets = await caches.open(ASSETS);
  await Promise.all((await assets.keys()).filter(request => request.url.startsWith(scope) && !keep.has(request.url)).map(request => assets.delete(request)));
}
// Stores the body only when its hash starts with the expected value. Returns true when stored.
async function storeVerified(name, hash, response) {
  if (!response.ok) return false;
  const body = await response.arrayBuffer();
  if (!(await digest(body)).startsWith(hash)) return false;
  await storeBody(name, hash, body, response);
  return true;
}
// Store bytes whose hash was already checked, with the content type of the response they came from.
async function storeBody(name, hash, body, response) {
  const type = response.headers.get('content-type');
  await (await caches.open(ASSETS)).put(keyUrl(name, hash), new Response(body, { headers: type ? { 'content-type': type } : {} }));
}
// True when the file with this hash is already stored.
const isStored = async (name, hash) => !!(await (await caches.open(ASSETS)).match(keyUrl(name, hash)));
/**
 * Record the build that this page text names; the caller gives this page to a tab. A page that arrived before one
 * already recorded leaves the record alone. Rejects when the record cannot be written.
 * @param {string} html the page text.
 * @param {number} arrival the number the page answer got when it reached the worker.
 * @returns {Promise<{id: string, files: object}|null>} the build, or null when the text names no build.
 */
async function note(html, arrival, startedEpoch = epoch) {
  const files = listedFiles(html);
  if (!files) return null;
  const id = (await digest(new TextEncoder().encode(html))).slice(0, 16);
  const build = buildNumber(html);
  await inTurn(async () => {
    if (arrival < newest || startedEpoch !== epoch) return void await raiseFloor(build); // Not recorded, but a tab got it: the floor still rises.
    newest = arrival;
    const started = epoch, record = await readRecord();
    // Same page: only the floor can rise; a floor that cannot be stored never removes this valid record.
    // A damaged record (page text that is not text) of the same page is written again, so it is repaired.
    if (record?.seen?.id === id && typeof record.seen.html === 'string') return void await raiseFloor(build).catch(() => {});
    if (started !== epoch) return; // Record was removed while waiting; do not overwrite.
    await setFloor(build); // First: a failed write here rejects, and the caller then removes the record.
    const next = { seen: { id, files, html, complete: false }, previous: record?.seen?.complete ? record.seen.files : record?.previous || {} };
    if (await writeRecord(next, started)) await prune(next); // Files of builds that never became whole do not pile up.
  });
  return { id, files };
}
/**
 * Fetch and store each missing file in entries using a bounded worker pool.
 * @param {Array<[string, string]>} entries pairs of file name and expected 12-char hash.
 * @returns {Promise<void>} resolves when all workers finish.
 */
async function fillEntries(entries) {
  let next = 0;
  // Pull entries until exhausted or storage enters cooldown.
  const run = async () => {
    while (next < entries.length) {
      if (isDead()) return;
      const [name, hash] = entries[next++];
      try { if (!(await isStored(name, hash))) await storeVerified(name, hash, await fetch(keyUrl(name, hash), { cache: 'no-cache' })); } catch { /* counted below */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(FILL_WORKERS, entries.length) }, run));
}
/**
 * Compute the current offline readiness status for the recorded build.
 * @param {object|null} record the release record, or null.
 * @returns {Promise<object>} status payload with type, coreReady, fullReady, stored, and total.
 */
async function offlineStatus(record) {
  const empty = { type: 'offline-status', coreReady: false, fullReady: false, stored: 0, total: 0 };
  if (isDead() || !record?.seen?.files) return empty;
  try {
    const assets = await caches.open(ASSETS);
    const cached = new Set((await assets.keys()).map(request => request.url));
    const core = coreEntries(record.seen.files), opt = optionalEntries(record.seen.files);
    const coreStored = core.filter(([name, hash]) => cached.has(keyUrl(name, hash))).length;
    const optStored = opt.filter(([name, hash]) => cached.has(keyUrl(name, hash))).length;
    const coreReady = core.length > 0 && coreStored === core.length && !!record.seen.complete;
    const fullReady = coreReady && optStored === opt.length;
    return { type: 'offline-status', coreReady, fullReady, stored: coreStored + optStored, total: core.length + opt.length };
  } catch { return empty; }
}
// Broadcast the current offline readiness status to all controlled clients.
async function broadcastStatus(record) {
  const status = await offlineStatus(record);
  const clients = await self.clients.matchAll?.() ?? [];
  for (const client of clients) client.postMessage(status);
  return status;
}
/**
 * Store each missing Core file of the recorded build using a worker pool, then mark the build whole or not whole.
 * Safe to run again: it restores any Core file that went missing and notifies controlled clients when ready.
 * @param {{id: string, files: object}|null} build the build to complete.
 * @returns {Promise<boolean>} true when every Core file of the build is stored.
 */
async function fill(build) {
  if (!build) return false;
  const core = coreEntries(build.files);
  await fillEntries(core);
  const result = await inTurn(async () => {
    const started = epoch, record = await readRecord();
    if (record?.seen?.id !== build.id) return { whole: false, record: null }; // Another build was recorded while this one was loading.
    let whole = true;
    for (const [name, hash] of core) if (!(await isStored(name, hash))) whole = false;
    const updated = { ...record, seen: { ...record.seen, complete: whole } };
    if (record.seen.complete !== whole && !(await writeRecord(updated, started))) return { whole: false, record: null };
    if (whole) await prune(updated);
    return { whole, record: updated };
  });
  if (result.whole && result.record) await broadcastStatus(result.record).catch(() => {});
  return result.whole;
}
/**
 * Store all Core and Optional files of the recorded build, then broadcast the updated offline status.
 * @param {{id: string, files: object}|null} build the build to fill completely.
 * @returns {Promise<{type: string, coreReady: boolean, fullReady: boolean, stored: number, total: number}>} updated status.
 */
async function fillAll(build) {
  if (!build) return broadcastStatus(null).catch(() => offlineStatus(null));
  await fill(build);
  await fillEntries(optionalEntries(build.files));
  const record = await readRecord().catch(() => null);
  return broadcastStatus(record).catch(() => offlineStatus(null));
}

/**
 * Answer a page request: from the network when it gives a page (and record that build first), else from the recorded
 * copy when the build is whole.
 * @param {FetchEvent} event the fetch event.
 * @param {function} settle ends the event's waitUntil, with background work or with nothing.
 * @returns {Promise<Response>} the response.
 */
async function page(event, settle) {
  const startedEpoch = epoch;
  let response = null, error = null;
  try { response = await fetch(event.request.url, { cache: 'no-cache' }); } catch (failure) { error = failure; }
  const arrival = ++arrivals;
  if (response?.redirected) { settle(); return fetch(event.request); } // The browser follows a redirect itself.
  if (response?.ok) {
    // Before a tab gets this page, the record must name its build (rule 3). If that fails, the record goes.
    // The page text is read outside the storage time limit: a slow network is not a storage fault.
    let html = null;
    try { html = await response.clone().text(); } catch { /* handled as not recorded */ }
    if (html !== null) seenFloor = Math.max(seenFloor, buildNumber(html)); // The tab gets this page in every case.
    const noted = isDead() || html === null ? { failed: true } : await timed(note(html, arrival, startedEpoch), STORAGE_MS * 2);
    if (noted.value) settle(fill(noted.value).catch(() => false));
    // Not recorded. A page with no file list at all (a network sign-in page) leaves the record alone.
    else if (noted.value === null && !/id="release-files"/.test(html)) settle();
    else { passed(); const dropping = dropRecord().catch(() => {}); await timed(dropping); settle(dropping); }
    return response;
  }
  settle();
  // Only a whole record whose build is not below the floor (a newer build that ran is never undercut, rule 3).
  const record = isDead() ? null : (await timed((async () => {
    const found = await readRecord();
    // The build number comes from the stored page text: a record that an older worker wrote has no build field.
    return found?.seen?.complete && typeof found.seen.html === 'string' && buildNumber(found.seen.html) >= await readFloor() ? found : null;
  })())).value;
  if (record) return new Response(record.seen.html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  if (error) throw error;
  return response;
}
/**
 * Answer a request for a file: from the stored copy when its hash is known and stored, else from the network (and store
 * it when its bytes match the hash).
 * @param {FetchEvent} event the fetch event.
 * @param {function} settle ends the event's waitUntil, with background work or with nothing.
 * @param {string} name the file name.
 * @param {string|null} tag the ?v= hash on the request, or null.
 * @returns {Promise<Response>} the response.
 */
async function asset(event, settle, name, tag) {
  // An untagged request (a font, the badge) is answered from the copy only when the recorded build is whole.
  const found = await timed((async () => {
    let hash = tag;
    if (!hash) { const seen = (await readRecord())?.seen; hash = seen?.complete ? seen.files[name] : null; }
    return { hash, hit: hash ? await (await caches.open(ASSETS)).match(keyUrl(name, hash)) : null };
  })());
  if (found.value?.hit) { settle(); return found.value.hit; }
  if (!found.value?.hash) { settle(); return fetch(event.request); }
  let response;
  try { response = await fetch(event.request.url, { cache: 'no-cache' }); } catch (failure) { settle(); throw failure; }
  if (!response.ok) { settle(); return response; }
  let body;
  try { body = await response.clone().arrayBuffer(); } catch { settle(); return response; } // The page gets the same failure.
  let match = false;
  try { match = (await digest(body)).startsWith(found.value.hash); } catch { /* not checked: handled as stale */ }
  if (match) { settle(storeBody(name, found.value.hash, body, response).catch(() => false)); return response; }
  settle();
  // A stale file (rule 1): the page gets it once, marked no-store, so the browser does not keep it under the new hash.
  // Header names come in lower case. The body is already decoded, so its old encoding and length do not apply.
  const { 'content-encoding': _encoding, 'content-length': _length, ...kept } = Object.fromEntries(response.headers);
  const empty = response.status === 204 || response.status === 205; // These statuses cannot carry a body.
  return new Response(empty ? null : body, { status: response.status, statusText: response.statusText, headers: { ...kept, 'cache-control': 'no-store' } });
}

// No skipWaiting on install: a new worker waits until a page starts and sends 'activate' (rule 5).
self.addEventListener('activate', event => event.waitUntil((async () => {
  // Remove only this app's older caches; other apps on the same origin keep theirs.
  const names = await caches.keys();
  await Promise.allSettled(names.filter(name => name.startsWith('kessel-') && name !== ASSETS && name !== META).map(name => caches.delete(name)));
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  const name = url.pathname.slice(new URL(scope).pathname.length), navigation = request.mode === 'navigate';
  if (isDead()) { // A page that the network gives now is not recorded, so the record must not outlive it.
    if (navigation && (name === '' || name === 'index.html')) event.respondWith(fetch(request).then(response => {
      if (response.ok) { passed(); event.waitUntil(dropRecord().catch(() => {})); }
      return response;
    }));
    return;
  }
  if (navigation ? name !== '' && name !== 'index.html'
    // The recovery page and the worker itself always come from the network.
    : !/^[\w.-]+$/.test(name) || name === 'refresh.html' || name === 'sw.js' || name === 'index.html') return;
  const tag = url.searchParams.get('v');
  if (!navigation && tag !== null && !/^[0-9a-f]{12}$/.test(tag)) return;
  let settle;
  event.waitUntil(new Promise(resolve => { settle = resolve; }));
  event.respondWith(navigation ? page(event, settle) : asset(event, settle, name, tag));
});
// Messages from the page.
// 'activate' (sent to a waiting worker when a page starts): this worker takes over now (rule 5).
// 'offline-status': reply with { type, coreReady, fullReady, stored, total } (even during storage cooldown).
// 'fill' (the network returned, the tab is shown again): complete or repair Core files of the recorded build.
// 'fill-all': store all Core and Optional files of the recorded build and broadcast the updated offline status.
// 'stage' with the file list the tab runs (the tab started without this worker: first visit, after the recovery
//   page, or a reload that went past the worker): record that build when the host's page still names it;
//   otherwise the worker cannot describe what the tab runs, and the record goes.
/**
 * Handle messages from controlled pages ('activate', 'offline-status', 'fill', 'fill-all', 'stage').
 * @param {ExtendableMessageEvent} event the message event from a client.
 */
function handleMessage(event) {
  const data = event.data;
  if (data?.type === 'activate') { event.waitUntil(self.skipWaiting()); return; }
  if (data?.type === 'offline-status') {
    event.waitUntil((async () => {
      const record = isDead() ? null : await readRecord().catch(() => null);
      const status = await offlineStatus(record);
      if (event.ports?.[0]) event.ports[0].postMessage(status);
      else if (event.source?.postMessage) event.source.postMessage(status);
    })());
    return;
  }
  if (data?.type === 'fill-all') {
    event.waitUntil((async () => {
      const record = isDead() ? null : await readRecord().catch(() => null);
      const status = await fillAll(isDead() ? null : record?.seen).catch(() => broadcastStatus(null).catch(() => offlineStatus(null)));
      if (event.ports?.[0]) event.ports[0].postMessage(status);
    })());
    return;
  }
  if (isDead() || (data?.type !== 'fill' && data?.type !== 'stage')) return;
  event.waitUntil((async () => {
    try {
      const record = await readRecord();
      if (data.type === 'fill') { await fill(record?.seen); return; }
      if (!validFiles(data.files)) return;
      const tabBuild = Number.isSafeInteger(data.build) && data.build > 0 ? data.build : 0;
      seenFloor = Math.max(seenFloor, tabBuild); // The build this tab runs, before anything else.
      await inTurn(() => raiseFloor(tabBuild)).catch(() => {});
      if (record?.seen && typeof record.seen.html === 'string' && sameFiles(record.seen.files, data.files)) { await fill(record.seen); return; }
      passed(); await dropRecord(); // First: the record does not name what this tab runs.
      let html = null, arrival = 0;
      try { const response = await fetch(scope, { cache: 'no-cache' }); arrival = ++arrivals; if (response.ok && !response.redirected) html = await response.text(); } catch { /* below */ }
      const files = html && listedFiles(html);
      if (files && sameFiles(files, data.files)) await fill(await note(html, arrival));
    } catch { passed(); try { await dropRecord(); } catch { /* storage unavailable */ } }
  })());
}
self.addEventListener('message', handleMessage);
