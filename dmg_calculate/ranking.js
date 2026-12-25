'use strict';
(()=>{
  const $=id=>document.getElementById(id);
  const data=window.damageRanking;
  if (!data?.length) {
    $('empty').hidden=false;
    $('empty').textContent='無法載入排名資料。';
    return;
  }
  const {presets,link}=BattleSettings;
  const params=new URLSearchParams(location.hash.slice(1));
  let current=Number(params.get('config'))-1;
  if (!presets[current]) current=0;
  function part(tag,text,cls='') {
    const el=document.createElement(tag);
    el.className=cls;
    el.textContent=text;
    return el;
  }
  for (const [i,p] of presets.entries()) {
    const button=part('button','');
    button.append(part('b',p.name),part('span',(p.auto?'屬性隊長':'自己帶隊')+' · '+(p.recommend?'推薦精靈':'ロゼッタ')),
      part('small',p.boost?'三區上滿':'三區全關'));
    button.onclick=()=>{current=i;render();};
    $('configs').append(button);
  }
  for (const key of ['element','weapon']) {
    const values=key==='element'?['火','水','樹','光','闇','全']:[...new Set(data.map(r=>r.weapon))];
    for (const value of values) $(key).add(new Option(value==='全'?'全屬性角色':value,value));
    if (values.includes(params.get(key))) $(key).value=params.get(key);
    $(key).onchange=render;
  }
  $('clear').onclick=()=>{$('element').value=$('weapon').value='';render();};
  function render() {
    const element=$('element').value,weapon=$('weapon').value;
    const hash=new URLSearchParams({config:current+1,element,weapon});
    history.replaceState(null,'','#'+hash);
    Array.from($('configs').children).forEach((button,i)=>button.setAttribute('aria-pressed',i===current));
    const results=data.filter(r=>(!element||r.element===element)&&(!weapon||r.weapon===weapon))
      .sort((a,b)=>b.damage[current]-a.damage[current]||a.id-b.id);
    $('count').textContent=results.length+' / '+data.length+' 名';
    $('empty').hidden=!!results.length;
    const best=results[0]?.damage[current]||1;
    let rank=0;
    $('rows').replaceChildren(...results.map((r,i)=>{
      const li=document.createElement('li'),a=part('a','','columns');
      a.href=link(r.id,r.level,presets[current]);
      const avatar=new Image(140,70);
      avatar.alt='';
      avatar.loading='lazy';
      avatar.src='../img/'+r.icon;
      const role=part('span','','role');
      const name=part('span',r.name);
      name.append(part('small','Lv.'+r.level+'　'+r.element+' · '+r.weapon));
      role.append(avatar,name);
      const value=r.damage[current];
      const score=part('span',Math.round(value).toLocaleString('zh-TW'),'damage');
      score.style.setProperty('--share',100*value/best+'%');
      const traits=part('span','','traits');
      traits.append(part('b',r.element,'element '+r.element),part('span',r.weapon));
      if (!i||results[i-1].damage[current]!==value) rank=i+1;
      a.append(part('span',rank,'rank'),role,traits,score,part('span','›','arrow'));
      li.append(a);
      return li;
    }));
  }
  render();
})();
