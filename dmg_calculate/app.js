'use strict';
const $ = id => document.getElementById(id);
const form = $('form');
const fmt = n => n.toLocaleString('zh-TW', { maximumSignificantDigits: 15 });
const pct = n => n.toLocaleString('zh-TW',{style:'percent',maximumFractionDigits:3});
const yi = n => (n / 1e8).toLocaleString('zh-TW', { maximumFractionDigits: 4 });
const integer = n => Math.round(n).toLocaleString('zh-TW');
const boostSwitches = [...$('boosts').querySelectorAll('input')];
const choices = (key, label, entries) => [key, label, entries];
const factor = [1, 1.5, 0.7].map(n => [n, n + ' 倍']);
const groups = [
  ['技能與發動狀態', [
    ['power','每擊威力 %'], ['count','必定段數',1,100], ['extra','連續化追加',0,100],
    ['b0','隊長加成 %'], ['b1','武器加成 %'], ['b2','狀態加成 %'],
    choices('crit','暴擊倍率',[[1,'無 ×1'],[1.5,'一般 ×1.5'],[2,'超壹 ×2'],[2.5,'超弐 ×2.5'],[3,'超參 ×3'],[3.5,'超肆 ×3.5'],[4,'超伍 ×4'],...[5,5.5,6,7,8].map(n=>[n,n+' 倍'])]),
    ['next','次回倍率'], ['chain','連鎖倍率'],
    ['mark','刻印倍率',1], ['charges','刻印剩餘次數',0,100], ['limit','臨界倍率',1]
  ], '只輸入符合武器與屬性條件、已可觸發的效果。臨界優先，倍率 1 表示未啟用。'],
  ['敵人與屬性', [
    ['defense','敵方防禦'], ['defenseDown','一般降防 %'], ['weaponIgnore','專武減防 %'],
    ['accessoryIgnore','飾品無視 %'], choices('characterFactor','角色剋屬',factor),
    choices('skillFactor','技能剋屬',factor),
    choices('type','傷害類型',[['物理','物理 ×0.45'],['魔法','魔法 ×0.30']]), ['defenseCap','一般降防上限 %']
  ], '一般降防預設上限 50%，可受限界突破影響。加上專武和飾品後，合計上限 100%。'],
  ['增傷與減傷', [
    ['received','被傷淨加成 %',-100], ['weakness','屬弱淨加成 %',-100], ['otherWeakness','異屬額外 %',-100],
    ['dealt','一般予傷累計 %'], ['directDealt','直接予傷倍率',1], ['dealtDown','予傷減少 %']
  ], '同屬性時異屬額外填 0。一般予傷上限 100%，和直接倍率取高，再扣予傷減少。'],
  ['基礎能力與攻擊加成', [
    ...['角色','武器','飾品','魂','轉生','親愛'].map((v,i) => ['s'+i,v+'固定值']),
    ...['隊長','精靈','魂','武器','綠技','食物','飾品'].map((v,i) => ['p'+i,v+'加成 %',-100]),
    ['attackUp','圖示加成 %'], ['attackCap','圖示上限 %'], ['directAttack','直接能力倍率',1]
  ], '依技能選用攻擊力、攻擊魔力或指定能力。食物填隊長效果放大後的數值。'],
  ['額外段與屬性追擊', [
    ['weaponCount','專武追加段數',0,100], ['weaponPercent','專武追加每擊占主段 %'],
    ['chancePower','機率段威力 %'], ['chanceCount','已發動段數',0,100], choices('chanceFactor','機率段剋屬',factor),
    ['followPower','追擊威力 %'], ['followCount','已發動追擊數',0,100], choices('followFactor','追擊剋屬',factor)
  ], '專武追加以含基傷加成的主段每擊威力計算。機率段及追擊使用各自的威力。']
];

for (const [i, [title, fields, note]] of groups.entries()) {
  const panel = document.createElement('details');
  panel.open = i < 2;
  panel.className = 'panel';
  panel.innerHTML = '<summary>' + title + '</summary><div class="grid"></div><p class="note">' + note + '</p>';
  for (const [key, label, spec = 0, max] of fields) {
    const container = document.createElement('label');
    container.textContent = label;
    const input = document.createElement(Array.isArray(spec) ? 'select' : 'input');
    if (Array.isArray(spec)) {
      for (const [value, name] of spec) input.add(new Option(name, value));
    } else {
      input.type = 'number';
      input.step = max ? 1 : 'any';
      input.min = spec;
      if (max) input.max = max;
      input.required = true;
    }
    input.id = key;
    container.append(input);
    panel.querySelector('.grid').append(container);
  }
  form.append(panel);
}

