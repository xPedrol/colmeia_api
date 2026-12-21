import assert from "node:assert/strict";
import test from "node:test";
import {
  deleteFromSupabase,
  getApiaryImageUrl,
  uploadToSupabase,
} from "../src/services/imageService.js";

// Set after the import on purpose: @fastify/env loads .env only after index.js
// has imported the routes, so the service must read the variables when called.
function setup(t, env, respond = () => new Response("{}", { status: 200 })) {
  const names = ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"];
  const previous = names.map((name) => [name, process.env[name]]);
  for (const name of names) delete process.env[name];
  Object.assign(process.env, { SUPABASE_URL: "https://project.test", ...env });

  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, ...options });
    return respond();
  });
  t.after(() => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  return calls;
}

const notFound = () =>
  Response.json(
    { statusCode: "404", error: "not_found", message: "Object not found" },
    { status: 400 },
  );

const bothKeys = {
  SUPABASE_ANON_KEY: "anon",
  SUPABASE_SERVICE_ROLE_KEY: "service",
};

test("photo upload and deletion use the service key", async (t) => {
  const calls = setup(t, bothKeys);
  await uploadToSupabase("a1", Buffer.from("x"));
  await deleteFromSupabase("a1");

  assert.deepEqual(calls.map((call) => call.method), ["POST", "DELETE"]);
  for (const call of calls) {
    assert.equal(
      call.url,
      "https://project.test/storage/v1/object/apiary-images/a1.jpg",
    );
    assert.equal(call.headers.Authorization, "Bearer service");
    assert.equal(call.headers.apikey, "service");
  }
});

test("the anon key is still used while the service key is not configured", async (t) => {
  const calls = setup(t, { SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "" });
  await uploadToSupabase("a1", Buffer.from("x"));
  assert.equal(calls[0].headers.Authorization, "Bearer anon");
});

test("a refused deletion throws", async (t) => {
  setup(t, bothKeys, () => new Response("denied", { status: 403 }));
  await assert.rejects(deleteFromSupabase("a1"), /delete failed: 403/);
});

test("deleting a photo that is already gone succeeds with the service key", async (t) => {
  setup(t, bothKeys, notFound);
  await deleteFromSupabase("a1");
});

// Storage also answers "not found" when RLS hides the file from the anon key.
test("not found throws with the anon key", async (t) => {
  setup(t, { SUPABASE_ANON_KEY: "anon" }, notFound);
  await assert.rejects(deleteFromSupabase("a1"), /delete failed: 400/);
});

test("public photo URL uses the configured project", (t) => {
  setup(t, bothKeys);
  assert.equal(
    getApiaryImageUrl("a1"),
    "https://project.test/storage/v1/object/public/apiary-images/a1.jpg",
  );
});
