"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
import {Button, Field} from "@/ui/primitives";
import {api} from "@/client/api";
export default function Login(){
 const [error,setError]=useState(""),router=useRouter();
 return <main className="workspace-form"><h1>Sign in to Shortlist</h1><form onSubmit={async e=>{
 e.preventDefault();const password=new FormData(e.currentTarget).get("password");
 try{await api("/api/session",{method:"POST",body:JSON.stringify({password})});router.replace("/");router.refresh();}
 catch(err){setError(String(err));}}}><Field label="Workspace password"><input type="password" name="password" autoComplete="current-password" required/></Field>
 {error&&<p role="alert">{error}</p>}<Button type="submit">Sign in</Button></form></main>;
}
