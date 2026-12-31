/* The editor.

   `content` has exactly the shape of window.MEMORIM in content.js. Photos are
   never stored inside it: a memory holds a path such as "photos/ab12.jpg", and
   newly added photos wait in `photos` (path -> Blob) until they are saved.
   Drafts live in IndexedDB, with each photo stored once under its path. */

const $ = id => document.getElementById(id);
const PHOTO_SIZE = 1400;                         // longest side, in pixels
const CAN_SAVE_TO_FOLDER = "showDirectoryPicker" in window;

let content, photos = new Map(), savedAt = 0;    // savedAt: version now in the site folder

/* ---------- storage ---------- */

const store = (() => {
  // Named after the folder, so several sites on one address don't share drafts.
  const name = "memorim:" + location.pathname.replace(/[^/]*$/, "");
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
    all: async table => {
      const [keys, values] = await Promise.all([run(table, "readonly", s => s.getAllKeys()), run(table, "readonly", s => s.getAll())]);
      return new Map(keys.map((key, i) => [key, values[i]]));
    },
  };
})();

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

function showStatus() {
  const unsaved = (content.updatedAt || 0) > savedAt;
  $("status").textContent = !unsaved ? "Everything is saved to the site"
    : draftFailed ? "Not saved. This browser can't keep drafts, so save before closing."
    : "Draft kept in this browser, not in the site yet";
  $("revert").disabled = !unsaved;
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
    const value = parent()[last] ?? (input.dataset.default === "true" || "");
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
  $("kissLabelField").hidden = !$("showKiss").checked;
}

/* ---------- memories ---------- */

const cards = $("cards");
const urls = new Map();                          // path -> object URL

function photoUrl(memory, position) {
  if (!photos.has(memory.image)) return imageFor(memory, position);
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
      memory.image = await storePhoto(file);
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
    const text = new Date(picker.value + "T12:00").toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
    memory.date = find("[data-key=date]").value = text;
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

function addMemory(image) {
  const memory = { image, date: "", note: "" };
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
    const scale = Math.min(1, PHOTO_SIZE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const g = canvas.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/jpeg", .86));
    if (!blob) throw new Error("Could not convert photo");
    return blob;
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

async function addPhotos(files) {
  const failed = [];
  let first = null, done = 0;
  for (const file of files) {
    if (files.length > 1) toast(`Adding photo ${++done} of ${files.length}…`);
    try {
      const card = addMemory(await storePhoto(file));
      first ??= card;
    } catch { failed.push(file.name); }
  }
  if (first) {
    first.scrollIntoView({ block: "center" });
    first.querySelector("[data-key=date]").focus({ preventScroll: true });
  }
  const added = files.length - failed.length;
  if (failed.length) toast(`Couldn't read ${failed.join(", ")}. Try a JPG or PNG.`);
  else toast(added === 1 ? "Photo added. Give it a date and a note." : `${added} photos added. Give each a date and a note.`);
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
  window.open("index.html?preview", "_blank");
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
  const site = window.MEMORIM || {};
  savedAt = site.updatedAt || 0;
  let draft = null;
  try {
    draft = await store.get("state", "draft");
    photos = await store.all("photos");
  } catch (error) { console.warn(error); draftFailed = true; }

  // A draft counts only while it is newer than what's in content.js.
  show(draft && draft.updatedAt > savedAt ? draft : structuredClone(site));

  const used = new Set(content.memories.map(m => m.image));
  for (const path of [...photos.keys()]) if (!used.has(path)) {
    photos.delete(path);
    store.remove("photos", path).catch(() => {});
  }
}

$("addPhotos").onclick = () => $("photoPicker").click();
$("photoPicker").onchange = e => {
  const files = [...e.target.files];
  e.target.value = "";
  if (files.length) addPhotos(files);
};
$("addBlank").onclick = () => {
  const card = addMemory("");
  card.scrollIntoView({ block: "center" });
  card.querySelector("[data-key=date]").focus({ preventScroll: true });
};
$("clearSamples").onclick = () => removeMemories(content.memories.filter(m => m.sample), "Samples removed.");
$("save").onclick = CAN_SAVE_TO_FOLDER ? saveToFolder : downloadZip;
if (!CAN_SAVE_TO_FOLDER) { $("save").textContent = "Download zip"; $("download").hidden = true; }
$("download").onclick = downloadZip;
$("revert").onclick = () => {
  if (!confirm("Discard every change since the site was last saved? This can't be undone.")) return;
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

begin();
