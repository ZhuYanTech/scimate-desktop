import { createHash } from 'node:crypto';
import { constants, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import brand from '../app/brand/brand.json' with {type:'json'};
import ts from './node_modules/typescript/lib/typescript.js';

// 发行版构建的可复现回退。公司组件取自改过的原 Web 源码，复用同版本 React 树和路由。
const root = fileURLToPath(new URL('./', import.meta.url));
const original = join(root, './node_modules/@prismshadow/penguin-server/web-dist');
const output = join(root, '../app/.data/company-web-dist');
const sourceDir = join(root, '../source/packages/web/src');
const source = name => readFileSync(join(sourceDir, name), 'utf8');
const dictionarySources = new Map();
function dictionaryProperty(file, path) {
  let parsed = dictionarySources.get(file);
  if (!parsed) {
    parsed = ts.createSourceFile(file, source(`lib/${file}`), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    dictionarySources.set(file, parsed);
  }
  const name = file === 'strings.ts' ? 'zh' : 'en';
  const declaration = parsed.statements.filter(ts.isVariableStatement)
    .flatMap(statement => [...statement.declarationList.declarations])
    .find(node => ts.isIdentifier(node.name) && node.name.text === name);
  let node = declaration?.initializer;
  for (const key of path) {
    if (!node || !ts.isObjectLiteralExpression(node)) throw new Error(`字典结构无效：${file}:${path.join('.')}`);
    node = node.properties.find(property => ts.isPropertyAssignment(property) && property.name.getText(parsed) === key)?.initializer;
  }
  if (!node) throw new Error(`缺少文案：${file}:${path.join('.')}`);
  return node.getText(parsed);
}
function dictionaryKeys(file, path) {
  const literal = ts.createSourceFile('copy.ts', `const value = ${dictionaryProperty(file, path)}`, ts.ScriptTarget.Latest, true);
  return literal.statements[0].declarationList.declarations[0].initializer.properties.map(property => property.name.text).sort();
}
for (const section of ['workspaceViews', 'hierarchyErrors']) {
  if (JSON.stringify(dictionaryKeys('strings.ts', ['project', section])) !== JSON.stringify(dictionaryKeys('strings-en.ts', ['project', section]))) {
    throw new Error(`项目文案的中英文键不一致：${section}`);
  }
}
const originalEntry = 'assets/index-utdHEAZh.js';
const bundle = readFileSync(join(original, originalEntry), 'utf8');
const fingerprint = createHash('sha256').update(bundle).digest('hex');
if (fingerprint !== '6b5d25a6bdd3a17fa3e872682bba8ac91f425f7566aca8f9a5e7f35d49706435') {
  throw new Error('Penguin Web 发布构建与 v0.2.20 补丁不匹配。');
}
const entry = 'assets/index-company.js';
let result = bundle;
function patch(from, to) {
  if (!result.includes(from) || result.indexOf(from) !== result.lastIndexOf(from)) throw new Error(`发行构建接缝不唯一：${from}`);
  result = result.replace(from, () => to);
}
// Edit the two product dictionaries in the pinned entry by property path. Identical
// words in package identifiers, upstream release notes or another dictionary stay intact.
const brandChanges = [
  ['auth','forgotAdminNote'], ['appInfo','repository'], ['appInfo','releaseNotes'],
  ['appInfo','copyright'], ['update','unresponsiveHint'], ['update','checkDisabled'],
  ['update','openReleases'], ['commandPalette','projectOnGitHub'], ['report','fileIssue'],
  ['report','lead'], ['chat','failureReport','lead'],
];
const replacements = [];
const parsedBundle = ts.createSourceFile('release.js', bundle, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
function editProductDictionary(node) {
  if (ts.isObjectLiteralExpression(node) && node.properties[0]?.name?.getText(parsedBundle) === 'appName') {
    const file = node.getText(parsedBundle).includes('voice:{models:"多模态模型"') ? 'strings.ts' : 'strings-en.ts';
    for (const path of [['appName'], ['appInfo','title'], ...brandChanges]) {
      let value = node;
      for (const key of path) value = value.properties.find(p => p.name?.getText(parsedBundle) === key).initializer;
      const replacement = path[0] === 'appName' ? JSON.stringify(brand.name)
        : path.join('.') === 'appInfo.title' && file === 'strings-en.ts' ? JSON.stringify('About ' + brand.name)
        : dictionaryProperty(file, path);
      replacements.push([value.getStart(parsedBundle), value.end, replacement]);
    }
    return;
  }
  ts.forEachChild(node, editProductDictionary);
}
editProductDictionary(parsedBundle);
if (replacements.length !== 2 * (brandChanges.length + 2)) throw new Error('找不到两个完整的产品字典。');
for (const [start, end, copy] of replacements.sort((a,b) => b[0] - a[0])) {
  result = result.slice(0,start) + copy + result.slice(end);
}
patch('Px="/penguin-logo.svg"', 'Px=' + JSON.stringify(brand.icons[128]));
patch('title:u.appName,menuLabel:', 'title:' + JSON.stringify(brand.shortName) + ',menuLabel:');
patch('const NTt="https://penguin.ooo/",TTt=', 'const TTt=');
patch('a.jsxs("div",{className:"sm:contents",children:[a.jsx("dt",{className:"text-fg-muted",children:u.appInfo.homepage}),a.jsx("dd",{className:"min-w-0",children:a.jsx(Fie,{href:NTt})})]}),', '');
patch('level:3,title:u.update.title,children:[a.jsx(RTt', 'level:3,title:t==="release"?(e.locale==="zh"?"PenguinHarness 组件更新":"PenguinHarness component update"):u.update.title,children:[a.jsx(RTt');
result = result.replaceAll('heading:"PenguinHarness error report"', 'heading:' + JSON.stringify(brand.name + ' error report'))
  .replaceAll('in the PenguinHarness Web App.', 'in the ' + brand.name + ' Web App.');
patch('heading:"PenguinHarness model request failure"', 'heading:' + JSON.stringify(brand.name + ' model request failure'));

// 绑定已发布原 Web 内部的同名组件和 hooks。符号来自 v0.2.20 的发布包。
const panel = source('features/company/company-projects.ts').replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
const migrated = stripTypeScriptTypes(panel, {mode:'strip'});
const resourceScope = stripTypeScriptTypes(source('features/company/company-resources.ts').replace(/^import .*;\n/gm, '').replace(/^export /gm, ''), {mode:'strip'});
const companyAccess = stripTypeScriptTypes(source('features/company/company-access.ts').replace(/^import .*;\n/gm, '').replace(/^export /gm, ''), {mode:'strip'});
const onboardingUI=stripTypeScriptTypes(source('features/company/onboarding.ts').replace(/^import .*;\n/gm,'').replace(/^export /gm,''),{mode:'strip'});
patch('function Pon(){return a.jsx(Rc,{to:er().homePath,replace:!0})}', `
const {Fragment, createElement: h, useEffect, useRef, useState} = m;
const Navigate = Rc, useLocation = qs, useNavigate = Un;
const Button = oe, EmptyState = Zn, Heading = Xy, ICONS = K, NavRow = Jy, RuledSection = sr, SidebarNavArea = Nse;
const batchSessions = gP, listAgents = Nx, listMembers = Fk, formatRelativeShort = $f, useDocumentTitle = Ja;
const OrgPage = Rh, OrgPageSkeleton = aI, OrgEmptyLine = IO, ErrorLine = yg, TitleButton = xf, KpiCell = G7;
const useLocale = Bn, projectDisplayName = Of, useProject = sn, S = new Proxy(Object.create(null), { get: (_, key) => u[key] }), CreateProjectDialog = cln, useCompany = er;
const ProjectProvider = W3e, parseOrgKey = Rl;
const PageFrame = Fl, PageHeader = Cu, SettingsDialog = P8, ModelsPage = BFt, usePaneFocus = uS;
${migrated}
function projectRailPages(project, pages) { return project?.orgId ? [{key:"project-overview",to:PROJECT_OVERVIEW_PATH,label:u.project.workspaceViews.overview,icon:K.folderOpen,note:null},...pages] : pages; }
${resourceScope}
const AgentsPage = rVt, AppCenterPage = wQt, Input = jt, apiFetch = Ie, apiErrorText = qn, getAppCenter = E4;
const FolderSection = J_, GlyphIcon = Ne, PlusIcon = ZT, ICON_SIZE = Ce;
const AgentCard = nVt, Pill = Hs, Modal = nn, ProjectSettingsDialog = oln;
const useAgentAvatarSrc = fl;
const AgentAvatar = Ga, TileIcon = xS, Checkbox = $a, ConfirmModal = Dt, NoticeStrip = rr, Segmented = br, Select = Yn, Skeleton = pn, Switch = tl;
${companyAccess}
const BRAND_LOGO_URL=${JSON.stringify(brand.icons[128])}, Textarea=js, WorkspaceSelect=Zg, ApiError=Qt;
${onboardingUI}
function Pon(){return a.jsx(Rc,{to:er().homePath,replace:!0})}
`);
patch('gCe,{userEvents:s,children:r}', 'gCe,{userEvents:s,children:a.jsx(OnboardingGate,{children:r})}');
patch('await e(i.trim(),c),o("/chat",{replace:!0})', 'await e(i.trim(),c),o("/",{replace:!0})');
patch('a.jsx(Ua,{index:!0,element:a.jsx(trn,{})}),a.jsxs(Ua,{path:":projectId/:orgId"', 'a.jsx(Ua,{index:!0,element:a.jsx(trn,{})}),a.jsx(Ua,{path:"projects",element:a.jsx(CompanyProjectsPage,{})}),a.jsxs(Ua,{path:":projectId/:orgId"');
patch('label:u.nav.org[o],icon:Lon[o]})),...tin(r,', 'label:u.nav.org[o],icon:Lon[o]})),{key:"company-projects",to:"/org/projects",label:s==="zh"?"项目":"Projects",icon:"folderOpen"},{key:"company-agents",to:n===null?null:"/agents",label:u.project.workspaceViews.agentCenter,icon:"robot"},{key:"company-apps",to:n===null?null:"/apps",label:u.appCenter.title,icon:"tiles"},...tin(r,');
patch('return a.jsx(NNe.Provider,{value:$,children:e})', 'return a.jsx(NNe.Provider,{value:$,children:a.jsx(CompanyResources,{children:e})})');
patch('return{available:e.available,current:e.workMode==="company",select:o=>(e.setWorkMode(o?"company":"dev"),o?"/org":rMt(t.pathname)?"/chat":null),navItems:', 'const chatId=U4("/chat/:sessionId")?.params.sessionId,{sessions}=pi(),{projects}=sn();return{available:e.available,current:e.available&&(rMt(t.pathname)||e.workMode==="company"&&isCompanyResourceRoute(t.pathname)||chatId!==void 0&&sessions.some(session=>session.sessionId===chatId&&Ty(session))),select:on=>{e.setWorkMode(on?"company":"dev");return on?"/org":personalStartPath(projects)},navItems:');
patch('...o.length>0?{modeSwitch:{label:u.company.workMode,control:a.jsx(br,{options:[{value:"dev",label:u.company.modeDev},...o.map(({key:I,title:O,titleZh:E,mode:_})=>({value:I,label:t==="zh"?E:O,..._.badge?{badge:{node:a.jsx(_.badge.Node,{}),name:_.badge.name()}}:{}}))],value:r,onChange:y,cols:2})}}:{},', '...o.length>0?{modeSwitch:{label:u.company.workMode,control:a.jsx(br,{options:[{value:"dev",label:u.company.modeDev},...o.map(({key:I,title:O,titleZh:E})=>({value:I,label:t==="zh"?E:O}))],value:e.currentProject?.orgId?"company":r,onChange:y,cols:2})}}:{},');
patch('switchMode:p=>{if(p===o)return;let h=r<0?null:s[r].select(!1);', 'switchMode:p=>{const index=n.findIndex(mode=>mode.key==="company"),leavingProject=p==="dev"&&e.currentProject?.orgId&&s[index]?.available;if(p===o&&!leavingProject)return;const previous=leavingProject?index:r;let h=previous<0?null:s[previous].select(!1);');
patch('modeCompany:"公司",modeDev:"开发"','modeCompany:"组织",modeDev:"个人"');
patch('modeCompany:"Company",modeDev:"Development"','modeCompany:"Organization",modeDev:"Personal"');
patch('children:[$?S?a.jsx(S,{}):null:a.jsx(ww,{label:u.nav.lastConversation', 'children:[A.available&&a.jsx(ww,{label:$||l?.orgId?u.company.modeDev:u.company.modeCompany,glyph:$||l?.orgId?K.users:K.building,onClick:()=>{const to=N[g.findIndex(mode=>mode.key==="company")]?.select(!($||l?.orgId));if(to)i(to)}}),!$&&A.available&&l?.orgId&&a.jsx(ww,{label:u.company.backToOverview,glyph:K.arrowLeftCentered,href:projectOrganizationPath(l.orgId),renderLink:nF}),$?S?a.jsx(S,{}):null:a.jsx(ww,{label:u.nav.lastConversation');
patch('const h=o?.projectId??null,g=r.some(x=>x.projectId===t);if(m.useEffect(()=>{g&&h!==null&&h!==t&&i(t)},[g,h,t,i])', 'const h=o?.projectId??null,g=r.some(x=>x.projectId===t),focused=uS();if(m.useEffect(()=>{focused&&window.location.pathname.startsWith(`/org/${encodeURIComponent(t)}/${encodeURIComponent(n)}/`)&&g&&h!==null&&h!==t&&i(t)},[focused,g,h,t,n,i])');
patch('a.jsx(Trn,{label:e,jump:s,onJump:r}),a.jsx("span",{className:"mt-1 block text-2xl', 's&&r?a.jsx(Trn,{label:e,jump:s,onJump:r}):a.jsx(Ri,{variant:"eyebrow",as:"span",className:"block",children:e}),a.jsx("span",{className:"mt-1 block text-2xl');
patch('function Zon({onNavigate:e}){const t=tb();return t===null?a.jsx(Fon,{...e?{onNavigate:e}:{}}):a.jsx(hrn,{projectId:t.projectId,orgId:t.orgId,...e?{onNavigate:e}:{}})}', 'function Zon({onNavigate:e}){const t=tb();return a.jsxs(a.Fragment,{children:[a.jsx(CompanyProjects,{onNavigate:e}),t===null?a.jsx(Fon,{onNavigate:e}):a.jsx(hrn,{projectId:t.projectId,orgId:t.orgId,onNavigate:e})]})}');
patch('o=t.pathname==="/chat/new"?t.state?.projectId:void 0;return a.jsx(W3e,{...typeof o=="string"?{initialProjectId:o}:{},', 'requestedProject=requestedWorkProject(t.pathname,t.search),o=requestedProject??(t.pathname==="/chat/new"?t.state?.projectId:void 0);return a.jsx(W3e,{...typeof o=="string"?{initialProjectId:o}:{},requestedProjectId:requestedProject,');
patch('reloadOrganizations:async r=>{n({orgsLoading:!0});try{const o=await Promise.all(r.map(i=>Mke(i).then(l=>l.organizations).catch(()=>null)));n({organizations:o.filter(i=>i!==null).flat(),orgsLoaded:!0,orgsPartial:o.some(i=>i===null)})}finally{n({orgsLoading:!1})}}', 'reloadOrganizations:async()=>{n({orgsLoading:!0});try{const{organizations}=await Ie("/api/organizations");n({organizations,orgsLoaded:!0,orgsPartial:!1})}catch{n({orgsLoaded:!0,orgsPartial:!0})}finally{n({orgsLoading:!1})}}');
patch('function ANe(e,t){return`${YN}/${encodeURIComponent(e)}/${encodeURIComponent(t)}`}', 'function ANe(e,t){return`${YN}/${encodeURIComponent(t)}`}');
patch('return e.ceoDeskSessionId!==void 0?`/chat/${e.ceoDeskSessionId}`:kS(e.projectId,e.orgId,"overview")', 'return kS(e.projectId,e.orgId,"overview")');
patch('path:":projectId/:orgId",element:a.jsx(rrn,{})', 'path:":orgId",element:a.jsx(rrn,{})');
patch('a.jsx(Ua,{path:"overview",element:a.jsx($rn,{})}),a.jsx(Ua,{path:"chart"', 'a.jsx(Ua,{path:"overview",element:a.jsx($rn,{})}),a.jsx(Ua,{path:"projects",element:a.jsx(CompanyProjectsPage,{})}),a.jsx(Ua,{path:"access",element:a.jsx(Rc,{to:"../projects",replace:!0})}),a.jsx(Ua,{path:"chart"');
patch('children:t.filter(s=>s.frame==="shell").map(s=>a.jsx(Ua,{path:Ukt(s),element:s.path==="*"&&n?null:a.jsx(s.Component,{})},s.id))', 'children:[a.jsx(Ua,{path:COMPANY_SETTINGS_PATH,element:a.jsx(CompanySettingsPage,{})}),a.jsx(Ua,{path:PROJECT_OVERVIEW_PATH,element:a.jsx(ProjectOverviewPage,{})}),a.jsx(Ua,{path:"/project-assets/agents",element:a.jsx(ProjectAssetsPage,{})}),a.jsx(Ua,{path:"/project-assets/apps",element:a.jsx(ProjectAssetsPage,{})}),...t.filter(s=>s.frame==="shell").map(s=>a.jsx(Ua,{path:Ukt(s),element:s.id==="models.page"?a.jsx(CompanyModelsRedirect,{}):s.path==="*"&&n?null:a.jsx(s.Component,{})},s.id))]');
patch('{key:j,to:b.path,label:V3e(b,s),glyph:Ul(b.icon??j)}', '{key:j,to:e.currentProject?.orgId&&(j==="agents"||j==="apps")?`/project-assets/${j}`:b.path,label:e.currentProject?.orgId&&j==="apps"?u.project.workspaceViews.apps:V3e(b,s),glyph:Ul(b.icon??j)}');
patch('{key:G,to:W.path,label:V3e(W,r),icon:Ul(W.icon??G)', '{key:G,to:l?.orgId&&(G==="agents"||G==="apps")?`/project-assets/${G}`:W.path,label:l?.orgId&&G==="apps"?u.project.workspaceViews.apps:V3e(W,r),icon:Ul(W.icon??G)');
patch('return{...e,navEntries:x,', 'if(c<0&&e.currentProject?.orgId)x.unshift({key:"project-overview",to:PROJECT_OVERVIEW_PATH,label:u.project.workspaceViews.overview,glyph:K.folderOpen});return{...e,navEntries:x,');
patch('q=j>=0?N[j].navItems.map(G=>({...G,icon:Ul(G.icon),note:C.get(G.key)??null})):$Ae(n,t?.isAdmin===!0).flatMap', 'q=j>=0?N[j].navItems.map(G=>({...G,icon:Ul(G.icon),note:C.get(G.key)??null})):projectRailPages(l,$Ae(n,t?.isAdmin===!0).flatMap');
patch('childPaths:(o.get(G)??[]).flatMap(ne=>n.find(te=>te.key===ne)?.path??[])}]}),B=m.useRef', 'childPaths:(o.get(G)??[]).flatMap(ne=>n.find(te=>te.key===ne)?.path??[])}]})),B=m.useRef');
patch('i=(t===null?[]:r(t,s)).filter(p=>p.danger!==!0)', 'i=(t===null||e.agentId.startsWith("org_app_")?[]:r(t,s)).filter(p=>p.danger!==!0)');
patch('const e=im(),t=e.projectId??"",n=e.orgId??"",s=er(),{projects:r,currentProject:o,setCurrentProjectId:i}=sn(),l=No(t,n)', 'const e=im(),n=e.orgId??"",s=er(),org=s.organizations.find(item=>item.orgId===n)??null,t=org?.projectId??"",{projects:r,currentProject:o,setCurrentProjectId:i}=sn(),l=No(t,n)');
patch('window.location.pathname.startsWith(`/org/${encodeURIComponent(t)}/${encodeURIComponent(n)}/`)', 'window.location.pathname.startsWith(`/org/${encodeURIComponent(n)}/`)');
patch('m.useEffect(()=>{p(l)},[l,p]),!c)', 'm.useEffect(()=>{if(focused&&org!==null)p(l)},[focused,org,l,p]),!c)');
patch('const y=s.organizations.find(x=>x.projectId===t&&x.orgId===n)??null;return y===null&&s.orgsLoaded?a.jsx(srn,{}):', 'const y=org;if(y===null)return s.orgsLoaded?a.jsx(srn,{}):a.jsx(Fl,{width:"xl",children:a.jsx(aI,{})});return ');
patch('key:"company-projects",to:"/org/projects",label:s==="zh"?"项目":"Projects"', 'key:"company-projects",to:n===null?"/org/projects":`${ANe(n.projectId,n.orgId)}/projects`,label:u.project.workspaceViews.manage');
patch('`/org/${encodeURIComponent(n.projectId)}/${encodeURIComponent(n.orgId)}/${o.path.replace', '`${ANe(n.projectId,n.orgId)}/${o.path.replace');
patch('n.currentOrgKey??n.lastOrgKey,y=C=>{const A=r.find(M=>M.projectId===C);return A?Of(A):C},x=iMt(n.organizations,r.map(C=>C.projectId)),k=Rl(g)', 'n.currentOrgKey??n.lastOrgKey,x=n.organizations,k=Rl(g)');
patch('u.company.inProject(y(h.projectId),h.name)', 'h.name');
patch(',h!==null&&a.jsx("span",{className:"block truncate text-xs leading-tight text-gray-500 dark:text-gray-400",children:y(h.projectId)})', '');
patch('x.map(C=>a.jsxs("div",{role:"group","aria-label":y(C.projectId),children:[a.jsx(K0,{children:y(C.projectId)}),C.organizations.map(A=>{', 'x.map(A=>{');
patch('"data-tooltip":u.company.inProject(y(A.projectId),A.name)', '"data-tooltip":A.name');
patch('checked:$},M)})]},C.projectId)),x.length===0', 'checked:$},M)}),x.length===0');
patch('const{projects:r,currentProject:o,reloadAgents:i}=sn(),{user:l}=Cn(),{currency:c}=ra(),[d,p]=m.useState(""),[h,g]', 'const{currentProject:o,reloadAgents:i,reloadProjects:refreshProjects}=sn(),{user:l}=Cn(),{currency:c}=ra(),[h,g]');
patch(',{models:L,error:G}=x9e(d,e);m.useEffect(()=>{e&&p(o?.projectId??r[0]?.projectId??"")},[e,o,r]);const W=d===""?null:rsn(l?.userId??null,d)', ';const W=rsn(l?.userId??null,"new-organization")');
patch('!($e||!d)){V(!0),B(null)', '!$e){V(!0),B(null)');
patch('...S.trim()?{workspace:S.trim()}:{},...j!==null?{model:j}:{},...ae!==null?{ceoBudget:ae}:{}},je=await Ike(d,he);i().catch(()=>{})', '...S?{workspace:S}:{},...ae!==null?{ceoBudget:ae}:{}},je=await Ie("/api/organizations",{method:"POST",body:he});await refreshProjects();i().catch(()=>{})');
patch(',r.length>1&&a.jsx(Yn,{size:"sm",label:u.project.switcher,required:!0,value:d,disabled:D,onChange:fe=>p(fe.target.value),children:r.map(fe=>a.jsx("option",{value:fe.projectId,children:Of(fe)},fe.projectId))})', '');
patch('a.jsx(NS,{projectId:d,kind:"org"', 'a.jsx(NS,{projectId:o?.projectId??null,kind:"org"');
patch(',a.jsx(b9e,{models:L,loadError:G,value:j,onChange:b,disabled:D}),a.jsx(w9e,{projectId:d,value:S,onChange:C})', ',a.jsx(w9e,{projectId:o?.projectId??"~organization-workspace",value:S,onChange:path=>{C(path);setWorkspaceError(void 0)},disabled:D,error:workspaceError})');
patch('function w9e({projectId:e,value:t,onChange:n})', 'function w9e({projectId:e,value:t,onChange:n,disabled:disabled,error:error})');
patch('emptyLabel:u.company.workspaceEmpty,clearLabel:u.company.workspaceClear})]})', 'emptyLabel:u.company.workspaceEmpty,clearLabel:u.company.workspaceClear,disabled}),error!==void 0&&a.jsx("p",{className:"mt-1 text-xs text-danger",children:error})]})');
patch('[X,z]=m.useState(!1);const W=rsn', '[X,z]=m.useState(!1),[workspaceError,setWorkspaceError]=m.useState(void 0);const W=rsn');
patch('b(fe.model),C(fe.workspace),M(fe.ceoBudget', 'b(fe.model),C(fe.workspace),setWorkspaceError(void 0),M(fe.ceoBudget');
patch('tI(me)||(F(u.company.ceoBudgetHint),$e=!0),!$e){V(!0),B(null)', 'tI(me)||(F(u.company.ceoBudgetHint),$e=!0),!$e){V(!0),B(null),setWorkspaceError(void 0)');
patch('ae instanceof Qt&&psn.has(ae.code)?I(qn(ae)):B(Ot(ae,{what:"an organization could not be created"}))', 'ae instanceof Qt&&psn.has(ae.code)?I(qn(ae)):ae instanceof Qt&&["invalid_workspace","workspace_in_use"].includes(ae.code)?setWorkspaceError(qn(ae)):B(Ot(ae,{what:"an organization could not be created"}))');
patch('createdOpeningCeo:"组织已创建，正在打开 CEO 的工位会话"', 'createdOpeningCeo:"组织已创建"');
patch('createdOpeningCeo:"Organization created — opening the CEO\u0027s desk session"', 'createdOpeningCeo:"Organization created"');
patch('function uln({onClose:e,onCreated:t}){const{user:n}=Cn(),{currentProject:s}=sn(),r=', 'function uln({onClose:e,onCreated:t}){const{user:n}=Cn(),{currentProject:s}=sn(),company=er(),location=qs(),selectedOrg=Rl(company.currentOrgKey??company.lastOrgKey)?.orgId,routeOrg=company.organizations.find(org=>org.orgId===location.pathname.split("/")[2])?.orgId,orgId=rMt(location.pathname)?routeOrg??selectedOrg:s?.orgId??selectedOrg,r=');
patch('const b=await Txe({projectId:x,...i.trim()', 'const b=await Txe({projectId:x,...orgId?{orgId}:{},...i.trim()');
patch('function Aut(e){return e==="/api/me"', 'function Aut(e){return e.startsWith("/api/projects/~organization-workspace/")||e==="/api/projects"||e==="/api/organizations"||e.startsWith("/api/organizations/")||/^\\/api\\/projects\\/[^/]+\\/(?:agents|app-center)(?:\\/|$)/.test(e.split("?")[0])||/^\\/api\\/sessions\\/[^/]+\\/(?:tasks|steer|retry|retry-now|fork|compact|switch-model|goal|subagents\\/[^/]+\\/message)(?:\\/|$)/.test(e.split("?")[0])||/^\\/api\\/projects\\/[^/]+(?:\\/?$|\\/chat-defaults$|\\/organizations(?:\\/|$)|\\/agents\\/[^/]+\\/sessions$)/.test(e)||e==="/api/me"');
patch('function trn(){const e=er(),{currentProject:t}=sn()', 'function trn(){const e=er(),{currentProject:t,projects,projectsLoading}=sn()');
patch('return n===null?a.jsx(nrn,{}):a.jsx(Rc,{to:kS(n.projectId,n.orgId,"overview"),replace:!0})', 'return n===null?(projectsLoading?a.jsx(Fl,{width:"xl",children:a.jsx(aI,{})}):projects.some(project=>project.orgId)?a.jsx(Rc,{to:"/org/projects",replace:!0}):a.jsx(nrn,{})):a.jsx(Rc,{to:kS(n.projectId,n.orgId,"overview"),replace:!0})');
patch('function dln(){const{projects:e,currentProject:t,setCurrentProjectId:n,reloadProjects:s}=sn(),', 'function dln({onNavigate}= {}){const{projects:e,currentProject:t,setCurrentProjectId:n,reloadProjects:s}=sn(),navigate=Un(),openProject=id=>{if(t?.orgId||e.some(project=>project.projectId===id&&project.orgId)){navigate(companyProjectPath(id));onNavigate?.()}else{n(id);navigate(`/chat/new?project=${encodeURIComponent(id)}`)}},');
patch('children:[e.map(d=>a.jsx(Ci,{label:a.jsx("span",{className:"font-sans",children:Of(d)})', 'children:[e.filter(project=>!project.organizationHost&&project.orgId===t?.orgId).map(d=>a.jsx(Ci,{label:a.jsx("span",{className:"font-sans",children:Of(d)})');
patch('onSelect:()=>{n(d.projectId),o(!1)}', 'onSelect:()=>{d.orgId?openProject(d.projectId):n(d.projectId),o(!1)}');
patch('onCreated:d=>{l(!1),s().then(()=>n(d))}', 'onCreated:d=>{l(!1),s().then(()=>openProject(d))}');
patch('c("general")}})]}),a.jsx(cln', 'c("general")}})]}),t?.orgId&&a.jsx(oe,{size:"icon",variant:"ghost",className:"shrink-0",title:u.company.backToOverview,"aria-label":u.company.backToOverview,onClick:()=>{navigate(projectOrganizationPath(t.orgId));onNavigate?.()},children:a.jsx(Ne,{d:K.arrowLeftCentered})}),a.jsx(cln');
patch('a.jsx(w9e,{projectId:e,value:N,onChange:me=>d.patch({workspace:me})})', 'a.jsx(jt,{label:u.company.workspaceField,size:"sm",value:N,readOnly:!0})');
patch('const ae=N.trim();ae!==(o.workspace??"")&&(me.workspace=ae===""?null:ae),Y(me)', 'Y(me)');
patch('const y=c??u.chat.workspace,[x,k]=m.useState(!1),N=t.trim(),j=N?cg(N):d??u.chat.workspaceAuto', 'const y=c??u.chat.workspace,[x,k]=m.useState(!1),scope=Ux(),managed=!l&&c===void 0?scope?.projects.find(project=>project.projectId===e)?.workspace:void 0,selected=t.trim(),N=managed&&(s||(selected!==managed&&!selected.startsWith(managed+"/")))?managed:selected;m.useEffect(()=>{if(managed&&(selected!==N||s))n(N,null)},[managed,n,s,N,selected]);g||=!!managed;const j=N?cg(N):d??u.chat.workspaceAuto');
patch('function W3e({initialProjectId:e,children:t})', 'function W3e({initialProjectId:e,children:t,requestedProjectId:requestedProject})');
patch('const{currentProjectId:r}=s;m.useEffect(()=>{n.getState().reloadAgents()},[n,r])', 'const{currentProjectId:r}=s;m.useEffect(()=>{if(requestedProject&&s.projects.some(project=>project.projectId===requestedProject)){KM(requestedProject);n.getState().setCurrentProjectId(requestedProject)}},[n,requestedProject,s.projects]);m.useEffect(()=>{n.getState().reloadAgents()},[n,r])');
patch('function MGt(){const e=uS(),t=DKt(),', 'function MGt(){const location=qs(),{projects,projectsLoading,currentProject}=sn(),requestedProject=location.pathname==="/chat/new"?new URLSearchParams(location.search).get("project"):null;const e=uS(),t=DKt(),');
patch(',[e,n,s,r]),!n||!t.draft&&!s)', ',[e,n,s,r]),requestedProject!==null&&!projectsLoading&&!projects.some(project=>project.projectId===requestedProject))return a.jsx(Rc,{to:"/org/projects",replace:!0});if(!n||!t.draft&&!s||requestedProject!==null&&currentProject?.projectId!==requestedProject)');
// 给原版资源页面接入项目只使用模式，复用卡片、搜索与应用窗口。
patch('function rVt(){const e=Un();', 'function rVt({useOnly=false}={}){const e=Un();');
patch('p=s?.role==="owner"?r.find(Mkt)??null:null', 'p=!useOnly&&s?.role==="owner"?r.find(Mkt)??null:null');
patch('te&&(W(),e(ne.pathname,{replace:!0}))', '!useOnly&&te&&(W(),e(ne.pathname,{replace:!0}))');
patch('GW(fe??null)', 'GW(useOnly?null:fe??null)');
patch('e(`/chat/${Kl}`,{state:Le===null?{agentId:ge}', 'e(useOnly&&fe?`/chat/${Kl}?project=${encodeURIComponent(fe)}`:`/chat/${Kl}`,{state:Le===null?{agentId:ge}');
patch('onOpen:et?()=>Ue(ge.agentId,qe):null', 'onOpen:et?()=>useOnly?he(ge.agentId):Ue(ge.agentId,qe):null');
patch('onFollow:et?qe===null?()=>l(ge.agentId):()=>{}:null', 'onFollow:et&&!useOnly?qe===null?()=>l(ge.agentId):()=>{}:null');
patch('ge.kernelOutdated&&et&&!ie', '!useOnly&&ge.kernelOutdated&&et&&!ie');
patch('.map(([tt,Je,pt,$t])=>a.jsxs("button",{type:"button",className:Kue', '.map(([tt,Je,pt,$t])=>useOnly?a.jsxs("span",{className:"inline-flex items-center gap-1","data-tooltip":$t,"aria-label":$t,children:[a.jsx(Ne,{d:Je,size:Ce.inlineGlyph}),pt]},tt):a.jsxs("button",{type:"button",className:Kue');
patch('u.chat.newSessionMenu]}),a.jsxs(oe,{size:"sm",disabled:!et', 'u.chat.newSessionMenu]}),!useOnly&&a.jsxs(a.Fragment,{children:[a.jsxs(oe,{size:"sm",disabled:!et');
patch('children:a.jsx(Ne,{d:Qd.trash,size:15})})]})]},ST(qe,ge.agentId))},Re=!je', 'children:a.jsx(Ne,{d:Qd.trash,size:15})})]})]})]},ST(qe,ge.agentId))},Re=!useOnly&&!je');
patch('a.jsx(Hf,{onAi:()=>H(!0),onManual:W}),a.jsxs(oe,{size:"sm",onClick:()=>_(!0)', '!useOnly&&a.jsx(Hf,{onAi:()=>H(!0),onManual:W}),!useOnly&&a.jsxs(oe,{size:"sm",onClick:()=>_(!0)');
patch('S&&a.jsx(b4,{text:u.todo.changesUpgradable(PMe(S).updated)', '!useOnly&&S&&a.jsx(b4,{text:u.todo.changesUpgradable(PMe(S).updated)');
patch('title:h.trim()===""?u.common.none:u.agent.searchEmpty', 'title:h.trim()===""?(useOnly?u.project.workspaceViews.noAgents:u.common.none):u.agent.searchEmpty');
patch('function D$e(e,t,n=!1)', 'function D$e(e,t,n=!1,localOnly=false)');
patch('h=lC(p??iQt,e,n?cQt:lQt)', 'h=lC(p??iQt,localOnly?null:e,n?cQt:lQt)');
patch('function wQt(){const{currentProject:e,agents:t}=sn()', 'function wQt({useOnly=false}={}){const{currentProject:e,agents:t}=sn()');
patch('}=D$e(n,g),[M,$]', '}=D$e(n,g,!1,useOnly),[M,$]');
patch('te=m.useMemo(()=>rNe(G,n),[G,n])', 'te=m.useMemo(()=>useOnly?[]:rNe(G,n),[G,n,useOnly])');
patch('if(!x||!y||k||!n)return;const Ke=new Set([...te,...y]', 'if(useOnly||!x||!y||k||!n)return;const Ke=new Set([...te,...y]');
patch('j(ie))},[x,y,k,n,te,C,j])', 'j(ie))},[x,y,k,n,te,C,j,useOnly])');
patch('const ll="/apps";function Hg', 'const ll="/apps",PROJECT_APPS_PATH="/project-assets/apps";function isAppCenterRoute(pathname){return pathname===ll||pathname===PROJECT_APPS_PATH}function Hg');
patch(String.raw`/^\/apps(?:\?[^#]*)?$/.test(e)`, String.raw`/^\/(?:apps|project-assets\/apps)(?:\?[^#]*)?$/.test(e)`);
patch('function Gx(e){return e.pathname!==ll?', 'function Gx(e){return !isAppCenterRoute(e.pathname)?');
patch('function UW(e){return e.pathname!==ll?', 'function UW(e){return !isAppCenterRoute(e.pathname)?');
patch('const r=s.toString(),o=r===""?ll:`${ll}?${r}`;f5(e,n?.returnTo??o', 'const r=s.toString(),path=isAppCenterRoute(t.pathname)?t.pathname:ll,o=r===""?path:`${path}?${r}`;f5(e,n?.returnTo??o');
patch('function QW(){const e=Un(),t=qs(),n=sn().currentProject?.projectId??null,', 'function QW(){const e=Un(),t=qs(),project=sn().currentProject,n=project?.projectId??null,appPath=project?.orgId?PROJECT_APPS_PATH:ll,');
patch('const c={pathname:ll,search:BW(i)};', 'const params=new URLSearchParams(BW(i));if(appPath===PROJECT_APPS_PATH&&n!==null)params.set("project",n);const c={pathname:appPath,search:`?${params}`};');
patch('e(c,{state:sCe(r)})},[e,n,s,r,o])', 'e(c,{state:sCe(r)})},[e,n,s,r,o,appPath])');
patch('c.pathname==="/apps"?U={...O,path:A}', 'isAppCenterRoute(c.pathname)?U={...O,title:c.pathname===PROJECT_APPS_PATH?u.project.workspaceViews.apps:O.title,path:A}');
patch('i===null&&r.pathname===ll', 'i===null&&isAppCenterRoute(r.pathname)');
patch('`${ll}${r.search}`,{fromWindow:!0}', '`${r.pathname}${r.search}`,{fromWindow:!0}');
patch('ie.set(m5,Ke.id),h(ie,{state:sCe(hO(p))})', 'ie.set(m5,Ke.id);if(useOnly&&n)ie.set("project",n);h(ie,{state:sCe(useOnly&&n?`${PROJECT_APPS_PATH}?project=${encodeURIComponent(n)}`:hO(p))})');
patch('path:ie?DW(Ke.id):Ke.shortcut.path', 'path:ie&&useOnly&&n?`${PROJECT_APPS_PATH}?${new URLSearchParams({app:Ke.id,project:n})}`:ie?DW(Ke.id):Ke.shortcut.path');
patch('ve=Ke=>{const ie=kde(Ke);', 've=Ke=>{if(useOnly&&Ke.shortcut.build!=="ready")return;const ie=kde(Ke);');
patch('ie?pe(Ke):r(Ke.shortcut.path)},Ue=J===null||n===null?null:', 'ie?pe(Ke):r(Ke.shortcut.path)},Ue=useOnly||J===null||n===null?null:');
patch('drag:$e.tileProps({id:Ke.id,folder:!1,from:ie,canTakeInto:ie===null})', 'drag:useOnly?void 0:$e.tileProps({id:Ke.id,folder:!1,from:ie,canTakeInto:ie===null})');
patch('title:u.appCenter.title,...J!==null?{actions:', 'title:useOnly?u.project.workspaceViews.apps:u.appCenter.title,...!useOnly&&J!==null?{actions:');
patch('J.length===0?a.jsx(Zn,{title:u.appCenter.emptyTitle,description:u.appCenter.empty,action:Le}):a.jsx(Wz,', 'J.length===0?a.jsx(Zn,useOnly?{title:u.project.workspaceViews.noApps}:{title:u.appCenter.emptyTitle,description:u.appCenter.empty,action:Le}):useOnly?a.jsx("ul",{className:l,"aria-label":u.project.workspaceViews.apps,children:J.flatMap(item=>item.type==="app"?[Re(item,null)]:item.apps.map(app=>Re(app,null)))}):a.jsx(Wz,');
// 使用原版的折叠栏与同一加号。
patch('function hrn({projectId:e,orgId:t,onNavigate:n}){const s=er(),', 'function hrn({projectId:e,orgId:t,onNavigate:n}){const[expanded,setExpanded]=m.useState(!0),s=er(),');
patch('a.jsxs("div",{className:"mt-2 first:mt-1 flex h-8 items-center justify-between gap-2 px-1",children:[a.jsx(Ri,{variant:"eyebrow",as:"span",className:"px-1.5",children:u.company.channels.listTitle}),a.jsx(urn,{projectId:e,orgId:t,...n?{onNavigate:n}:{}})]}),h===null?', 'a.jsx(J_,{label:u.company.channels.listTitle,open:expanded,onToggle:()=>setExpanded(value=>!value),action:a.jsx(urn,{projectId:e,orgId:t,...n?{onNavigate:n}:{}}),children:h===null?');
patch('children:u.company.channels.noChannels})]}),a.jsx(E9e,', 'children:u.company.channels.noChannels})]})}),a.jsx(E9e,');
patch('a.jsx("button",{type:"button","data-tooltip":c,"aria-label":c,onClick:()=>r(!0),className:"flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-400 transition-colors duration-150 hover:bg-gray-200/70 hover:text-gray-800 dark:text-gray-500 dark:hover:bg-gray-800 dark:hover:text-gray-200",children:a.jsx(ZT,{size:Ce.groupHeaderAction})})', 'a.jsx(SidebarAddButton,{label:c,onClick:()=>r(!0)})');
// Keep the original settings rail and its sections in the company shell.
patch('personal:0,server:1,plugin:2', 'personal:0,company:1,server:2,plugin:3');
patch('{key:"proxy",group:"server",order:110,visible:e=>e.isAdmin}', '{key:"models",group:"company",order:10,visible:e=>e.companyPage===!0},{key:"proxy",group:"server",order:110,visible:e=>e.isAdmin}');
patch('const ULt={profile:K.userCircle,', 'const ULt={models:K.chip,profile:K.userCircle,');
patch('function P8({open:e,onClose:t,section:n,pluginFocus:s,pluginMachine:r=null})', 'function P8({open:e,onClose:t,section:n,pluginFocus:s,pluginMachine:r=null,page:page})');
patch('ZOt({isAdmin:p,desktopMode:i,sessionVia:l}', 'ZOt({isAdmin:p,desktopMode:i,sessionVia:l,companyPage:page!==void 0}');
patch('[b,S]=m.useState(null),[C,A]=m.useState(void 0),M=Ms(t,Xl);m.useEffect(()=>{e&&(S(n??null),A(s))},[e,n,s]);', '[dialogActive,S]=m.useState(null),b=page===void 0?dialogActive:n??null,[C,A]=m.useState(void 0),M=Ms(t,Xl);m.useEffect(()=>{e&&page===void 0&&(S(n??null),A(s))},[e,n,s,page]);');
patch('F={profile:u.settings.profile,', 'F={models:u.models.title,profile:u.settings.profile,');
patch('q={personal:u.settings.groupPersonal,server:u.settings.groupServer,plugin:u.settings.groupPlugins}', 'q={personal:u.settings.groupPersonal,company:u.company.modeCompany,server:u.settings.groupServer,plugin:u.settings.groupPlugins}');
patch('D=X=>{X!==E&&Qf(()=>{S(X),A(void 0)},Xl)}', 'D=X=>{X!==E&&Qf(()=>{if(page!==void 0)page.onSelect(X);else{S(X);A(void 0)}},Xl)}');
patch('title:u.settings.title,groups:H,active:E??b??"",onSelect:D,children:', 'title:u.settings.title,groups:H,active:E??b??"",onSelect:D,inline:page!==void 0,bodyOwnsHeading:page!==void 0&&E==="models",children:');
patch('E==="account"&&a.jsx(rPt,{}),E==="proxy"', 'E==="account"&&a.jsx(rPt,{}),E==="models"&&page?.models,E==="proxy"');
patch('function fme({open:e,onClose:t,title:n,groups:s,active:r,onSelect:o,children:i,closeLabel:l})', 'function fme({open:e,onClose:t,title:n,groups:s,active:r,onSelect:o,children:i,closeLabel:l,inline:inline=false,bodyOwnsHeading:bodyOwnsHeading=false})');
patch(`g.closest('[role="dialog"]')?.contains(document.activeElement)||y.focus({preventScroll:!0});`, `inline||g.closest('[role="dialog"]')?.contains(document.activeElement)||y.focus({preventScroll:!0});`);
patch('h=m.useRef(null);return m.useLayoutEffect(()=>{if(!e)return;const g=h.current', 'h=m.useRef(null);m.useLayoutEffect(()=>{if(!e)return;const g=h.current');
patch('},[e,r]),a.jsx(nn,{open:e,onClose:t,title:n,headerless:!0,bare:!0,widthClass:"sm:max-w-4xl",children:a.jsxs("div",{className:"flex h-[min(40rem,85vh)] flex-col sm:flex-row",children:', '},[e,r,inline]);const content=a.jsxs("div",{className:inline?"flex h-full min-h-0 flex-col sm:flex-row":"flex h-[min(40rem,85vh)] flex-col sm:flex-row",children:');
patch('children:[a.jsxs("div",{className:"flex shrink-0 items-center justify-between gap-2 px-4 pt-4 sm:px-6 sm:pt-5",children:[a.jsxs("h2",{className:`flex min-w-0 items-center ${Pt.row} text-lg font-semibold`', 'children:[!bodyOwnsHeading&&a.jsxs("div",{className:"flex shrink-0 items-center justify-between gap-2 px-4 pt-4 sm:px-6 sm:pt-5",children:[a.jsxs(inline?"h1":"h2",{className:`flex min-w-0 items-center ${Pt.row} ${inline?"ui-display text-xl":"text-lg"} font-semibold`');
patch('a.jsx(Hc,{onClose:t,label:l})]}),a.jsx("div",{className:"min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-3 sm:px-6 sm:pb-6",children:i})]})]})})}function zze', '!inline&&a.jsx(Hc,{onClose:t,label:l})]}),a.jsx("div",{className:bodyOwnsHeading?"min-h-0 min-w-0 flex-1":"min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-3 sm:px-6 sm:pb-6",children:i},inline?r:void 0)]})]});return inline?(e?content:null):a.jsx(nn,{open:e,onClose:t,title:n,headerless:!0,bare:!0,widthClass:"sm:max-w-4xl",children:content})}function zze');
patch('function RAe({trigger:e,menuClass:t,portal:n,anchorRect:s,anchorOwner:r,className:o})', 'function RAe({trigger:e,menuClass:t,portal:n,anchorRect:s,anchorOwner:r,className:o,organization=false,compact=false})');
patch('return a.jsxs(a.Fragment,{children:[a.jsx(ws,{open:p,setOpen:h,button:e(', 'const settings=a.jsx(oe,{variant:"ghost",size:"icon",className:"shrink-0",title:u.settings.title,"aria-label":u.settings.title,onClick:()=>organization?i("/org/settings"):wje(),children:a.jsx(Ne,{d:K.gear,size:18})});return a.jsxs(a.Fragment,{children:[a.jsxs("div",{className:compact?"mt-auto flex shrink-0 flex-col items-center gap-1":"flex min-w-0 items-center gap-1",children:[compact&&settings,a.jsx(ws,{open:p,setOpen:h,button:e(');
patch('toggle:()=>h(!p)}),...o!==void 0?{className:o}:{},', 'toggle:()=>h(!p)}),className:compact?o:"min-w-0 flex-1",');
patch('a.jsx(Yt,{label:u.settings.title,onSelect:()=>{h(!1),wje()}}),','');
patch('label:u.auth.logout})]})]})}),a.jsx(Dt,{open:g', 'label:u.auth.logout})]})]})}),!compact&&settings]}),a.jsx(Dt,{open:g');
patch('accountRow:a.jsx(RAe,{menuClass:', 'accountRow:a.jsx(RAe,{organization:e.inCompany,menuClass:');
patch('foot:a.jsx(RAe,{className:"mt-auto shrink-0",menuClass:', 'foot:a.jsx(RAe,{organization:b==="company",compact:true,menuClass:');
for (const [file, noOrganizations, create] of [['strings.ts', '还没有组织', '新建 Project'], ['strings-en.ts', 'No organizations yet', 'New Project']]) {
  const workspaceViews = dictionaryProperty(file, ['project', 'workspaceViews']);
  const hierarchyErrors = dictionaryProperty(file, ['project', 'hierarchyErrors']);
  const projectStart = `project:{switcher:"Project",create:${JSON.stringify(create)},`;
  patch(projectStart, `${projectStart}workspaceViews:${workspaceViews},hierarchyErrors:${hierarchyErrors},`);
  const message = dictionaryProperty(file, ['company', 'selectOrgForModels']);
  patch(`noOrganizations:${JSON.stringify(noOrganizations)},`, `noOrganizations:${JSON.stringify(noOrganizations)},selectOrgForModels:${message},`);
}
for (const [file, originalLabel] of [['strings.ts', '组织自己的 workspace/ 目录'], ['strings-en.ts', "The organization's own workspace/ directory"]]) {
  const label = dictionaryProperty(file, ['company', 'workspaceEmpty']);
  const firstLogin = file === 'strings.ts' ? '首次使用请打开服务端启动输出中的首次登录链接，认领内置管理员 admin 并设置密码。这里没有可输入的初始密码' : 'First run: the server prints a first-login link in its startup output — open it to claim the built-in admin “admin” and set a password. No initial password exists to type here';
  patch(`defaultAdminNote:${JSON.stringify(firstLogin)}`, `defaultAdminNote:${dictionaryProperty(file,['auth','defaultAdminNote'])}`);
  patch(`workspaceEmpty:${JSON.stringify(originalLabel)},`, `workspaceEmpty:${label},`);
}
patch('u.errors.byCode[e.code]??fut(e.code)??e.message', 'u.project.hierarchyErrors[e.code]??u.errors.byCode[e.code]??fut(e.code)??e.message');
patch('i=Ea(o),{serverEnabled:l}=i,c=t?.userId??null', 'i=Ea(o),[loadedUser,setLoadedUser]=m.useState(null),{serverEnabled:l}=i,c=t?.userId??null');
patch('I||o.getState().applyPrefs(O.prefs)}).catch(()=>{}),()=>{I=!0}', 'I||o.getState().applyPrefs(O.prefs)}).catch(()=>{}).finally(()=>{if(!I)setLoadedUser(c)}),()=>{I=!0}');
patch('value:$,children:a.jsx(CompanyResources,{children:e})', 'value:$,children:c===loadedUser&&a.jsx(CompanyResources,{children:e})');
patch('e(useOnly&&fe?`/chat/${Kl}?project=', 'e(fe?`/chat/${Kl}?project=');
patch(':ie?DW(Ke.id):Ke.shortcut.path', ':ie&&e?.organizationHost?`/org/apps?${new URLSearchParams({app:Ke.id})}`:ie?DW(Ke.id):Ke.shortcut.path');
// Mirror the workspace preference and route boundaries in the pinned release.
patch('personalEnabled:!0,workMode:hMt()', 'personalEnabled:!0,workspaceAvailability:"both",workMode:hMt()');
patch('r.companyMode===!1&&(o.personalEnabled=!1)', 'o.workspaceAvailability=["personal","organization","both"].includes(r.workspaceAvailability)?r.workspaceAvailability:r.companyMode===false?"personal":"both",o.personalEnabled=o.workspaceAvailability!=="personal"');
patch('available:I,workMode:nle(i),homePath:aMt(nle(i))', 'available:I,workspaceAvailability:i.workspaceAvailability,personalAvailable:!I||i.workspaceAvailability!=="organization",applyWorkspacePrefs:i.applyPrefs,workMode:I&&i.workspaceAvailability==="organization"?"company":nle(i),homePath:aMt(I&&i.workspaceAvailability==="organization"?"company":nle(i))');
patch('o&&a.jsx(Ko,{label:u.settings.companyModePersonal,info:u.settings.companyModePersonalInfo,checked:i,onChange:l})', 'a.jsx(WorkspaceAvailabilityRow,{})');
patch('a.jsx(Ao,{children:a.jsx(Ko,{label:u.settings.companyModeServer', 'a.jsxs(Ao,{children:[a.jsx(WorkspaceAvailabilityRow,{}),a.jsx(Ko,{label:u.settings.companyModeServer');
patch('k?g():p(!0)},disabled:!x||o})}),l!==void 0', 'k?g():p(!0)},disabled:!x||o})]}),l!==void 0');
patch('Textarea=js, WorkspaceSelect', 'PrefRow=ga,Textarea=js, WorkspaceSelect');
patch('orgId=rMt(location.pathname)?routeOrg??selectedOrg:s?.orgId??selectedOrg', 'orgId=rMt(location.pathname)?routeOrg??selectedOrg:s?.orgId');
patch('key:"company-agents",to:n===null?null:"/agents"', 'key:"company-agents",to:n===null?null:COMPANY_AGENTS_PATH');
patch('key:"company-apps",to:n===null?null:"/apps"', 'key:"company-apps",to:n===null?null:COMPANY_APPS_PATH');
patch('children:[a.jsx(Ua,{path:COMPANY_SETTINGS_PATH', 'children:[a.jsx(Ua,{path:COMPANY_AGENTS_PATH,element:a.jsx(AgentsPage,{})}),a.jsx(Ua,{path:COMPANY_APPS_PATH,element:a.jsx(AppCenterPage,{})}),a.jsx(Ua,{path:COMPANY_SETTINGS_PATH');
patch('...o.length>0?{modeSwitch:', '...er().personalAvailable&&o.length>0?{modeSwitch:');
patch('children:[A.available&&a.jsx(ww', 'children:[A.personalAvailable&&A.available&&a.jsx(ww');
patch('return pathname===ll||pathname===PROJECT_APPS_PATH', 'return pathname===ll||pathname==="/org/apps"||pathname===PROJECT_APPS_PATH');
patch('appPath=project?.orgId?PROJECT_APPS_PATH:ll', 'appPath=project?.organizationHost?"/org/apps":project?.orgId?PROJECT_APPS_PATH:ll');
patch(String.raw`/^\/(?:apps|project-assets\/apps)(?:\?[^#]*)?$/.test(e)`,String.raw`/^\/(?:apps|org\/apps|project-assets\/apps)(?:\?[^#]*)?$/.test(e)`);
// Product copy only. The company-mode module key, API names and package identifiers are stable.
result = result.replaceAll('整家公司', '整个组织').replaceAll('公司', '组织')
  .replace(/\bCompany mode\b/g, 'Organization mode').replace(/\bcompany mode\b/g, 'organization mode')
  .replaceAll('"Company"', '"Organization"').replaceAll('Company workspace', 'Organization workspace')
  .replaceAll('Company employee', 'Organization employee').replaceAll("company's agents", "organization's agents")
  .replaceAll("whole company's", "whole organization's")
  .replaceAll('organize a Project\'s agents into a company', 'organize a Project\'s agents into an organization')
  .replaceAll('Set up a company that', 'Set up an organization that')
  .replaceAll('Digital-twin company', 'Digital-twin organization')
  .replaceAll('把一个 Project 的 Agent 组织成一家组织', '把一个 Project 的 Agent 编组为一个组织')
  .replaceAll('作为我们现实组织的镜像：我会把现实组织的组织图告诉 CEO', '作为我们现实组织的镜像：我会把组织架构告诉 CEO');
mkdirSync(output, {recursive:true});
cpSync(original, output, {recursive:true,mode:constants.COPYFILE_FICLONE});
const versionedEntry = entry.replace('.js', `-${createHash('sha256').update(result).digest('hex').slice(0,12)}.js`);
writeFileSync(join(output, versionedEntry), result);
// 懒加载语言包会回引原入口。转发到同一版本，避免原版入口再次挂载并覆盖改造界面。
writeFileSync(join(output, originalEntry), `export * from "./${versionedEntry.split('/').at(-1)}";\n`);
cpSync(join(root, '../app/brand/web'), join(output, 'brand'), {recursive:true});
const manifest = JSON.parse(readFileSync(join(original, 'manifest.webmanifest'), 'utf8'));
Object.assign(manifest, {name:brand.name, short_name:brand.shortName, description:brand.description,
  icons:[192,512].map(size => ({src:brand.icons[size], sizes:`${size}x${size}`, type:'image/png'}))});
writeFileSync(join(output, 'manifest.webmanifest'), JSON.stringify(manifest,null,2));
const html = readFileSync(join(original, 'index.html'), 'utf8').replace(originalEntry, versionedEntry)
  .replace('<title>PenguinHarness</title>', `<title>${brand.name}</title>`)
  .replace('<link rel="icon" type="image/svg+xml" href="/penguin-logo.svg" />', [16,32].map(size =>
    `<link rel="icon" type="image/png" sizes="${size}x${size}" href="${brand.icons[size]}" />`).join('\n    '));
writeFileSync(join(output, 'index.html'), html);
console.log(`组织工作台：${output}`);
