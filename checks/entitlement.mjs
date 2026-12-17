// Ephemeral local key and SQLite. No provider calls or checkout.
import assert from "node:assert/strict";
import {generateKeyPairSync,sign} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {apiResponse} from "../backend/api.mjs";

const db=new DatabaseSync(":memory:");
db.exec(readFileSync("migrations/0005_payment_webhooks.sql","utf8"));
db.exec(readFileSync("migrations/0003_cloud_video_jobs.sql","utf8"));
db.exec(readFileSync("migrations/0006_cloud_delivery.sql","utf8"));
const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
const env={
  WAFFO_WEBHOOK_TEST_PUBLIC_KEY:publicKey.export({type:"spki",format:"pem"}),
  SHIPSITE_ENVIRONMENT:"preview", WAFFO_STORE_ID:"store",
  DB:{
    prepare(sql) {
      const q=db.prepare(sql);
      return {first:()=>q.get(),bind:(...args)=>({run:()=>({meta:q.run(...args)}),first:()=>q.get(...args)})};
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
  const body=JSON.stringify({mode:"test",storeId:"store",id:"entity",eventId:"payment"+seconds,eventType,
    timestamp:new Date(1700000000000+seconds*1000).toISOString(),
    data:{merchantProvidedBuyerIdentity:"owner@example.invalid",currentPeriodEnd:"2030-01-01T00:00:00Z",billingPeriod:"monthly",currency:"USD",buyerEmail:"owner@example.invalid",orderId:"order",orderMetadata:{shipsite_tier_id:"pro-monthly"},...overrides}});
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
await deliver("subscription.renewed",6,400,{merchantProvidedBuyerIdentity:""});
await deliver("subscription.renewed",6,400,{billingPeriod:"yearly"});
await deliver("subscription.renewed",6,400,{currentPeriodEnd:"invalid"});
assert.equal(status(),"canceled");
await deliver("subscription.renewed",6);
assert.equal(status(),"active");
await deliver("refund.succeeded",7,200,{refundedAmount:"12.00",originalChargedAmount:"12.00"});
assert.equal(status(),"refunded");
console.log("PASS identity, period, full refund");

const {offers}=await import("../backend/api.mjs");
const service={...env,SHIPSITE_ENVIRONMENT:"production",WAFFO_PRICE_MAP:'{"pro-monthly":"prod1"}',
  WAFFO_MERCHANT_ID:"fixture",WAFFO_PRIVATE_KEY:"fixture",GOOGLE_CLIENT_ID:"dev",GOOGLE_CLIENT_SECRET:"local",
  MEDIA:{},CLOUD_ENGINE_TOKEN:"fixture",NEXT_PUBLIC_SITE_URL:"https://example.invalid"};
const notices={channel:"http",url:"https://example.invalid/api/pay/webhook",testMode:false,
  events:["subscription.activated","subscription.renewed","subscription.plan_changed","subscription.recovered","subscription.canceled","refund.succeeded"]};
const store={id:"store",prodEnabled:true,storeWebhooks:[notices]};
const product={id:"prod1",status:"active",billingPeriod:"monthly",hasProdVersion:true,prices:[{currency:"USD",priceInfo:{amount:"12.00"}}]};
const client={graphql:{query:async()=>({data:{store,subscriptionProducts:[product]}})}};
assert.deepEqual(await offers(service,client),{});
db.exec("INSERT INTO cloud_engine_status VALUES(1,datetime('now'))");
assert.deepEqual(await offers(service,client),{"pro-monthly":"prod1"});
for (const [obj,key,invalid] of [[notices,"testMode",true],[store,"prodEnabled",false],[store,"id","other"],
  [notices,"events",[]],[product,"hasProdVersion",false],[product,"billingPeriod","yearly"],[product.prices[0].priceInfo,"amount","6"]]) {
  const saved=obj[key];obj[key]=invalid;
  assert.deepEqual(await offers(service,client),{});
  obj[key]=saved;
}
const me=new URL("/api/auth/me",url);
const signedOut=await apiResponse(new Request(me,{headers:{authorization:"Bearer owner@example.invalid"}}),service,me);
assert.equal((await signedOut.json()).signedIn,false);
console.log("PASS catalog & readiness checks, bearer rejected as account");

const second={orderId:"next",merchantProvidedBuyerIdentity:"other@example.invalid"};
await deliver("subscription.canceled",12,200,second);
assert.equal((await deliver("subscription.activated",11,200,second)).granted,false);
console.log("PASS cancellation received before activation");
