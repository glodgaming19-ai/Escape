import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { POST } from "../app/api/admin/route";
import { recoveryFragment } from "../rental/recovery";

test("recovery fragments drop refresh credentials and ignore other flows", () => {
  assert.deepEqual(recoveryFragment("#access_token=a.b.c&refresh_token=secret&type=recovery"), {access:"a.b.c"});
  assert.deepEqual(recoveryFragment("#type=recovery&token_hash=abc"), {tokenHash:"abc"});
  assert.deepEqual(recoveryFragment("#error_code=otp_expired"), {expired:true});
  assert.equal(recoveryFragment("#type=signup&access_token=a.b.c"), null);
});

test("recovery uses Supabase user authorization and preserves staff roles", async (t) => {
  const origin = "https://www.glodcore.in";
  const auth = "https://test.invalid";
  Object.assign(process.env, {SITE_URL:origin,SUPABASE_URL:auth,SUPABASE_ANON_KEY:"public-test",SUPABASE_SERVICE_ROLE_KEY:"server-test"});
  delete process.env.VERCEL_ENV;
  let authFailure = 0;
  const user = {id:"test-user",email_confirmed_at:"2026-01-01"};
  const email = "test@example.com", password = "example only password";
  const access = "test.staff.token", tokenHash = "a".repeat(64);
  let role: string|null = "admin", writes=0, signouts=0, requests=0, codes=0;
  t.mock.method(globalThis, "fetch", async (input: string, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, auth);
    const headers = new Headers(init.headers);
    const body = JSON.parse(String(init.body || "{}"));
    if (url.pathname === "/rest/v1/rpc/consume_limit") return Response.json(true);
    if (url.pathname === "/rest/v1/rpc/rental_role") return Response.json(role);
    if (url.pathname === "/auth/v1/recover") {
      assert.equal(url.searchParams.get("redirect_to"),origin+"/admin/login");
      assert.equal(body.email,email);
      requests++;
      if (authFailure) return Response.json({msg:"secret SMTP response"},{status:authFailure});
      return Response.json({});
    }
    if (url.pathname === "/auth/v1/verify") {
      assert.equal(body.type,"recovery");
      assert.ok(body.token_hash===tokenHash || (body.email===email && body.token==="123456"));
      codes++;
      return Response.json({user,access_token:access,refresh_token:"test",expires_in:3600,token_type:"bearer"});
    }
    if (url.pathname === "/auth/v1/user") {
      if(headers.get("Authorization")!=="Bearer "+access)
        return Response.json({message:"expired"},{status:401});
      if(init.method==="PUT"){
        assert.equal(headers.get("apikey"),"public-test");
        assert.deepEqual(body,{password});
        writes++;
      }
      return Response.json(user);
    }
    assert.equal(url.pathname,"/auth/v1/logout");
    signouts++;
    return Response.json({});
  });
  const send = (fields:object) => POST(new NextRequest(origin+"/api/admin",{
    method:"POST",headers:{origin},body:JSON.stringify({action:"reset",password,...fields}),
  }));
  assert.equal((await send({action:"recover",email})).status,200);
  assert.equal(requests,1);
  for (authFailure of [429,400,500]) {
    const response = await send({action:"recover",email});
    assert.equal(response.status,authFailure===429?429:503);
    assert.doesNotMatch(await response.text(),/secret SMTP response/);
  }
  assert.equal((await send({access:"bad.link.token"})).status,400);
  assert.equal((await send({access,password:"short"})).status,400);
  role=null;
  assert.equal((await send({access})).status,400);
  assert.equal(writes,0);
  role="owner";
  for(const proof of [{access},{email,code:"123456"},{tokenHash}]){
    const response=await send(proof);
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{ok:true});
  }
  assert.deepEqual([writes,codes,signouts],[3,2,3]);
});