let catalog = {}, currentStage, dualMode = true;
let useLeader = false, manualLeader = 'auto', candidates = [], active;
const edited = new Set();
const params = new URLSearchParams(location.search);

function selectOptions(el, pairs) {
  el.replaceChildren(...pairs.map(([key, label]) => new Option(label,key)));
}

function showCharacter(id, level) {
  $('catalogStatus').hidden = true;
  const role = catalog[id];
  const custom = id === 'custom';
  manualLeader = 'auto';
  dualMode = true;
  $('preset').value = id;
  $('procs').value = 'on';
  $('variable').value = 'mean';
  $('stamp').value = 'auto';
  $('targetStatus').value = 'auto';
  $('scenario').hidden = !role;
  $('portrait').hidden = !role;
  $('sequence').hidden = $('conditions').hidden = $('souls').hidden = custom;
  $('resultTitle').textContent = '本次技能總傷害';
  if (role) {
    $('portrait').src = '../img/' + role.icon;
    selectOptions($('level'),Object.keys(role.levels).map(n=>[n, n==='100'?'Lv.100 限突':'Lv.90 昇華']));
    const preferredLevel = role.levels['100'] ? '100' : '90';
    $('level').value = Object.hasOwn(role.levels,level) ? level : preferredLevel;
    $('conditions').textContent = role.group + '　' + role.element + '屬性 · ' + role.weapon + '　專武「' + role.weaponName + '」';
    $('review').open = false;
  }
  document.title = (role ? role.name + '｜' : '') + '單技能傷害計算器｜童話前線';
  loadSettings(true);
}

function showReview(stage) {
    const issues = Object.entries(stage.warnings);
    $('review').hidden = issues.length === 0;
    $('review').querySelector('summary').textContent = '部分條件待確認（' + issues.length + '）';
    $('review').querySelector('ul').replaceChildren(...issues.map(([key,detail])=>{
      const li = document.createElement('li');
      li.textContent = key + '　' + detail;
      return li;
    }));
    $('resultTitle').textContent = issues.length ? '第三次出手估算（有待確認效果）' : '第三次出手估算';
}

function showSource(role,stage,leaderId) {
  const label = $('level').value === '100' ? '限突' : '昇華';
  const third = stage.third;
  showReview(stage);
  $('sequence').textContent = label+' → '+label+'變化 → '+(third?.state ?? label)+'　'+(third?.name ?? stage.names[0]);
  const leader = catalog[leaderId];
  const sources = leader ? {['隊長技「'+leader.name+'」']:leader.sources.隊長技, 專武:role.sources.專武} : role.sources;
  $('source').querySelector('div').replaceChildren(...Object.entries({
    ...role.notes, ...stage.notes, ...sources,
    [label+'「'+stage.names[0]+'」']:stage.descriptions[0],
    [label+'變化「'+stage.names[1]+'」']:stage.descriptions[1],
    ...(third ? {[third.state+'「'+third.name+'」']:third.description} : {})
  }).map(([name,text])=>{
    const p = document.createElement('p'), title = document.createElement('strong');
    title.textContent = name;
    p.append(title,document.createElement('br'),text);
    return p;
  }));
}

