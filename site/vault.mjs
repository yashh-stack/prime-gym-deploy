const text = new TextEncoder();
const bytes = (n) => crypto.getRandomValues(new Uint8Array(n));
const encode = (buffer) => {
  let s = "";
  const a = new Uint8Array(buffer);
  for (let i = 0; i < a.length; i += 8192)
    s += String.fromCharCode(...a.subarray(i, i + 8192));
  return btoa(s);
};
const decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const storageKey = "prime-gym:v1";
export async function unlock(SQL, store, password, create) {
  if (password.length < 12 || password.length > 256)
    throw Error("Use 12 to 256 characters.");
  let rev = store.getItem(storageKey);
  if (create && rev)
    throw Error("A journal already exists. Unlock it instead.");
  if (!create && !rev) throw Error("Create a journal first.");
  const saved = rev ? JSON.parse(rev) : null;
  const salt = saved ? decode(saved.salt) : bytes(16);
  const source = await crypto.subtle.importKey(
    "raw",
    text.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    source,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  let file;
  if (saved) {
    try {
      file = new Uint8Array(
        await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: decode(saved.iv) },
          key,
          decode(saved.data),
        ),
      );
    } catch {
      throw Error("Cannot unlock. Check the passphrase and journal integrity.");
    }
  }
  let db = new SQL.Database(file);
  db.run(
    "CREATE TABLE IF NOT EXISTS sets(id TEXT PRIMARY KEY, time INTEGER, exercise TEXT, reps INTEGER, goal INTEGER)",
  );
  const persist = async () => {
    const iv = bytes(12);
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      db.export(),
    );
    const next = JSON.stringify({
      salt: encode(salt),
      iv: encode(iv),
      data: encode(encrypted),
    });
    const commit = () => {
      if (store.getItem(storageKey) !== rev)
        throw Error("Journal changed in another tab. Lock and reopen.");
      store.setItem(storageKey, next);
      rev = next;
    };
    if (globalThis.navigator?.locks)
      await navigator.locks.request(storageKey, commit);
    else commit();
  };
  if (create) await persist();
  let busy = false;
  return {
    list() {
      return (
        db.exec(
          "SELECT time,exercise,reps,goal FROM sets ORDER BY time DESC LIMIT 20",
        )[0]?.values ?? []
      );
    },
    async save(id, exercise, reps, goal) {
      if (busy) throw Error("Saving in progress.");
      if (
        !["squat", "curl", "pushup"].includes(exercise) ||
        ![reps, goal].every(Number.isSafeInteger) ||
        reps < 1 ||
        goal < 1 ||
        goal > 500
      )
        throw Error("Invalid set.");
      busy = true;
      const old = db.export();
      try {
        db.run("INSERT OR IGNORE INTO sets VALUES (?,?,?,?,?)", [
          id,
          Date.now(),
          exercise,
          reps,
          goal,
        ]);
        await persist();
      } catch (e) {
        db.close();
        db = new SQL.Database(old);
        throw e;
      } finally {
        busy = false;
      }
    },
    close() {
      if (busy) throw Error("Wait for the save to finish.");
      db.close();
    },
  };
}
