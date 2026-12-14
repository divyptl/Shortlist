"use client";
import { usePathname,useRouter } from "next/navigation";
import { useState } from "react";
import { ChartNoAxesColumn, Columns3, FileText, Search, Settings, Sun, Users } from "lucide-react";
import { AppShell } from "@/ui/shell";
import { api } from "@/client/api";
// Jobs comes first: finding roles is the main reason to open Shortlist.
const items=[{id:"discovery",label:"Jobs",icon:<Search/>},{id:"pipeline",label:"Applications",icon:<Columns3/>},{id:"connections",label:"Connections",icon:<Users/>},{id:"today",label:"Today",icon:<Sun/>},
 {id:"profile",label:"Resume & alerts",icon:<FileText/>},{id:"settings",label:"Settings",icon:<Settings/>}];
const extra=[{id:"dashboard",label:"Stats",icon:<ChartNoAxesColumn/>}];
export function Navigation({children,profiles,active}:{children:React.ReactNode;profiles:{id:string;name:string}[];active:string}) {
 const path=usePathname(), router=useRouter();
 const section=[...items,...extra].find(i=>path==="/"+i.id);
 const [error,setError]=useState("");
 function shortcut(name:"add"|"filter"){
   if(path==="/pipeline" || (name==="filter" && path==="/discovery")) window.dispatchEvent(new Event("shortlist:"+name));
   else router.push("/pipeline?"+name+"=1");
 }
 return <AppShell navItems={items} activeNavId={section?.id==="dashboard"?"pipeline":section?.id??"pipeline"} title={section?.label??"Application"}
 showAdd={path==="/pipeline"}
 profiles={profiles} selectedProfileId={active} onNavigate={id=>router.push("/"+id)}
 onProfileChange={async profileId=>{try{await api("/api/workspace/active",{method:"PUT",body:JSON.stringify({profileId})});
 if(!section) router.replace("/discovery"); router.refresh(); setError("");}catch(e){setError(String(e));}}}
 onAddApplication={()=>shortcut("add")} onFocusFilters={()=>shortcut("filter")}
 commandActions={[...items,...extra].map(i=>({...i,label:"Go to "+i.label,run:()=>router.push("/"+i.id)}))}>
 {error && <p role="alert" className="workspace-alert">{error}</p>}{children}</AppShell>;
}
