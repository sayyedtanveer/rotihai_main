import test from 'node:test';
import assert from 'node:assert/strict';
import type {Express} from 'express';
import type {Runtime} from '../server/direct/store';
import {commerce} from '../server/direct/commerce';

test('partner statements omit operational queue diagnostics; admins retain them', async () => {
  const routes = new Map<string, Function>();
  const app = {
    get(path:string,...handlers:Function[]){ routes.set(path,handlers.at(-1)!); },
    post(){},
  } as unknown as Express;
  const sql: string[] = [];
  const db = {
    release(){},
    async query(query:string){
      sql.push(query);
      if(query.includes('SELECT c.id,c.chef_id,c.status')) return {rows:[{
        id:'00000000-0000-4000-8000-000000000001',chef_id:'chef',name:'Kitchen',status:'active'
      }]};
      if(query.includes('AS "unknownCosts"')) return {rows:[{conversations:0,carts:0,converted:0,handovers:0,unknownCosts:0,recordedCost:null}]};
      if(query.includes('count(*)::int checked')) return {rows:[{checked:0,exceptions:0}]};
      if(query.includes('FROM (') && query.includes('next_attempt_at')) return {rows:[{connection_id:'00000000-0000-4000-8000-000000000001',pending:2}]};
      return {rows:[]};
    }
  };
  const rt={env:'qa',key:'fixture',allowed:()=>true,pool:{connect:async()=>db}} as unknown as Runtime;
  commerce(app,rt,[],[]);
  async function read(path:string,identity:object){
    let body:any, status=200;
    const res={set(){return this;},json(v:any){body=v;return this;},sendStatus(n:number){status=n;return this;}};
    await routes.get(path)!({...identity,query:{period:'2026-12'},params:{},get:()=>undefined},res);
    assert.equal(status,200);
    return body;
  }
  const partner=await read('/api/partner/whatsapp/commerce',{partner:{partnerId:'partner',chefId:'chef'}});
  assert.equal(partner.hotels[0].queue,undefined);
  assert.ok(!sql.some(q=>q.includes('next_attempt_at')));
  sql.length=0;
  const admin=await read('/api/admin/whatsapp/commerce',{admin:{adminId:'admin'}});
  assert.equal(admin.hotels[0].queue.pending,2);
  assert.ok(sql.some(q=>q.includes('next_attempt_at')));
});
