/* The editor.

   `content` has exactly the shape of window.MEMORIM in content.js. Photos are
   never stored inside it: a memory holds a path such as "photos/ab12.jpg", and
   newly added photos wait in `photos` (path -> Blob) until they are saved.
   Drafts live in IndexedDB, with each photo stored once under its path.

   It works in one of two ways. With accounts off, saving writes content.js and
   photos/ into the site folder. With accounts on, `cloud` (js/cloud.js) is set,
   and publishing stores the signed-in person's own pond online. */

const $ = id => document.getElementById(id);
const PHOTO_SIZE = cloud ? cloud.LIMITS.photoSize : 1400;       // longest side, in pixels
const PHOTO_BYTES = cloud ? cloud.LIMITS.photoBytes : Infinity;
const MAX_MEMORIES = cloud ? cloud.LIMITS.memories : Infinity;
const CAN_SAVE_TO_FOLDER = "showDirectoryPicker" in window;

let content, photos = new Map(), savedAt = 0;    // savedAt: version visitors now see
let user = null, pondId = null;                  // only with accounts on

/* ---------- storage ---------- */

let store;

function openStore(owner) {
  // Named after the folder, so several sites on one address don't share drafts.
  const name = "memorim:" + location.pathname.replace(/[^/]*$/, "") + (owner ? ":" + owner : "");
  let opening;
  const open = () => opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore("state"); request.result.createObjectStore("photos"); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const run = async (table, mode, action) => {
    const tx = (await open()).transaction(table, mode);
    const request = action(tx.objectStore(table));
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  return {
    get: (table, key) => run(table, "readonly", s => s.get(key)),
    set: (table, key, value) => run(table, "readwrite", s => s.put(value, key)),
    remove: (table, key) => run(table, "readwrite", s => s.delete(key)),
    clear: () => Promise.all(["state", "photos"].map(table => run(table, "readwrite", s => s.clear()))),
    all: async table => {
      const [keys, values] = await Promise.all([run(table, "readonly", s => s.getAllKeys()), run(table, "readonly", s => s.getAll())]);
      return new Map(keys.map((key, i) => [key, values[i]]));
    },
  };
}

let draftTimer, draftFailed = false;

function saveDraft() {
  clearTimeout(draftTimer);
  draftTimer = null;
  return store.set("state", "draft", content).catch(noBackup);
}

function noBackup(error) {
  console.warn("Draft not stored:", error);
  draftFailed = true;
  showStatus();
}

// Call after every edit.
function changed() {
  content.updatedAt = Date.now();
  clearTimeout(draftTimer);
  draftTimer = setTimeout(saveDraft, 400);
  showStatus();
}

const isUnsaved = () => (content.updatedAt || 0) > savedAt;

function showStatus() {
  const unsaved = isUnsaved();
  $("status").textContent = draftFailed && unsaved ? "Not saved. This browser can't keep drafts, so save before closing."
    : !cloud ? (unsaved ? "Draft kept in this browser, not in the site yet" : "Everything is saved to the site")
    : !savedAt ? "Not published yet"
    : unsaved ? "Changes kept in this browser, not published yet" : "Everything is published";
  $("revert").disabled = !unsaved;
  $("share").hidden = !cloud || !savedAt;
  if (cloud && savedAt) $("link").value = pondLink();
}

/* ---------- messages ---------- */

let toastTimer;
function toast(text, action, onAction) {
  const [label, button] = $("toast").children;
  label.textContent = text;
  button.hidden = !action;
  button.textContent = action || "";
  button.onclick = () => { $("toast").hidden = true; onAction(); };
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, action ? 10000 : 6000);
}

/* ---------- plain settings: every [data-path] input ---------- */

function bindSettings() {
  for (const input of document.querySelectorAll("[data-path]")) {
    const keys = input.dataset.path.split("."), last = keys.pop();
    const parent = () => keys.reduce((at, key) => at[key] ??= {}, content);
    const standard = input.dataset.default ?? "";
    const value = parent()[last] ?? (standard === "true" || standard);
    if (input.type === "checkbox") input.checked = value;
    else input.value = value;
    input.oninput = () => {
      parent()[last] = input.type === "checkbox" ? input.checked : input.value;
      changed();
      showKissField();
    };
  }
  showKissField();
}

