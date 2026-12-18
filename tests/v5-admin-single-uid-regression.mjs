import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { handle } = require("../api/v5-admin.js")._test;

const operatorUid = "11111111-1111-4111-8111-111111111111";
const otherUid = "22222222-2222-4222-8222-222222222222";
const baseEnv = {
  VERCEL_ENV: "production",
  V5_ADMIN_PRODUCTION_ENABLED: "true",
  V4_PRODUCTION_SUPABASE_PROJECT_REF: "vctisuglfoxyuwlvyjee",
  V4_PRODUCTION_SUPABASE_URL: "https://vctisuglfoxyuwlvyjee.supabase.co",
  V4_PRODUCTION_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_only",
  V5_ADMIN_SERVICE_ROLE_KEY: "sb_secret_test_only",
};

async function callAdmin({ uid, allowlist }) {
  let authRequests = 0;
  const response = {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.body = body;
    },
  };
  await handle(
    {
      method: "GET",
      url: "/api/v5-admin",
      headers: {
        host: "tutor.rapid4grad.com",
        authorization: "Bearer header.payload.signature",
      },
    },
    response,
    {
      env: { ...baseEnv, V5_ADMIN_OPERATOR_UIDS: allowlist },
      fetchImpl: async () => {
        authRequests += 1;
        return {
          ok: true,
          status: 200,
          json: async () => ({ id: uid, is_anonymous: false }),
        };
      },
    },
  );
  return { response, authRequests };
}

test("denies an authenticated user whose Auth UID is not allowlisted", async () => {
  const { response, authRequests } = await callAdmin({
    uid: otherUid,
    allowlist: operatorUid,
  });
  assert.equal(response.statusCode, 403);
  assert.equal(JSON.parse(response.body).error, "operator_denied");
  assert.equal(authRequests, 1);
});

test("fails closed when production has more than one operator UID", async () => {
  const { response, authRequests } = await callAdmin({
    uid: operatorUid,
    allowlist: operatorUid + "," + otherUid,
  });
  assert.equal(response.statusCode, 404);
  assert.equal(JSON.parse(response.body).error, "not_available");
  assert.equal(authRequests, 0);
});
