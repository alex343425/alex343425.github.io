'use strict';
// Shared by the single-cast calculator and the twenty-turn simulator.
const DamagePicker=(()=>{
  const get=id=>document.getElementById(id);
  function options(el,pairs) {
    el.replaceChildren(...pairs.map(([key,label])=>new Option(label,key)));
  }
  function mount(catalog,select) {
    const ids=Object.keys(catalog).reverse();
    const group=document.createElement('optgroup');
    group.label='一般限定';
    for (const id of ids) group.append(new Option(catalog[id].name,id));
    get('preset').prepend(group);
    get('catalogCount').textContent='一般限定　'+ids.length+' 名';
    get('finder').hidden=false;
    get('find').oninput=()=>{
      const query=get('find').value.trim().normalize('NFKC').toLowerCase();
      const matches=ids.filter(id=>{
        const r=catalog[id];
        return [id,r.name,r.element+'屬性',r.weapon,r.group,r.weaponName].join(' ').normalize('NFKC').toLowerCase().includes(query);
      });
      get('matches').hidden=!query;
      options(get('matches'),[['',matches.length?'選取角色（'+matches.length+'）':'找不到角色'],
        ...matches.map(id=>[id,catalog[id].name])]);
    };
    get('matches').onchange=()=>{
      if (get('matches').value) select(get('matches').value);
    };
    get('preset').onchange=()=>select(get('preset').value);
    return ids[0];
  }
  function show(role,level) {
    get('portrait').hidden=false;
    get('portrait').src='../img/'+role.icon;
    options(get('level'),Object.keys(role.levels).map(n=>[n,n==='100'?'Lv.100 限突':'Lv.90 昇華']));
    get('level').value=Object.hasOwn(role.levels,level)?level:role.levels[100]?'100':'90';
  }
  function link(page,id,level,leader,dual) {
    const url=new URL(page,location.href);
    if (id && id!=='custom') {
      url.searchParams.set('id',id);
      url.searchParams.set('level',level);
      if (leader) url.searchParams.set('leader',leader);
      if (!dual) url.searchParams.set('dual','0');
    }
    return url;
  }
  return {mount,options,show,link};
})();
