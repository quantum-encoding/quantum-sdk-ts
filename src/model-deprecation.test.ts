// Model deprecation (gateway 2026-11-19) and the pricing table's wire shape.
//
// Tests import the compiled dist/ output (the build runs first in the test
// script), matching what consumers of the package actually execute.

import { test } from "node:test";
import assert from "node:assert/strict";

import { QuantumClient } from "../dist/client.js";
import { APIError, isModelDeprecatedError } from "../dist/index.js";

const API_KEY = "qai_test_key";

// What deprecated_models.go writes for a request naming a deprecated model.
const DEPRECATED_BODY = JSON.stringify({
  error: {
    message: 'model "claude-sonnet-4-6" is deprecated — use "claude-sonnet-5-5" (see /qai/v1/models)',
    type: "invalid_request",
    code: "MODEL_DEPRECATED",
  },
});

function clientAnswering(status: number, body: string, headers: Record<string, string> = {}) {
  let calls = 0;
  const fetchMock = (async (): Promise<Response> => {
    calls++;
    return new Response(body, {
      status,
      headers: { "Content-Type": "application/json", ...headers },
    });
  }) as typeof globalThis.fetch;
  return { client: new QuantumClient(API_KEY, { fetch: fetchMock }), calls: () => calls };
}

test("the model list reads deprecated and replacement", async () => {
  const { client } = clientAnswering(200, JSON.stringify({
    models: [
      { id: "claude-sonnet-4-6", provider: "anthropic", display_name: "Claude Sonnet 4.6", deprecated: true, replacement: "claude-sonnet-5-5" },
      { id: "claude-sonnet-5-5", provider: "anthropic", display_name: "Claude Sonnet 5.5" },
    ],
  }));
  const models = await client.listModels();
  assert.equal(models[0].deprecated, true);
  assert.equal(models[0].replacement, "claude-sonnet-5-5");
  assert.equal(models[1].deprecated, undefined);
});

test("chat naming a deprecated model throws MODEL_DEPRECATED with the replacement", async () => {
  const { client, calls } = clientAnswering(400, DEPRECATED_BODY, { "Qai-Model-Replacement": "claude-sonnet-5-5" });
  await assert.rejects(
    client.chat({ model: "claude-sonnet-4-6", messages: [{ role: "user", content: "hi" }] }),
    (err: unknown) => {
      assert.ok(isModelDeprecatedError(err));
      const e = err as APIError;
      assert.equal(e.statusCode, 400);
      assert.equal(e.replacement, "claude-sonnet-5-5");
      return true;
    },
  );
  assert.equal(calls(), 1, "a 400 is final");
});

test("chatStream naming a deprecated model throws before any event", async () => {
  const { client } = clientAnswering(400, DEPRECATED_BODY, { "Qai-Model-Replacement": "claude-sonnet-5-5" });
  await assert.rejects(async () => {
    for await (const _ of client.chatStream({ model: "claude-sonnet-4-6", messages: [{ role: "user", content: "hi" }] })) {
      assert.fail("no event expected");
    }
  }, (err: unknown) => isModelDeprecatedError(err));
});

test("an error without the header has no replacement", async () => {
  const { client } = clientAnswering(400, JSON.stringify({ error: { message: "bad", type: "invalid_request", code: "INVALID_REQUEST" } }));
  await assert.rejects(
    client.chat({ model: "m", messages: [{ role: "user", content: "hi" }] }),
    (err: unknown) => err instanceof APIError && err.replacement === undefined && !err.isModelDeprecated(),
  );
});

test("getPricing flattens the map keyed by model id, sorted by id", async () => {
  // routes_meta.go handlePricing writes {"pricing": {<id>: entry}, "count", "margin"}.
  const { client } = clientAnswering(200, JSON.stringify({
    pricing: {
      "grok-imagine-image": { provider: "xai", model: "grok-imagine-image", display_name: "Grok Imagine", category: "Image", per_unit_price: 0.077, price_unit: "per image" },
      "claude-sonnet-5-5": { provider: "anthropic", model: "claude-sonnet-5-5", display_name: "Claude Sonnet 5.5", category: "Text", input_per_million: 3.3, output_per_million: 16.5 },
    },
    count: 2,
    margin: 0.1,
  }));
  const pricing = await client.getPricing();
  assert.equal(pricing.length, 2);
  assert.equal(pricing[0].id, "claude-sonnet-5-5");
  assert.equal(pricing[0].input_per_million, 3.3);
  assert.equal(pricing[1].id, "grok-imagine-image");
  assert.equal(pricing[1].display_name, "Grok Imagine");
});
