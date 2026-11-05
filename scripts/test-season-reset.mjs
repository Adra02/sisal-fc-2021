import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {GET as accountGET,POST as accountPOST} from '../api/account.js';
import {GET as clubGET,POST as clubPOST} from '../api/club-data.js';
import {GET as photoGET} from '../api/player-photo.js';
import {COOKIE,hashPassword,hashToken} from '../lib/accounts.js';
import {photoIdentity} from '../lib/player-identity.js';
import {withStoreRequest,pinRoleForWrite,readAllFiles} from '../lib/shared-store.js';

const db=new PGlite();
const setup=async file=>db.exec(await fs.readFile(new URL('../'+file,import.meta.url),'utf8'));
const first=async(sql,p=[]) => (await db.query(sql,p)).rows[0];
const dump=async table=>(await db.query(`select to_jsonb(t) as row from ${table} t order by to_jsonb(t)::text`)).rows;
const owner='00000000-0000-4000-8000-000000000001',admin='00000000-0000-4000-8000-000000000002',member='00000000-0000-4000-8000-000000000003';
const pending='00000000-0000-4000-8000-000000000004',news='00000000-0000-4000-8000-000000000005';
const lease='00000000-0000-4000-8000-000000000006',edition='00000000-0000-4000-8000-000000000007';
const secret='Password simulata per test!';
const hash=await hashPassword(secret),token=key=>key.repeat(43);
const sessions=[['a',owner],['b',admin],['c',member],['d',owner]];
const photo=photoIdentity('328794','AdraTheTrue02');
let checks=0;
const check=(value,label)=>{assert(value,label);checks++;};
const equal=(actual,expected,label)=>{assert.deepEqual(actual,expected,label);checks++;};
const origin='https://sisal.test';
process.env.SUPABASE_URL='https://local.supabase.co';
process.env.SUPABASE_SECRET_KEY='test-only';
delete process.env.GEMINI_API_KEY;
let seq=0;
const rpc=async(name,args)=>{
 const keys=Object.keys(args);
 return (await first(`select public.${name}(${keys.map((k,i)=>k+' => $'+(i+1)).join(',')}) as value`,Object.values(args))).value;
};
globalThis.fetch=async(input,options)=>{
 const url=new URL(input);assert.equal(url.hostname,'local.supabase.co');
 try{
  if(url.pathname.startsWith('/rest/v1/rpc/'))return Response.json(await rpc(url.pathname.split('/').at(-1),JSON.parse(options.body)));
  if(url.pathname==='/rest/v1/player_photos')return Response.json((await db.query('select record,image_path,revision from public.player_photos where player_key=$1',[url.searchParams.get('player_key').slice(3)])).rows);
  if(url.pathname.startsWith('/storage/v1/object/authenticated/sisal-images/players/'))return new Response(Buffer.from([255,216,255,217]));
  assert.fail('Unexpected URL: '+url.pathname);
 }catch(e){return Response.json({message:e.message},{status:400});}
};
const request=(url,p,k,headers={})=>new Request(origin+url,{method:p?'POST':'GET',
 headers:{Origin:origin,'Content-Type':'application/json','X-Real-IP':String(++seq),...(k?{Cookie:COOKIE+'='+token(k)}:{}),...headers},body:p?JSON.stringify(p):undefined});
