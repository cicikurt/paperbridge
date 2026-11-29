import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { URL } from "node:url";
import { setImmediate } from "node:timers";
const { Response } = globalThis;

const source = await readFile(
  new URL("./offline-sw.js", import.meta.url),
  "utf8",
);
const assets = [
  "/index.html",
  "/assets/app.js",
  "/models/qwen/onnx/model_q4.onnx",
];
function harness(config = {}, stores = new Map()) {
  const configuration = { cache: "test-version", assets, ...config };
  const storageFor = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    return stores.get(name);
  };
  const handlers = new Map(),
    stored = storageFor(configuration.cache),
    fetched = [];
  let network = async (path) =>
    new Response(path === "/model-info" ? '{"ready":true}' : path);
  let putFailure;
  const cacheFor = (stored) => ({
    match: async (path) => stored.get(path)?.clone(),
    delete: async (path) => stored.delete(path),
    put: async (path, response) => {
      if (path === putFailure) throw new Error("quota");
      stored.set(path, response.clone());
    },
  });
  const context = vm.createContext({
    Response,
    CONFIG: configuration,
    URL,
    self: {
      location: { origin: "https://local.test" },
      addEventListener: (name, fn) => handlers.set(name, fn),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: { open: async (name) => cacheFor(storageFor(name)) },
    fetch: async (request, options) => {
      const path =
        typeof request === "string" ? request : new URL(request.url).pathname;
      fetched.push({ path, options });
      return network(path);
    },
  });
  vm.runInContext(source, context);
  return {
    stored,
    fetched,
    install() { let done; handlers.get("install")({waitUntil: promise=>{done=promise;}}); return done; },
    network(fn) {
      network = fn;
    },
    failPut(path) {
      putFailure = path;
    },
    message(type) {
      const messages = [];
      let done;
      handlers.get("message")({
        data: { type },
        ports: [
          {
            postMessage: (msg) =>
              messages.push(JSON.parse(JSON.stringify(msg))),
          },
        ],
        waitUntil: (promise) => {
          done = promise;
        },
      });
      return { messages, done };
    },
    fetch(path, method = "GET") {
      let response;
      handlers.get("fetch")({
        request: { url: new URL(path, "https://local.test").href, method },
        respondWith: (value) => {
          response = value;
        },
      });
      return response;
    },
  };
}
async function status(h) {
  const event = h.message("status");
  await event.done;
  return event.messages.at(-1).ready;
}
async function prepare(h) {
  const event = h.message("prepare");
  await event.done;
  return event.messages;
}

test("new app cache reuses model and runtime cache without downloading either twice", async () => {
  const stores = new Map();
  const allAssets = [...assets, "/model-runtime/transformers.js"];
  const first = harness(
    { cache: "app-a", modelCache: "model-a", assets: allAssets },
    stores,
  );
  const second = harness(
    { cache: "app-b", modelCache: "model-a", assets: allAssets },
    stores,
  );
  await prepare(first);
  assert.equal(await status(second), false);
  await prepare(second);
  assert.equal(await status(first), true);
  assert.equal(await status(second), true);
  for (const path of [assets[2], allAssets[3]]) {
    assert.equal(
      [...first.fetched, ...second.fetched].filter((r) => r.path === path)
        .length,
      1,
    );
    assert.ok(stores.get("model-a").has(path));
    assert.ok(!stores.get("app-a").has(path));
    assert.ok(!stores.get("app-b").has(path));
  }
  assert.equal(
    second.fetched.filter((r) => r.path === "/index.html").length,
    1,
  );
  second.network(async () => {
    throw new Error("offline");
  });
  assert.equal(
    (await (await second.fetch("/model-info")).json()).offlineReady,
    true,
  );
  assert.equal(await (await second.fetch(assets[2])).text(), assets[2]);
});

test("new model cache requires preparation even with an existing app readiness marker", async () => {
  const stores = new Map();
  const first = harness({ cache: "app-a", modelCache: "model-a" }, stores);
  await prepare(first);
  const upgraded = harness({ cache: "app-a", modelCache: "model-b" }, stores);
  assert.equal(await status(upgraded), false);
  upgraded.network(async () => {
    throw new Error("offline");
  });
  await assert.rejects(upgraded.fetch("/model-info"), /offline/);
  upgraded.network(
    async (path) =>
      new Response(path === "/model-info" ? '{"ready":true}' : path),
  );
  await prepare(upgraded);
  assert.equal(await status(upgraded), true);
  assert.equal(upgraded.fetched.filter((r) => r.path === assets[2]).length, 1);
  assert.equal(
    upgraded.fetched.filter((r) => r.path === "/index.html").length,
    0,
  );
});

test("readiness spans app and shared model caches and observes independent eviction", async () => {
  const stores = new Map();
  const first = harness({ cache: "app-a", modelCache: "model-a" }, stores);
  const second = harness({ cache: "app-b", modelCache: "model-a" }, stores);
  await prepare(first);
  await prepare(second);
  stores.get("app-a").delete("/index.html");
  assert.equal(await status(first), false);
  assert.equal(await status(second), true);
  stores.get("model-a").delete(assets[2]);
  assert.equal(await status(second), false);
  second.network(async () => {
    throw new Error("offline");
  });
  await assert.rejects(second.fetch("/model-info"), /offline/);
});

