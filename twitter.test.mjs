import test from "node:test";
import assert from "node:assert/strict";
import { getTweetsByUsername } from "./lib/twitter.ts";

const origin = "https://data.example";
const key = "for-data";

function setup(t, extra) {
  const original = process.env;
  process.env = { TWITTER_API_KEY: "old", ...extra };
  t.after(() => { process.env = original; });
}

test("profile and timeline stay on one origin and preserve large IDs", async (t) => {
  setup(t, { TWITTER_COMPAT_ORIGIN: origin, TWITTER_COMPAT_KEY: key });
  const id = "998877665544332211";
  const requests = [];
  t.mock.method(globalThis, "setTimeout", (done) => done());
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requests.push(url);
    assert.equal(init.headers["X-API-Key"], key);
    assert.equal(init.redirect, "error");
    return Response.json(requests.length === 1 ? { data: { id } } : { tweets: [{ text: "hello" }] });
  });
  const result = await getTweetsByUsername("@example");
  assert.equal(result.tweets[0].text, "hello");
  assert.deepEqual(requests, [
    origin + "/twitter/user/info?userName=example",
    origin + "/twitter/user/tweet_timeline?userId=" + id + "&includeReplies=false",
  ]);
});

test("incomplete or unsafe configuration never sends the legacy key", async (t) => {
  setup(t, { TWITTER_COMPAT_ORIGIN: origin });
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail());
  await assert.rejects(getTweetsByUsername("user"), /both/);
  process.env.TWITTER_COMPAT_KEY = key;
  process.env.TWITTER_COMPAT_ORIGIN = "http://data.example";
  await assert.rejects(getTweetsByUsername("user"), /HTTPS/);
  assert.equal(fetch.mock.callCount(), 0);
});

test("a retired legacy endpoint stops before the timeline request", async (t) => {
  setup(t, {});
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(new URL(url).hostname, "api.twitterapi.io");
    assert.equal(init.headers["X-API-Key"], "old");
    return new Response(null, { status: 410 });
  });
  await assert.rejects(getTweetsByUsername("user"), /410/);
});

test("an upstream error cannot turn into an empty score or expose its body", async (t) => {
  setup(t, { TWITTER_COMPAT_ORIGIN: origin, TWITTER_COMPAT_KEY: key });
  t.mock.method(globalThis, "fetch", async () => Response.json({ status: "error", message: key }));
  await assert.rejects(getTweetsByUsername("user"), { message: "X data provider returned an error." });
});
