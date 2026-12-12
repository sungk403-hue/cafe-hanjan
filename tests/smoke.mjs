import { chromium, webkit } from 'playwright';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const engine=process.env.ENGINE||'chromium';
const browser=await (engine==='webkit'?webkit:chromium).launch(engine==='webkit'?{headless:true}:{headless:true,executablePath:process.env.CHROMIUM_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox']});
const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,acceptDownloads:true});
const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));if(process.env.DEBUG_APP)page.on('console',m=>console.log('console',m.type(),m.text()));
const url=process.env.APP_URL||'http://localhost:3000/';
const out=name=>join(tmpdir(),name);
const waitSaved=()=>page.getByText('✓ 이 기기에 임시 저장했어요.',{exact:true}).waitFor();
const dump=()=>page.evaluate(async()=>{const d=await new Promise((res,rej)=>{const r=indexedDB.open('cafe-hanjan');r.onsuccess=()=>res(r.result);r.onerror=rej});const records=await new Promise(res=>{const r=d.transaction('records').objectStore('records').getAll();r.onsuccess=()=>res(r.result)});return Promise.all(records.map(async r=>({...r,photos:await Promise.all(r.photos.map(async p=>{const dim=async b=>{b=b instanceof Blob?b:new Blob([b],{type:'image/jpeg'});const i=new Image();const u=URL.createObjectURL(b);i.src=u;await i.decode();URL.revokeObjectURL(u);return [i.naturalWidth,i.naturalHeight,b.type]};return {image:await dim(p.image),thumb:await dim(p.thumbnail)};}))})));});
try{
 await page.goto(url);await page.getByRole('heading',{name:/Coffee Journal/}).waitFor();
 await page.getByRole('button',{name:'첫 잔 기록하기'}).click();
 await page.getByLabel('카페 이름').fill('오후의 숲');await page.getByLabel('함께한 메뉴').fill('플랫화이트');await page.getByLabel('기억하고 싶은 이야기').fill('창가에 앉아 쉬었던 오후.');await page.getByText('또 가고 싶은 곳이에요').click();await waitSaved();
 await page.locator('#photos').setInputFiles(fileURLToPath(new URL('./fixtures/rotated.jpg',import.meta.url)));await page.getByAltText('첨부 사진 1').evaluate(i=>i.decode());await waitSaved();
 // Reloading keeps the editor open with the draft (tab bar hidden while writing); home also offers to resume it.
 await page.reload();assert.equal(await page.getByLabel('카페 이름').inputValue(),'오후의 숲');assert.equal(await page.locator('.bottom-nav').count(),0);await page.getByRole('button',{name:'나의 기록으로 돌아가기'}).click();await page.getByRole('button',{name:/작성하던 기록/}).click();assert.equal(await page.getByLabel('카페 이름').inputValue(),'오후의 숲');assert(await page.locator('#revisit').isChecked());await page.getByAltText('첨부 사진 1').waitFor();
 await page.getByRole('button',{name:'기록 저장하기'}).click();await page.locator('.card').waitFor();await page.reload();await page.locator('.card').click();await page.locator('.detail-photos img').waitFor();assert(await page.locator('.detail-photos img').evaluate(i=>i.complete&&i.naturalWidth>0));await page.locator('.detail').getByText('또 갈 곳',{exact:true}).waitFor();
 const state=await dump();assert.equal(state.length,1);assert.equal(state[0].revisit,true);assert.deepEqual(state[0].photos[0].image,[1200,1600,'image/jpeg']);assert.deepEqual(state[0].photos[0].thumb,[300,400,'image/jpeg']);
 // Editing returns to the record's detail page; the phone's back gesture returns home.
 await page.getByRole('button',{name:'기록 수정',exact:true}).click();await page.getByLabel('기억하고 싶은 이야기').fill('수정된 카페 이야기');await waitSaved();await page.getByRole('button',{name:'기록 저장하기'}).click();await page.locator('.full-note',{hasText:'수정된 카페 이야기'}).waitFor();
 await page.goBack();await page.locator('.card').waitFor();
 await page.getByRole('button',{name:'설정',exact:true}).first().click();const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:/백업 내보내기/}).click()]);const backupPath=out(`cafe-backup-${engine}.json`);await download.saveAs(backupPath);const backup=JSON.parse(await readFile(backupPath,'utf8'));assert.equal(backup.records.length,1);assert.equal(backup.records[0].revisit,true);assert(backup.records[0].photos[0].image.startsWith('data:image/jpeg;base64,'));
 await page.getByText(/을 내보냈어요/).waitFor();await page.locator('#import').setInputFiles(backupPath);await page.getByText(/복원 완료 · 새 기록 0개/).waitFor();
 await page.getByRole('button',{name:'나의 기록',exact:true}).click();await page.locator('.card').click();await page.getByRole('button',{name:'기록 삭제',exact:true}).click();await page.getByRole('button',{name:'삭제하기',exact:true}).click();await page.getByRole('heading',{name:/Coffee Journal/}).waitFor();assert.equal((await dump()).length,0);
 await page.getByRole('button',{name:'설정',exact:true}).first().click();await page.locator('#import').setInputFiles(backupPath);await page.getByText(/복원 완료 · 새 기록 1개/).waitFor();await page.locator('#import').setInputFiles(backupPath);await page.getByText(/복원 완료 · 새 기록 0개/).waitFor();assert.equal((await dump()).length,1);
 // Invalid file must leave existing records intact.
 await page.locator('#import').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({...backup,records:[...backup.records,{id:'bad'}]}))});await page.getByText('가져오지 못했어요. 기존 기록은 변경하지 않았어요.').waitFor();assert.equal((await dump()).length,1);
 // Fresh device: restore into an empty browser origin.
 const fresh=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const other=await fresh.newPage();await other.goto(url);await other.getByRole('button',{name:'설정',exact:true}).first().click();await other.locator('#import').setInputFiles(backupPath);await other.getByText(/복원 완료 · 새 기록 1개/).waitFor();await other.getByRole('button',{name:'나의 기록',exact:true}).click();await other.locator('.card img').scrollIntoViewIfNeeded();await other.locator('.card img').evaluate(i=>i.decode());assert(await other.locator('.card img').evaluate(i=>i.complete&&i.naturalWidth>0));await fresh.close();
 // Filters.
 await page.getByRole('button',{name:'나의 기록',exact:true}).click();await page.getByRole('button',{name:/또 갈 곳/}).click();assert.equal(await page.locator('.card').count(),1);await page.getByRole('button',{name:/전체/}).click();
 // Autocomplete and 30-day reminder.
 await page.getByRole('button',{name:'기록 남기기',exact:true}).click();assert.equal(await page.locator('datalist option').first().getAttribute('value'),'오후의 숲');await page.getByRole('button',{name:'임시 기록 지우기'}).click();await page.locator('.card').waitFor();
 await page.evaluate(async()=>{const d=await new Promise(res=>{const r=indexedDB.open('cafe-hanjan');r.onsuccess=()=>res(r.result)});await new Promise(res=>{const t=d.transaction('meta','readwrite');t.objectStore('meta').put(Date.now()-31*86400000,'lastBackup');t.oncomplete=res;});});
 await page.reload();await page.locator('#backup-reminder').waitFor();
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));await page.screenshot({path:out(`cafe-home-${engine}.png`),fullPage:true});
 // Production service worker: reload and use records with the network disconnected.
 await page.evaluate(()=>navigator.serviceWorker.ready);await page.reload();await page.waitForFunction(()=>navigator.serviceWorker.controller);await context.setOffline(true);await page.reload();await page.locator('.card').waitFor();await page.getByRole('button',{name:'기록 남기기',exact:true}).click();await page.getByLabel('카페 이름').fill('오프라인 카페');await waitSaved();await page.getByRole('button',{name:'기록 저장하기'}).click();await page.locator('.card').nth(1).waitFor();await page.reload();await page.locator('.card').nth(1).waitFor();assert.equal(await page.locator('.card').count(),2);await context.setOffline(false);
 assert.deepEqual(errors,[]);console.log(`${engine}: PASS — mobile CRUD, oriented JPEG + thumbnail, draft, revisit, back navigation, backup merge/restore/validation, filters, autocomplete, reminder, offline`);} catch(e) { console.log('PAGE ERRORS',errors);console.log('BODY',await page.locator('body').innerText().catch(()=>''));await page.screenshot({path:out('cafe-failure.png'),fullPage:true}).catch(()=>{});throw e;} finally {await browser.close();}
