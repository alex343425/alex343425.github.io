'use strict';
// Run explicitly with Node.js, Playwright and Chrome installed.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
const catalog=require('./character_data.json');
const {loadProfile,describe}=require('./simulate.cjs');
const {simulate}=require('./timeline.js');
const {simulateMany}=require('./simulation-stats.js');

const root=path.resolve(__dirname,'..');
const server=createServer((request,response)=>{
  const filename=path.resolve(root,'.'+new URL(request.url,'http://localhost').pathname);
  const types={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json',
    '.png':'image/png','.webp':'image/webp'};
  const type=types[path.extname(filename)];
  if (!type || !filename.startsWith(root+path.sep)) return response.writeHead(404).end();
  fs.readFile(filename,(err,data)=>{
    if (err) return response.writeHead(404).end();
    response.writeHead(200,{'Content-Type':type}).end(data);
  });
});
const fmt=n=>Math.round(n).toLocaleString('zh-TW');
const recommended={火:81761,水:81791,樹:81781,光:81741,闇:81641,全:81031};
function expected(id,settings,leaders=[null]) {
  return leaders.map(leader=>{
    const spirit=settings.spirit==='recommended'?recommended[catalog[leader??id].element]:settings.spirit;
    const profile=loadProfile(id,settings.level,leader,{...settings,spirit});
    return {leaderId:leader,...simulateMany(profile,settings.runs,settings)};
  }).sort((a,b)=>b.mean.damage-a.mean.damage)[0];
}
async function main() {
  const browser=await chromium.launch({channel:'chrome'});
  try {
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const base='http://127.0.0.1:'+server.address().port+'/dmg_calculate/';
    const page=await browser.newPage({viewport:{width:1350,height:1100}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    let workers=0;
    page.on('worker',()=>workers++);
    const el=id=>page.locator('#'+id);
    async function checkDesktopPortraits(selector,count) {
      await page.setViewportSize({width:1920,height:1080});
      const images=page.locator(selector);
      assert.equal(await images.count(),count);
      assert.equal(await page.evaluate(()=>devicePixelRatio),1);
      assert.ok(await images.evaluateAll(imgs=>imgs.every(img=>{
        const {width,height}=img.getBoundingClientRect();
        return width===140 && height===70;
      })),selector);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    async function ready(turns=20) {
      await page.waitForSelector('#rounds:not([hidden]),#notice:not([hidden])',{timeout:30000});
      assert.equal(await el('rounds').isVisible(),true,await el('notice').textContent());
      assert.equal(await page.locator('#bars button').count(),turns);
      assert.equal(await el('turns').inputValue(),String(turns));
      assert.equal(await el('averageTitle').textContent(),turns+' 回合平均總傷害');
      assert.deepEqual(errors,[]);
    }
    async function compare(id,settings,leaders) {
      const answer=expected(id,settings,leaders);
      await ready(settings.turns);
      assert.equal(await el('exact').textContent(),fmt(answer.mean.damage));
      assert.equal(await el('spiritIcon').getAttribute('alt'),answer.spirit.name);
      const {casts,counts,ultCasts}=answer.mean;
      const number=n=>n.toLocaleString('zh-TW',{maximumFractionDigits:2});
      const statistic=label=>page.locator('#details dt',{hasText:label}).locator('+ dd').textContent();
      assert.equal(await statistic('平均反擊次數'),number(answer.mean.retaliations));
      assert.equal(await statistic('平均反擊傷害'),fmt(answer.mean.retaliationDamage));
      assert.equal(await page.locator('#casts small').textContent(),'('+number(100*casts/Math.ceil(answer.turns*45/8))+'%)');
      const intrinsic=Math.round((casts-ultCasts)*settings.runs);
      const forms=[counts.base,counts.change,counts.super+counts.repeat].map(n=>{
        const count=Math.round(n*settings.runs);
        return number(count/settings.runs)+' 次（'+number(100*count/intrinsic)+'%）';
      });
      assert.deepEqual(await page.locator('#skillCounts dd').allTextContents(),forms);
      assert.deepEqual(await page.locator('#turnList td:nth-child(3)').allTextContents(),answer.mean.damageByTurn.map(fmt));
      assert.equal(await page.locator('#turnList tr:last-child td:last-child').textContent(),fmt(answer.mean.damage));
      if (leaders) assert.match(await el('leaderName').textContent(),new RegExp(answer.leader));
      console.log(id,answer.leader,settings.runs,fmt(answer.mean.damage));
      return answer;
    }
    async function viewport(width) {
      await page.setViewportSize({width,height:1100});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'overflow at '+width);
      if (process.env.SIM_SCREENSHOTS)
        await page.screenshot({fullPage:true,path:path.join(process.env.SIM_SCREENSHOTS,'sim-'+width+'.png')});
    }

    await page.goto(base+'simulation.html');
    await compare(Object.keys(catalog).at(-1),{runs:100});
    const pajamas=['21661','21651','21641','21631','21621','21611'];
    const ids=selector=>page.locator(selector).evaluateAll(list=>list.map(option=>option.value));
    async function checkFilters() {
      const current=await el('preset').inputValue();
      await el('element').selectOption('光');
      await el('weapon').selectOption('短劍');
      const expectedIds=Object.keys(catalog).reverse().filter(k=>catalog[k].element==='光'&&catalog[k].weapon==='短劍');
      assert.deepEqual((await ids('#preset optgroup option')).sort(),[...expectedIds].sort());
      assert.deepEqual(await ids('#matches option:not(:first-child)'),expectedIds);
      await el('find').fill('パジャマver.');
      assert.deepEqual(await ids('#matches option:not(:first-child)'),['21631']);
      assert.equal(await el('preset').inputValue(),current);
      await el('weapon').selectOption('槍');
      assert.ok(await el('matches').isDisabled());
      await el('clear').click();
      assert.equal(await el('find').inputValue(),'');
      assert.equal(await page.locator('#preset optgroup option').count(),Object.keys(catalog).length);
      assert.equal(await el('preset').inputValue(),current);
    }
    await checkFilters();
    assert.deepEqual(await ids('#preset optgroup[label="普池"] option'),pajamas);
    for (const query of ['普池','パジャマver.']) {
      await el('find').fill(query);
      assert.deepEqual(await ids('#matches option:not(:first-child)'),pajamas);
    }
    await el('find').fill('');
    const boostIds=['maxReceived','maxWeakness','maxDealt'];
    async function checkDefaults() {
      assert.ok(await el('talisman').isChecked());
      assert.ok(await el('defaultSpirit').isChecked());
      assert.equal(await el('rebirth').inputValue(),'0');
      assert.equal(await el('affection').inputValue(),'4');
      for (const key of ['green','extraChange','extraSpeed','extraPower'])
        assert.equal(await el(key).inputValue(),key==='green'?'120':'0');
      for (const key of boostIds) assert.equal(await el(key).isChecked(),false);
    }
    await checkDefaults();
    assert.equal(await page.locator('#rebirth option').count(),16);
    assert.equal(await page.locator('#affection option').count(),5);
    assert.ok(workers>0);
    assert.equal(await page.evaluate(()=>typeof Timeline),'undefined','worker must execute without fallback');
    await el('find').fill('23091');
    await el('matches').selectOption('23091');
    assert.equal(await el('level').inputValue(),'100');
    await el('weak').check();
    await el('recommendedSpirit').check();
    await el('runs').fill('1000');
    await compare('23091',{weak:true,spirit:81761,runs:1000});
    await page.locator('#distribution summary').click();
    assert.equal(await page.locator('#skillCounts dd').first().innerText().then(t=>t.startsWith('33.12 次')),true);
    await page.locator('#bars button').first().click();
    assert.match(await el('focusRow').textContent(),/第 1 回合/);
    await el('showTable').click();
    assert.equal(await page.locator('#turnList tr').count(),20);
    await el('showChart').click();
    await el('runs').fill('5');
    await el('seed').fill('123');
    await el('enemyHits').uncheck();
    await el('dispel').selectOption('2');
    await el('ult').uncheck();
    await el('defense').fill('100000');
    await el('daybreak').check();
    const bonuses={green:150,extraChange:210,extraSpeed:27.5,extraPower:2000};
    for (const [key,value] of Object.entries(bonuses)) await el(key).fill(String(value));
    await el('rebirth').selectOption('15');
    await el('affection').selectOption('9');
    for (const key of boostIds) await el(key).check();
    await page.locator('[data-dual="0"]').click();
    await el('elementLeader').click();
    const settings={weak:true,spirit:81761,runs:5,seed:123,enemyHits:false,dispelEvery:2,ult:false,defense:100000,dual:false,
      rebirth:15,affection:9,daybreak:true,maxReceived:true,maxWeakness:true,maxDealt:true,...bonuses};
    const fire=['23561','24011'];
    await compare('23091',settings,fire);
    const short={...settings,turns:5};
    await el('turns').selectOption('5');
    const winning=await compare('23091',short,fire);
    await page.locator('#replay > summary').click();
    async function checkReplay(seed,answer,opts) {
      await el('replayBody').waitFor();
      const p=loadProfile(await el('preset').inputValue(),answer.level,answer.leaderId,opts);
      const run=simulate(p,{...opts,seed});
      assert.equal(await el('replaySeed').inputValue(),String(seed));
      assert.equal(await el('replayDamage').textContent(),fmt(run.summary.damage));
      assert.equal(await el('exact').textContent(),fmt(answer.mean.damage));
      assert.equal(await el('seed').inputValue(),String(opts.seed??1));
      assert.equal(await page.locator('#replayTurns details').count(),opts.turns);
      assert.equal((await el('replayTurns').textContent()).split('隊友補位(回復10%CT)').length-1,run.summary.counts.ally);
      assert.deepEqual(await page.locator('#replayTurns summary b').allTextContents(),run.summary.damageByTurn.map(fmt));
      return describe(run);
    }
    const report=await checkReplay(123,winning,short);
    const download=page.waitForEvent('download');
    await el('saveReplay').click();
    const txt=await download;
    assert.equal(fs.readFileSync(await txt.path(),'utf8').replace(/^\uFEFF/,''),report);
    await el('replaySeed').fill('124');
    await checkReplay(124,winning,short);
    for (const [shortcut,seed] of [['highestSeed',winning.highest.seed],['lowestSeed',winning.lowest.seed],['firstSeed',123]]) {
      await el(shortcut).click();
      await checkReplay(seed,winning,short);
    }
    for (const width of [1350,390,330]) await viewport(width);
    await page.locator('#replay > summary').click();
    await el('turns').selectOption('20');
    await compare('23091',settings,fire);
    for (const width of [1350,900,760,390,330]) await viewport(width);
    await el('leaderChoice').selectOption('24011');
    await el('level').selectOption('90');
    await compare('23091',{...settings,level:'90'},['24011']);
    await page.reload();
    await compare('23091',{...settings,level:'90'},['24011']);
    assert.ok(await el('daybreak').isChecked());
    assert.ok(await el('recommendedSpirit').isChecked());
    await el('preset').selectOption('23791');
    const all=Object.keys(catalog[23791].levels[90].leaders);
    await compare('23791',{...settings,spirit:'recommended'},all);
    await el('spirit').selectOption('81761');
    assert.ok(await el('customSpirit').isChecked());
    await compare('23791',settings,fire);
    await el('defaultSpirit').check();
    await compare('23791',{...settings,spirit:81031},all);
    await el('leaderChoice').selectOption('23561');
    await el('spirit').selectOption('81761');
    await el('preset').selectOption('24051');
    await compare('24051',{...settings,spirit:81781},['23581']);
    assert.ok(await el('daybreak').isChecked());
    assert.ok(await el('recommendedSpirit').isChecked());
    await el('preset').selectOption('13451');
    await compare('13451',{...settings,spirit:81741},['23751']);
    for (const id of ['24041','24091','24001']) {
      await el('preset').selectOption(id);
      await compare(id,{...settings,spirit:'recommended'},Object.keys(catalog[id].levels[90].leaders));
    }
    await el('customSpirit').check();
    await el('spirit').selectOption('81681');
    await el('preset').selectOption('23091');
    assert.ok(await el('customSpirit').isChecked());
    await compare('23091',{...settings,spirit:81681},fire);
    await el('spirit').selectOption('81031');
    await el('preset').selectOption('24091');
    assert.ok(await el('recommendedSpirit').isChecked());
    await compare('24091',{...settings,spirit:81791},Object.keys(catalog[24091].levels[90].leaders));
    await el('reset').click();
    await checkDefaults();
    await el('preset').selectOption('21481');
    await compare('21481',{runs:100});
    await el('enemyHits').uncheck();
    await compare('21481',{runs:100,enemyHits:false});
    await el('reset').click();
    await el('preset').selectOption('23091');
    await compare('23091',{runs:100});
    await el('runs').fill('100000');
    await el('cancel').click();
    assert.equal(await el('rounds').isVisible(),false);
    await el('runs').fill('0');
    assert.equal(await el('rounds').isVisible(),false);
    await el('runs').fill('2');
    await el('elementLeader').click();
    await el('leaderChoice').selectOption('24011');
    await page.locator('[data-dual="0"]').click();
    await compare('23091',{runs:2,dual:false},['24011']);
    await checkDesktopPortraits('#portrait,#leaderIcon',2);
    await el('singleLink').click();
    await el('leaderChoice').waitFor();
    await checkFilters();
    assert.equal(await el('s5').inputValue(),'600');
    assert.equal(await el('leaderChoice').inputValue(),'24011');
    await checkDesktopPortraits('#portrait,#leaderIcon',2);
    await el('simulationLink').click();
    await compare('23091',{runs:100,dual:false},['24011']);
    const file=pathToFileURL(path.join(__dirname,'simulation.html')).href;
    await page.goto(file+'?id=23091&weak=1&spirit=81761&runs=42');
    await compare('23091',{weak:true,spirit:81761,runs:42});
    await el('daybreak').check();
    await compare('23091',{weak:true,spirit:81761,runs:42,daybreak:true});
    await el('talisman').check();
    await compare('23091',{weak:true,spirit:81761,runs:42});
    await el('preset').selectOption('24051');
    await compare('24051',{weak:true,runs:42,spirit:81781});
    await el('affection').selectOption('0');
    await el('rebirth').selectOption('11');
    await el('maxReceived').check();
    await compare('24051',{weak:true,runs:42,affection:0,rebirth:11,maxReceived:true,spirit:81781});
    await el('preset').selectOption('21291');
    await compare('21291',{weak:true,runs:42,affection:0,rebirth:11,maxReceived:true,spirit:81781});
    await el('turns').selectOption('10');
    await el('preset').selectOption('24051');
    const ten={weak:true,runs:42,affection:0,rebirth:11,maxReceived:true,spirit:81781,turns:10};
    const local=await compare('24051',ten);
    await page.locator('#replay > summary').click();
    await checkReplay(1,local,ten);
    await el('replaySeed').fill('0');
    await checkReplay(0,local,ten);
    await el('seed').fill('42');
    await checkReplay(42,await compare('24051',{...ten,seed:42}),{...ten,seed:42});
    const ranking=pathToFileURL(path.join(__dirname,'ranking.html')).href;
    for (const url of [base+'ranking.html',ranking]) {
      await page.goto(url);
      const rows=page.locator('#rows a');
      assert.equal(await rows.count(),Object.keys(catalog).length);
      await checkDesktopPortraits('#rows img',Object.keys(catalog).length);
      for (let i=0;i<3;i++) {
        await page.locator('#configs button').nth(i).click();
        const values=(await page.locator('#rows .damage').allTextContents()).map(s=>Number(s.replaceAll(',','')));
        assert.deepEqual(values,values.slice().sort((a,b)=>b-a));
        if (i===0) for (const width of [375,1200]) {
          await page.setViewportSize({width,height:900});
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          if (process.env.SIM_SCREENSHOTS) await page.screenshot({path:path.join(process.env.SIM_SCREENSHOTS,'ranking-'+width+'.png')});
        }
        const top=await rows.first().locator('.damage').textContent();
        await rows.first().click();
        await ready();
        assert.equal(await el('exact').textContent(),top);
        assert.ok(await el('talisman').isChecked());
        assert.equal(await el('runs').inputValue(),'100');
        assert.equal(await el('elementLeader').getAttribute('aria-pressed'),String(i===2));
        assert.ok(await el(i?'recommendedSpirit':'defaultSpirit').isChecked());
        for (const key of boostIds) assert.equal(await el(key).isChecked(),i>0);
        await page.goBack();
        await el('rows').waitFor();
      }
      const counter=page.locator('#rows a[href*="id=22191"]');
      const saved=await counter.locator('.damage').textContent();
      await counter.click();
      await ready();
      assert.equal(await el('exact').textContent(),saved);
      await page.goBack();
      await el('rows').waitFor();
      await el('element').selectOption('火');
      await el('weapon').selectOption('槍');
      const matches=Object.values(catalog).filter(r=>r.element==='火'&&r.weapon==='槍');
      assert.equal(await rows.count(),matches.length);
      await page.reload();
      assert.equal(await rows.count(),matches.length);
      await el('clear').click();
      assert.equal(await rows.count(),Object.keys(catalog).length);
    }
    assert.deepEqual(errors,[]);
    console.log('Browser checks passed.');
  } finally {
    await browser.close();
    server.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