function loadSettings(refreshStack, keepEdits = false) {
  if (!keepEdits) edited.clear();
  const id = $('preset').value;
  const role = catalog[id], level = $('level').value;
  const base = role?.levels[level];
  const empty = !!role && !base.main;
  const ids = useLeader && base?.main ? Object.keys(base.leaders) : [];
  const stages = (ids.length ? ids : [null]).map(leaderId=>({
    leaderId, stage:Presets.withLeader(base,leaderId)
  }));
  currentStage = stages[0].stage;
  active = null;
  $('leaders').hidden = !base?.main;
  $('ownLeader').setAttribute('aria-pressed',!useLeader);
  $('elementLeader').setAttribute('aria-pressed',useLeader);
  $('leaderDetail').hidden = !ids.length;
  $('leaderChoice').hidden = ids.length < 2;
  document.querySelector('.layout').hidden = $('scenario').querySelector('.options').hidden = empty;
  $('noAttack').hidden = !empty;
  $('souls').hidden = empty || id === 'custom';
  const url = new URL(location.href);
  if (role) {
    url.searchParams.set('id',id);
    url.searchParams.set('level',level);
  } else {
    url.searchParams.delete('id');
    url.searchParams.delete('level');
  }
  if (location.protocol !== 'file:') history.replaceState(null,'',url);
  if (empty) {
    showSource(role,base);
    $('scenarioNote').textContent = '此角色的昇華為回復或輔助技能。';
    $('total').textContent = $('exact').textContent = '';
    return;
  }
  if (!role) {
    candidates = [{config:{stats:[10000],passive:[],bonuses:[],power:1000,count:1,extra:0,defense:0,attackCap:50}}];
    $('chanceCount').parentElement.firstChild.textContent = '已發動段數';
    render();
    return;
  }
  const procs = $('procs').value;
  const {cap,stack,stackName,per:{counter}} = currentStage[procs];
  const main = currentStage.main;
  $('stamp').disabled = currentStage.on.config.charges === 0;
  $('stackLabel').hidden = !cap;
  $('priorLabel').hidden = !counter;
  $('stackName').textContent = stackName ? '[專武Buff]'+stackName : '專武層數';
  if (counter) {
    const totals = [...Presets.priorDistribution(counter,dualMode).keys()];
    const previous = Number($('priorHits').value);
    selectOptions($('priorHits'),[['auto','依各段機率計算'],...totals.map(n=>[n,n+' HIT'])]);
    if (!refreshStack && totals.includes(previous)) $('priorHits').value = String(previous);
  }
  if (refreshStack) {
    const options = Array.from({length:cap+1},(_,n)=>[n,n+' 層'+(!counter && n===stack?'（推算）':'')]);
    if (counter) options.unshift(['auto','依累計 HIT']);
    selectOptions($('stacks'),options);
    $('stacks').value = counter ? 'auto' : String(stack);
  }
  const status = $('targetStatus').value;
  const stacks = $('stacks').value==='auto' ? undefined : Number($('stacks').value);
  const priorHits = counter && $('priorHits').value!=='auto' ? Number($('priorHits').value) : undefined;
  const options = {procs,stamp:$('stamp').value,stacks,status,priorHits,dual:dualMode};
  candidates = stages.map(({leaderId,stage})=>{
    const config = Presets.resolve(stage,options);
    if ($('variable').value === 'min') config.chanceCount = 0;
    return {leaderId,stage,config};
  });
  $('statusLabel').hidden = !currentStage.status;
  if (currentStage.status) $('statusName').textContent = '目標有「'+currentStage.status.name+'」';
  $('variableLabel').hidden = main.maximum === main.count;
  $('chanceCount').parentElement.firstChild.textContent = main.maximum > main.count && $('variable').value === 'mean' ? '機率追加整組段數' : '已發動段數';
  render();
}

function showLeader({leaderId,stage,config}) {
  currentStage = stage;
  if (!stage) return;
  const leader = catalog[leaderId];
  if (leader) {
    $('leaderIcon').src = '../img/'+leader.icon;
    $('leaderName').textContent = leader.element+' · '+leader.name;
  }
  showSource(catalog[$('preset').value],stage,leaderId);
  const main = stage.main, counter = stage[$('procs').value].per.counter;
  const priorHits = $('priorHits').value === 'auto' ? undefined : Number($('priorHits').value);
  let historyNote = '';
  if (config.counterCases) {
    const total = config.counterCases.reduce((s,c)=>s+c.weight,0);
    historyNote = '前兩招每滿 '+counter.threshold+' HIT 於招式結束後觸發。'+
      config.counterCases.map(c=>c.stacks+' 層機率 '+pct(c.weight/total)).join('、')+
      '。下方輸入為 0 層基準，總傷害已加權。';
  } else if (counter) {
    historyNote = priorHits != null ? '第三招起手 '+Math.floor(priorHits/counter.threshold)+' 層，累計剩 '+priorHits%counter.threshold+' HIT。' : '專武層數已手動指定。';
  }
  $('scenarioNote').textContent = (leader ? leader.name : '本人')+'帶隊，5 名隊員對 1 個中性目標，三招同回合，期間未受擊。' +
    '本招依存 ' + main.stat + '，' + main.type + '傷害。' +
    (currentStage.status ? currentStage.status.name+' 特攻'+(config.power>main.power?'已計入。':'未計入。') : '') +
    (main.maximum > main.count ? '原生 '+main.count+' 或 '+main.maximum+' 擊，各 50%。' : '') +
    historyNote + (config.limitElement ? '臨界只用於弱點屬性追擊。' : '') +
    '切換上方設定會重新帶入下方數值。';
}

