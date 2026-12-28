"use client";
import { useEffect, useState } from "react";
import { Dialog } from "./Dialog";

type User={id:string;email:string;display_name:string;role:string};
type Member={user_id:string;permission:string;email:string;display_name:string;role:string};
export function ProposalAccessDialog({proposalId,title,onClose,onError}:{proposalId:string;title:string;onClose:()=>void;onError:(message:string)=>void}) {
  const [users,setUsers]=useState<User[]>([]),[members,setMembers]=useState<Member[]>([]),[userId,setUserId]=useState(""),[permission,setPermission]=useState("viewer"),[busy,setBusy]=useState(false);
  const load=async()=>{const r=await fetch(`/api/proposals/${proposalId}/access`);const d=await r.json();if(!r.ok)throw new Error(d.error);setUsers(d.users||[]);setMembers(d.members||[]);};
  useEffect(()=>{load().catch(e=>onError(e.message));},[proposalId]);
  const assigned=new Set(members.map(m=>m.user_id));
  return <Dialog title={`Share ${title}`} onClose={onClose}>
    <p className="ui-muted">Assign only the access needed for this proposal.</p>
    <form className="ui-row" onSubmit={async e=>{e.preventDefault();setBusy(true);try{const r=await fetch(`/api/proposals/${proposalId}/access`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({userId,permission})});const d=await r.json();if(!r.ok)throw new Error(d.error);setUserId("");await load();}catch(e){onError(e instanceof Error?e.message:"Could not assign access");}finally{setBusy(false);}}}>
      <label>User<select value={userId} onChange={e=>setUserId(e.target.value)} required><option value="">Choose user</option>{users.filter(u=>!assigned.has(u.id)).map(u=><option key={u.id} value={u.id}>{u.display_name} ({u.role})</option>)}</select></label>
      <label>Permission<select value={permission} onChange={e=>setPermission(e.target.value)}><option value="viewer">Viewer</option><option value="editor">Editor</option><option value="manager">Manager</option></select></label>
      <button className="primary" disabled={busy||!userId}>{busy?"Assigning…":"Assign"}</button>
    </form>
    <div className="access-list">{members.length===0?<p>No additional users are assigned.</p>:members.map(member=><div className="library-row" key={member.user_id}><span>{member.display_name}<small>{member.email} · {member.role}</small></span><div className="ui-row"><select aria-label={`Permission for ${member.display_name}`} value={member.permission} onChange={async e=>{setBusy(true);try{await fetch(`/api/proposals/${proposalId}/access`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({userId:member.user_id,permission:e.target.value})});await load();}finally{setBusy(false);}}}><option value="viewer">Viewer</option><option value="editor">Editor</option><option value="manager">Manager</option></select><button disabled={busy} onClick={async()=>{setBusy(true);try{await fetch(`/api/proposals/${proposalId}/access?userId=${member.user_id}`,{method:"DELETE"});await load();}finally{setBusy(false);}}}>Remove</button></div></div>)}</div>
  </Dialog>;
}