function showKissField() {
  for (const field of document.querySelectorAll(".kiss-field")) field.hidden = !$("showKiss").checked;
}

/* ---------- memories ---------- */

const formatDate = date => date.toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });

const cards = $("cards");
const urls = new Map();                          // path -> object URL

function photoUrl(memory, position) {
  if (!photos.has(memory.image)) return cloud?.isCloudImage(memory.image) ? drawing(null, position) : imageFor(memory, position);
  if (!urls.has(memory.image)) urls.set(memory.image, URL.createObjectURL(photos.get(memory.image)));
  return urls.get(memory.image);
}

function makeCard(memory) {
  const card = $("cardTemplate").content.firstElementChild.cloneNode(true);
  const find = selector => card.querySelector(selector);
  const edited = () => { delete memory.sample; changed(); showCount(); };
  card.memory = memory;

  for (const input of card.querySelectorAll("[data-key]")) {
    input.value = memory[input.dataset.key] || "";
    input.oninput = () => { memory[input.dataset.key] = input.value; edited(); };
  }
  find(".photo input").onchange = async e => {
    const [file] = e.target.files;
    e.target.value = "";
    if (!file) return;
    try {
      const [image, info] = await Promise.all([storePhoto(file), readPhotoInfo(file)]);
      memory.image = image;
      fillFromPhoto(card, info);
      edited();
      refreshCards();
    } catch { toast(`${file.name} couldn't be read. Try a JPG or PNG.`); }
  };
  find("img").onerror = e => {
    if (e.target.src.startsWith("data:")) return;
    find(".missing").hidden = false;
    e.target.src = drawing(null, content.memories.indexOf(memory));
  };

  const picker = find("input[type=date]");
  find(".calendar").onclick = () => { try { picker.showPicker(); } catch { find("[data-key=date]").focus(); } };
  picker.onchange = () => {
    if (!picker.value) return;
    memory.date = find("[data-key=date]").value = formatDate(new Date(picker.value + "T12:00"));
    edited();
  };

  const place = () => content.memories.indexOf(memory);
  find(".earlier").onclick = e => { moveMemory(place(), place() - 1); e.currentTarget.focus(); };
  find(".later").onclick = e => { moveMemory(place(), place() + 1); e.currentTarget.focus(); };
  find(".order input").onchange = e => {
    moveMemory(place(), (parseInt(e.target.value) || place() + 1) - 1);
    card.scrollIntoView({ block: "nearest" });
  };
  find(".remove").onclick = () => removeMemories([memory], "Memory removed.");
  return card;
}

// What was filled in from each memory's photo, to tell it apart from what someone typed.
const filledIn = new WeakMap();

function fillFromPhoto(card, info) {
  const { memory } = card, before = filledIn.get(memory) || {};
  const found = { date: info.date ? formatDate(info.date) : "", place: info.place };
  for (const key of ["date", "place"]) {
    const current = memory[key] || "";
    // Never replaces typed text; does replace a sample's details, or the previous photo's.
    if (current && !memory.sample && current !== before[key]) continue;
    if (!found[key] && !before[key]) continue;
    memory[key] = card.querySelector(`[data-key=${key}]`).value = found[key];
  }
  filledIn.set(memory, found);
}

function refreshCards() {
  [...cards.children].forEach((card, i) => {
    const { memory } = card, img = card.querySelector("img"), order = card.querySelector(".order input");
    const url = photoUrl(memory, i);
    if (card.shownUrl !== url) {
      card.shownUrl = img.src = url;
      card.querySelector(".missing").hidden = true;
    }
    const own = memory.image && !memory.image.startsWith("demo:");
    card.querySelector(".photo span").textContent = own ? "Change photo" : "Add your photo";
    order.value = i + 1;
    order.max = cards.children.length;
    card.querySelector(".earlier").disabled = i === 0;
    card.querySelector(".later").disabled = i === cards.children.length - 1;
  });
  showCount();
}