function setSoul(dual) {
  dualMode = dual;
  edited.delete('p2');
  edited.delete('extra');
  if (currentStage[$('procs').value].priorCharges && $('stamp').value === 'no') {
    edited.delete('mark');
    edited.delete('charges');
  }
  loadSettings(false,true);
}

// Compare the same inputs that will be displayed, including manual edits and boost switches.
function evaluate(candidate) {
  const {config} = candidate;
  const args = {
    type:'物理', crit:1, next:1, chain:1, mark:1, limit:1, directDealt:1, directAttack:1, defenseCap:50,
    characterFactor:1, skillFactor:1, chanceFactor:1, followFactor:1, ...config
  };
  for (const key of edited) args[key] = key === 'type' ? $(key).value : Number($(key).value);
  if (edited.has('crit')) delete args.critOutcomes;
  for (const [prefix,key,count] of [['s','stats',6],['p','passive',7],['b','bonuses',3]]) {
    args[key] = Array.from({length:count},(_,i)=>{
      const field = prefix+i;
      args[field] ??= config[key][i] ?? 0;
      return args[field];
    });
  }
  for (const toggle of boostSwitches) args[toggle.id] = toggle.checked;
  args.followUps = Presets.followUps(args);
  const varying = candidate.stage && !$('variableLabel').hidden && $('variable').value === 'mean';
  return {candidate,args,result:Damage.estimate(args,varying)};
}

function selectLeader() {
  const results = candidates.map(evaluate);
  const best = results.reduce((a,b)=>b.result.total > a.result.total ? b : a);
  if (results.length > 1) {
    const choices = results.map(({candidate:{leaderId},result})=>{
      const leader = catalog[leaderId];
      return [leaderId,leader.element+' · '+leader.name+'　'+yi(result.total)+' 億'];
    });
    selectOptions($('leaderChoice'),[['auto','自動選最高（'+results.length+' 名）'],...choices]);
    $('leaderChoice').value = manualLeader;
  }
  return results.find(r=>r.candidate.leaderId===manualLeader) ?? best;
}

