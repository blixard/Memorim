/* Online storage: the only file that knows about Firebase.

   users/{uid}               { pond }                       which pond is theirs
   ponds/{id}                { owner, content, updatedAt }  content is JSON
   ponds/{id}/photos/{slot}  { jpeg, tag }                  slot is "00" to "99"

   Photos are kept in the database because Firebase's file storage needs a billing
   card. To move them elsewhere, change readPhoto, writePhoto and removePhoto.
   Inside content, a stored photo is named "cloud:<slot>-<tag>". The tag is new for
   each upload, so a reused slot is never mistaken for the photo it held before. */

window.cloud = window.FIREBASE_CONFIG && (() => {
  const CONFIG = window.FIREBASE_CONFIG;
  const SDK = "https://www.gstatic.com/firebasejs/12.7.0/";
  const LIMITS = { memories: 50, photoSize: 1000, photoBytes: 280000 };   // firestore.rules has the hard limits
  const CLOUD_IMAGE = /^cloud:(\d\d)-(\w+)$/;

  const once = load => { let result; return () => result ??= load().catch(error => { result = null; throw error; }); };
  const app = once(async () => (await import(SDK + "firebase-app.js")).initializeApp(CONFIG));
  const database = once(async () => {
    const [on, fs] = [await app(), await import(SDK + "firebase-firestore-lite.js")];
    const db = fs.getFirestore(on);
    if (CONFIG.emulators) fs.connectFirestoreEmulator(db, "127.0.0.1", 8080);
    return { ...fs, at: (...path) => fs.doc(db, ...path), batch: () => fs.writeBatch(db) };
  });
  const accounts = once(async () => {
    const [on, lib] = [await app(), await import(SDK + "firebase-auth.js")];
    const auth = lib.getAuth(on);
    if (CONFIG.emulators) lib.connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    return { ...lib, auth, google: () => new lib.GoogleAuthProvider() };
  });

  const randomText = length => {
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    let text = "";
    while (text.length < length) for (const n of crypto.getRandomValues(new Uint8Array(length))) {
      if (n < 248 && text.length < length) text += letters[n % 62];      // 248 = 4 x 62, so every letter is equally likely
    }
    return text;
  };

  // Only what people can edit is stored. Colours and the rest always come from this site's content.js.
  function pack(content) {
    const { recipient, from, year, intro, revealInOrder, memories, finale, sound } = content;
    const { title, message, showKiss, kissLabel, kissOne, kissMany } = finale;
    return JSON.stringify({
      recipient, from, year, intro, revealInOrder, memories, sound,
      finale: { title, message, showKiss, kissLabel, kissOne, kissMany },
    });
  }
  function unpack(text, template) {
    const saved = JSON.parse(text);
    const memories = (saved.memories || []).map(m => ({
      ...m, image: /^demo:\w+$/.test(m.image) || CLOUD_IMAGE.test(m.image) ? m.image : "",
    }));
    return { ...template, ...saved, memories, theme: template.theme, koiCount: template.koiCount, finale: { ...template.finale, ...saved.finale } };
  }

  async function readPhoto(pond, image) {
    const [, slot, tag] = image.match(CLOUD_IMAGE);
    const { getDoc, at } = await database();
    const found = await getDoc(at("ponds", pond, "photos", slot));
    if (!found.exists() || found.data().tag !== tag) return null;
    return new Blob([found.data().jpeg.toUint8Array()], { type: "image/jpeg" });
  }
  async function writePhoto(pond, slot, tag, blob) {
    const { setDoc, at, Bytes } = await database();
    await setDoc(at("ponds", pond, "photos", slot), { tag, jpeg: Bytes.fromUint8Array(new Uint8Array(await blob.arrayBuffer())) });
  }
  async function removePhoto(pond, slot) {
    const { deleteDoc, at } = await database();
    await deleteDoc(at("ponds", pond, "photos", slot));
  }

  // -> { content, updatedAt }, or null if there's no such pond
  async function readPond(pond, template) {
    const { getDoc, at } = await database();
    const found = await getDoc(at("ponds", pond));
    if (!found.exists() || !found.data().content) return null;
    const { content, updatedAt } = found.data();
    return { content: { ...unpack(content, template), updatedAt }, updatedAt };
  }

  async function myPond(uid) {
    const { getDoc, at } = await database();
    const found = await getDoc(at("users", uid));
    return found.exists() ? found.data().pond : null;
  }

  /* Uploads new photos, then switches the pond over to the new content, then clears
     out photos no longer used. Visitors never see a half-published pond.
     Returns the pond's id and the new names of uploaded photos. */
  async function publish({ uid, pond, content, blobs, template, basedOn, onProgress }) {
    const { setDoc, at, batch } = await database();
    pond ||= await myPond(uid);                          // may exist from another device
    if (!pond) {
      pond = randomText(20);
      const both = batch();
      both.set(at("users", uid), { pond });
      both.set(at("ponds", pond), { owner: uid, content: "", updatedAt: 0 });
      await both.commit();
    }
    const live = await readPond(pond, template);
    if ((live?.updatedAt || 0) !== basedOn) {
      throw new Error("Your pond was published from somewhere else since you opened this page. Reload to continue.");
    }

    const inUse = list => new Set(list.map(m => m.image).filter(image => CLOUD_IMAGE.test(image)));
    const online = inUse(live?.content.memories || []);
    const slotOf = image => image.match(CLOUD_IMAGE)[1];
    const taken = new Set([...online].map(slotOf));
    const uploads = [...new Set(content.memories.map(m => m.image))].filter(image => blobs.has(image) && !online.has(image));
    const renamed = new Map();
    for (const image of uploads) {
      onProgress(renamed.size + 1, uploads.length);
      let slot = 0;
      while (taken.has(String(slot).padStart(2, "0"))) slot++;
      slot = String(slot).padStart(2, "0");
      const tag = randomText(8);
      await writePhoto(pond, slot, tag, blobs.get(image));
      taken.add(slot);
      renamed.set(image, `cloud:${slot}-${tag}`);
    }

    const memories = content.memories.map(m => ({ ...m, image: renamed.get(m.image) || m.image }));
    await setDoc(at("ponds", pond), { owner: uid, content: pack({ ...content, memories }), updatedAt: content.updatedAt });

    const kept = inUse(memories);
    // Already published by now, so a failed clean-up is not a failed publish.
    await Promise.allSettled([...online].filter(image => !kept.has(image)).map(image => removePhoto(pond, slotOf(image))));
    return { pond, renamed };
  }

  // Asks them to confirm with Google, then deletes the pond, its photos and the account.
  async function deleteEverything() {
    const { auth, google, reauthenticateWithPopup, deleteUser } = await accounts();
    const user = auth.currentUser;
    await reauthenticateWithPopup(user, google());
    const pond = await myPond(user.uid);
    if (pond) {
      const { at, batch } = await database();
      // Every slot, not just those in use, in case an earlier upload was interrupted.
      await Promise.all(Array.from({ length: 100 }, (_, i) => removePhoto(pond, String(i).padStart(2, "0"))));
      const both = batch();
      both.delete(at("ponds", pond));
      both.delete(at("users", user.uid));
      await both.commit();
    }
    await deleteUser(user);
  }

  return {
    LIMITS, isCloudImage: image => CLOUD_IMAGE.test(image),
    readPond, readPhoto, myPond, publish, deleteEverything,
    onUser: async listener => { const { auth, onAuthStateChanged } = await accounts(); onAuthStateChanged(auth, listener); },
    signIn: async () => { const { auth, google, signInWithPopup } = await accounts(); await signInWithPopup(auth, google()); },
    signOut: async () => { const { auth, signOut } = await accounts(); await signOut(auth); },
  };
})();
