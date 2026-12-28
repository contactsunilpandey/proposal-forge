"use client";
import { useState } from "react";

export default function ChangePasswordPage() {
  const [message,setMessage]=useState(""),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  return <main className="min-h-screen grid place-items-center p-6"><form className="w-full max-w-sm space-y-4 rounded-xl border border-white/10 bg-black/20 p-6" onSubmit={async e=>{e.preventDefault();setBusy(true);setError("");setMessage("");const form=e.currentTarget,data=new FormData(form),next=String(data.get("newPassword")||""),confirm=String(data.get("confirmPassword")||"");if(next!==confirm){setError("New passwords do not match.");setBusy(false);return;}const r=await fetch("/api/auth/change-password",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({currentPassword:data.get("currentPassword"),newPassword:next})});const d=await r.json();if(r.ok){setMessage("Password changed. Other signed-in sessions were closed.");form.reset();}else setError(d.error||"Password change failed.");setBusy(false);}}>
    <h1 className="text-2xl font-semibold">Change password</h1><p>Enter your current password and choose a new password.</p>
    <label className="block">Current password<input className="mt-1 w-full rounded border p-2 text-black" name="currentPassword" type="password" autoComplete="current-password" required/></label>
    <label className="block">New password<input className="mt-1 w-full rounded border p-2 text-black" name="newPassword" type="password" autoComplete="new-password" minLength={12} required/></label>
    <label className="block">Confirm new password<input className="mt-1 w-full rounded border p-2 text-black" name="confirmPassword" type="password" autoComplete="new-password" minLength={12} required/></label>
    {error&&<p role="alert" className="text-red-400">{error}</p>}{message&&<p role="status">{message}</p>}
    <button className="w-full rounded bg-blue-600 p-2 text-white" disabled={busy}>{busy?"Changing…":"Change password"}</button><a className="block text-center" href="/">Return to dashboard</a>
  </form></main>;
}