function showCount() {
  const samples = content.memories.filter(m => m.sample).length;
  $("total").textContent = `(${content.memories.length})`;
  $("empty").hidden = content.memories.length > 0;
  $("clearSamples").hidden = !samples;
  $("clearSamples").textContent = samples === 1 ? "Remove the sample" : `Remove ${samples} samples`;
}

function drawCards() {
  cards.replaceChildren(...content.memories.map(makeCard));
  refreshCards();
}

// How many of `wanted` new memories fit; says so if not all do.
function roomFor(wanted) {
  const room = Math.min(wanted, Math.max(0, MAX_MEMORIES - content.memories.length));
  if (room < wanted) toast(`A pond holds up to ${MAX_MEMORIES} memories.`);
  return room;
}

function addMemory(image) {
  const memory = { image, date: "", place: "", note: "" };
  content.memories.push(memory);
  const card = makeCard(memory);
  cards.append(card);
  changed();
  refreshCards();
  return card;
}

function moveMemory(from, to) {
  to = Math.max(0, Math.min(content.memories.length - 1, to));
  if (from !== to) {
    const card = cards.children[from];
    content.memories.splice(to, 0, ...content.memories.splice(from, 1));
    cards.insertBefore(card, cards.children[to > from ? to + 1 : to] || null);
    changed();
  }
  refreshCards();
}

function removeMemories(removed, message) {
  // Remember where each one was, so undo works even after further edits.
  const spots = removed.map(memory => [content.memories.indexOf(memory), memory]);
  content.memories = content.memories.filter(m => !removed.includes(m));
  for (const card of [...cards.children]) if (removed.includes(card.memory)) card.remove();
  changed();
  refreshCards();
  toast(message, "Undo", () => {
    for (const [i, memory] of spots) content.memories.splice(i, 0, memory);
    changed();
    drawCards();
  });
}

/* ---------- photos ---------- */

// Shrinks a photo for the web. Redrawing it also drops hidden data such as GPS location.
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // Very detailed photos may need a second, smaller try to fit PHOTO_BYTES.
    for (const [size, quality] of [[1, .86], [1, .72], [.85, .68], [.7, .62], [.5, .6]]) {
      const scale = Math.min(1, PHOTO_SIZE * size / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const g = canvas.getContext("2d");
      g.fillStyle = "#fff";
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", quality));
      if (!blob) break;
      if (blob.size <= PHOTO_BYTES) return blob;
    }
    throw new Error("Could not convert photo");
  } finally { URL.revokeObjectURL(url); }
}

async function storePhoto(file) {
  const blob = await shrink(file);
  const id = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, "0")).join("");
  const path = `photos/${id}.jpg`;               // a new name each time, so nothing old is overwritten
  photos.set(path, blob);
  await store.set("photos", path, blob).catch(noBackup);
  return path;
}

async function addPhotos(chosen) {
  if (!content) return;                          // not signed in yet
  const files = chosen.slice(0, roomFor(chosen.length)), failed = [];
  if (!files.length) return;
  let first = null, done = 0, dates = 0, places = 0;
  for (const file of files) {
    if (files.length > 1) toast(`Adding photo ${++done} of ${files.length}…`);
    try {
      const [image, info] = await Promise.all([storePhoto(file), readPhotoInfo(file)]);
      const card = addMemory(image);
      fillFromPhoto(card, info);
      changed();
      dates += !!info.date;
      places += !!info.place;
      first ??= card;
    } catch { failed.push(file.name); }
  }
  if (first) {
    first.scrollIntoView({ block: "center" });
    // Start at the first thing still to be filled in.
    [...first.querySelectorAll("[data-key]")].find(input => !input.value)?.focus({ preventScroll: true });
  }
  const added = files.length - failed.length;
  if (files.length < chosen.length) toast(`Added ${added}. A pond holds up to ${MAX_MEMORIES} memories.`);
  else if (failed.length) toast(`Couldn't read ${failed.join(", ")}. Try a JPG or PNG.`);
  else if (added === 1) {
    const got = [dates && "date", places && "place"].filter(Boolean).join(" and ");
    toast(got ? `Photo added, with its ${got}. Now add a note.` : "Photo added. It didn't include a date or place, so add your own.");
  } else toast(`${added} photos added. Dates found for ${dates}, places for ${places}.`);
}

