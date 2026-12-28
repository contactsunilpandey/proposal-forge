"use client";
import { useEffect,useState } from "react";
import type { ThreadItem } from "./ApplicationPages";
import { ProposalAccessDialog } from "./ProposalAccessDialog";

type Proposal=ThreadItem&{status:string;stage:string;owner_name:string;access:string;source_count:number;member_count:number;unresolved_findings:number;requirements_addressed:number|null;requirements_total:number|null;ai_profile:string};
type Dashboard={counts:Record<string,number>;proposals:Proposal[];profile:{name:string;provider:string;model:string;embeddingModel:string;localOnly:boolean}};
const label=(status:string)=>({not_started:"Not started",running:"Running",waiting_for_input:"Needs attention",failed:"Needs repair",completed:"Completed"}[status]||status);
export function DashboardPage({onOpen,onError}:{onOpen:(thread:ThreadItem)=>void;onError:(message:string)=>void}) {
  const [data,setData]=useState<Dashboard>(),[sharing,setSharing]=useState<Proposal>();
  useEffect(()=>{fetch("/api/dashboard").then(async response=>{const dashboard=await response.json();if(!response.ok)throw new Error(dashboard.error);setData(dashboard);}).catch(error=>onError(error.message));},[onError]);
  if(!data)return <section><h2>Dashboard</h2><p>Loading proposal summary…</p></section>;
  const c=data.counts;
  const attention=data.proposals.filter(p=>p.status==="waiting_for_input"||p.status==="failed");
  const health=(p:Proposal)=>p.status==="failed"?"Repair required":p.unresolved_findings>0?`${p.unresolved_findings} review item${p.unresolved_findings===1?"":"s"}`:p.requirements_total!=null&&p.requirements_addressed===p.requirements_total?"Coverage complete":p.requirements_total!=null?"Coverage in progress":"Awaiting analysis";
  return <section className="dashboard-page">
    <div className="dashboard-heading"><div><h2>Proposal dashboard</h2><p className="ui-muted">Current work, review attention and ownership.</p></div><span className="profile-chip">{data.profile.provider} · {data.profile.model}{data.profile.localOnly?" · local only":""}</span></div>
    <div className="metric-grid"><article><strong>{c.total}</strong><span>Total proposals</span></article><article><strong>{c.waiting_for_input}</strong><span>Need human action</span></article><article><strong>{c.running}</strong><span>In progress</span></article><article><strong>{c.completed}</strong><span>Completed</span></article><article><strong>{c.failed}</strong><span>Need repair</span></article></div>
    <section className="attention-panel"><div><h3>Needs your attention</h3><p className="ui-muted">Proposals waiting for a decision or repair.</p></div>{attention.length===0?<p className="empty-inline">Nothing needs action.</p>:<div className="attention-list">{attention.map(p=><article key={p.id}><div><strong>{p.title}</strong><span>{p.stage} · {health(p)}</span></div><button className="primary" onClick={()=>onOpen(p)}>Open</button></article>)}</div>}</section>
    <h3>Recent proposals</h3>
    {data.proposals.length===0?<div className="empty-state"><h3>No proposals yet</h3><p>Use New Thread to start the first proposal in this account.</p></div>:<div className="dashboard-table-wrap"><table className="dashboard-table"><thead><tr><th>Proposal</th><th>Status</th><th>Health</th><th>Owner</th><th>Coverage</th><th>Sources</th><th>Team</th><th></th></tr></thead><tbody>{data.proposals.map(p=><tr key={p.id}><td><button className="link-button" onClick={()=>onOpen(p)}>{p.title}</button><small>{p.stage}</small></td><td><span className={`status-pill status-${p.status}`}>{label(p.status)}</span></td><td>{health(p)}</td><td>{p.owner_name||"Unassigned"}<small>{p.access}</small></td><td>{p.requirements_total==null?"—":`${p.requirements_addressed}/${p.requirements_total}`}</td><td>{p.source_count}</td><td>{p.member_count}</td><td><div className="ui-row"><button onClick={()=>onOpen(p)}>Open</button>{["owner","admin","manager"].includes(p.access)&&<button onClick={()=>setSharing(p)}>Share</button>}</div></td></tr>)}</tbody></table></div>}
    <section className="dashboard-detail"><h3>Active AI profile</h3><dl><div><dt>Profile</dt><dd>{data.profile.name}</dd></div><div><dt>Chat model</dt><dd>{data.profile.model}</dd></div><div><dt>Embedding model</dt><dd>{data.profile.embeddingModel}</dd></div></dl></section>
    {sharing&&<ProposalAccessDialog proposalId={sharing.id} title={sharing.title} onClose={()=>setSharing(undefined)} onError={onError}/>} 
  </section>;
}
