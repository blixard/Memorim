/* Reads when and where a photo was taken from its hidden (EXIF) data.
   Everything happens in the browser: the position is matched against the town
   list in js/places.js, and is never sent anywhere or stored. */

// -> { date: Date | null, place: "Town, Country" | "" }
async function readPhotoInfo(file) {
  const info = { date: null, place: "" };
  try {
    const { taken, position } = findExif(new Uint8Array(await file.arrayBuffer()));
    info.date = taken;
    if (position) info.place = await placeName(...position);
  } catch (error) { console.warn("Photo details not read:", error); }
  return info;
}

/* JPEG, HEIC, PNG and WebP each wrap EXIF differently, but all put a marker spelling
   "exif" just before the same TIFF block. So look for the marker, not the file format. */
function findExif(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < bytes.length - 20; i++) {
    if ((bytes[i] | 32) !== 101 || (bytes[i + 1] | 32) !== 120 || (bytes[i + 2] | 32) !== 105 || (bytes[i + 3] | 32) !== 102) continue;
    for (const gap of [6, 4, 8]) {               // JPEG and HEIC, PNG, WebP
      const start = i + gap, order = view.getUint16(start);
      const little = order === 0x4949;
      if ((!little && order !== 0x4d4d) || view.getUint16(start + 2, little) !== 42) continue;
      try {
        const found = readTiff(view, start, little);
        if (found.taken || found.position) return found;
      } catch { /* damaged block: keep looking */ }
    }
  }
  return { taken: null, position: null };
}

function readTiff(view, start, little) {
  const u16 = at => view.getUint16(start + at, little), u32 = at => view.getUint32(start + at, little);
  const directory = at => {
    const entries = new Map();
    for (let i = 0, n = u16(at); i < n; i++) {
      const entry = at + 2 + i * 12;
      entries.set(u16(entry), { count: u32(entry + 4), value: entry + 8 });
    }
    return entries;
  };
  // Text of up to 4 characters sits in the entry itself; longer text is elsewhere.
  const text = entry => {
    if (!entry) return "";
    const at = entry.count > 4 ? u32(entry.value) : entry.value;
    let out = "";
    for (let i = 0; i < Math.min(entry.count, 40); i++) out += String.fromCharCode(view.getUint8(start + at + i));
    return out;
  };
  // Degrees, minutes and seconds, each stored as a fraction.
  const degrees = (entry, side) => {
    if (!entry || entry.count < 1) return NaN;
    const at = u32(entry.value);
    let total = 0;
    for (let i = 0; i < Math.min(entry.count, 3); i++) {
      const top = u32(at + i * 8), bottom = u32(at + i * 8 + 4);
      if (!bottom && (top || !i)) return NaN;
      if (bottom) total += top / bottom / 60 ** i;
    }
    return /^[SW]/i.test(side) ? -total : total;
  };

  const main = directory(u32(4));
  const link = tag => main.has(tag) ? directory(u32(main.get(tag).value)) : new Map();
  const details = link(0x8769), gps = link(0x8825);

  // Taken, or scanned. Some phones write only the general date, which editing can change, so it comes last.
  const taken = [details.get(0x9003), details.get(0x9004), main.get(0x0132)].map(entry => parseDate(text(entry))).find(Boolean) || null;
  const lat = degrees(gps.get(2), text(gps.get(1))), lon = degrees(gps.get(4), text(gps.get(3)));
  const real = Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat || lon);   // 0, 0 means "no fix"
  return { taken, position: real ? [lat, lon] : null };
}

function parseDate(text) {
  const [, year, month, day] = (text.match(/^(\d{4})\D(\d\d)\D(\d\d)/) || []).map(Number);
  const date = new Date(year, month - 1, day, 12);
  return year > 1825 && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

let placesLoading;
function loadPlaces() {
  return placesLoading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "js/places.js";
    script.onload = () => {
      const towns = [];
      for (const line of window.PLACES.split("\n")) {
        const [country, ...parts] = line.split("|");
        for (let i = 0; i < parts.length; i += 4) towns.push([parts[i], country, parts[i + 1] / 100, parts[i + 2] / 100, parts[i + 3] / 10]);
      }
      delete window.PLACES;
      resolve(towns);
    };
    script.onerror = () => { placesLoading = null; script.remove(); reject(new Error("js/places.js didn't load")); };
    document.head.append(script);
  });
}

async function placeName(lat, lon) {
  let best = null, bestScore = Infinity;
  const squash = Math.cos(lat * Math.PI / 180);
  for (const town of await loadPlaces()) {
    const north = (town[2] - lat) * 111.2;
    if (Math.abs(north) > 50) continue;
    const east = (((town[3] - lon + 540) % 360) - 180) * 111.2 * squash;
    const km = Math.hypot(north, east);
    // Measured against the town's size, so a city centre isn't named after a nearby suburb.
    if (km <= 50 && km / town[4] < bestScore) { best = town; bestScore = km / town[4]; }
  }
  if (!best) return "";
  let country = best[1];
  try { country = new Intl.DisplayNames(undefined, { type: "region" }).of(country); } catch { /* keep the code */ }
  return best[0] === country ? country : `${best[0]}, ${country}`;
}
