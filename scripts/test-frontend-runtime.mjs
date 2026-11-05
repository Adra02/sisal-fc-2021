import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {JSDOM,VirtualConsole} from 'jsdom';
import {buildTeam} from '../lib/data-pipeline.js';
// Actual document instead of the obsolete hand-written DOM stub.
const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e));
const dom=new JSDOM(await fs.readFile('index.html','utf8'),{url:'https://sisal.test',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc}),w=dom.window;
w.matchMedia=()=>({matches:true,addEventListener(){}});w.scrollTo=()=>{};
w.sisalAccountReady=Promise.resolve();w.SisalAccount={user:{id:'fixture',player_key:'alpha',is_admin:true},isEligible:()=>true};
let requests=0,registered='';w.fetch=async url=>{if(String(url).includes('/api/club-data')){requests++;return Response.json({ok:false,error:'Fixture: archivio non disponibile'},{status:503});}return Response.json({});};
Object.defineProperty(w.navigator,'serviceWorker',{value:{register:async url=>{registered=url;return {};}}});
const ready=new Promise((resolve,reject)=>{
 const timeout=setTimeout(()=>reject(Error('Dataset error view did not finish rendering')),2000);
 w.addEventListener('sisal-content-rendered',()=>{if(w.document.querySelector('#liveStatus').textContent.includes('Archivio centrale non disponibile')){clearTimeout(timeout);resolve();}});
});
await w.eval(await fs.readFile('index-inline.js','utf8'));await ready;
assert.equal(requests,1);assert(registered.includes('sw.js?v=club-62'));
assert(w.document.querySelector('#content').textContent.trim().length>0);
assert(w.document.querySelector('#liveStatus').textContent.includes('Archivio centrale non disponibile'));
for(const b of w.document.querySelectorAll('.bottomnav [data-tab]')){b.click();assert(w.document.querySelector('#content').textContent.trim().length>0,b.dataset.tab+' opens even without data');}
const install=new w.Event('beforeinstallprompt',{cancelable:true});w.dispatchEvent(install);assert(install.defaultPrevented,'install handler remains registered');
// An older device refreshes into the new season while the account still exists.
w.localStorage.setItem('fc27_shared_notes',JSON.stringify('vecchia stagione'));
w.localStorage.setItem('fc27_shared_lineups_v2_328794',JSON.stringify({old:true}));
w.localStorage.setItem('fc27_top3_race_director_v4',JSON.stringify({old:true}));
w.localStorage.setItem('sisal-news-fixture-draft',JSON.stringify('bozza club'));
w.SisalAccount.user.display_name='Alpha';
w.fetch=async url=>{
 if(String(url).includes('/api/club-data'))return Response.json({ok:true,resetEpoch:1,teams:Object.fromEntries(['own','opponent'].map(role=>[role,buildTeam({fileRecords:{},role})]))});
 if(String(url).includes('/api/player-photo'))return Response.json({ok:true,found:true,clubId:'328794',playerName:'Alpha',playerKey:JSON.stringify(['photo-v2','328794','alpha']),dataUrl:'data:image/jpeg;base64,/9j/2Q==',revision:1});
 return Response.json({});
};
const profile=w.document.createElement('section');w.document.body.append(profile);
await w.SisalPlayerProfile.renderOwn(profile);await new Promise(r=>setTimeout(r,50));
assert.equal(w.localStorage.getItem('sisal-season-epoch'),'1');
for(const key of ['fc27_shared_notes','fc27_shared_lineups_v2_328794','fc27_top3_race_director_v4'])assert.equal(w.localStorage.getItem(key),null,'old season local data erased: '+key);
assert.equal(JSON.parse(w.localStorage.getItem('sisal-news-fixture-draft')),'bozza club');
assert.match(profile.textContent,/dopo il caricamento dei dati della nuova stagione/);
assert.equal(profile.querySelector('[data-player-photo-img]').hidden,false);
assert(profile.querySelector('[data-player-photo-add]'));
const nextClub=w.SisalWorkspace.snapshot().own;
nextClub.club={id:'448899',name:'Sisal nuovo FC'};
nextClub.players=[{id:'next-alpha',name:'Alpha',clubId:'448899',games:2,goals:1}];
await w.SisalPlayerProfile.renderOwn(profile);await new Promise(r=>setTimeout(r,25));
assert.equal(profile.querySelector('[data-profile-identity]').dataset.profileIdentity,JSON.stringify(['photo-v2','328794','alpha']));
assert.equal(profile.querySelector('[data-player-photo-img]').hidden,false);
assert(profile.querySelector('[data-player-photo-add]'));
assert.doesNotMatch(profile.textContent,/dopo il caricamento dei dati della nuova stagione/);
assert.equal(errors.length,0,errors.map(e=>e.message).join('\n'));dom.window.close();
console.log('PASS frontend runtime: actual HTML + JS in JSDOM, authenticated startup, one dataset read, unavailable-data state, nine sections, versioned SW, install handler, post-reset photo and local cleanup. Not a visual/GPU test.');
