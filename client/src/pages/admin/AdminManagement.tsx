import { AdminChangePasswordDialog } from "@/components/admin/AdminChangePasswordDialog";
import { useVerifiedAdminSession } from "@/hooks/useAdminAuth";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, History, KeyRound, Plus, ShieldCheck, Users } from "lucide-react";
import { Link, useLocation } from "wouter";
import api from "@/lib/apiClient";
import { AdminLayout } from "@/components/admin/AdminLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { type adminCapabilities } from "@shared/adminCapabilities";

const root = "/admin/settings/access-management";
const base = "/api/admin/access";
const accounts = "/api/admin/admins";
const panel = "min-w-0 rounded-xl border bg-card p-4 shadow-sm sm:p-6";
const field = "block w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
const tabs = [["","Overview"],["users","Admin Users"],["roles","Roles"],["matrix","Permission Matrix"],["audit","Audit History"]];
type Capability = typeof adminCapabilities[number];
type Role = { id:string; name:string; description:string; system:boolean; active:boolean; revision:number; assigned:number; permissions:string[] };
type Account = { id:string; username:string; email:string; role:string; managed:boolean; disabled:boolean; revision:number; roleIds:string[]; lastLoginAt:string|null; sources:Record<string,string[]> };
type Event = { id:string; reference:string; actor_name:string; target_name:string; action:string; created_at:string; reason:string; result:string; before_state:unknown; after_state:unknown };
type Directory = { roles:Role[]; capabilities:Capability[]; stats:{ active:number; inactivePrivileged:number } };
const labelFor = (value:string) => value.replaceAll("_", " ");
const date = (value:string|null) => value ? new Date(value).toLocaleString() : "No sign-in recorded";
const accountPath = (id:string) => root + "/users/" + encodeURIComponent(id);