function render() {
  $('ranges').hidden = true;
  $('critExpectation').hidden = true;
  const invalid = [...form.elements].find(el => edited.has(el.id) && !el.validity.valid);
  if (invalid) {
    for (const output of $('boosts').querySelectorAll('output')) output.textContent = '—';
    $('total').textContent = '請檢查輸入';
    $('exact').hidden = false;
    $('exact').textContent = invalid.parentElement.firstChild.textContent + '　' + invalid.validationMessage;
    for (const id of ['hitCount','hits','compare','remaining','steps']) $(id).replaceChildren();
    return;
  }
  const {candidate,args,result:r} = selectLeader();
  if (active !== candidate) {
    active = candidate;
    showLeader(candidate);
    for (const input of form.elements) {
      if (!edited.has(input.id)) input.value = args[input.id] ?? 0;
    }
  }
  // A fixed override can change the winning leader. Keep a way back to automatic comparison.
  const autoCrit = $('crit').querySelector('option[value="auto"]');
  if (args.critOutcomes || edited.has('crit') && candidates.some(c=>c.config.critOutcomes)) {
    const option = autoCrit ?? new Option('','auto');
    option.textContent = args.critOutcomes ? '期望 ×'+fmt(args.crit) : '恢復自動計算';
    if (!autoCrit) $('crit').add(option,0);
  } else autoCrit?.remove();
  if (!edited.has('crit')) $('crit').value = args.critOutcomes ? 'auto' : args.crit;
  if (args.critOutcomes) {
    const terms = args.critOutcomes.map(o=>pct(o.probability)+' × '+fmt(o.factor));
    $('critExpectation').textContent = '暴擊期望　'+terms.join(' ＋ ')+' ＝ '+fmt(args.crit)+' 倍';
    $('critExpectation').hidden = false;
  }
  const defaultExtra = candidate.config.nativeExtra ?? 0;
  for (const button of $('souls').children) {
    const dual = button.dataset.dual === '1';
    const selected = args.p2 === (dual ? 0 : 75) && args.extra === (dual ? Math.max(defaultExtra,5) : defaultExtra);
    button.setAttribute('aria-pressed', selected);
  }
  for (const key of ['receivedPct','weaknessPct','dealtPct']) {
    $(key).textContent = (r[key] > 0 ? '+' : '') + fmt(r[key]) + '%';
  }
  const outcomes = r.outcomes;
  const hitCounts = [...new Set((outcomes ?? [r]).map(o=>o.hits.length))];
  $('hitCount').textContent = hitCounts.join(' 或 ')+' HIT'+(outcomes?' 平均':'');
  const [unit,label] = r.total>=1e8 ? [1e8,'億'] : r.total>=1e4 ? [1e4,'萬'] : [1,''];
  $('total').innerHTML = integer(r.total/unit) + ' <small>'+label+'</small>';
  $('exact').textContent = integer(r.total);
  $('exact').hidden = !label;
  $('compare').innerHTML = '<span>無刻印及臨界　' + yi(r.unmarked) + ' 億</span>' +
    (r.unmarked ? '<span>總傷倍率　' + (r.total / r.unmarked).toLocaleString('zh-TW',{maximumFractionDigits:4}) + ' 倍</span>' : '');
  if (outcomes) {
    $('ranges').hidden = false;
    const buttons = outcomes.map(outcome => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = (outcome.stacks == null ? '' : outcome.stacks+' 層 · ')+outcome.hits.length+' HIT（'+pct(outcome.probability)+'）　'+yi(outcome.total)+' 億';
      btn.onclick = () => {
        for (const other of buttons) other.setAttribute('aria-pressed',other===btn);
        showHits(outcome,args);
      };
      return btn;
    });
    $('ranges').querySelector('div').replaceChildren(...buttons);
    buttons[0].click();
  } else showHits(r,args);
}

function showHits(r,args) {
  $('hits').innerHTML = r.hits.map((h,i) =>
    '<tr class="' + (h.multiplier > 1 ? 'special' : '') + '"><td>' + (i+1) + '</td><td>' +
    h.kind + '</td><td>' + h.effect + ' ×' + h.multiplier + '</td><td>' + fmt(h.damage) + '</td></tr>'
  ).join('');
  $('remaining').textContent = '出手後剩餘刻印 ' + r.remaining + ' 次，臨界' +
    (r.ready ? '可用' : args.limit > 1 ? '已消耗' : '未啟用') + '。';
  const counter = currentStage?.[$('procs').value]?.per.counter;
  if (counter && $('priorHits').value !== 'auto') {
    const before = Number($('priorHits').value);
    const after = before + r.hits.length;
    const gained = Math.floor(after/counter.threshold) - Math.floor(before/counter.threshold);
    $('remaining').textContent += '技能累計 '+before+' → '+after+' HIT。結算後新增 '+gained+' 層，剩 '+after%counter.threshold+' HIT。' +
      (gained && counter.mark ? '下一招可用 '+counter.mark+' 倍刻印 '+counter.charges+' 次。' : '');
  }
  const steps = [
    ['最終能力值', fmt(r.raw) + ' × ' + fmt(1+r.attackPct/100) + ' = ' + fmt(r.attack)],
    ['有效敵防', fmt(args.defense) + ' × (1 − ' + fmt(r.reduction) + '%) = ' + fmt(r.effectiveDefense)],
    ['基礎傷害', fmt(r.attack) + ' − ' + fmt(r.effectiveDefense) + ' × ' + r.coefficient + ' = ' + fmt(r.base)],
    ['主段每擊', fmt(args.power) + '% + ' + fmt(args.b0+args.b1+args.b2+(r.weaponBonus ?? 0)) + '% ÷ ' + args.count + ' = ' + fmt(r.perHit) + '%'],
    ['被傷、屬弱、予傷', [r.receivedPct,r.weaknessPct,r.dealtPct].map(n=>fmt(n)+'%').join('、')],
    ['增傷倍率', fmt(r.increase) + ' 倍'],
    ['角色 × 技能屬性', [args.characterFactor,args.skillFactor].join(' × ')],
    [(args.critOutcomes?'暴擊期望':'暴擊')+' × 次回 × 連鎖', [args.crit,args.next,args.chain].map(fmt).join(' × ')],
    ['主段一般傷害', fmt(r.hits[0].normal)]
  ];
  if (args.weaponCount) steps.push(['專武追加', fmt(r.perHit)+'% × '+args.weaponPercent+'% × '+args.weaponCount+' 擊']);
  if (r.stacks != null) steps.unshift(['此結果的專武層數',r.stacks+' 層']);
  $('steps').innerHTML = steps.map(([k,v]) => '<dt>'+k+'</dt><dd>'+v+'</dd>').join('');
}