/* ---------- saving ---------- */

const usedPhotos = () => [...new Set(content.memories.map(m => m.image))].filter(path => photos.has(path)).map(path => [path, photos.get(path)]);

function contentFile() {
  return new Blob([`/* Everything the site says and shows. admin.html writes this file for you;
   you can also edit it by hand. See README.md for what each setting does. */
window.MEMORIM = ${JSON.stringify(content, null, 2)};
`], { type: "text/javascript" });
}

async function writeFile(folder, name, blob) {
  const file = await (await folder.getFileHandle(name, { create: true })).createWritable();
  await file.write(blob);
  await file.close();
}

const isSite = async folder => {
  try { await folder.getFileHandle("index.html"); await folder.getFileHandle("content.js"); return true; } catch { return false; }
};

// The site folder is remembered, so it only has to be chosen once.
async function siteFolder() {
  const known = await store.get("state", "folder").catch(() => null);
  if (known && await known.requestPermission({ mode: "readwrite" }) === "granted" && await isSite(known)) return known;
  const folder = await showDirectoryPicker({ id: "memorim", mode: "readwrite" });
  if (!await isSite(folder)) throw new Error("That folder isn't the site. Choose the one that holds index.html and content.js.");
  await store.set("state", "folder", folder).catch(() => {});
  return folder;
}

async function saveToFolder() {
  $("save").disabled = true;
  try {
    const folder = await siteFolder();
    const version = content.updatedAt || 0;
    // Photos first: content.js must never point at a photo that isn't there.
    const waiting = usedPhotos(), file = contentFile();
    if (waiting.length) {
      const album = await folder.getDirectoryHandle("photos", { create: true });
      for (const [path, blob] of waiting) {
        const name = path.slice("photos/".length);
        const existing = await album.getFileHandle(name).then(h => h.getFile()).catch(() => null);
        if (existing?.size !== blob.size) await writeFile(album, name, blob);
      }
    }
    await writeFile(folder, "content.js", file);
    savedAt = version;
    toast(`Saved to the “${folder.name}” folder.`, "Open page", openPage);
  } catch (error) {
    if (error.name !== "AbortError") toast(`Not saved. ${error.message}`);
  }
  $("save").disabled = false;
  showStatus();
}

async function downloadZip() {
  const zip = await makeZip([["content.js", contentFile()], ...usedPhotos()]);
  const link = document.createElement("a");
  link.href = URL.createObjectURL(zip);
  link.download = "memorim-content.zip";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  toast("Downloaded. Unzip it into the site folder, replacing content.js.");
}

/* ---------- publishing, with accounts on ---------- */

const pondLink = () => new URL(`./?p=${pondId}`, location.href).href;

async function publish() {
  const samples = content.memories.filter(m => m.sample).length;
  if (samples && !confirm(`Your pond still has ${samples} sample ${samples === 1 ? "memory" : "memories"} in it. Publish anyway?`)) return;
  $("save").disabled = true;
  try {
    content.updatedAt ||= Date.now();
    const version = content.updatedAt;           // edits made during the upload stay unpublished
    toast("Publishing…");
    const result = await cloud.publish({
      uid: user.uid, pond: pondId, content: structuredClone(content), blobs: new Map(photos),
      template: window.MEMORIM, basedOn: savedAt,
      onProgress: (n, total) => toast(`Uploading photo ${n} of ${total}…`),
    });
    pondId = result.pond;
    for (const [before, after] of result.renamed) {
      photos.set(after, photos.get(before));
      urls.set(after, urls.get(before) || URL.createObjectURL(photos.get(before)));
      await store.set("photos", after, photos.get(before)).catch(noBackup);
      for (const m of content.memories) if (m.image === before) m.image = after;
    }
    savedAt = version;
    await saveDraft();
    refreshCards();
    toast("Published.", "Copy link", copyLink);
  } catch (error) {
    console.warn(error);
    toast(`Not published. ${problem(error)}`);
  }
  $("save").disabled = false;
  showStatus();
}

