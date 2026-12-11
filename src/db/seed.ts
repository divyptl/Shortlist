import { defaultPreferences } from "../shared/preferences";
import { getDb } from "./client";
import { createApplication, addEvent, moveApplication } from "../server/data/applications";
import { listProfiles, saveProfile } from "../server/data/profiles";

const seedName = "Demo · Summer internships";

getDb().transaction(() => {
  if (listProfiles().some(profile => profile.name === seedName)) return;
  const profile = saveProfile({ name: seedName, opportunities: ["internship"], roles: ["Engineering"], keywords: [],
    locations: [], remoteOnly: false, experience: ["student"], companies: [], minimumPay: null,
    preferences: defaultPreferences("UTC") });
  const roles = [
    ["Mallow Observatory", "Software engineering intern"],
    ["Cinder Finch Works", "Product design intern"],
    ["Juniper Atlas Studio", "Data engineering intern"],
  ] as const;
  for (const [index, [company, title]] of roles.entries()) {
    const app = createApplication({ profileId: profile.id, stage: "Saved", listing: {
      title, company, location: "Remote", remote: true, opportunity: "internship", experience: "student",
      description: "Fictional summer opportunity for the demo workspace.", postedAt: null, url: null, pay: null,
    } });
    if (index > 0) moveApplication(app.id, { stage: "Applied", expectedVersion: 0 });
    if (index === 2) {
      moveApplication(app.id, { stage: "Interviewing", expectedVersion: 1 });
      addEvent(app.id, { title: "Introductory conversation", kind: "interview",
        startsAt: new Date(Date.now() + 3 * 86_400_000).toISOString(), endsAt: null });
    }
  }
}).immediate();