form.addEventListener('input',event=>{
  if (event.target.id==='crit' && event.target.value==='auto') edited.delete('crit');
  else edited.add(event.target.id);
  render();
});
for (const button of [$('ownLeader'),$('elementLeader')]) {
  button.onclick = ()=>{
    useLeader = button === $('elementLeader');
    manualLeader = 'auto';
    loadSettings(false,true);
  };
}
$('leaderChoice').onchange = ()=>{
  manualLeader = $('leaderChoice').value;
  render();
};
$('boosts').addEventListener('change',render);
form.addEventListener('submit', e => e.preventDefault());
$('preset').addEventListener('change',()=>showCharacter($('preset').value));
$('reset').addEventListener('click',()=>{
  useLeader = false;
  for (const toggle of boostSwitches) toggle.checked = false;
  showCharacter($('preset').value,$('level').value);
});
for (const button of $('souls').children) button.onclick = () => setSoul(button.dataset.dual === '1');
for (const id of ['level','procs','stamp','stacks','variable','targetStatus','priorHits']) {
  $(id).addEventListener('change',()=>{
    if (id==='priorHits') $('stacks').value = 'auto';
    if (id==='stacks') $('priorHits').value = 'auto';
    loadSettings(id==='level'||id==='procs');
  });
}

async function init() {
  try {
    if (location.protocol === 'file:') {
      await new Promise((resolve,reject)=>{
        const script = document.createElement('script');
        script.src = './character_data.js';
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
      });
      catalog = window.damageCatalog;
    } else {
      const res = await fetch('./character_data.json',{cache:'no-cache'});
      if (!res.ok) throw new Error(String(res.status));
      catalog = await res.json();
    }
    const ids = Object.keys(catalog).reverse();
    const group = document.createElement('optgroup');
    group.label = '一般限定';
    for (const id of ids) group.append(new Option(catalog[id].name,id));
    $('preset').prepend(group);
    $('catalogCount').textContent = '一般限定　'+ids.length+' 名';
    $('finder').hidden = false;
    $('find').oninput = () => {
      const query = $('find').value.trim().normalize('NFKC').toLowerCase();
      const matches = ids.filter(id=>{
        const r = catalog[id];
        return [id,r.name,r.element+'屬性',r.weapon,r.group,r.weaponName].join(' ').normalize('NFKC').toLowerCase().includes(query);
      });
      $('matches').hidden = !query;
      selectOptions($('matches'),[['',matches.length ? '選取角色（'+matches.length+'）':'找不到角色'],
        ...matches.map(id=>[id,catalog[id].name])]);
    };
    $('matches').onchange = ()=>{
      if ($('matches').value) showCharacter($('matches').value);
    };
    const requested = params.get('id');
    if (requested && !Object.hasOwn(catalog,requested)) {
      showCharacter('custom');
      $('catalogStatus').hidden = false;
      $('catalogStatus').textContent = '尚未收錄這個角色，請重新選擇。';
      document.querySelector('.layout').hidden = true;
      return;
    }
    showCharacter(requested || ids[0],params.get('level'));
  } catch(error) {
    console.error(error);
    $('catalogStatus').textContent = '角色資料載入失敗，暫時無法試算。請重新整理。';
    $('catalogStatus').hidden = false;
    document.querySelector('.layout').hidden = true;
  }
}
init();
