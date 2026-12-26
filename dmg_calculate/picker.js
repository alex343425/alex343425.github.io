'use strict';
// The two calculators and ranking share the same filter values and matching rules.
const DamagePicker=(()=>{
  const get=id=>document.getElementById(id);
  function options(el,pairs) {
    el.replaceChildren(...pairs.map(([key,label])=>new Option(label,key)));
  }
  function filters(rows,render,params) {
    for (const key of ['element','weapon']) {
      const values=key==='element'?['火','水','樹','光','闇','全']:[...new Set(rows.map(r=>r.weapon))];
      for (const value of values) get(key).add(new Option(value==='全'?'全屬性角色':value,value));
      if (values.includes(params?.get(key))) get(key).value=params.get(key);
      get(key).onchange=render;
    }
    get('clear').onclick=()=>{
      get('element').value=get('weapon').value='';
      if (get('find')) get('find').value='';
      render();
    };
  }
  function matchesFilters(role) {
    return ['element','weapon'].every(key=>!get(key).value || role[key]===get(key).value);
  }
  function mount(catalog,select) {
    const ids=Object.keys(catalog).reverse(), preset=get('preset');
    const custom=preset.querySelector('[value="custom"]');
    let filtered;
    function search() {
      const query=get('find').value.trim().normalize('NFKC').toLowerCase();
      const matches=filtered.filter(id=>{
        const r=catalog[id];
        return [id,r.name,r.element+'屬性',r.weapon,r.pool??'一般限定',r.group,r.weaponName].join(' ').normalize('NFKC').toLowerCase().includes(query);
      });
      get('matches').hidden=!query && filtered.length===ids.length;
      get('matches').disabled=!matches.length;
      options(get('matches'),[['',matches.length?'選取角色（'+matches.length+'）':'找不到角色'],
        ...matches.map(id=>[id,catalog[id].name])]);
    }
    function render() {
      const current=preset.value;
      filtered=ids.filter(id=>matchesFilters(catalog[id]));
      const groups=['一般限定','普池'].map(label=>{
        const group=document.createElement('optgroup');
        group.label=label;
        for (const id of filtered) {
          const role=catalog[id];
          if ((role.pool??'一般限定')===label) group.append(new Option(role.name,id));
        }
        return group;
      }).filter(group=>group.childElementCount);
      preset.replaceChildren(...groups);
      if (custom) preset.append(custom);
      // Filtering should never replace the active simulation or discard manual edits.
      if (catalog[current] && !filtered.includes(current)) {
        const active=new Option(catalog[current].name,current);
        active.hidden=true;
        preset.prepend(active);
      }
      if (current) preset.value=current;
      get('catalogCount').textContent=filtered.length===ids.length?
        groups.map(g=>g.label+' '+g.childElementCount+' 名').join('、'):filtered.length+' / '+ids.length+' 名';
      search();
    }
    filters(Object.values(catalog),render);
    render();
    get('finder').hidden=false;
    get('find').oninput=search;
    get('matches').onchange=()=>{
      if (get('matches').value) select(get('matches').value);
    };
    get('preset').onchange=()=>select(get('preset').value);
    return preset.querySelector('optgroup option').value;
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
  return {mount,options,show,link,filters,matchesFilters};
})();
