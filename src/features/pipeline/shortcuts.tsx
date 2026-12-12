import {platforms, searchLink} from "./platforms";
export function SearchShortcuts({role,country}:{role?:string;country?:string}) {
  return <details className="pl-shortcuts"><summary>Search shortcuts</summary>
    <ul>{platforms.map(p=><li key={p.name}><a href={searchLink(p,role,country)} target="_blank" rel="noopener noreferrer">{p.name}</a></li>)}</ul>
    <p>Pitt CSC &amp; Simplify collections</p><ul>{["Summer2027-Internships","New-Grad-Positions"].map(repo=>
      <li key={repo}><a href={"https://github.com/SimplifyJobs/"+repo} target="_blank" rel="noopener noreferrer">{repo}</a></li>)}</ul>
  </details>;
}