function problem(error) {
  return {
    "permission-denied": "The site refused it. Try signing out and in again.",
    "resource-exhausted": "The site has reached its free limit for today. Your draft is safe, so try again tomorrow.",
    "unavailable": "Check your connection and try again.",
    "auth/popup-blocked": "Allow pop-ups for this site and try again.",
    "auth/network-request-failed": "Check your connection and try again.",
    "auth/unauthorized-domain": "This address isn't on the Firebase project's list of authorized domains.",
    "auth/user-mismatch": "Choose the account you're signed in with.",
  }[error.code] || error.message;
}

async function copyLink() {
  try { await navigator.clipboard.writeText(pondLink()); toast("Link copied."); }
  catch { $("link").focus(); $("link").select(); }
}

// Photos published earlier, perhaps from another device.
async function fetchPhotos() {
  const wanted = [...new Set(content.memories.map(m => m.image))].filter(image => cloud.isCloudImage(image) && !photos.has(image));
  await Promise.all(wanted.map(async image => {
    const blob = await cloud.readPhoto(pondId, image).catch(() => null);
    if (blob) {
      photos.set(image, blob);
      store.set("photos", image, blob).catch(noBackup);
      refreshCards();
    } else for (const card of cards.children) {
      if (card.memory.image === image) card.querySelector(".missing").hidden = false;
    }
  }));
}

function setUpAccounts() {
  const say = text => { $("gateNote").textContent = text; };
  $("editor").hidden = document.querySelector(".actions").hidden = $("download").hidden = true;
  $("gate").hidden = false;
  $("status").textContent = "";
  $("save").textContent = "Publish";
  $("savingNote").textContent = "Changes are kept in this browser as you work. Visitors see them once you publish.";
  if (location.protocol === "file:") return say("Signing in needs a web address. See “Try it on your computer” in README.md.");

  const cancelled = error => ["auth/popup-closed-by-user", "auth/cancelled-popup-request"].includes(error.code);
  $("signIn").onclick = () => cloud.signIn().catch(error => { if (!cancelled(error)) say(problem(error)); });
  $("save").onclick = publish;
  $("copyLink").onclick = copyLink;
  $("signOut").onclick = async () => {
    if (isUnsaved() && !confirm("Your unpublished changes will stay in this browser until you sign in here again. Sign out?")) return;
    if (draftTimer) await saveDraft();
    if (!isUnsaved()) await store.clear().catch(() => {});
    await cloud.signOut();
  };
  $("deleteAll").onclick = async () => {
    if (!confirm("Delete your pond, its photos and your account? The link will stop working. This can't be undone.")) return;
    clearTimeout(draftTimer);
    draftTimer = null;
    leaving = true;
    try {
      await cloud.deleteEverything();
      await store.clear().catch(() => {});
      location.reload();
    } catch (error) {
      leaving = false;
      if (!cancelled(error)) toast(`Not finished. ${problem(error)}`);
    }
  };

  let leaving = false;
  cloud.onUser(async next => {
    if (user && next?.uid !== user.uid) { if (!leaving) location.reload(); return; }
    if (!next) { $("signIn").disabled = false; return; }
    if (user) return;
    user = next;
    $("signIn").hidden = true;
    say("Opening your pond…");
    try { await begin(); } catch (error) {
      // Stop here: carrying on with a blank pond could overwrite the real one.
      console.warn(error);
      return say(`Your pond couldn't be opened. ${problem(error)}`);
    }
    $("account").textContent = `Signed in as ${user.email}.`;
    $("gate").hidden = true;
    $("editor").hidden = document.querySelector(".actions").hidden = $("account").hidden = $("signOut").hidden = $("deleteAll").hidden = false;
  }).catch(error => { console.warn(error); say("Sign-in couldn't be loaded. Check your connection, then reload the page."); });
}

/* ---------- preview ---------- */

let previewView = "pond";

function showPreview(view) {
  previewView = view;
  for (const button of document.querySelectorAll("[data-view]")) button.setAttribute("aria-pressed", button.dataset.view === view);
  const frame = document.createElement("iframe");
  frame.title = "Site preview";
  frame.src = "index.html?preview";
  $("frame").replaceChildren(frame);
  if (!$("preview").open) $("preview").showModal();
}