test("prepare marks ready only after every asset, with private credentials omitted", async () => {
  const h = harness();
  assert.equal(await status(h), false);
  let release;
  h.network(async (path) => {
    if (path === assets.at(-1))
      await new Promise((resolve) => {
        release = resolve;
      });
    return new Response(path === "/model-info" ? '{"ready":true}' : path);
  });
  const event = h.message("prepare");
  while (!release) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await status(h), false);
  assert.ok(!event.messages.some((m) => m.type === "ready"));
  release();
  await event.done;
  assert.deepEqual(event.messages.at(-1), { type: "ready", ready: true });
  assert.equal(await status(h), true);
  for (const request of h.fetched)
    assert.deepEqual(
      { ...request.options },
      { cache: "no-store", credentials: "omit" },
    );
});

test("model-info confirms offline completeness and rejects stale marker after eviction", async () => {
  const h = harness();
  await prepare(h);
  h.network(async () => {
    throw new Error("offline");
  });
  assert.deepEqual(await (await h.fetch("/model-info")).json(), {
    ready: true,
    offlineReady: true,
  });
  h.stored.delete(assets[1]);
  assert.equal(await status(h), false);
  await assert.rejects(h.fetch("/model-info"), /offline/);
  h.network(async () => new Response('{"ready":true}'));
  assert.deepEqual(await (await h.fetch("/model-info")).json(), {
    ready: true,
  });
});

for (const failure of ["network", "quota", "http"])
  test(`${failure} failure never marks ready; retry reuses partial assets`, async () => {
    const h = harness();
    if (failure === "quota") h.failPut(assets[1]);
    else
      h.network(async (path) => {
        if (path === assets[1]) {
          if (failure === "http")
            return new Response("failed", { status: 503 });
          throw new Error("offline");
        }
        return new Response(path === "/model-info" ? '{"ready":true}' : path);
      });
    assert.equal((await prepare(h)).at(-1).type, "error");
    assert.equal(await status(h), false);
    assert.ok(h.stored.has(assets[0]));
    assert.ok(!h.stored.has("/model-info"));
    h.failPut(undefined);
    h.network(
      async (path) =>
        new Response(path === "/model-info" ? '{"ready":true}' : path),
    );
    assert.equal((await prepare(h)).at(-1).ready, true);
    assert.equal(h.fetched.filter((item) => item.path === assets[0]).length, 1);
  });

test("unready or invalid model info refuses preparation", async () => {
  for (const body of ['{"ready":false}', "not-json"]) {
    const h = harness();
    h.network(async () => new Response(body));
    assert.equal((await prepare(h)).at(-1).type, "error");
    assert.equal(await status(h), false);
    assert.equal(h.stored.size, 0);
  }
});

test("only same-origin exact allowlisted GET requests are intercepted, never populated on normal fetch", async () => {
  const h = harness();
  for (const path of [
    "/v1/sync/push",
    "/v1/pair",
    "/private",
    "/index.html?secret=yes",
    "https://other.test/index.html",
  ])
    assert.equal(h.fetch(path), undefined);
  assert.equal(h.fetch("/index.html", "POST"), undefined);
  assert.equal(h.fetch("/model-info", "POST"), undefined);
  assert.equal(h.fetch("/index.html", "HEAD"), undefined);
  assert.equal(await (await h.fetch("/index.html")).text(), "/index.html");
  assert.equal(h.stored.size, 0);
  await prepare(h);
  h.network(async () => {
    throw new Error("offline");
  });
  assert.equal(await (await h.fetch("/")).text(), "/index.html");
  assert.equal(await (await h.fetch(assets[1])).text(), assets[1]);
});

test("eviction of each asset or readiness marker makes status false", async () => {
  for (const path of [...assets, "/model-info"]) {
    const h = harness();
    await prepare(h);
    h.stored.delete(path);
    assert.equal(await status(h), false, path);
  }
});

test("concurrent preparation refused without disturbing active request", async () => {
  const h = harness();
  let release;
  h.network(async (path) => {
    if (path === "/model-info")
      await new Promise((resolve) => {
        release = resolve;
      });
    return new Response(path === "/model-info" ? '{"ready":true}' : path);
  });
  const first = h.message("prepare");
  while (!release) await new Promise((resolve) => setImmediate(resolve));
  assert.equal((await prepare(h)).at(-1).type, "error");
  release();
  await first.done;
  assert.equal(await status(h), true);
});


test("PWA installation caches shell and icons without model downloads or false model readiness", async () => {
 const shell=["/index.html","/manifest.webmanifest","/icons/icon-192.png","/icons/icon-512.png","/icons/apple-touch-icon.png"];
 const h=harness({assets:[...shell,"/models/qwen/onnx/model_q4.onnx","/model-runtime/transformers.js"],modelCache:"model-v1"});
 await h.install();
 assert.deepEqual(h.fetched.map(r=>r.path),shell);
 assert.equal(await status(h),false);
 h.network(()=>{throw new Error("offline");});
 assert.equal(await (await h.fetch("/manifest.webmanifest")).text(),"/manifest.webmanifest");
 assert.equal(await (await h.fetch("/icons/apple-touch-icon.png")).text(),"/icons/apple-touch-icon.png");
 assert.equal(h.fetch("/v1/sync/push"),undefined);
});
