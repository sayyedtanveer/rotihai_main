const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const {createHash,randomBytes}=require('node:crypto');
require('tsx/cjs');
const {S3Client,HeadObjectCommand,GetObjectCommand}=require('@aws-sdk/client-s3');
const {installQaDownloads}=require('../server/qaDownloads.ts');

test('private QA downloads verify dashboard bytes and reject invalid releases',async t=>{
  const sha=b=>createHash('sha256').update(b).digest('hex');
  const key=randomBytes(32).toString('hex');
  const content=Buffer.from('PK\x03\x04fixture');
  const item={source:'r2',sha256:sha(content),version:'1.0.0',bytes:content.length,
    date:new Date(Date.now()-10000),expiry:new Date(Date.now()+3600000)};
  const env={...process.env};
  t.after(()=>{process.env=env});
  process.env={...env,QA_DOWNLOAD_KEY_SHA256:sha(key),ROTIHAI_HOSTED_QA:'true',
    QA_APK_R2_ACCOUNT_ID:'0'.repeat(32),QA_APK_R2_ACCESS_KEY_ID:'fixture',
    QA_APK_R2_SECRET_ACCESS_KEY:'fixture',QA_ANDROID_BUILDS:JSON.stringify({partner:item})};
  let handler,heads=0,gets=0,body=content,fail=false;
  const head={ContentType:'application/vnd.android.package-archive',ContentLength:item.bytes,ETag:'"v1"'};
  t.mock.method(S3Client.prototype,'send',async function(command){
    assert.equal(command.input.Bucket,'rotihai-qa-apks');
    assert.equal(command.input.Key,'android/partner/'+item.sha256+'.apk');
    if(command instanceof HeadObjectCommand){heads++;return {...head}}
    assert.ok(command instanceof GetObjectCommand);
    assert.equal(command.input.IfMatch,head.ETag);
    gets++;
    if(fail)throw Error('fixture');
    return {...head,Body:Readable.from([body.subarray(0,3),body.subarray(3)])};
  });
  installQaDownloads({post(path,fn){assert.equal(path,'/api/qa-downloads');handler=fn}});
  async function attempt(token=key){
    let answer;
    await handler({get:()=> 'Bearer '+token},{set(){},sendStatus(s){answer=s},json(rows){
      assert.deepEqual(rows.filter(x=>x.role!=='partner'),[{role:'customer'},{role:'rider'}]);
      answer=!!rows.find(x=>x.role==='partner').url;
    }});
    return answer;
  }
  assert.equal(await attempt('wrong'),403);
  process.env.ROTIHAI_HOSTED_QA='false';
  assert.equal(await attempt(),false);
  assert.equal(heads,0);
  process.env.ROTIHAI_HOSTED_QA='true';
  head.Metadata={sha256:'bad'};
  assert.equal(await attempt(),false);
  head.Metadata.sha256=item.sha256;
  assert.equal(await attempt(),true);
  assert.equal(gets,0);
  delete head.Metadata;
  assert.deepEqual(await Promise.all([attempt(),attempt()]),[true,true]);
  assert.equal(await attempt(),true);
  assert.equal(gets,1);
  head.ETag='"v2"';
  for(body of [Buffer.alloc(item.bytes),content.subarray(1),Buffer.concat([content,content])]){
    assert.equal(await attempt(),false);
  }
  body=content;
  fail=true;
  assert.equal(await attempt(),false);
  fail=false;
  assert.equal(await attempt(),true);
  assert.equal(gets,6);
  head.ContentType='text/plain';
  assert.equal(await attempt(),false);
  assert.equal(gets,6);
});
