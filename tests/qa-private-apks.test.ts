import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomBytes} from 'node:crypto';
import {once} from 'node:events';
import express from 'express';
import {S3Client} from '@aws-sdk/client-s3';
import {installQaDownloads} from '../server/qaDownloads';

test('Tester key gates QA-only private APK links and isolates missing builds', async t=>{
  const old=process.env;
  const key=randomBytes(32).toString('hex');
  const sha256='b'.repeat(64);
  const item={source:'r2',bytes:500,sha256,version:'1.0.0',date:new Date().toISOString(),expiry:new Date(Date.now()+3600000).toISOString()};
  process.env={...old,ROTIHAI_HOSTED_QA:'true',QA_APK_R2_ACCOUNT_ID:'a'.repeat(32),
    QA_APK_R2_ACCESS_KEY_ID:'fixture',QA_APK_R2_SECRET_ACCESS_KEY:'fixture-only',
    QA_DOWNLOAD_KEY_SHA256:createHash('sha256').update(key).digest('hex'),
    QA_ANDROID_BUILDS:JSON.stringify({customer:item,partner:{...item,bytes:100},rider:{...item,sha256:'../customer'}})};
  t.after(()=>{process.env=old});
  const head=t.mock.method(S3Client.prototype,'send',async()=>({ContentLength:500,Metadata:{sha256},ContentType:'application/vnd.android.package-archive'}));
  const app=express();
  installQaDownloads(app);
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>{server.close()});
  await once(server,'listening');
  const addr=server.address();
  assert.ok(addr && typeof addr==='object');
  const request=(value:string)=>fetch('http://127.0.0.1:'+addr.port+'/api/qa-downloads',{method:'POST',headers:{Authorization:'Bearer '+value}});
  assert.equal((await request('0'.repeat(64))).status,403);
  assert.equal(head.mock.callCount(),0);
  const response=await request(key);
  assert.match(response.headers.get('cache-control')!,/no-store/);
  const [first,...rest]=await response.json();
  const url=new URL(first.url);
  assert.equal(url.hostname,'a'.repeat(32)+'.r2.cloudflarestorage.com');
  assert.equal(url.pathname,'/rotihai-qa-apks/android/customer/'+sha256+'.apk');
  assert.equal(url.searchParams.get('X-Amz-Expires'),'300');
  assert.ok(url.searchParams.has('X-Amz-Signature'));
  assert.ok(!first.url.includes(key));
  assert.deepEqual(rest,[{role:'partner'},{role:'rider'}]);
  assert.equal(head.mock.callCount(),2);
  delete process.env.ROTIHAI_HOSTED_QA;
  assert.deepEqual(await (await request(key)).json(),['customer','partner','rider'].map(role=>({role})));
  assert.equal(head.mock.callCount(),2);
});
