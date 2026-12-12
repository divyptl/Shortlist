"use client";
import { usePathname,useRouter } from "next/navigation";
import { useState } from "react";
import { Columns3, Compass, ChartNoAxesColumn, Settings, Sun } from "lucide-react";
import { AppShell } from "@/ui/shell";
import { api } from "@/client/api";
const items=[{id:"today",label:"Today",icon:<Sun/>},{id:"pipeline",label:"Pipeline",icon:<Columns3/>},{id:"discovery",label:"Discovery",icon:<Compass/>},
 {id:"dashboard",label:"Dashboard",icon:<ChartNoAxesColumn/>},{id:"settings",label:"Settings",icon:<Settings/>}];
export function Navigation({children,profiles,active}:{children:React.ReactNode;profiles:{id:string;name:string}[];active:string}) {
 const path=usePathname(), router=useRouter();
 const section=items.find(i=>path==="/"+i.id);
 const [error,setError]=useState("");
 function shortcut(name:"add"|"filter"){
   if(path==="/pipeline" || (name==="filter" && path==="/discovery")) window.dispatchEvent(new Event("shortlist:"+name));
   else router.push("/pipeline?"+name+"=1");
 }
 return <AppShell navItems={items} activeNavId={section?.id??"pipeline"} title={section?.label??"Application"}
 profiles={profiles} selectedProfileId={active} onNavigate={id=>router.push("/"+id)}
 onProfileChange={async profileId=>{try{await api("/api/workspace/active",{method:"PUT",body:JSON.stringify({profileId})});
 if(!section) router.replace("/today"); router.refresh(); setError("");}catch(e){setError(String(e));}}}
 onAddApplication={()=>shortcut("add")} onFocusFilters={()=>shortcut("filter")}
 commandActions={items.map(i=>({...i,run:()=>router.push("/"+i.id)}))}>
 {error && <p role="alert" className="workspace-alert">{error}</p>}{children}</AppShell>;
}
