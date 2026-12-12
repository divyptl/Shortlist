import {platforms, searchLink} from "./platforms";
/** Outbound links to job sites Shortlist can't read automatically. Each opens the site's own search. */
export function SearchShortcuts({role,country}:{role?:string;country?:string}) {
  return <details className="pl-shortcuts"><summary>Search other job sites</summary>
    <p>Some employers (for example Amazon, Google and Microsoft) only post on their own sites, which Shortlist can’t read. These links open each site’s search in a new tab; save anything you find with Add application.</p>
    <ul>{platforms.map(p=><li key={p.name}><a href={searchLink(p,role,country)} target="_blank" rel="noopener noreferrer">{p.name}</a></li>)}</ul>
    <p>Community internship lists</p><ul>{["Summer2027-Internships","New-Grad-Positions"].map(repo=>
      <li key={repo}><a href={"https://github.com/SimplifyJobs/"+repo} target="_blank" rel="noopener noreferrer">{repo}</a></li>)}</ul>
  </details>;
}
