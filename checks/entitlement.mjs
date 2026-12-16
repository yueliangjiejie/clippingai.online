// Ephemeral local key and SQLite. No provider calls or checkout.
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {apiResponse} from "../backend/api.mjs";

const db=new DatabaseSync(":memory:");
db.exec(readFileSync("migrations/0005_payment_webhooks.sql","utf8"));
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const env={
  WAFFO_WEBHOOK_TEST_PUBLIC_KEY:publicKey.export({type:"spki",format:"pem"}),
  SHIPSITE_ENVIRONMENT:"preview",
  DB:{
    prepare(sql) {
      const q=db.prepare(sql);
      return {bind:(...args)=>({run:()=>({meta:q.run(...args)}),first:()=>q.get(...args)})};
    },
    batch(queries) {
      db.exec("BEGIN");
      try {
        const result=queries.map(q=>q.run());
        db.exec("COMMIT");
        return result;
      } catch (e) {db.exec("ROLLBACK");throw e;}
    },
  }
};
const url=new URL("https://example.invalid/api/pay/webhook");
async function deliver(eventType,seconds,expected=200,overrides={}) {
  const t=Date.now();
  const body=JSON.stringify({mode:"test",id:"entity",eventId:"payment",eventType,
    timestamp:new Date(1700000000000+seconds*1000).toISOString(),
    data:{buyerEmail:"owner@example.invalid",orderId:"order",orderMetadata:{shipsite_tier_id:"pro-monthly"},...overrides}});
  const sig=sign("RSA-SHA256",Buffer.from(t+"."+body),privateKey).toString("base64");
  const response=await apiResponse(new Request(url,{method:"POST",body,
    headers:{"x-waffo-signature":"t="+t+",v1="+sig}}),env,url);
  assert.equal(response.status,expected);
  return response.json();
}
const status=()=>db.prepare("SELECT status FROM shipsite_entitlements").get()?.status;
env.SHIPSITE_ENVIRONMENT="production";
await deliver("subscription.activated",1,400);
env.SHIPSITE_ENVIRONMENT="preview";
db.exec("CREATE TRIGGER outage BEFORE INSERT ON shipsite_entitlements BEGIN SELECT RAISE(ABORT,'test outage'); END");
await deliver("subscription.activated",1,503);
assert.equal(db.prepare("SELECT count(*) AS n FROM shipsite_payment_events").get().n,0);
db.exec("DROP TRIGGER outage");
assert.equal((await deliver("subscription.activated",1)).granted,true);
assert.equal((await deliver("subscription.activated",1)).duplicate,true);
await deliver("subscription.canceling",2);
assert.equal(status(),"active");
await deliver("subscription.canceled",4);
assert.equal(status(),"canceled");
await deliver("subscription.renewed",3);
assert.equal(status(),"canceled");
await deliver("subscription.recovered",5,200,{orderMetadata:{shipsite_tier_id:"unknown"}});
assert.equal(status(),"canceled");
console.log("PASS local signature, production rejection, retry, deduplication, cancellation and late events");
