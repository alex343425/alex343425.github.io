'use strict';

const SimulationStats=(()=>{
const {simulate}=typeof module!=='undefined'?require('./timeline.js'):Timeline;

// Seed i can be replayed as a single simulation. Keep only one total per run for percentiles.
function* batches(profile,runs,options={}) {
  if (!profile.combat) throw new Error('多場平均需要啟用傷害模擬');
  if (!Number.isSafeInteger(runs)||runs<1) throw new RangeError('場數必須為正整數');
  const start=options.seed??1;
  if (!Number.isInteger(start)||start<0||start>0xffffffff) throw new RangeError('種子必須介於 0～4294967295');
  if (options.random||options.spiritRandom||options.damageRandom) throw new Error('多場平均請以種子指定隨機序列');
  const totals=[],mean={},fields=['casts','resolutions','recharges','hits','marks','limits','clears','blocks',
    'ultCasts','ultDamage','retaliations','retaliationDamage','spiritCasts','hpDamage','chain'];
  let settings,lowest,highest,average=0,m2=0;
  for (let i=0;i<runs;i++) {
    const seed=(start+i)>>>0;
    const {summary:s,events,...config}=simulate(profile,{...options,trace:false,seed});
    if (!i) settings=config;
    totals.push(s.damage);
    if (!lowest || s.damage<lowest.damage) lowest={seed,damage:s.damage};
    if (!highest || s.damage>highest.damage) highest={seed,damage:s.damage};
    const delta=s.damage-average;
    average+=delta/(i+1);
    m2+=delta*(s.damage-average);
    for (const key of fields) mean[key]=(mean[key]??0)+s[key];
    for (const key of ['byTurn','damageByTurn','spiritTiers']) {
      mean[key]??=s[key].map(()=>0);
      s[key].forEach((v,j)=>{mean[key][j]+=v/runs;});
    }
    mean.counts??={};
    for (const [k,v] of Object.entries(s.counts)) mean.counts[k]=(mean.counts[k]??0)+v;
    if ((i+1)%20===0 && i+1<runs) yield i+1;
  }
  // Sum integer event counts before dividing so e.g. 24.375 displays as 24.38.
  for (const key of fields) mean[key]/=runs;
  for (const key of Object.keys(mean.counts)) mean.counts[key]/=runs;
  totals.sort((a,b)=>a-b);
  const percentile=q=>{
    const index=(runs-1)*q,lo=Math.floor(index);
    return totals[lo]+(totals[Math.ceil(index)]-totals[lo])*(index-lo);
  };
  mean.damage=average;
  return {...settings,runs,lastSeed:(start+runs-1)>>>0,mean,lowest,highest,
    damage:{p10:percentile(.1),median:percentile(.5),p90:percentile(.9),sd:Math.sqrt(m2/runs)}};
}
function simulateMany(profile,runs,options) {
  const iterator=batches(profile,runs,options);
  let step;
  do { step=iterator.next(); } while (!step.done);
  return step.value;
}
return {simulateMany,batches};
})();
if (typeof module!=='undefined') module.exports=SimulationStats;
