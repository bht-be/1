// Runs on GitHub Actions. Secrets come from the repo's encrypted Secrets, never from the website.
// 1) deletes expired stories of people who turned "Save story to archive" off
// 2) deletes every Cloudinary file in bht_stories/ that no story uses anymore
import admin from "firebase-admin";

const { CLD_CLOUD, CLD_KEY, CLD_SECRET, FIREBASE_SA } = process.env;
if (!CLD_KEY || !CLD_SECRET || !FIREBASE_SA) {
  console.error("Missing secrets: CLD_KEY, CLD_SECRET or FIREBASE_SA");
  process.exit(1);
}

admin.initializeApp({ credential: admin.credential.cert(JSON.parse(FIREBASE_SA)) });
const db = admin.firestore();
const AUTH = "Basic " + Buffer.from(CLD_KEY + ":" + CLD_SECRET).toString("base64");
const now = Date.now();

async function cld(method, path) {
  const r = await fetch(`https://api.cloudinary.com/v1_1/${CLD_CLOUD}${path}`, {
    method,
    headers: { Authorization: AUTH },
  });
  const j = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(j));
  return j;
}

// archive is ON by default; only an explicit "off" in story_settings turns it off
const cfgCache = {};
async function archiveOn(uid) {
  if (!(uid in cfgCache)) {
    const d = await db.collection("story_settings").doc(uid).get();
    const c = d.exists ? d.data().cfg : null;
    cfgCache[uid] = !(c && c.archive === false);
  }
  return cfgCache[uid];
}

// 1) Firestore: drop expired stories when the owner doesn't keep an archive
const used = new Set();
let removedDocs = 0;
const snap = await db.collection("stories").get();
for (const d of snap.docs) {
  const s = d.data();
  if ((s.exp || 0) <= now && !(await archiveOn(s.uid))) {
    await d.ref.delete();
    removedDocs++;
    continue;
  }
  used.add("bht_stories/" + d.id);
  if (s.pid) used.add(s.pid);
}

// 2) Cloudinary: delete files no story points to (older than 15 min, so uploads in progress are safe)
let removedFiles = 0;
for (const rt of ["image", "video"]) {
  const del = [];
  let next = "";
  do {
    const j = await cld("GET",
      `/resources/${rt}/upload?prefix=bht_stories/&max_results=500` +
      (next ? "&next_cursor=" + encodeURIComponent(next) : ""));
    for (const x of j.resources || []) {
      const age = now - new Date(x.created_at).getTime();
      if (!used.has(x.public_id) && age > 15 * 60 * 1000) del.push(x.public_id);
    }
    next = j.next_cursor || "";
  } while (next);

  for (let i = 0; i < del.length; i += 100) {
    const part = del.slice(i, i + 100);
    const qs = part.map(p => "public_ids[]=" + encodeURIComponent(p)).join("&");
    await cld("DELETE", `/resources/${rt}/upload?${qs}&invalidate=true`);
    removedFiles += part.length;
  }
}

console.log(`done: ${removedDocs} expired stories removed, ${removedFiles} files deleted from Cloudinary`);
