'use strict';

(()=>{
  const $=id=>document.getElementById(id);
  const catalog=window.damageCatalog, data=window.simulationData;
  if (!catalog || !data) {
    $('catalogStatus').textContent='無法載入角色或模擬資料，請確認已產生兩份網站資料。';
    return;
  }
  const params=new URLSearchParams(location.search);
  const flags=['weak','enemyHits','ult','maxReceived','maxWeakness','maxDealt','daybreak'];
  const modifiers=['green','extraChange','extraSpeed','extraPower'];
  const elements={1:'火',2:'水',3:'樹',4:'光',5:'闇',7:'全'};
  const number=n=>n.toLocaleString('zh-TW',{maximumFractionDigits:2});
  const share=(count,total)=>total?number(100*count/total)+'%':'—';
  const integer=n=>Math.round(n).toLocaleString('zh-TW');
  const units=[[1e12,'兆'],[1e8,'億'],[1e4,'萬'],[1,'']];
  const unit=n=>units.find(([factor])=>n>=factor)??units.at(-1);
  function node(tag,text) {
    const el=document.createElement(tag);
    el.textContent=text;
    return el;
  }
  function pressed(el,value) {el.setAttribute('aria-pressed',value);}
  function view(table) {
    $('tableView').hidden=!table;
    $('chartView').hidden=table;
    pressed($('showTable'),table);
    pressed($('showChart'),!table);
  }
  function rounds(mean) {
    const damage=mean.damageByTurn,max=Math.max(...damage),peak=damage.indexOf(max);
    const [factor,label]=unit(max);
    const interval=Math.max(0.25,Math.ceil(max/factor)/4);
    $('peak').textContent=max?'第 '+(peak+1)+' 回合':'—';
    $('unit').textContent='傷害'+(label?'（'+label+'）':'');
    $('axis').replaceChildren();
    for (let i=0;i<=4;i++) {
      const line=document.createElement('span');
      line.append(node('b',number(interval*i)));
      line.style.bottom=i*25+'%';
      $('axis').append(line);
    }
    let cumulative=0,active;
    const bars=$('bars');
    bars.replaceChildren();
    $('turnList').replaceChildren();
    function select(i) {
      if (active) pressed(active,false);
      active=bars.children[i];
      pressed(active,true);
      $('focusRow').replaceChildren(node('b','第 '+(i+1)+' 回合'),node('strong',integer(damage[i])),
        node('span','平均出手 '+number(mean.byTurn[i])+' 次'));
    }
    damage.forEach((value,i)=>{
      const bar=document.createElement('button'),fill=document.createElement('i');
      bar.title='第 '+(i+1)+' 回合平均傷害 '+integer(value);
      bar.setAttribute('aria-label',bar.title);
      pressed(bar,false);
      fill.style.height=value/factor/(interval*4)*100+'%';
      bar.append(fill,node('span',i+1));
      bar.onmouseenter=bar.onfocus=bar.onclick=()=>select(i);
      bars.append(bar);

      cumulative+=value;
      const row=document.createElement('tr');
      if (i===peak && max) row.className='highlight';
      row.append(...[i+1,number(mean.byTurn[i]),integer(value),integer(i===damage.length-1?mean.damage:cumulative)]
        .map(text=>node('td',text)));
      $('turnList').append(row);
    });
    select(peak);
  }
  function display(result) {
    const {mean:m,damage:d,lowest,highest}=result;
    const [factor,label]=unit(m.damage);
    $('runCount').textContent=integer(result.runs)+' 場';
    $('total').replaceChildren(number(m.damage/factor),node('small',label));
    $('exact').textContent=integer(m.damage);
    $('casts').replaceChildren(number(m.casts),node('small','('+share(m.casts,m.casts+m.counts.ally)+')'));
    $('hits').textContent=number(m.hits);
    $('ults').textContent=number(m.ultCasts);
    $('spirits').textContent=number(m.spiritCasts);
    $('rounds').hidden=$('distribution').hidden=false;
    rounds(m);
    const {base,change,super:superChange,repeat}=m.counts;
    const intrinsic=base+change+superChange+repeat;
    const forms=[['平均昇華',base],['平均變化',change],['平均超變化',superChange+repeat]];
    $('skillCounts').replaceChildren(...forms.flatMap(([name,count])=>[
      node('dt',name),node('dd',number(count)+' 次（'+share(count,intrinsic)+'）')
    ]));
    const stats=[
      ['最低傷害',integer(lowest.damage)+'（種子 '+lowest.seed+'）'],
      ['第 10 百分位',integer(d.p10)],['中位數',integer(d.median)],['第 90 百分位',integer(d.p90)],
      ['最高傷害',integer(highest.damage)+'（種子 '+highest.seed+'）'],
      ['標準差',integer(d.sd)],['平均 ULT 傷害',integer(m.ultDamage)],
      ['平均反擊次數',number(m.retaliations)],['平均反擊傷害',integer(m.retaliationDamage)],
      ['平均刻印觸發',number(m.marks)],['平均臨界觸發',number(m.limits)],
      ['平均 CT 再充能',number(m.recharges)],['平均被打消',number(m.clears)],['平均抵擋打消',number(m.blocks)],
      ['精靈主動 1／2／3 平均次數',m.spiritTiers.map(number).join('／')]
    ];
    $('details').replaceChildren(...stats.flatMap(([key,value])=>[node('dt',key),node('dd',value)]));
    if (!m.damage) notice('這組設定下，'+result.turns+' 回合內沒有造成傷害。');
  }

  // Replay a single seed with the team that won the full comparison.
  let replayJob,replayResult,replayTimer;
  function replayEvent({kind,lines}) {
    const block=document.createElement('div');
    block.className='event '+kind;
    for (const line of lines) {
      const row=document.createElement('div');
      const [label,...rest]=line.trimStart().split('　');
      row.append(node('b',label),' ',rest.join('　'));
      block.append(row);
    }
    return block;
  }
  function displayReplay(result) {
    replayResult=result;
    const {report,summary,seed}=result;
    const index=(seed-replayJob.settings.seed)>>>0;
    $('replayStatus').textContent='種子 '+seed+' · '+(index<replayJob.runs?'第 '+integer(index+1)+' 場':'本次模擬範圍外');
    $('replayDamage').textContent=integer(summary.damage);
    $('replayCasts').textContent=summary.casts+' 次';
    $('replayHits').textContent=integer(summary.hits);
    $('replayInfo').querySelector('div').textContent=report.header.join('\n');
    $('replayTurns').replaceChildren(...report.turns.map(({turn,damage,casts,events})=>{
      const section=document.createElement('details'),title=document.createElement('summary');
      title.append(node('span','第 '+turn+' 回合'),node('small','出手 '+casts+' 次'),node('b',integer(damage)));
      section.append(title,...events.map(replayEvent));
      section.open=turn===1;
      return section;
    }));
    $('replayBody').hidden=false;
    $('saveReplay').disabled=false;
  }
  function replay(delay=0) {
    if (!replayJob || !$('replay').open) return;
    const field=$('replaySeed'),seed=field.valueAsNumber;
    clearTimeout(replayTimer);
    SimulationRunner.cancel();
    $('saveReplay').disabled=true;
    $('replayBody').hidden=true;
    if (!field.checkValidity()) {
      $('replayStatus').textContent='請輸入 0 至 4294967295 的整數種子。';
      return;
    }
    if (replayResult?.seed===seed) return displayReplay(replayResult);
    $('replayStatus').textContent='正在產生單場紀錄…';
    const job={...replayJob,settings:{...replayJob.settings,seed}};
    replayTimer=setTimeout(()=>SimulationRunner.run(job,msg=>{
      if (msg.error) $('replayStatus').textContent='無法產生紀錄。'+msg.error;
      else displayReplay(msg.results);
    }),delay);
  }
  function setupReplay(job,winner) {
    replayJob={...job,replay:true,leaders:job.leaders.filter(leader=>leader.id===winner.id)};
    const {seed,lowest,highest}=winner.result;
    $('replaySeed').value=seed;
    for (const [key,value] of [['firstSeed',seed],['lowestSeed',lowest.seed],['highestSeed',highest.seed]]) {
      $(key).title='種子 '+value;
      $(key).onclick=()=>{$('replaySeed').value=value;replay();};
    }
    $('replay').hidden=false;
    replay();
  }
  $('replay').ontoggle=()=>replay();
  $('replaySeed').oninput=()=>replay(250);
  $('saveReplay').onclick=()=>{
    const file=document.createElement('a');
    const url=URL.createObjectURL(new Blob(['\uFEFF',SimulationReport.text(replayResult.report)],{type:'text/plain;charset=utf-8'}));
    file.href=url;
    file.download=$('preset').value+'-'+replayJob.settings.turns+'回合-種子'+replayResult.seed+'.txt';
    file.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };

  let role,leaderIds=[],dual=params.get('dual')!=='0',mode=params.get('leader')||'',timer;
  const leaderName=id=>catalog[id].element+' · '+catalog[id].name;
  const compatible=(leader,s)=>leader.element==='全'||s.a===7||leader.element===elements[s.a];
  const spirits=new Map(data.spirits.map(s=>[String(s.id),s]));
  const {recommended}=BattleSettings;
  const spiritModes=[...document.querySelectorAll('input[name="spiritMode"]')];
  let customId=params.get('spirit');
  let spiritMode=params.get('spiritMode') || (customId&&customId!=='81031'?'custom':'default');
  if (!spiritModes.some(input=>input.value===spiritMode)) spiritMode='default';
  const leaderFor=id=>id?catalog[id]:role;
  function spiritFor(leader) {
    if (spiritMode==='recommended') return recommended[leader.element];
    return spiritMode==='custom'?customId:'81031';
  }
  function eligible() {
    return leaderIds.filter(id=>compatible(catalog[id],spirits.get(spiritFor(catalog[id]))));
  }
  function candidates() {
    if (!mode||!leaderIds.length) return [null];
    if (mode!=='auto') return [mode];
    return eligible();
  }
  function showLeader(ids,results=[]) {
    if (!mode || !leaderIds.length) return;
    const options=leaderIds.map(id=>{
      const match=results.find(row=>row.id===id);
      let text=leaderName(id);
      if (match) {
        const total=match.result.mean.damage,[factor,label]=unit(total);
        text+='　'+number(total/factor)+label;
      }
      return [id,text];
    });
    DamagePicker.options($('leaderChoice'),[['auto','自動選最高平均（'+eligible().length+' 名）'],...options]);
    $('leaderChoice').value=mode;
    const id=results[0]?.id??(ids.length===1?ids[0]:null);
    $('leaderIcon').hidden=!id;
    if (id) $('leaderIcon').src='../img/'+catalog[id].icon;
    $('leaderName').textContent=id?leaderName(id):'自動比較 '+ids.length+' 名隊長';
  }
  function team() {
    if (mode&&!leaderIds.includes(mode)) mode='auto';
    const using=mode&&leaderIds.length;
    $('leaders').hidden=!leaderIds.length;
    pressed($('ownLeader'),!mode);
    pressed($('elementLeader'),!!mode);
    $('leaderDetail').hidden=!using;
    $('leaderChoice').hidden=leaderIds.length<2;
    const leaders=using?(mode==='auto'?leaderIds:[mode]).map(id=>catalog[id]):[role];
    const multi=leaders.some(l=>l.element!==leaders[0].element);
    const list=data.spirits.filter(s=>leaders.some(l=>compatible(l,s))).reverse();
    if (customId && !list.some(s=>String(s.id)===customId)) {
      customId=null;
      if (spiritMode==='custom') spiritMode='recommended';
    }
    customId??=recommended[multi?'全':leaders[0].element];
    DamagePicker.options($('spirit'),[['','選擇精靈'],...list.map(s=>[s.id,elements[s.a]+' · '+s.n])]);
    $('spirit').options[0].disabled=true;
    $('spirit').value=spiritMode==='custom'?customId:'';
    for (const input of spiritModes) input.checked=input.value===spiritMode;
    $('spiritNote').textContent=multi && spiritMode==='recommended'?'各隊長搭配同屬性推薦精靈比較。':
      leaders.length>candidates().length?'只比較能裝備此精靈的隊長。':'可選隊長同屬性或全屬性精靈。';
    schedule();
  }
  function showSpirit(leader) {
    const suggested=leader&&spirits.get(recommended[leader.element]);
    $('recommendedName').textContent=suggested?'推薦 '+(leader.element==='全'?'全屬性':leader.element)+' '+suggested.n:'推薦 依隊長屬性';
    const pending=!leader && spiritMode==='recommended';
    $('spiritIcon').style.visibility=pending?'hidden':'';
    $('spiritInfo').hidden=pending;
    if (pending) return;
    const s=spirits.get(spiritFor(leader));
    $('spiritIcon').src='../img/'+s.icon;
    $('spiritIcon').alt=s.n;
    $('spiritIcon').title=s.id+' '+s.n;
    const info=$('spiritInfo').querySelector('div');
    info.replaceChildren();
    [s.leaderskill,s.activeskill1,s.activeskill2,s.activeskill3].forEach((skill,i)=>{
      if (!skill?.d) return;
      const p=document.createElement('p');
      p.append(node('b',(i?'主動 '+i:'編隊')+' · '+skill.n),skill.d);
      info.append(p);
    });
  }
  function select(id,level) {
    if (role && role.element!==catalog[id].element) {
      if (spiritMode==='custom') spiritMode='recommended';
      customId=null;
    }
    role=catalog[id];
    $('preset').value=id;
    DamagePicker.show(role,level);
    leaderIds=BattleSettings.leaderIds(catalog,role,$('level').value);
    $('sequence').textContent=role.element+'屬性　'+role.weapon+'　'+role.weaponName;
    const ult=data.skills[id].find(s=>s.skill_state==='ULT');
    $('ultLabel').hidden=$('ultNote').hidden=!ult;
    $('ultNote').textContent=ult?'ULT · '+ult.skill_name:'';
    team();
  }
  function notice(message) {
    $('notice').textContent=message;
    $('notice').hidden=!message;
  }
  function busy(on) {
    $('working').hidden=!on;
    $('run').disabled=on;
  }
  function progress(n) {
    $('progress').value=n;
    $('progressText').textContent='模擬中　'+integer(n)+' / '+integer($('progress').max)+' 場';
  }
  function stop() {
    clearTimeout(timer);
    clearTimeout(replayTimer);
    SimulationRunner.cancel();
    busy(false);
  }
  function schedule(delay=0) {
    stop();
    notice('');
    replayJob=replayResult=null;
    $('rounds').hidden=$('distribution').hidden=$('replay').hidden=$('replayBody').hidden=true;
    const turns=+$('turns').value;
    document.title=role.name+'｜'+turns+' 回合傷害模擬｜童話前線';
    $('averageTitle').textContent=turns+' 回合平均總傷害';
    $('runCount').textContent=$('exact').textContent='';
    for (const id of ['total','casts','hits','ults','spirits']) $(id).textContent='—';
    for (const button of $('souls').children) pressed(button,Boolean(+button.dataset.dual)===dual);
    const ids=candidates();
    showLeader(ids);
    const firstLeader=leaderFor(ids[0]);
    showSpirit(ids.every(id=>leaderFor(id).element===firstLeader.element)?firstLeader:null);
    const id=$('preset').value,level=$('level').value;
    const daybreak=$('daybreak').checked;
    $('accessoryNote').textContent=daybreak?'デイブレイク【改】 · 全能力 +15%':
      role.weapon.replace('劍','剣')+'のタリスマン · 攻擊與攻魔 +40%、BUFF 上限 +20%、無視防禦 40%、受擊時發動リベンジ';
    $('singleLink').href=DamagePicker.link('index.html',id,level,mode,dual);
    if (!$('settings').checkValidity() || !Number.isSafeInteger($('runs').valueAsNumber) ||
        !Number.isSafeInteger($('defense').valueAsNumber)) {
      notice('請確認場數為正整數，防禦與種子為有效的非負整數，加成為非負數。');
      return;
    }
    const url=DamagePicker.link('simulation.html',id,level,mode,dual);
    url.searchParams.set('spiritMode',spiritMode);
    if (spiritMode==='custom') url.searchParams.set('spirit',customId);
    for (const key of ['turns','runs','seed','dispel','defense','rebirth','affection',...modifiers]) url.searchParams.set(key,$(key).value);
    for (const key of flags) url.searchParams.set(key,Number($(key).checked));
    if (location.protocol!=='file:') history.replaceState(null,'',url);
    const leaders=ids.map(id=>{
      const leader=leaderFor(id);
      return {id,leader,spirit:spiritFor(leader)};
    });
    const job={role,level,skills:data.skills[id],leaders,runs:+$('runs').value,ult:$('ult').checked,
      settings:{turns,seed:+$('seed').value,enemyHits:$('enemyHits').checked,dual,daybreak,weak:$('weak').checked,
        ...Object.fromEntries(modifiers.map(key=>[key,$(key).valueAsNumber])),
        rebirth:+$('rebirth').value,affection:+$('affection').value,
        maxReceived:$('maxReceived').checked,maxWeakness:$('maxWeakness').checked,maxDealt:$('maxDealt').checked,
        defense:+$('defense').value,dispelEvery:+$('dispel').value}};
    $('progress').max=ids.length*job.runs;
    progress(0);
    busy(true);
    timer=setTimeout(()=>SimulationRunner.run(job,msg=>{
      if (msg.progress!=null) return progress(msg.progress);
      busy(false);
      if (msg.error) return notice('無法完成模擬。'+msg.error);
      const results=msg.results.sort((a,b)=>b.result.mean.damage-a.result.mean.damage);
      showLeader(ids,results);
      showSpirit(leaderFor(results[0].id));
      display(results[0].result);
      setupReplay(job,results[0]);
    }),delay);
  }

  const first=DamagePicker.mount(catalog,id=>{
    if (mode) mode='auto';
    select(id);
  });
  for (const input of spiritModes) input.onchange=()=>{spiritMode=input.value;team();};
  $('spirit').onchange=()=>{customId=$('spirit').value;spiritMode='custom';team();};
  $('level').onchange=()=>select($('preset').value,$('level').value);
  $('ownLeader').onclick=()=>{mode='';team();};
  $('elementLeader').onclick=()=>{mode='auto';team();};
  $('leaderChoice').onchange=()=>{mode=$('leaderChoice').value;team();};
  for (const button of $('souls').children) button.onclick=()=>{
    dual=button.dataset.dual==='1';
    schedule();
  };
  $('showChart').onclick=()=>view(false);
  $('showTable').onclick=()=>view(true);
  $('cancel').onclick=()=>{stop();notice('已停止模擬。');};
  $('settings').onsubmit=e=>{e.preventDefault();schedule();};
  $('settings').oninput=e=>schedule(e.target.type==='number'?400:0);
  $('reset').onclick=()=>{
    $('settings').reset();
    mode='';
    dual=true;
    spiritMode='default';
    customId=null;
    team();
  };
  DamagePicker.options($('dispel'),Array.from({length:21},(_,i)=>[i,i===0?'關閉':i===1?'每回合':'每 '+i+' 回合']));
  for (const [key,values,initial] of [['rebirth',data.rules.轉生,'0'],['affection',data.rules.親愛,'4']]) {
    for (const [level,bonus] of Object.entries(values)) {
      $(key).add(new Option('Lv.'+level+'　+'+integer(bonus),level,level===initial));
    }
    const requested=params.get(key);
    $(key).value=Object.hasOwn(values,requested)?requested:initial;
  }
  for (const key of flags) if (params.has(key)) $(key).checked=params.get(key)==='1';
  if (['5','10','20'].includes(params.get('turns'))) $('turns').value=params.get('turns');
  for (const key of ['runs','seed','defense','dispel',...modifiers]) {
    if (params.has(key)) $(key).value=params.get(key);
    if (!$(key).value||!$(key).validity.valid) $(key).value=$(key).defaultValue??'0';
  }
  const id=params.get('id');
  $('catalogStatus').hidden=true;
  $('simulator').hidden=false;
  select(Object.hasOwn(catalog,id)?id:first,params.get('level'));
})();
