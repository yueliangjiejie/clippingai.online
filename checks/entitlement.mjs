// Ephemeral local key and SQLite. No provider calls or checkout.
import assert from "node:assert/strict";
import {mock} from "node:test";
import {WaffoPancake} from "@waffo/pancake-ts";
import {createHmac,generateKeyPairSync,sign} from "node:crypto";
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
const product={metadata:{trialDays:30},id:"prod1",status:"active",billingPeriod:"monthly",hasProdVersion:true,prices:[{currency:"USD",priceInfo:{amount:"9.00",trialAmount:"4.00"}}]};
const client={graphql:{query:async()=>({data:{store,subscriptionProducts:[product]}})}};
assert.deepEqual(await offers(service,client),{});
db.exec("INSERT INTO cloud_engine_status VALUES(1,datetime('now'))");
assert.deepEqual(await offers(service,client),{"pro-monthly":"prod1"});
for (const [obj,key,invalid] of [[notices,"testMode",true],[store,"prodEnabled",false],[store,"id","other"],
  [notices,"events",[]],[product,"hasProdVersion",false],[product,"billingPeriod","yearly"],[product.prices[0].priceInfo,"amount","6"],
  [product.prices[0].priceInfo,"trialAmount","0"],[product.metadata,"trialDays",7]]) {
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

// A manual-redirect fetch cannot read Location. It must receive the checkout
// URL as JSON, otherwise the browser repeats the session-creating request.
const pem=privateKey.export({type:"pkcs8",format:"pem"});
const merchantId="MER_1234567890123456789012";
const sdk=new WaffoPancake({merchantId,privateKey:pem,environment:"prod"});
const checkoutEnv={...service,WAFFO_MERCHANT_ID:merchantId,WAFFO_PRIVATE_KEY:pem};
const checkout=new URL("/api/pay/checkout?tier=pro-monthly",url);
const payload=Buffer.from(JSON.stringify({email:"new@example.invalid",exp:Date.now()+60000})).toString("base64url");
const cookie="shipsite_session="+payload+"."+createHmac("sha256","local|dev").update(payload).digest("base64url");
const checkoutUrl="https://checkout.example.invalid/session#test";
mock.method(Object.getPrototypeOf(sdk.graphql),"query",client.graphql.query);
const create=mock.method(Object.getPrototypeOf(sdk.checkout.authenticated),"create",async()=>({checkoutUrl}));
try {
  const open=accept=>apiResponse(new Request(checkout,{headers:{accept,cookie}}),checkoutEnv,checkout);
  const result=await open("application/json");
  assert.equal(result.status,200);
  assert.equal(result.headers.get("cache-control"),"no-store");
  assert.equal((await result.json()).url,checkoutUrl);
  assert.equal(create.mock.callCount(),1);
  assert.equal(create.mock.calls[0].arguments[0].withTrial,true);
  const direct=await open("text/html");
  assert.equal(direct.status,302);
  assert.equal(direct.headers.get("location"),checkoutUrl);
  assert.equal(create.mock.callCount(),2);
  for (const [tier,period,amount] of [["pro-yearly","yearly","90"],["studio-monthly","monthly","19"],["studio-yearly","yearly","190"]]) {
    checkout.searchParams.set("tier",tier);
    checkoutEnv.WAFFO_PRICE_MAP=JSON.stringify({[tier]:tier});
    Object.assign(product,{id:tier,billingPeriod:period,metadata:{},prices:[{currency:"USD",priceInfo:{amount}}]});
    assert.equal((await open("application/json")).status,200);
    const params=create.mock.calls.at(-1).arguments[0];
    assert.equal(params.productId,tier);
    assert.equal(params.withTrial,false);
  }
  db.exec("DELETE FROM cloud_engine_status");
  assert.equal((await open("application/json")).status,400);
  assert.equal((await open("text/html")).headers.get("location"),"/pricing/?checkout=unavailable#plans");
  assert.equal(create.mock.callCount(),5);
  console.log("PASS one checkout session per JSON or direct browser request");
} finally { mock.restoreAll(); }
