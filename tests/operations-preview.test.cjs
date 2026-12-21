// Static render checks only. No login, network, applicant creation or data mutations.
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const React=require("react");
const {renderToStaticMarkup}=require("react-dom/server");
const {guide,metrics}=require("tsx/cjs/api").require("../shared/operationsGuide.ts",__filename);
const {onboardingRequirements}=require("tsx/cjs/api").require("../server/businessOnboardingPolicy.ts",__filename);
const business=require("tsx/cjs/api").require("../client/src/lib/businessOperations.ts",__filename);

function component(file, search, data){
  const js=ts.transpileModule(fs.readFileSync("client/src/"+file+".tsx","utf8"),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}
  }).outputText;
  const pass=({children})=>children;
  const deps={
    "@/components/admin/OnboardingReadiness":{readinessQuery:(endpoint,id)=>({queryKey:[endpoint,id,"readiness"]})},
    "./OnboardingApprovalJourney":{OnboardingApprovalJourney:pass},
    "@shared/onboardingFields":require("tsx/cjs/api").require("../shared/onboardingFields.ts",__filename),
    "@shared/operationsGuide":{metrics},"@/lib/businessOperations":business,
    "@/lib/useRegistration":{useRegistration:()=>({})},
    "@/hooks/useAdminAuth":{useVerifiedAdminSession:()=>({data:{}})},
    wouter:{useSearch:()=>search,useLocation:()=>["/admin/onboarding-drafts",()=>{}],Link:"span"},
    "@/components/admin/AdminLayout":{AdminLayout:pass},
    "@/components/ui/button":{Button:({children,className})=>React.createElement("button",{className},children)},
    "@tanstack/react-query":{useQueryClient:()=>({}),useMutation:()=>({}),useQuery:({queryKey})=>({
      data:data[queryKey.includes("counts")?"counts":queryKey.at(-1)],isSuccess:true,
    })},
  };
  const exports={};
  new Function("require","exports","window",js)(name=>deps[name]??(name==="lucide-react"||name.startsWith("react")?require(name):{}),exports,{location:{origin:"https://qa.example.invalid"}});
  return exports;
}

const previews=[];
test("dashboard renders both starts and all metrics without network calls",()=>{
  const Page=component("pages/admin/AdminOnboardingDrafts","view=overview",{
    "/api/admin/business-operations/status":{queue:true,readiness:true,newSubjectWrites:true,draftWrites:true,reviewWrites:true},
    counts:Object.fromEntries(Object.keys(metrics).map(key=>[key,"—"])),
  }).default;
  const html=renderToStaticMarkup(React.createElement(Page));
  for(const text of ["Start Partner Onboarding","Start Rider Onboarding",...Object.values(metrics)])assert.ok(html.includes(text),text);
  previews.push(html);
});
for(const rider of [false,true]){
  test((rider?"Rider":"Partner")+" renders responsive wizard with no decision controls for read-only access",()=>{
    const steps=onboardingRequirements(rider?{kind:"rider",mode:"walking",subjectId:""}:{kind:"partner",subjectId:""})
      .map(requirement=>({requirement,status:"missing"}));
    const readiness={state:"draft",approvalState:"pending",steps,guide:guide(rider,steps,"draft","pending")};
    const {OnboardingReadiness}=component("components/admin/OnboardingReadiness","",{readiness});
    const html=renderToStaticMarkup(React.createElement(OnboardingReadiness,{endpoint:"",id:"",exitPath:"",writable:false}));
    assert.ok(html.includes(rider?"Step 1 of 8":"Step 2 of 9"));
    assert.match(html,/Go to step/);
    assert.doesNotMatch(html,/Issue invitation|Record review|Save and continue/);
    previews.push(html);
  });
}
test.after(()=>{
  if(process.env.GUIDED_STATIC_PREVIEW!=="1")return;
  const dir="dist/public/";
  const css=fs.readFileSync(dir+fs.readdirSync(dir).find(f=>/^index\..*css$/.test(f)),"utf8").replace(/@import[^;]+;/g,"");
  fs.writeFileSync("../guided-preview.html",'<meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src '+ "'none'; style-src 'unsafe-inline'" +'"><style>'+css+'</style><main class="'+business.operationsTheme+' mx-auto max-w-6xl p-4"><h1>RotiHai · Static preview • No live data or actions</h1>'+previews.join('<hr class="my-8">')+'</main>');
});
