import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
import {qaLiveUpdates} from "../scripts/build-qa-web.mjs";

const api="https://rotihai-main-uzjl.onrender.com";
const previous="wss://rotihai-main-uzjl.onrender.com";
async function client(ws) {
  const result=await build({entryPoints:["client/src/lib/fetchClient.ts"],bundle:true,
    write:false,platform:"browser",format:"esm",
    define:{"import.meta.env":JSON.stringify({VITE_API_URL:api,VITE_WS_URL:ws})}});
  return (await import("data:text/javascript;base64,"+Buffer.from(result.outputFiles[0].contents).toString("base64"))).getWebSocketURL;
}
test("QA standard setup, explicit overrides and rollback preserve live update paths",async()=>{
  for(const original of [previous,"wss://custom.invalid/path"]) {
    const before=await client(original);
    const simplified=await client(qaLiveUpdates({VITE_API_URL:api,VITE_WS_URL:original===previous?undefined:original}));
    const restored=await client(original);
    for(const path of ["/ws?type=customer","/ws?type=chef","/ws?type=delivery","/ws"]) {
      assert.equal(before(path),original+path);
      assert.equal(simplified(path),before(path));
      assert.equal(restored(path),before(path));
    }
  }
  assert.equal(qaLiveUpdates({VITE_API_URL:api,VITE_WS_URL:previous}),previous);
});
test("unknown hosts and empty overrides cannot silently change destinations",()=>{
  for(const origin of [undefined,"","http://localhost",api+".invalid","https://production.invalid"])
    assert.throws(()=>qaLiveUpdates({VITE_API_URL:origin}));
  assert.throws(()=>qaLiveUpdates({VITE_API_URL:api,VITE_WS_URL:""}));
});
test("mobile development starts the same two services without a fixed network address",()=>{
  const {scripts}=JSON.parse(readFileSync("package.json","utf8"));
  assert.equal(scripts["dev:mobile"],"npm run dev:all");
  assert.equal(scripts["build:client"],"vite build");
});