// The real page in its own tab, showing the current details even before saving.
function openPage() {
  window.open(cloud && savedAt && !isUnsaved() ? pondLink() : "index.html?preview", "_blank");
}

// The preview and any opened page ask for the content once they have loaded.
addEventListener("message", e => {
  const trusted = location.protocol === "file:" || e.origin === location.origin;
  if (!trusted || e.data !== "memorim-ready" || !content) return;
  const inPreview = e.source === $("frame").firstElementChild?.contentWindow;
  const memorim = { ...content, memories: content.memories.map(m => ({ ...m, image: photos.get(m.image) || m.image })) };
  e.source.postMessage({ memorim, view: inPreview ? previewView : "pond" }, location.protocol === "file:" ? "*" : location.origin);
});

/* ---------- startup ---------- */

function show(next) {
  content = next;
  content.memories ||= [];
  bindSettings();
  drawCards();
  showStatus();
}

async function begin() {
  store = openStore(user?.uid);
  let site = window.MEMORIM || {};
  if (cloud) {
    pondId = await cloud.myPond(user.uid);
    const published = pondId && await cloud.readPond(pondId, site);
    // Newcomers start from the samples, never from memories that are really someone's.
    site = published ? published.content : { ...site, updatedAt: 0, memories: site.memories.filter(m => m.sample) };
  }
  savedAt = site.updatedAt || 0;
  let draft = null;
  try {
    draft = await store.get("state", "draft");
    photos = await store.all("photos");
  } catch (error) { console.warn(error); draftFailed = true; }

  // A draft counts only while it is newer than what visitors see.
  show(draft && draft.updatedAt > savedAt ? draft : structuredClone(site));

  const used = new Set(content.memories.map(m => m.image));
  for (const path of [...photos.keys()]) if (!used.has(path)) {
    photos.delete(path);
    store.remove("photos", path).catch(() => {});
  }
  if (cloud) fetchPhotos();
}

$("addPhotos").onclick = () => $("photoPicker").click();
$("photoPicker").onchange = e => {
  const files = [...e.target.files];
  e.target.value = "";
  if (files.length) addPhotos(files);
};
$("addBlank").onclick = () => {
  if (!roomFor(1)) return;
  const card = addMemory("");
  card.scrollIntoView({ block: "center" });
  card.querySelector("[data-key=date]").focus({ preventScroll: true });
};
$("clearSamples").onclick = () => removeMemories(content.memories.filter(m => m.sample), "Samples removed.");
$("save").onclick = CAN_SAVE_TO_FOLDER ? saveToFolder : downloadZip;
if (!CAN_SAVE_TO_FOLDER) { $("save").textContent = "Download zip"; $("download").hidden = true; }
$("download").onclick = downloadZip;
$("revert").onclick = () => {
  if (!confirm(`Discard every change since you last ${cloud ? "published" : "saved"}? This can't be undone.`)) return;
  // content.js was read when this page opened, so reload to get the current one.
  clearTimeout(draftTimer);
  draftTimer = null;
  store.remove("state", "draft").catch(() => {}).then(() => location.reload());
};
$("openPage").onclick = openPage;
$("openPreview").onclick = () => showPreview("pond");
for (const button of document.querySelectorAll("[data-view]")) button.onclick = () => showPreview(button.dataset.view);
$("closePreview").onclick = () => $("preview").close();
$("preview").onclose = () => $("frame").replaceChildren();

const hasFiles = e => e.dataTransfer?.types.includes("Files");
addEventListener("dragover", e => { if (hasFiles(e)) { e.preventDefault(); document.body.classList.add("dropping"); } });
addEventListener("dragleave", e => { if (!e.relatedTarget) document.body.classList.remove("dropping"); });
addEventListener("drop", e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  document.body.classList.remove("dropping");
  const files = [...e.dataTransfer.files];
  if (files.length) addPhotos(files);
});
document.addEventListener("visibilitychange", () => { if (document.hidden && draftTimer) saveDraft(); });

if (cloud) setUpAccounts();
else begin();
