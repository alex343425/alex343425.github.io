'use strict';

// On static hosting run in a dedicated worker. Local file:// pages use the same
// iterator, yielding to the browser between batches because workers cannot load file: URLs.
const SimulationRunner=(()=>{
  const dependencies=['damage.js?v=3','presets.js','timing-profile.js','combat-profile.js?v=3',
    'support-profile.js?v=2','battle.js?v=3','timeline.js?v=2','simulation-stats.js'];
  const local=typeof document!=='undefined';
  function* execute(job) {
    const {role,level,skills,leaders,settings,runs,ult}=job;
    const char={skill:skills}, results=[];
    for (const [index,{id,leader,spirit}] of leaders.entries()) {
      const combat=CombatProfile.compileBattle(role,level,leader,role===leader?null:id,char,{daybreak:settings.daybreak});
      const profile=TimingProfile.compile(char,role,level,leader,combat);
      SupportProfile.attachSupport(profile,char,role,leader,{spirit,ult});
      if (job.replay) {
        const run=Timeline.simulate(profile,settings);
        return {seed:run.seed,summary:run.summary,report:SimulationReport.sections(run)};
      }
      const iterator=SimulationStats.batches(profile,runs,settings);
      let step=iterator.next();
      while (!step.done) {
        yield index*runs+step.value;
        step=iterator.next();
      }
      results.push({id,result:step.value});
      yield (index+1)*runs;
    }
    return results;
  }
  if (!local) {
    self.onmessage=({data})=>{
      try {
        self.simulationData=data.shared;
        importScripts(...dependencies);
        if (data.job.replay) importScripts('simulation-report.js?v=3');
        const iterator=execute(data.job);
        for (let step=iterator.next();;step=iterator.next()) {
          if (step.done) {postMessage({results:step.value});break;}
          postMessage({progress:step.value});
        }
      } catch (error) {postMessage({error:error.message});}
    };
    return;
  }

  let generation=0,worker=null,loaded;
  function cancel() {
    generation++;
    worker?.terminate();
    worker=null;
  }
  function loadScripts() {
    return Promise.all(dependencies.map(src=>new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.async=false;
      script.onload=resolve;
      script.onerror=()=>reject(new Error('無法載入 '+src));
      script.src=src;
      document.head.append(script);
    })));
  }
  function run(job,callback) {
    cancel();
    const ticket=generation;
    const emit=msg=>{if(ticket===generation) callback(msg);};
    async function fallback() {
      try {
        await (loaded??=loadScripts());
        const iterator=execute(job);
        while (ticket===generation) {
          const step=iterator.next();
          if (step.done) {emit({results:step.value});return;}
          emit({progress:step.value});
          await new Promise(resolve=>setTimeout(resolve,0));
        }
      } catch(error) {emit({error:error.message});}
    }
    if (location.protocol==='file:' || !window.Worker) return fallback();
    try {
      worker=new Worker('simulation-runner.js?v=4');
      worker.onerror=event=>{
        if (ticket!==generation) return;
        event.preventDefault();
        worker.terminate();
        worker=null;
        fallback();
      };
      worker.onmessage=({data})=>{
        if (ticket!==generation) return;
        if (data.results||data.error) {worker.terminate();worker=null;}
        emit(data);
      };
      const {rules,spirits,accessories}=window.simulationData;
      worker.postMessage({job,shared:{rules,spirits,accessories}});
    } catch {
      worker?.terminate();
      worker=null;
      fallback();
    }
  }
  return {run,cancel};
})();