function Feedback({ error }: { error:unknown }) {
  const failure = error as { response?:{ data?:{ message?:string } }; message?:string } | null;
  return failure ? <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">{failure.response?.data?.message ?? failure.message ?? "Please try again."}</p> : null;
}
function Heading({ title, detail, children }: { title:string; detail:string; children?:ReactNode }) {
  return <div className="flex flex-wrap items-start justify-between gap-3"><div>
    <h2 className="text-xl font-semibold tracking-tight">{title}</h2><p className="mt-1 text-sm text-muted-foreground">{detail}</p>
  </div>{children}</div>;
}
function Action({ href, children, primary=false }: { href:string; children:ReactNode; primary?:boolean }) {
  return <Button asChild variant={primary?"default":"outline"}><Link href={root+href}>{children}</Link></Button>;
}
function useSave(done: () => void) {
  const queries=useQueryClient();
  return useMutation({
    mutationFn: ({ url, data, method="post" }: { url:string; data:object; method?:"post"|"patch" }) => api.request({ url,data,method }),
    onSuccess: async () => {
      await Promise.all([queries.invalidateQueries({queryKey:[base]}),queries.invalidateQueries({queryKey:[accounts]})]);
      done();
    },
  });
}
function useUnsaved(dirty:boolean) {
  useEffect(()=>{
    if (!dirty) return;
    const leave=(e:BeforeUnloadEvent)=>{ e.preventDefault(); e.returnValue=""; };
    const link=(e:MouseEvent)=>{
      if (e.button===0 && e.target instanceof Element && e.target.closest("a[href]") &&
        !window.confirm("Discard your unsaved changes?")) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("beforeunload",leave);
    document.addEventListener("click",link,true);
    return ()=>{ window.removeEventListener("beforeunload",leave); document.removeEventListener("click",link,true); };
  },[dirty]);
}
function AuditState({ value }: {value:unknown}) {
  if (!value || typeof value!=="object") return <span>—</span>;
  const hidden=new Set(["id","revision","reason","confirmed","system"]);
  return <ul>{Object.entries(value).filter(([key])=>!hidden.has(key)).map(([key,item])=><li key={key}>
    <span className="capitalize">{labelFor(key)} </span><span className="text-muted-foreground">{Array.isArray(item)?item.join(", ")||"None":item===null?"—":String(item)}</span>
  </li>)}</ul>;
}
function Audit({ target, compact=false }: { target?:string; compact?:boolean }) {
  const [actor,setActor]=useState("");
  const [targetSearch,setTargetSearch]=useState("");
  const [action,setAction]=useState("");
  const [cursors,setCursors]=useState<(string|undefined)[]>([undefined]);
  const before=cursors[cursors.length-1];
  const events=useQuery({queryKey:[base,"audit",target,before,actor,action,targetSearch],retry:false,queryFn:async()=>
    (await api.get<{items:Event[];next:string|null}>(base+"/audit",{params:{target,before,actor,action,targetSearch}})).data});
  const items=compact?events.data?.items.slice(0,5):events.data?.items;
  return <div className="space-y-3">
    {!compact && <div className="grid gap-3 sm:grid-cols-3">
      <label className="space-y-1 text-sm">Actor<Input value={actor} onChange={e=>{setActor(e.target.value);setCursors([undefined]);}}/></label>
      {!target&&<label className="space-y-1 text-sm">User or role<Input value={targetSearch} onChange={e=>{setTargetSearch(e.target.value);setCursors([undefined]);}}/></label>}
      <label className="space-y-1 text-sm">Change<select className={field} value={action} onChange={e=>{setAction(e.target.value);setCursors([undefined]);}}>
        <option value="">All changes</option>{["account_created","roles_assigned","role_created","role_updated","role_deactivated","disable","reactivate","revoke_sessions","reset_password","bootstrap","account_recovery"].map(item=><option key={item} value={item}>{labelFor(item)}</option>)}
      </select></label>
    </div>}
    <Feedback error={events.error}/>
    {events.isPending && <p role="status">Loading access history…</p>}
    {items?.length===0 && <p className="text-sm text-muted-foreground">No matching access changes.</p>}
    {items?.map(event=><details className="rounded-lg border px-3 py-2" key={event.id}>
      <summary className="cursor-pointer break-words text-sm"><strong className="capitalize">{labelFor(event.action)}</strong> · {event.target_name} · {date(event.created_at)}</summary>
      <dl className="mt-3 grid gap-2 break-words text-sm sm:grid-cols-2">
        <div><dt className="font-medium">Actor</dt><dd>{event.actor_name}</dd></div><div><dt className="font-medium">Result</dt><dd>{event.result}</dd></div>
        <div><dt className="font-medium">Reason</dt><dd>{event.reason}</dd></div><div><dt className="font-medium">Reference</dt><dd>{event.reference}</dd></div>
        <div><dt className="font-medium">Before</dt><dd><AuditState value={event.before_state}/></dd></div><div><dt className="font-medium">After</dt><dd><AuditState value={event.after_state}/></dd></div>
      </dl>
    </details>)}
    {!compact&&<div className="flex gap-2"><Button variant="outline" disabled={cursors.length===1} onClick={()=>setCursors(cursors.slice(0,-1))}>Previous</Button>
      <Button variant="outline" disabled={!events.data?.next} onClick={()=>setCursors([...cursors,events.data!.next!])}>Next</Button></div>}
  </div>;
}
function Overview({ directory }: {directory:Directory}) {
  const metrics=[
    {value:directory.stats.active,label:"Active Admins",icon:Users},
    {value:directory.roles.filter(role=>role.system).length,label:"Predefined roles",icon:ShieldCheck},
    {value:directory.roles.filter(role=>!role.system).length,label:"Custom roles",icon:KeyRound},
  ];
  return <div className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-3">{metrics.map(({value,label,icon:Icon})=><div className={panel} key={label}>
      <Icon aria-hidden className="h-5 w-5 text-primary"/><p className="mt-3 text-3xl font-semibold tabular-nums">{value}</p><p className="text-sm text-muted-foreground">{label}</p></div>)}</div>
    {directory.stats.inactivePrivileged>0&&<p role="status" className="rounded-lg border border-amber-500/50 bg-amber-500/10 p-3">{directory.stats.inactivePrivileged} disabled legacy Manager accounts. Review their access before reactivation.</p>}
    <section className={panel+" space-y-4"}><Heading title="Recent access changes" detail="Review role assignments, removals and account changes.">
      <Action href="/audit"><History className="mr-2 h-4 w-4"/>Audit history</Action></Heading><Audit compact/></section>
  </div>;
}
function MyPasswordButton() {
  const [open,setOpen] = useState(false);
  return <><Button variant="outline" onClick={()=>setOpen(true)}>Change my password</Button>
    <AdminChangePasswordDialog open={open} onOpenChange={setOpen}/></>;
}
function RoleChips({ account,roles }: {account:Account;roles:Role[]}) {
  return <div className="flex flex-wrap gap-1.5">
    {!account.managed&&account.role!=="super_admin"&&<Badge variant="outline">Legacy {account.role==="manager"?"Manager":"Viewer"}</Badge>}
    {account.managed&&!account.roleIds.length&&<Badge variant="outline">No roles assigned</Badge>}
    {account.roleIds.map(id=>{const role=roles.find(item=>item.id===id);return role&&<Badge key={id} variant="secondary">{role.name}{role.active?"":" (inactive)"}</Badge>;})}
  </div>;
}
function UsersList({roles}:{roles:Role[]}) {
  const [search,setSearch]=useState("");
  const [status,setStatus]=useState("all");
  const [access,setAccess]=useState("all");
  const [role,setRole]=useState("");
  const [page,setPage]=useState(1);
  const users=useQuery({queryKey:[accounts,search,status,access,role,page],retry:false,queryFn:async()=>
    (await api.get<{items:Account[];more:boolean}>(accounts,{params:{search,status,access,role,page}})).data});
  return <section className={panel+" space-y-4"}>
    <Heading title="Admin users" detail="Review account status and the roles that grant access."><Action href="/users/new" primary><Plus className="mr-2 h-4 w-4"/>Add Admin</Action></Heading>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <label className="space-y-1 text-sm">Search<Input placeholder="Username or email" value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}}/></label>
      <label className="space-y-1 text-sm">Role<select className={field} value={role} onChange={e=>{setRole(e.target.value);setPage(1);}}><option value="">All roles</option>{roles.map(item=><option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
      <label className="space-y-1 text-sm">Status<select className={field} value={status} onChange={e=>{setStatus(e.target.value);setPage(1);}}><option value="all">All statuses</option><option value="active">Active</option><option value="disabled">Disabled</option></select></label>
      <label className="space-y-1 text-sm">Access level<select className={field} value={access} onChange={e=>{setAccess(e.target.value);setPage(1);}}><option value="all">All levels</option><option value="full">Full platform</option><option value="managed">Managed roles</option><option value="legacy">Legacy access</option></select></label>
    </div>
    <Feedback error={users.error}/>
    {users.isPending&&<p role="status">Loading Admin accounts…</p>}
    {users.data?.items.length===0&&<p className="text-sm text-muted-foreground">No Admins match these filters.</p>}
    <ul className="divide-y rounded-lg border">{users.data?.items.map(account=><li key={account.id}>
      <Link href={accountPath(account.id)} className="grid gap-2 p-3 hover:bg-muted/50 focus-visible:outline-primary sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
        <div><p className="break-words font-semibold">{account.username}</p><p className="break-all text-sm text-muted-foreground">{account.email}</p></div>
        <div className="space-y-1"><RoleChips account={account} roles={roles}/>
          {account.managed && <p className="text-xs text-muted-foreground">{Object.keys(account.sources).length} effective capabilities</p>}</div>
        <div className="flex items-center gap-2 text-sm"><div><Badge variant={account.disabled?"outline":"secondary"}>{account.disabled?"Disabled":"Active"}</Badge><p className="mt-1 text-xs text-muted-foreground">{date(account.lastLoginAt)}</p></div><ChevronRight aria-hidden className="h-4 w-4"/></div>
      </Link>
    </li>)}</ul>
    <div className="flex gap-2"><Button variant="outline" disabled={page===1} onClick={()=>setPage(page-1)}>Previous</Button><Button variant="outline" disabled={!users.data?.more} onClick={()=>setPage(page+1)}>Next</Button></div>
  </section>;
}


function AccessSources({ capabilities,sources }: {capabilities:Capability[];sources:Record<string,string[]>}) {
  if (!Object.keys(sources).length) return <p className="text-sm text-muted-foreground">No role-based capabilities in this view.</p>;
  return <div className="grid gap-2 md:grid-cols-2">{[...new Set(capabilities.map(item=>item.module))].map(module=>{
    const permissions=capabilities.filter(item=>item.module===module&&sources[item.key]);
    return permissions.length>0&&<details key={module} className="rounded-md border px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium">{module} · {permissions.length}</summary>
      <ul className="mt-2 space-y-1">{permissions.map(item=><li key={item.key}>{item.name} · <span className="text-muted-foreground">{sources[item.key].join(", ")}</span></li>)}</ul>
    </details>;
  })}</div>;
}

function AccountEditor({directory,current,done}:{directory:Directory;current?:Account;done:(message:string)=>void}) {
  const [,navigate]=useLocation();
  const active=directory.roles.filter(role=>role.active&&role.id!=="super-admin");
  const [selection,setSelection]=useState(current?.roleIds??[]);
  const [revision,setRevision]=useState(current?.revision??0);
  const [username,setUsername]=useState("");
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [reason,setReason]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const [action,setAction]=useState("");
  const [dirty,setDirty]=useState(false);
  const [preview,setPreview]=useState(false);
  const save=useSave(()=>{setDirty(false);setRevision(value=>value+1);setPreview(false);setReason("");setAction("");setPassword("");done(action==="reset_password"?"Temporary password saved. The Admin must replace it at sign-in.":current?"Admin access saved.":"Admin account added.");if(!current)navigate(root+"/users");});
  useUnsaved(dirty);
  const protectedUser=current?.role==="super_admin";
  const {data:session}=useVerifiedAdminSession();
  const selected=selection.filter(id=>active.some(role=>role.id===id));
  const sources=Object.fromEntries(directory.capabilities.flatMap(capability=>{
    const roles=active.filter(role=>selected.includes(role.id)&&role.permissions.includes(capability.key)).map(role=>role.name);
    return roles.length?[[capability.key,roles]]:[];
  }));
  function submit(event:FormEvent) {
    event.preventDefault();
    if (action&&current) {
      if (!window.confirm("Apply "+labelFor(action)+" to "+current.username+"?")) return;
      save.mutate({url:accounts+"/"+encodeURIComponent(current.id)+"/lifecycle",data:{revision,reason,action,...(action==="reset_password"?{password}:{})}});
    } else if (!preview) setPreview(true);
    else if (current) save.mutate({url:accounts+"/"+encodeURIComponent(current.id),method:"patch",data:{revision,roles:selected,reason,confirmed}});
    else save.mutate({url:accounts,data:{username,email,password,roles:selected,reason}});
  }
  return <div className="space-y-5">
    <Link href={root+"/users"} className="inline-flex items-center gap-2 text-sm font-medium"><ArrowLeft className="h-4 w-4"/>Admin Users</Link>
    <section className={panel+" space-y-4"}>
      <Heading title={current?.username??"Add Admin"} detail={current?current.email+" · "+(current.disabled?"Disabled":"Active")+" · "+date(current.lastLoginAt):"Create an account and choose its roles."}/>
      {current&&<RoleChips account={current} roles={directory.roles}/>}
      {current && current.id===session?.id && <MyPasswordButton/>}
      {current && !protectedUser && !preview && action!=="reset_password" &&
        <Button variant="outline" onClick={()=>setAction("reset_password")}>Set temporary password</Button>}
      {protectedUser&&<p className="rounded-lg bg-primary/10 p-4 text-sm"><strong>Full Platform Access.</strong> Access comes from the account’s identity. Transaction and evidence requirements still apply.</p>}
      {current&&!current.managed&&!protectedUser&&<p className="text-sm text-muted-foreground">Saving roles replaces this account’s legacy access with the previewed access and signs out its current sessions.</p>}
      {!protectedUser&&<form className="space-y-4" onSubmit={submit} onChange={()=>setDirty(true)}>
        {!current&&!preview&&<div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-sm">Username<Input required minLength={3} maxLength={50} value={username} onChange={e=>setUsername(e.target.value)}/></label>
          <label className="space-y-1 text-sm">Email<Input required type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>
          <label className="space-y-1 text-sm sm:col-span-2">Temporary password<Input required minLength={14} maxLength={72} type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/><span className="text-muted-foreground">The Admin must replace this password at sign-in.</span></label>
        </div>}
        {!action&&!preview&&<fieldset><legend className="mb-2 font-medium">Assigned roles</legend><div className="grid gap-2 sm:grid-cols-2">
          {active.map(role=><label key={role.id} className="flex items-start gap-2 rounded-md border p-2 text-sm">
            <input type="checkbox" className="mt-1 accent-primary" checked={selected.includes(role.id)} onChange={e=>setSelection(e.target.checked?[...selected,role.id]:selected.filter(id=>id!==role.id))}/>
            <span><strong>{role.name}</strong><span className="block text-muted-foreground">{role.description}</span></span></label>)}
        </div></fieldset>}
        {preview&&!action&&<><h3 className="font-semibold">Preview effective access</h3><AccessSources capabilities={directory.capabilities} sources={sources}/>
          {current&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Apply these roles and sign out current sessions</label>}</>}
        {current&&!preview&&<label className="block space-y-1 text-sm">Account action<select className={field} value={action} onChange={e=>setAction(e.target.value)}>
          <option value="">Edit assigned roles</option><option value={current.disabled?"reactivate":"disable"}>{current.disabled?"Reactivate account":"Disable account"}</option>
          <option value="revoke_sessions">Revoke sessions</option><option value="reset_password">Reset password</option></select></label>}
        {action==="reset_password"&&<label className="block space-y-1 text-sm">New temporary password (at least 14 characters)<Input required type="password" minLength={14} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>}
        {(preview||action)&&<label className="block space-y-1 text-sm">Reason (at least 5 characters)<Textarea required minLength={5} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>}
        <Feedback error={save.error}/>
        <div className="flex flex-wrap gap-2"><Button type="submit" disabled={save.isPending||((preview||!!action)&&action!=="reset_password"&&reason.trim().length<5)||(!!current&&preview&&!confirmed)}>
          {save.isPending?"Saving…":action==="reset_password"?"Save temporary password":action?"Apply account action":preview?(current?"Save access":"Create Admin"):"Preview access"}</Button>
          {preview&&<Button type="button" variant="outline" onClick={()=>setPreview(false)}>Back to roles</Button>}<Action href="/users">Cancel</Action></div>
      </form>}
    </section>
    {current&&!protectedUser&&<section className={panel+" space-y-3"}><h3 className="font-semibold">Current effective access</h3><AccessSources capabilities={directory.capabilities} sources={current.sources}/></section>}
    {current&&<section className={panel+" space-y-3"}><h3 className="font-semibold">Account audit history</h3><Audit target={current.id}/></section>}
  </div>;
}
function UserDetail({id,directory,done}:{id:string;directory:Directory;done:(message:string)=>void}) {
  const account=useQuery({queryKey:[accounts,id],retry:false,queryFn:async()=>(await api.get<Account>(accounts+"/"+encodeURIComponent(id))).data});
  if (account.isPending) return <p role="status">Loading Admin access…</p>;
  if (!account.data) return <Feedback error={account.error}/>;
  return <AccountEditor key={id} directory={directory} current={account.data} done={done}/>;
}
function RolesList({roles}:{roles:Role[]}) {
  return <section className="space-y-4">
    <Heading title="Roles" detail="Choose a predefined role or build one around a team’s responsibilities."><Action href="/roles/new" primary><Plus className="mr-2 h-4 w-4"/>Create Role</Action></Heading>
    <div className="grid gap-3 xl:grid-cols-2">{roles.map(role=><article className={panel+" flex flex-col gap-3"} key={role.id}>
      <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{role.name}</h3><Badge variant="secondary">{role.system?"Predefined":"Custom"}</Badge>{!role.active&&<Badge variant="outline">Inactive</Badge>}</div>
      <p className="text-sm text-muted-foreground">{role.description}</p>
      <p className="text-sm">{role.assigned} assigned · {role.id==="super-admin"?"Full platform access":role.permissions.length+" permissions"}</p>
      <div className="mt-auto flex flex-wrap gap-2"><Action href={"/matrix/"+role.id}>View permissions</Action>
        {role.id!=="super-admin"&&<Action href={"/clone/"+role.id}>Clone</Action>}{role.id!=="super-admin"&&<Action href={"/roles/"+role.id}>Edit role</Action>}</div>
    </article>)}</div>
  </section>;
}
function Matrix({capabilities,selected,onChange}:{capabilities:Capability[];selected:string[];onChange?:(value:string[])=>void}) {
  const [search,setSearch]=useState("");
  const groups=[...new Set(capabilities.map(item=>item.module))];
  const filtered=capabilities.filter(item=>(item.module+" "+item.name+" "+item.description).toLowerCase().includes(search.trim().toLowerCase()));
  function update(keys:string[],enabled:boolean) {
    const result=new Set(selected);
    for (const key of keys) {
      const item=capabilities.find(item=>item.key===key);
      if (!item?.assignable) continue;
      if (enabled) {result.add(key);item.dependencies.forEach(dep=>result.add(dep));}
      else result.delete(key);
    }
    onChange?.([...result].filter(key=>capabilities.find(item=>item.key===key)?.dependencies.every(dep=>result.has(dep))));
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap items-end gap-2"><label className="min-w-0 flex-1 space-y-1 text-sm">Search permissions<Input value={search} onChange={e=>setSearch(e.target.value)}/></label>
      {onChange&&<Button variant="outline" type="button" onClick={()=>onChange(capabilities.filter(item=>item.assignable&&item.action==="view").map(item=>item.key))}>View only</Button>}</div>
    {onChange&&<p className="text-sm text-muted-foreground" aria-live="polite">{selected.length} selected. Actions include their required View permission.</p>}
    {filtered.length===0&&<p className="text-sm text-muted-foreground">No matching permissions.</p>}
    {groups.map(group=>{
      const items=filtered.filter(item=>item.module===group);
      if (!items.length) return null;
      const all=capabilities.filter(item=>item.module===group&&item.assignable).map(item=>item.key);
      const allSelected=all.every(key=>selected.includes(key));
      return <details key={group} className="rounded-lg border p-3" open={search?true:undefined}>
        <summary className="cursor-pointer font-medium">{group} <span className="ml-2 text-sm font-normal text-muted-foreground">{all.filter(key=>selected.includes(key)).length} selected</span></summary>
        {onChange&&all.length>0&&<Button type="button" size="sm" variant="outline" className="mt-2" onClick={()=>update(all,!allSelected)}>{allSelected?"Clear module":"Select all in module"}</Button>}
        <div className="mt-2 grid gap-2 lg:grid-cols-2">{items.map(item=><label key={item.key} className="flex items-start gap-2 rounded border p-2 text-sm">
          <input type="checkbox" className="mt-1 accent-primary" checked={selected.includes(item.key)} disabled={!onChange||!item.assignable} onChange={e=>update([item.key],e.target.checked)}/>
          <span><strong>{item.name}</strong> {item.risk==="sensitive"&&<span className="text-xs text-muted-foreground" title="Grant only to staff who need this access.">Sensitive</span>}
            <span className="block text-muted-foreground">{item.description}{!item.assignable&&" Reserved for Super Admin."}</span></span>
        </label>)}</div>
      </details>;
    })}
  </div>;
}


function RoleEditor({directory,initial,cloning,done}:{directory:Directory;initial?:Role;cloning:boolean;done:(message:string)=>void}) {
  const [,navigate]=useLocation();
  const [baseline]=useState(initial);
  const [step,setStep]=useState(initial?.system&&!cloning?2:1);
  const [name,setName]=useState(cloning?initial!.name+" copy":initial?.name??"");
  const [description,setDescription]=useState(initial?.description??"");
  const [permissions,setPermissions]=useState(initial?.permissions??[]);
  const [active,setActive]=useState(cloning||initial?.active!==false);
  const [reason,setReason]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const [dirty,setDirty]=useState(false);
  const editing=!cloning&&!!baseline;
  const impact=useQuery({queryKey:[base,"role-impact",baseline?.id,baseline?.revision,permissions,active],
    enabled:editing&&step===3,retry:false,
    queryFn:async()=>(await api.post<{affected:number}>(base+"/roles/"+baseline!.id+"/preview",
      {revision:baseline!.revision,permissions,active})).data});
  const old=editing&&baseline.active?baseline.permissions:[];
  const proposed=active?permissions:[];
  const added=proposed.filter(key=>!old.includes(key));
  const removed=old.filter(key=>!proposed.includes(key));
  const expansion=added.length>0||(editing&&!baseline.active&&active);
  const save=useSave(()=>{setDirty(false);done(editing?"Role updated.":"Role created.");navigate(root+"/roles");});
  useUnsaved(dirty);
  function submit(event:FormEvent) {
    event.preventDefault();
    if (step<3) {setStep(step+1);return;}
    if (editing&&!impact.isSuccess) return;
    if (editing&&baseline.active&&!active&&!window.confirm("Deactivate this role and revoke its grants from assigned Admins?")) return;
    save.mutate({url:base+"/roles"+(editing?"/"+baseline.id:""),method:editing?"patch":"post",
      data:{name,description,permissions,reason,confirmed,...(editing?{active,revision:baseline.revision,assigned:baseline.assigned,affected:impact.data?.affected}:{})}});
  }
  return <section className={panel+" space-y-4"}>
    <Link href={root+"/roles"} className="inline-flex items-center gap-2 text-sm font-medium"><ArrowLeft className="h-4 w-4"/>Roles</Link>
    <Heading title={cloning?"Clone role":editing?"Edit role":"Create role"} detail={initial?.name??"Choose what Admins with this role can do."}/>
    <ol className="grid gap-2 text-sm sm:grid-cols-3">{["Role details","Permissions","Review & save"].map((label,index)=>
      <li key={label} aria-current={index+1===step?"step":undefined} className={"rounded-md border p-2 "+(index+1===step?"border-primary bg-primary/10 font-semibold":"text-muted-foreground")}>{index+1}. {label}</li>)}</ol>
    <form className="space-y-4" onSubmit={submit} onChange={()=>setDirty(true)}>
      {step===1&&<>
        {!editing&&!cloning&&<label className="block space-y-1 text-sm">Start from<select className={field} defaultValue="" onChange={e=>{
          const role=directory.roles.find(item=>item.id===e.target.value);
          setPermissions(role?.permissions??[]);setName(role?role.name+" copy":"");setDescription(role?.description??"");
        }}><option value="">Scratch</option>{directory.roles.filter(role=>role.id!=="super-admin").map(role=><option key={role.id} value={role.id}>{role.name}</option>)}</select></label>}
        <label className="block space-y-1 text-sm">Role name<Input readOnly={editing&&baseline.system} required minLength={3} maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label>
        <label className="block space-y-1 text-sm">Description<Textarea required minLength={3} maxLength={500} value={description} onChange={e=>setDescription(e.target.value)}/></label>
        {editing&&!baseline.system&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={e=>setActive(e.target.checked)}/>Role is active</label>}
      </>}
      {step===2&&<Matrix capabilities={directory.capabilities} selected={permissions} onChange={value=>{setDirty(true);setConfirmed(false);setPermissions(value);}}/>}
      {step===3&&<>
        <div className="space-y-2 text-sm"><h3 className="text-base font-semibold">{name}</h3><p>{description}</p>
          <p>{permissions.length} selected · {permissions.filter(key=>directory.capabilities.some(item=>item.key===key&&item.risk==="sensitive")).length} sensitive</p>
          {editing&&<p>{baseline.assigned} assigned. {impact.isSuccess ? impact.data.affected+" active Admins will gain or lose access." : impact.isError ? "Access comparison unavailable." : "Checking effective access�"} {active?"Role stays available.":"Role grants will be revoked."}</p>}
          {[{keys:added,label:"Added"},{keys:removed,label:"Removed"}].filter(group=>group.keys.length).map(({keys,label})=><div key={label}><strong>{label}</strong>
            <ul className="list-inside list-disc">{keys.map(key=>{const capability=directory.capabilities.find(item=>item.key===key);return <li key={key}>{capability?.module} · {capability?.name}</li>;})}</ul></div>)}</div>
        {expansion&&<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I confirm the expanded access</label>}
        <label className="block space-y-1 text-sm">Reason<Textarea required minLength={5} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      </>}
      <Feedback error={save.error??(step===3?impact.error:null)}/>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={save.isPending||(step===3&&editing&&!impact.isSuccess)||(step===3&&(reason.trim().length<5||(expansion&&!confirmed)))}>{save.isPending?"Saving…":step===3?"Save role":"Continue"}</Button>
        {step>1&&<Button type="button" variant="outline" onClick={()=>setStep(step-1)}>Back</Button>}<Action href="/roles">Cancel</Action></div>
    </form>
  </section>;
}
function MatrixView({directory,selected}:{directory:Directory;selected?:Role}) {
  const [,navigate]=useLocation();
  return <>
    <label className="block max-w-md space-y-1 text-sm">Role<select className={field} value={selected?.id??""} onChange={e=>navigate(root+"/matrix"+(e.target.value?"/"+e.target.value:""))}>
      <option value="">All available permissions</option>{directory.roles.map(role=><option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
    {selected&&selected.id!=="super-admin"&&<Action href={"/roles/"+selected.id}>Edit permissions</Action>}
    {selected?.id==="super-admin"?<p className="rounded-lg bg-primary/10 p-4 text-sm"><strong>Full Platform Access.</strong> Access is automatic. Transaction eligibility and independent evidence requirements still apply.</p>:
      <Matrix capabilities={directory.capabilities} selected={selected?.permissions??[]}/>}
  </>;
}
export default function AdminManagement({section="",id}:{section?:string;id?:string}) {
  const { data: session } = useVerifiedAdminSession();
  const auditOnly = session?.role !== "super_admin";
  const directory=useQuery({queryKey:[base],enabled:!auditOnly,retry:false,queryFn:async()=>(await api.get<Directory>(base)).data});
  const [notice,setNotice]=useState("");
  if (auditOnly) return <AdminLayout><section className={panel+" mx-auto max-w-6xl space-y-4"}>
    <Heading title="Audit history" detail="Review recorded changes to Admin accounts and roles."/><Audit/>
  </section></AdminLayout>;
  const data=directory.data;
  const selected=data?.roles.find(role=>role.id===id);
  const activeTab=section==="clone"?"roles":section;
  return <AdminLayout>
    <div className="mx-auto max-w-6xl space-y-5 py-2">
      <header className="rounded-xl border bg-gradient-to-br from-card to-primary/10 p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground"><span>Admin</span><ChevronRight className="h-3 w-3" aria-hidden/><span>Settings</span><ChevronRight className="h-3 w-3" aria-hidden/><Link href={root}>Access Management</Link></div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Access Management</h1><p className="mt-1 text-sm text-muted-foreground">Manage Admin accounts, roles and access history.</p></div>
          {!section&&<div className="flex flex-wrap gap-2"><MyPasswordButton/></div>}
          {!section&&data&&<div className="flex flex-wrap gap-2"><Action href="/users/new" primary><Plus className="mr-2 h-4 w-4"/>Add Admin</Action><Action href="/roles/new">Create Role</Action><Action href="/roles">Manage Roles</Action></div>}
        </div>
      </header>
      <nav aria-label="Access Management" className="flex flex-wrap gap-1 rounded-lg border bg-card p-1">
        {tabs.map(([key,label])=><Link key={key} href={root+(key?"/"+key:"")} aria-current={activeTab===key?"page":undefined} onClick={()=>setNotice("")}
          className={"rounded-md px-3 py-2 text-sm font-medium focus-visible:outline-primary "+(activeTab===key?"bg-primary/10 text-foreground":"text-muted-foreground hover:bg-muted")}>{label}</Link>)}
      </nav>
      {notice&&<p role="status" className="rounded-lg border bg-card p-3 text-sm">{notice}</p>}
      {directory.isPending&&<p role="status">Loading Access Management…</p>}
      {directory.isError&&<div className={panel+" space-y-3"}><Feedback error={directory.error}/><Button variant="outline" onClick={()=>void directory.refetch()}>Retry</Button></div>}
      {data&&<>
        {!section&&<Overview directory={data}/>}
        {section==="users"&&(id==="new"?<AccountEditor directory={data} done={setNotice}/>:id?<UserDetail id={id} directory={data} done={setNotice}/>:<UsersList roles={data.roles}/>)}
        {section==="roles"&&(!id?<RolesList roles={data.roles}/>:id==="new"||(selected&&selected.id!=="super-admin")?
          <RoleEditor key={id} directory={data} initial={selected} cloning={false} done={setNotice}/>:<p role="alert">Custom role unavailable.</p>)}
        {section==="clone"&&(selected&&selected.id!=="super-admin"?<RoleEditor key={"clone"+id} directory={data} initial={selected} cloning done={setNotice}/>:<p role="alert">This role cannot be cloned.</p>)}
        {section==="matrix"&&<section className={panel+" space-y-4"}><Heading title="Permission matrix" detail="See which screens and actions each role can access."/><MatrixView directory={data} selected={selected}/></section>}
        {section==="audit"&&<section className={panel+" space-y-4"}><Heading title="Audit history" detail="Review recorded changes to Admin accounts and roles."/><Audit/></section>}
      </>}
    </div>
  </AdminLayout>;
}
