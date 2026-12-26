import { profileOf } from './social-personal.mjs';

// Only these constants can enter a host query. A user's dates, campus,
// application materials, visited URLs and the text of results stay out.
const fields = {
  ml: ['机器学习', 'machine learning', 'ai'],
  llm: ['自然语言处理', 'natural language processing', 'ai'],
  agent: ['智能体', 'LLM agents', 'ai'],
  vision: ['计算机视觉', 'computer vision', 'ai'],
  cs: ['计算机', 'computer science', 'cs'],
  systems: ['计算机系统', 'computer systems', 'cs'],
  robotics: ['机器人', 'robotics', 'robotics'],
  embodied: ['具身智能', 'embodied AI robotics', 'robotics'],
  ee: ['电子工程', 'electrical engineering', 'engineering'],
  transport: ['交通运输', 'transportation', 'engineering'],
  data: ['数据科学', 'data science', 'stats'],
  math: ['数学', 'mathematics', 'stats'],
  business: ['商科', 'business', 'management'],
};
const countries = {
  CA: ['加拿大', 'Canada', 'Mila "Vector Institute"'],
  AU: ['澳洲', 'Australia', 'ANU Sydney Melbourne'],
  US: ['美国', 'United States', 'Stanford CMU'],
  DE: ['德国', 'Germany', '"Max Planck" Tübingen'],
  UK: ['英国', 'UK', 'Oxford Cambridge'],
  SG: ['新加坡', 'Singapore', 'NUS NTU'],
  HK: ['香港', 'Hong Kong', 'HKUST CUHK'],
  AE: ['阿联酋', 'UAE', 'MBZUAI'],
  SA: ['沙特', 'Saudi Arabia', 'KAUST'],
};
// A seed is a discovery lead, never evidence of affiliation or admission.
const venues = {
  ai: ['1point3acres.com', 'gradadmissions', ''],
  cs: ['1point3acres.com', 'gradadmissions', 'computing department'],
  robotics: ['1point3acres.com', 'robotics', 'robotics lab'],
  engineering: ['gter.net', 'AskAcademia', 'engineering lab'],
  stats: ['1point3acres.com', 'gradadmissions', 'mathematics department'],
  management: ['gter.net', 'PhD', 'business school'],
};
const join = (...words) => words.filter(Boolean).join(' ');

export const focusNames = {funding:'奖学金与资助',mentor:'选题与导师匹配',interview:'面试',paper:'论文产出'};
export function validFocus(focus) {
  return Array.isArray(focus) && focus.length<=4 && new Set(focus).size===focus.length &&
    focus.every(key=>typeof key==='string' && Object.hasOwn(focusNames,key));
}
export function planSources(scope, args, focus=[]) {
  if (!validFocus(focus)) throw Error('invalid_focus');
  const p = {...profileOf(args),focus};
  if (p.version !== 3 || !['mixed','social','public'].includes(scope)) throw Error('source_scope');
  const routes = [], seen = new Set();
  function add(region, field, channel, query, domain = null) {
    if (seen.has(query)) return;
    seen.add(query);
    routes.push({ id:region+'-'+channel+'-'+field, region, field, channel, query, domain });
  }
  if (scope !== 'social') for (const region of p.regions) {
    const [cn, en, hubs] = countries[region];
    const degree = p.stage === 'master' ? '硕士' : p.stage === 'bachelor' ? '本科' : '';
    const intent = p.ra ? '科研实习 RA 经历' : 'PhD 申请 经验';
    const goal = p.ra ? 'research internship experience' : 'PhD application experience';
    const visited = new Set();
    for (const field of p.fields) {
      const [name, term, family] = fields[field];
      const [forum, community, lab] = venues[family];
      // Disambiguate computer vision from résumés. Search multiple
      // disciplines, but only schedule a community once per family.
      add(region,field,'author',join(en,term,goal,'blog','"I"'));
      if (!visited.has(family)) {
        add(region,field,'forum',join('site:'+forum,cn,name,degree,intent),forum);
        add(region,field,'lab',join(family === 'ai' ? '('+hubs.match(/"[^"]+"|\S+/g).join(' OR ')+')' : lab,
          en,term,p.ra ? 'internship student interview' : 'PhD student journey interview'));
        add(region,field,'community',join('site:reddit.com/r/'+community,en,term,
          p.ra ? 'research assistant experience' : 'PhD interview admitted rejected'),'reddit.com');
        visited.add(family);
      }
      if (field === p.fields[0]) {
        add(region,field,'path',join(en,term,p.stage === 'master' ? '"master\'s"' :
          p.stage === 'bachelor' ? 'undergraduate' : '',p.ra ? 'research internship' : 'PhD',
          p.goals.includes('firstpaper') ? 'first publication' :
          p.goals.includes('switch') ? 'switching fields' : 'how I applied'));
        add(region,field,'funding',join(cn,name,p.ra ? '科研实习' : '博士',
          region === 'AU' && !p.ra ? 'RTP' : '奖学金','申请经历'));
        for(const key of focus) if(key!=='funding') {
          const question={mentor:'选题 导师匹配',interview:'导师面试 问题',paper:'第一篇论文 科研'}[key];
          add(region,field,key,join(cn,name,p.ra?'科研实习':'博士',question,'经验'));
        }
      }
    }
  }
  return {version:1,scope,profile:p,routes};
}

// Choose from the same finite menu after each batch. Prefer missing regions,
// then missing evidence at the requested stage, followed by source diversity.
export function nextSources(plan, rows, attempted) {
  const done = new Set(attempted.map(a=>a.id));
  const blocked = new Set(attempted.filter(a=>a.status==='blocked').map(a=>a.id));
  const domains = new Set(plan.routes.filter(r=>r.domain && blocked.has(r.id)).map(r=>r.domain));
  if (done.size >= 12) return [];
  const options = [];
  for (const region of plan.profile.regions) {
    const local = rows.filter(r=>r.region===region && r.field===3 && ['firsthand','interview'].includes(r.kind));
    const matched = plan.profile.stage==='other' || local.some(r=>r.stage === plan.profile.stage);
    const missingFocus=plan.profile.focus.filter(key=>!rows.some(r=>r.region===region && r.topics?.includes(key)));
    const seen = new Set(plan.routes.filter(r=>r.region===region && done.has(r.id)).map(r=>r.channel));
    if (!missingFocus.length && matched && local.length >= 2 && seen.size >= 2) continue;
    const order = !local.length ? ['forum','author','lab','path','community','funding'] :
      !matched ? ['path','forum','community','author','lab','funding'] :
      ['author','lab','community','funding','forum','path'];
    const priority = r => (missingFocus.includes(r.channel) ? missingFocus.indexOf(r.channel)-10 :
      order.includes(r.channel) ? order.indexOf(r.channel) : 6) + (seen.has(r.channel) ? 4 : 0)
      + plan.profile.fields.indexOf(r.field) * 0.8;
    const pending = plan.routes.filter(r=>r.region===region && !done.has(r.id) && !domains.has(r.domain))
      .sort((a,b)=>priority(a)-priority(b));
    // A second language or outlet is more useful than a near-identical query.
    const alternative = pending.findIndex(r=>r.channel!==pending[0].channel);
    if (alternative>1) pending.splice(1,0,pending.splice(alternative,1)[0]);
    options.push({missing:!local.length, pending});
  }
  options.sort((a,b)=>Number(b.missing)-Number(a.missing));
  return [0,1].flatMap(i=>options.map(o=>o.pending[i]).filter(Boolean)).slice(0,Math.min(4,12-done.size));
}
