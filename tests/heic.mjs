import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
if(!process.env.HEIC_FIXTURE)throw new Error('HEIC_FIXTURE에 테스트 사진 경로를 지정하세요.');
const b=await chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined),args:['--no-sandbox']});
try{const c=await b.newContext({viewport:{width:390,height:844}});const p=await c.newPage();p.on('pageerror',console.error);await p.goto(process.env.APP_URL||'http://localhost:3000/');await p.evaluate(()=>navigator.serviceWorker.ready);await p.reload();await p.waitForFunction(()=>navigator.serviceWorker.controller);await c.setOffline(true);await p.getByRole('button',{name:'새로운 기록 남기기'}).click();await p.getByLabel('카페 이름').fill('HEIC 테스트');await p.locator('#photos').setInputFiles(process.env.HEIC_FIXTURE);await p.getByAltText('첨부 사진 1').waitFor({timeout:60000});await p.getByRole('button',{name:'기록 저장하기'}).click();await p.locator('.card img').waitFor();assert(await p.locator('.card img').evaluate(i=>i.complete&&i.naturalWidth>0));console.log('PASS HEIC decoding and save offline');}finally{await b.close();}
