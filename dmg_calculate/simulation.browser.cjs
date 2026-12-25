'use strict';
// Run explicitly with Node.js, Playwright and Chrome installed.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
const catalog=require('./character_data.json');
const {loadProfile}=require('./simulate.cjs');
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
function expected(id,settings,leaders=[null]) {
  return leaders.map(leader=>{
    const profile=loadProfile(id,settings.level,leader,settings);
    return {leader,...simulateMany(profile,settings.runs,settings)};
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
    async function ready() {
      await page.waitForSelector('#rounds:not([hidden]),#notice:not([hidden])',{timeout:30000});
      assert.equal(await el('rounds').isVisible(),true,await el('notice').textContent());
      assert.equal(await page.locator('#bars button').count(),20);
      assert.deepEqual(errors,[]);
    }
    async function compare(id,settings,leaders) {
      const answer=expected(id,settings,leaders);
      await ready();
      assert.equal(await el('exact').textContent(),fmt(answer.mean.damage));
      assert.deepEqual(await page.locator('#turnList td:nth-child(3)').allTextContents(),answer.mean.damageByTurn.map(fmt));
      assert.equal(await page.locator('#turnList tr:last-child td:last-child').textContent(),fmt(answer.mean.damage));
      if (leaders) assert.match(await el('leaderName').textContent(),new RegExp(answer.leader));
      console.log(id,answer.leader,settings.runs,fmt(answer.mean.damage));
    }
    async function viewport(width) {
      await page.setViewportSize({width,height:1100});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'overflow at '+width);
      if (process.env.SIM_SCREENSHOTS)
        await page.screenshot({fullPage:true,path:path.join(process.env.SIM_SCREENSHOTS,'sim-'+width+'.png')});
    }

    await page.goto(base+'simulation.html');
    await compare(Object.keys(catalog).at(-1),{runs:100});
    const boostIds=['maxReceived','maxWeakness','maxDealt'];
    async function checkDefaults() {
      assert.equal(await el('rebirth').inputValue(),'0');
      assert.equal(await el('affection').inputValue(),'4');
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
    await el('spirit').selectOption('81761');
    await el('runs').fill('1000');
    await compare('23091',{weak:true,spirit:81761,runs:1000});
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
    await el('rebirth').selectOption('15');
    await el('affection').selectOption('9');
    for (const key of boostIds) await el(key).check();
    await page.locator('[data-dual="0"]').click();
    await el('elementLeader').click();
    const settings={weak:true,spirit:81761,runs:5,seed:123,enemyHits:false,dispelEvery:2,ult:false,defense:100000,dual:false,
      rebirth:15,affection:9,maxReceived:true,maxWeakness:true,maxDealt:true};
    const fire=['23561','24011'];
    await compare('23091',settings,fire);
    for (const width of [1350,900,760,390,330]) await viewport(width);
    await el('leaderChoice').selectOption('24011');
    await el('level').selectOption('90');
    await compare('23091',{...settings,level:'90'},['24011']);
    await page.reload();
    await compare('23091',{...settings,level:'90'},['24011']);
    await el('preset').selectOption('23791');
    await compare('23791',settings,fire);
    await el('spirit').selectOption('81031');
    await compare('23791',{...settings,spirit:81031},Object.keys(catalog[23791].levels[90].leaders));
    await el('leaderChoice').selectOption('23561');
    await el('spirit').selectOption('81761');
    await el('preset').selectOption('24051');
    await compare('24051',{...settings,spirit:81031},['23581']);
    assert.equal(await el('spirit').inputValue(),'81031');
    await el('preset').selectOption('13451');
    await compare('13451',{...settings,spirit:81031});
    await el('reset').click();
    await checkDefaults();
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
    await el('singleLink').click();
    await el('leaderChoice').waitFor();
    assert.equal(await el('s5').inputValue(),'600');
    assert.equal(await el('leaderChoice').inputValue(),'24011');
    await el('simulationLink').click();
    await compare('23091',{runs:100,dual:false},['24011']);
    const file=pathToFileURL(path.join(__dirname,'simulation.html')).href;
    await page.goto(file+'?id=23091&weak=1&spirit=81761&runs=42');
    await compare('23091',{weak:true,spirit:81761,runs:42});
    await el('preset').selectOption('24051');
    await compare('24051',{weak:true,runs:42});
    await el('affection').selectOption('0');
    await el('rebirth').selectOption('11');
    await el('maxReceived').check();
    await compare('24051',{weak:true,runs:42,affection:0,rebirth:11,maxReceived:true});
    console.log('Browser checks passed.');
  } finally {
    await browser.close();
    server.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
