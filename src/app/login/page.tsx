"use client";
import { useState } from "react";

export default function LoginPage() {
  const [error,setError]=useState(""), [busy,setBusy]=useState(false);
  return <main className="min-h-screen grid place-items-center p-6"><form className="w-full max-w-sm space-y-4 rounded-xl border border-white/10 bg-black/20 p-6" onSubmit={async e=>{e.preventDefault();setBusy(true);setError("");const f=new FormData(e.currentTarget);const r=await fetch("/api/auth/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:f.get("email"),password:f.get("password")})});const d=await r.json();if(r.ok) window.location.href="/";else {setError(d.error||"Login failed.");setBusy(false);}}}>
    <h1 className="text-2xl font-semibold">Proposal assistant</h1><p>Sign in to access your proposals.</p>
    <label className="block">Email<input className="mt-1 w-full rounded border p-2 text-black" name="email" type="email" autoComplete="email" required /></label>
    <label className="block">Password<input className="mt-1 w-full rounded border p-2 text-black" name="password" type="password" autoComplete="current-password" required /></label>
    {error&&<p role="alert" className="text-red-400">{error}</p>}<button className="w-full rounded bg-blue-600 p-2 text-white" disabled={busy}>{busy?"Signing in…":"Sign in"}</button><a className="block text-center" href="/forgot-password">Forgot password?</a>
  </form></main>;
}
