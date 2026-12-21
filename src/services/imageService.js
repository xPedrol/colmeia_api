import sharp from "sharp";

const BUCKET = "apiary-images";

// Read on each call: @fastify/env only loads .env after this module is imported.
const storageUrl = () => `${process.env.SUPABASE_URL}/storage/v1/object`;

// The anon key only works while the bucket's "Allow all" policy exists; it is
// the fallback until SUPABASE_SERVICE_ROLE_KEY is set in the environment.
const storageKey = () =>
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

const authHeaders = () => ({
  apikey: storageKey(),
  Authorization: `Bearer ${storageKey()}`,
});

export function getApiaryImageUrl(apiaryId) {
  return `${storageUrl()}/public/${BUCKET}/${apiaryId}.jpg`;
}

export async function compressImage(buffer) {
  return sharp(buffer)
    .resize(800, 800, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 70 })
    .toBuffer();
}

export async function uploadToSupabase(apiaryId, buffer) {
  const path = `${apiaryId}.jpg`;
  const url = `${storageUrl()}/${BUCKET}/${path}`;

  const response = await fetch(url, {
    method: "POST",
    headers: {
      ...authHeaders(),
      "Content-Type": "image/jpeg",
      "x-upsert": "true",
    },
    body: buffer,
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Supabase upload failed: ${response.status} ${text}`);
  }
}

export async function deleteFromSupabase(apiaryId) {
  const path = `${apiaryId}.jpg`;
  const url = `${storageUrl()}/${BUCKET}/${path}`;

  const response = await fetch(url, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (response.ok) return;

  const text = await response.text();
  // Storage also answers "not found" when RLS hides the file, so only the
  // service key, which bypasses RLS, proves that the photo is already gone.
  const isGone = response.status === 404 || text.includes("not_found");
  if (isGone && process.env.SUPABASE_SERVICE_ROLE_KEY) return;

  throw new Error(`Supabase delete failed: ${response.status} ${text}`);
}
