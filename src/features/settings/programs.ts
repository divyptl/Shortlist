/** A research program Shortlist suggests: its official page, checked by hand to load and to describe the program. */
export type StarterProgram = { provider: "program"; url: string; name: string; institute: string; country: "IN" };

const program = (institute: string, name: string, url: string): StarterProgram => ({ provider: "program", url, name, institute, country: "IN" });

/**
 * Official program pages that load without scripts or bot checks, verified December 2026. Left out: IIT Gandhinagar
 * SRIP (its site blocks automatic visits), VNIT Nagpur (its page needs JavaScript) and IIT Madras's application portal
 * (it refuses automatic visits); add their pages by hand if that changes.
 */
export const starterPrograms: StarterProgram[] = [
  program("IIT Kanpur", "SURGE summer research program", "https://iitk.ac.in/ooa/surge/"),
  program("IIT Madras", "Summer Fellowship Programme (SFP)", "https://ed.iitm.ac.in/summerfellowship.html"),
  program("IIT (ISM) Dhanbad", "Summer Research Internship Programme (SRIP)", "https://people.iitism.ac.in/~research/SRIP.php"),
  program("NIT Trichy", "Summer Internship for students of other institutes", "https://www.nitt.edu/home/rc/internship/"),
  program("Indian Academy of Sciences, INSA and NASI", "Science Academies' Summer Research Fellowship", "https://webjapps.ias.ac.in/SEP/SummerFellowships.jsp"),
];

/** The same page whatever the case of the host, a trailing slash or a #fragment. */
export function programKey(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = "";
    return (parsed.protocol + "//" + parsed.host.toLowerCase() + parsed.pathname.replace(/\/+$/, "") + parsed.search).replace(/^http:/, "https:");
  } catch { return url.trim(); }
}
