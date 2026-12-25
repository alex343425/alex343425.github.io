'use strict';
const BattleSettings=(()=>{
  const recommended={火:'81761',水:'81791',樹:'81781',光:'81741',闇:'81641',全:'81031'};
  function leaderIds(catalog,role,level) {
    const stage=role.levels[level];
    if (stage.main) return Object.keys(stage.leaders);
    // Support-only skills have no single-cast damage presets.
    return Object.keys(catalog).filter(id=>(role.element==='全'||catalog[id].element===role.element)
      && catalog[id].sources.隊長技.includes('常時全スキル威力12.0倍'));
  }
  const presets=[
    {name:'配置 1',auto:false,boost:false,recommend:false},
    {name:'配置 2',auto:false,boost:true,recommend:true},
    {name:'配置 3',auto:true,boost:true,recommend:true}
  ];
  function settings({boost}) {
    return {runs:100,seed:1,rebirth:0,affection:4,enemyHits:true,dispelEvery:0,defense:170000,
      daybreak:false,green:120,extraChange:0,extraSpeed:0,extraPower:0,
      dual:true,weak:false,ult:true,maxReceived:boost,maxWeakness:boost,maxDealt:boost};
  }
  function link(id,level,preset) {
    const params=new URLSearchParams({id,level,spiritMode:preset.recommend?'recommended':'default'});
    if (preset.auto) params.set('leader','auto');
    for (const [key,value] of Object.entries(settings(preset))) {
      params.set(key==='dispelEvery'?'dispel':key,Number(value));
    }
    return 'simulation.html?'+params;
  }
  return {recommended,presets,settings,link,leaderIds};
})();
if (typeof module!=='undefined') module.exports=BattleSettings;