const call=async(p,k,headers={})=>{
 const r=await (p?accountPOST:accountGET)(request('/api/account'+(p?'':'?action=season_reset_status'),p,k,headers));
 return {status:r.status,data:await r.json()};
};
try{
 await db.exec('create role anon;create role authenticated;create role service_role;');
 for(const f of ['setup/01-database.sql','setup/accounts/01-accounts.sql','scripts/fixtures/accounts-v12.sql','setup/08-club-editorial.sql','setup/20-gazzetta-automatica.sql','setup/21-gazzetta-cinque-partite.sql'])await setup(f);
 for(const [id,key,name,isAdmin,isOwner,status] of [[owner,'adrathetrue02','AdraTheTrue02',true,true,'active'],[admin,'vice','Vice',true,false,'active'],[member,'compagno','Compagno',false,false,'active'],[pending,'nuovo','Nuovo',false,false,'pending']])
  await db.query('insert into club_accounts(id,player_key,display_name,password_hash,is_admin,is_owner,status,appearance) values($1,$2,$3,$4,$5,$6,$7,$8)',[id,key,name,hash,isAdmin,isOwner,status,{coat:'black',helmetVisible:'off',number:'11'}]);
 for(const [key,id] of sessions)await db.query('insert into club_sessions(token_hash,account_id) values($1,$2)',[hashToken(token(key)),id]);
 await db.query('insert into club_import_tokens(token_hash,account_id) values($1,$2)',[hashToken(token('t')),owner]);
 await db.query('insert into club_reset_tokens(token_hash,account_id) values($1,$2),($3,$4)',[hashToken(token('r')),owner,hashToken(token('s')),member]);
 await db.query("insert into communications(id,title,body,image_path) values($1,'Bacheca','Testo','news/a.jpg')",[news]);
 await db.query('insert into communication_reactions(communication_id,device_id) values($1,$2)',[news,owner]);
 await db.query("insert into club_editions(id,fingerprint,model) values($1,'old-fingerprint','{\"title\":\"Vecchia edizione\"}')",[edition]);
 await db.query('insert into club_event_reads(account_id,event_id) select $1,id from club_events',[owner]);
 await db.query("update club_editorial_lock set lease=$1,until_at=now()+interval '1 hour',attempted_at=now()",[lease]);
 await db.query("update club_paper_queue53 set fingerprint='old-fingerprint',due_at=now(),generation=7,actor_id=$1",[owner]);
 await db.query('update team_state set files=$1,totals=$2,memory=$3',[{players:{parsed:[{name:'AdraTheTrue02',gamesPlayed:77}]},league:{parsed:[]}}, {totals:{matches:88},url:'https://example.test/old-fc'}, {schemaVersion:1,snapshots:[{fingerprint:'old'}]}]);
 await db.query('insert into player_photos(player_key,record,image_path) values($1,$2,$3),($4,$5,$6)',[photo,{playerKey:photo,playerName:'AdraTheTrue02',clubId:'328794'},'players/owner.jpg','player-42',{playerKey:'player-42',playerName:'Compagno'},'players/member.jpg']);
 const dataBeforeInstall=(await db.query('select role,files,totals,memory,revision from team_state order by role')).rows;
 for(let i=0;i<2;i++)await setup('setup/22-azzera-stagione.sql');
 equal((await db.query('select role,files,totals,memory,revision from team_state order by role')).rows,dataBeforeInstall,'install twice without erasing season');
 equal(await dump('club_reset_tokens').then(x=>x.map(r=>r.row.account_id)),[member],'only old owner recovery codes invalidated');
 for(const role of ['anon','authenticated','service_role'])equal((await first("select has_function_privilege($1,'public.sisal_season_reset(text,boolean,integer,jsonb)','EXECUTE') as allowed",[role])).allowed,role==='service_role','RPC grant '+role);
 const badRecovery=await call({action:'reset_token',id:owner,currentPassword:secret},'b');
 equal(badRecovery.data.code,'OWNER_RECOVERY','admin cannot impersonate owner via recovery');
 await db.query('insert into club_reset_tokens(token_hash,account_id,owner_emergency) values($1,$2,true)',[hashToken(token('e')),owner]);
 const preserved=['club_accounts','club_sessions','club_import_tokens','club_reset_tokens','player_photos','communications','communication_reactions'];
 const original=await Promise.all(preserved.map(dump));
 const nonPaper=await first("select jsonb_agg(to_jsonb(e) order by id) as items from club_events e where kind<>'paper'");
 const data=(await call(null,'a')).data;
 check(data.hasData&&data.ownFiles===2&&data.opponentFiles===2&&data.editions===1,'owner preview');
 const payload={action:'season_reset',currentPassword:secret,confirmation:'AZZERA STAGIONE',expected:data.expected};
 equal((await call(null,'b')).status,403,'admin cannot preview');
 equal((await call(payload,'b')).status,403,'admin cannot execute');
 equal((await call(payload,'c')).status,403,'member cannot execute');
 equal((await call(payload)).status,401,'anonymous cannot execute');
 equal((await call(payload,null,{Authorization:'Bearer '+token('t')})).status,401,'Termux cannot execute');
 equal((await call(payload,'a',{Origin:'https://other.test'})).status,403,'cross-origin request denied');
 equal((await call({...payload,confirmation:'no'},'a')).data.code,'SEASON_CONFIRM','phrase validated');
 equal((await call({...payload,currentPassword:'errata'},'a')).data.code,'RECENT_LOGIN','password verified');
 await assert.rejects(rpc('sisal_season_reset',{p_session:hashToken(token('b')),p_apply:true,p_version:1,p_expected:data.expected}),/SEASON_OWNER/);checks++;
 await assert.rejects(rpc('sisal_season_reset',{p_session:hashToken(token('a')),p_apply:true,p_version:0,p_expected:data.expected}),/RECENT_LOGIN/);checks++;
 check((await rpc('sisal_season_reset',{p_session:hashToken(token('a')),p_apply:null,p_version:null,p_expected:data.expected})).hasData,'null apply is read-only');
 await db.exec("update team_state set revision=revision+1 where role='opponent'");
 equal((await call(payload,'a')).data.code,'SEASON_CHANGED','preview revisions guard stale reset');
 payload.expected=(await call(null,'a')).data.expected;
 // Force a late error after the writes to prove the reset commits all or none.
 await db.exec("create function reject_delete() returns trigger language plpgsql as $$ begin raise exception 'TEST_FAILURE'; end $$; create trigger reject_delete before delete on club_editions for each row execute function reject_delete();");
 const beforeRollback=await dump('team_state');
 equal((await call(payload,'a')).status,503,'late SQL failure reported');
 equal(await dump('team_state'),beforeRollback,'rollback restores both data sets');
 await db.exec('drop trigger reject_delete on club_editions; drop function reject_delete();');
 await withStoreRequest(async()=>{
  await pinRoleForWrite('own');
  const results=await Promise.all([call(payload,'a'),call(payload,'d')]);
  equal(results.map(r=>r.status).sort(),[200,409],'concurrent duplicate reset: exactly one success');
  await assert.rejects(readAllFiles('own',{fresh:true}),/stagione è stata azzerata/);checks++;
 });
 equal(await Promise.all(preserved.map(dump)),original,'accounts, appearance, sessions, tokens, photos, posts and likes byte-for-byte equal');
 equal(await first("select jsonb_agg(to_jsonb(e) order by id) as items from club_events e where kind<>'paper'"),nonPaper,'signup and news notifications preserved');
 equal((await first("select count(*)::int as n from club_events where kind='paper'")).n,0,'paper notifications removed');
 equal((await first("select count(*)::int as n from club_event_reads")).n,2,'only paper read marker removed');
 equal(await dump('club_editions'),[],'old editions removed');
 equal((await first('select generation from club_paper_queue53')).generation,8,'old queue invalidated');
 await assert.rejects(rpc('sisal_paper54',{p_action:'publish',p_actor:owner,p:{lease,fingerprint:'old-fingerprint',model:{}}}),/CONFLICT/);checks++;
 check((await rpc('sisal_paper54',{p_action:'claim',p_actor:owner,p:{lease,automatic:true,generation:7}})).skipped,'old generation skipped');
 const teams=await (await clubGET(request('/api/club-data',null,'c'))).json();
 equal(teams.resetEpoch,1,'new epoch available to each device');
 for(const role of ['own','opponent']){
  const t=teams.teams[role];check(!t.players.length&&!t.overall.matches&&!t.memory.snapshots.length&&!t.manualTotals&&!t.trackerUrl,'empty '+role);
 }
 const lookup=(name,k)=>photoGET(request('/api/player-photo?'+new URLSearchParams({playerKey:photoIdentity('328794',name),clubId:'328794',playerName:name}),null,k));
 check((await (await lookup('AdraTheTrue02','d')).json()).found,'current photo after reset');
 check((await (await lookup('Compagno','c')).json()).found,'personal legacy photo without roster');
 check(!(await (await lookup('Compagno','b')).json()).found,'legacy fallback confined to the owner of the photo');
 equal((await call(null,'a')).data.hasData,false,'empty reset status');
 const totals={matches:1,wins:1,draws:0,losses:0,goals:2,against:0};
 const importRequest=headers=>clubPOST(request('/api/club-data',{action:'saveTotals',role:'own',totals},null,{Authorization:'Bearer '+token('t'),...headers}));
 equal((await importRequest({'X-Sisal-Season':'0'})).status,409,'old browser epoch cannot import after reset');
 equal((await importRequest({})).status,200,'unchanged Termux authentication allows new upload');
 const form=new FormData();form.set('role','opponent');form.set('category','players');
 form.set('file',new File([JSON.stringify([{name:'Nuovo avversario',gamesPlayed:1}])],'players.json',{type:'application/json'}));
 const upload=await clubPOST(new Request(origin+'/api/club-data',{method:'POST',headers:{Authorization:'Bearer '+token('t')},body:form}));
 equal(upload.status,200,'existing Termux multipart JSON upload works in new season');
 const after=await (await clubGET(request('/api/club-data',null,'c'))).json();
 equal(after.teams.own.manualTotals.totals,totals,'new totals have no old data');
 equal(after.teams.own.memory.snapshots.length,1,'history starts with first new snapshot');
 console.log(`PASS ${checks} season reset checks: PostgreSQL via PGlite, real API handlers/scrypt, simulated HTTP and Storage.`);
}finally{await db.close();}
