import { canonicalSkill, extractRequirements, softSkills } from "../sources/skill-taxonomy";

/** Skills close enough that experience in one is worth naming when a posting asks for another. Kept deliberately narrow. */
export const families: readonly (readonly string[])[] = [
  ["JavaScript", "TypeScript"], ["Java", "Kotlin"], ["CSS", "Sass", "Less"], ["Node.js", "Deno", "Bun"],
  ["React", "Vue", "Angular", "Svelte", "SolidJS"], ["Next.js", "Nuxt", "Remix", "Astro"], ["Redux", "Zustand", "MobX"],
  ["React Native", "Flutter"], ["SwiftUI", "UIKit"],
  ["Express", "NestJS", "Fastify", "Koa"], ["Django", "Flask", "FastAPI", "Pyramid", "Tornado"], ["Spring", "Spring Boot", "Quarkus", "Micronaut"],
  ["ASP.NET", ".NET Core"], ["Rails", "Sinatra"], ["Laravel", "Symfony", "CakePHP"], ["Gin", "Echo", "Fiber"], ["Actix", "Axum", "Rocket"],
  ["SQL", "PostgreSQL", "MySQL", "SQLite", "MariaDB", "SQL Server", "Oracle Database"], ["MongoDB", "Couchbase"], ["Firebase", "Firestore", "Supabase"],
  ["Elasticsearch", "OpenSearch"], ["Snowflake", "BigQuery", "Redshift", "ClickHouse"], ["Spark", "PySpark", "Databricks"],
  ["Pandas", "Polars", "Dask"], ["Matplotlib", "Seaborn", "Plotly"], ["Airflow", "Dagster", "Prefect"], ["Kafka", "RabbitMQ", "NATS"],
  ["PyTorch", "TensorFlow", "Keras", "JAX"], ["XGBoost", "LightGBM", "CatBoost"], ["Hugging Face", "Transformers"], ["LangChain", "LlamaIndex"], ["spaCy", "NLTK"],
  ["AWS", "Azure", "Google Cloud"], ["Vercel", "Netlify", "Heroku", "Fly.io"], ["Docker", "Podman"], ["Terraform", "Pulumi"], ["Ansible", "Chef", "Puppet"],
  ["Jenkins", "GitHub Actions", "GitLab CI", "CircleCI", "Buildkite", "TeamCity"], ["Nginx", "Apache", "Caddy"], ["Istio", "Linkerd"], ["Datadog", "New Relic"],
  ["Git", "SVN"], ["GitHub", "GitLab", "Bitbucket"], ["Jira", "Linear"], ["Postman", "Insomnia"], ["OpenAPI", "Swagger"],
  ["Jest", "Vitest", "Mocha"], ["Selenium", "Playwright", "Cypress", "Puppeteer", "WebdriverIO"], ["Pytest", "Unittest"], ["JUnit", "TestNG"], ["NUnit", "xUnit"],
  ["k6", "JMeter", "Locust"], ["Tableau", "Power BI", "Looker", "Qlik"], ["Excel", "Google Sheets"], ["Mixpanel", "Amplitude", "Google Analytics"],
  ["Salesforce", "HubSpot"], ["CAD", "AutoCAD", "SolidWorks"], ["MATLAB", "Simulink"], ["Agile", "Scrum", "Kanban"],
  ["C", "Embedded C"], ["Verilog", "SystemVerilog", "VHDL"], ["RTOS", "FreeRTOS", "Zephyr"], ["Arduino", "STM32", "ESP32", "Raspberry Pi"], ["Altium", "KiCad"], ["Vivado", "Quartus"], ["SPICE", "LTspice"], ["I2C", "SPI", "UART"],
];

export type Category = "language" | "framework" | "cloud" | "data" | "ml" | "testing" | "tooling" | "other";
export const categoryList: Record<Exclude<Category, "other">, string> = {
  language: "Verilog|SystemVerilog|VHDL|Embedded C|JavaScript|TypeScript|Python|Java|C|C++|C#|Go|Rust|Ruby|PHP|Swift|Kotlin|Scala|R|Julia|Dart|Elixir|Erlang|Haskell|Lua|Perl|Bash|PowerShell|Solidity|HTML|CSS|Sass|Less|GraphQL",
  framework: "React|Next.js|Vue|Angular|Svelte|SolidJS|Astro|Remix|Nuxt|jQuery|Redux|Zustand|MobX|TanStack|React Native|Expo|Flutter|Android|iOS|SwiftUI|UIKit|Jetpack Compose|Node.js|Express|NestJS|Fastify|Koa|Deno|Bun|Django|Flask|FastAPI|Pyramid|Tornado|Spring|Spring Boot|Quarkus|Micronaut|ASP.NET|.NET Core|Rails|Sinatra|Laravel|Symfony|CakePHP|Phoenix|Gin|Echo|Fiber|Actix|Axum|Rocket|Ktor|Play Framework",
  cloud: "AWS|Azure|Google Cloud|Cloudflare|Vercel|Netlify|Heroku|DigitalOcean|Fly.io|Kubernetes|Docker|Podman|Terraform|Pulumi|Ansible|Chef|Puppet|Helm|ArgoCD|Flux|Jenkins|GitHub Actions|GitLab CI|CircleCI|Buildkite|TeamCity|Linux|Unix|Nginx|Apache|Caddy|Envoy|Istio|Linkerd|Consul|Vault|Prometheus|Grafana|Datadog|New Relic|OpenTelemetry|Sentry|PagerDuty|Splunk|ELK|Serverless|Microservices|CI/CD",
  data: "SQL|PostgreSQL|MySQL|SQLite|MariaDB|SQL Server|Oracle Database|MongoDB|DynamoDB|Redis|Elasticsearch|OpenSearch|Cassandra|Couchbase|Neo4j|InfluxDB|TimescaleDB|Snowflake|BigQuery|Redshift|Databricks|ClickHouse|DuckDB|Firebase|Firestore|Supabase|PlanetScale|Pandas|NumPy|SciPy|Polars|Dask|Airflow|Dagster|Prefect|dbt|Spark|PySpark|Flink|Hadoop|Hive|Kafka|RabbitMQ|NATS|Data analysis|Data engineering|Data modeling|Data visualization|Matplotlib|Seaborn|Plotly|Tableau|Power BI|Looker|Qlik|Excel|Google Sheets",
  ml: "PyTorch|TensorFlow|Keras|JAX|scikit-learn|XGBoost|LightGBM|CatBoost|Hugging Face|Transformers|LangChain|LlamaIndex|spaCy|NLTK|OpenCV|Ray|Artificial intelligence|Machine learning|Deep learning|Natural language processing|Computer vision|Generative AI|Large language models|Retrieval augmented generation|Prompt engineering|MLOps|Feature engineering|Model evaluation|Recommendation systems|Anomaly detection",
  testing: "Selenium|Playwright|Cypress|Puppeteer|Jest|Vitest|Mocha|Chai|Testing Library|Pytest|Unittest|JUnit|TestNG|NUnit|xUnit|RSpec|Cucumber|WebdriverIO|k6|JMeter|Locust|Pact|TDD|BDD|Unit testing|Integration testing|End-to-end testing",
  tooling: "Vivado|Quartus|Altium|KiCad|LTspice|LabVIEW|Arduino|Raspberry Pi|STM32|ESP32|Git|GitHub|GitLab|Bitbucket|SVN|Jira|Linear|Confluence|Figma|Storybook|Chromatic|Postman|Insomnia|OpenAPI|Swagger|Salesforce|HubSpot|Workday|SAP|Oracle ERP|ServiceNow|Zendesk|Intercom|Marketo|Mixpanel|Amplitude|Segment|Google Analytics|CAD|AutoCAD|SolidWorks|MATLAB|Simulink",
};
const categories = new Map<string, Category>();
for (const [category, list] of Object.entries(categoryList) as [Category, string][]) for (const skill of list.split("|")) if (!categories.has(skill)) categories.set(skill, category);

export const categoryOf = (skill: string): Category => categories.get(canonicalSkill(skill)) ?? "other";

const templates: Record<Category, (skill: string) => string> = {
  language: s => `Wrote ____ in ${s} that ____ (result: ____).`,
  framework: s => `Built ____ using ${s} to ____ (result: ____).`,
  cloud: s => `Deployed ____ with ${s} so that ____ (result: ____).`,
  data: s => `Used ${s} to query or process ____ for ____ (result: ____).`,
  ml: s => `Trained or applied ____ with ${s} to ____ (result: ____).`,
  testing: s => `Added ____ tests with ${s} covering ____ (result: ____).`,
  tooling: s => `Used ${s} to ____ for ____ (result: ____).`,
  other: s => `Applied ${s} to ____ (result: ____).`,
};

/** Family members of a skill in family order, without the skill itself. */
export function relatedSkills(skill: string): string[] {
  const canonical = canonicalSkill(skill), out: string[] = [];
  for (const family of families) if (family.includes(canonical)) for (const other of family) if (other !== canonical && !out.includes(other)) out.push(other);
  return out;
}

export type GapTip =
  | { skill: string; kind: "related"; related: string; text: string }
  | { skill: string; kind: "template"; category: Category; text: string };

export function gapTip(skill: string, profileSkills: ReadonlySet<string>): GapTip {
  const canonical = canonicalSkill(skill);
  const related = relatedSkills(canonical).find(other => profileSkills.has(other));
  if (related) return { skill: canonical, kind: "related", related, text: `Mention your ${related} experience; ${canonical} is close.` };
  const category = categoryOf(canonical);
  return { skill: canonical, kind: "template", category, text: templates[category](canonical) };
}

export type Fit = { met: readonly string[]; missing: readonly string[]; total: number };
export type ResumeCheckPlan = {
  /** False when the profile has no skills, so nothing can be compared. */
  comparable: boolean;
  /** Every recognized, non-soft requirement of the posting, as the posting names it. */
  requirements: string[];
  matched: string[];
  /** Skills named in the title first, then the rest in posting order. */
  missing: string[];
  tips: GapTip[];
  /** Matched skills as the posting phrases them, for copying into a resume. */
  keywords: string[];
  total: number;
};

const unique = (values: Iterable<string>) => [...new Set(values)];
const hard = (values: readonly string[]) => unique(values.map(canonicalSkill).filter(skill => skill && !softSkills.has(skill)));

/** Deterministic resume-vs-posting comparison. Uses the stored match fit when it has requirements, otherwise compares directly. */
export function planResumeCheck({ title, requirements, fit, profileSkills }: { title: string; requirements: readonly string[]; fit: Fit; profileSkills: readonly string[] }): ResumeCheckPlan {
  const skills = new Set(hard(profileSkills));
  const phrasing = new Map<string, string>();
  for (const raw of requirements) { const canonical = canonicalSkill(raw); if (canonical && !phrasing.has(canonical)) phrasing.set(canonical, raw.trim()); }
  const posted = hard(requirements);
  let matched: string[], missing: string[];
  if (fit.total > 0) {
    matched = hard(fit.met);
    missing = hard(fit.missing).filter(skill => !matched.includes(skill));
  } else {
    matched = posted.filter(skill => skills.has(skill));
    missing = posted.filter(skill => !skills.has(skill));
  }
  const all = unique([...posted.filter(skill => matched.includes(skill) || missing.includes(skill)), ...matched, ...missing]);
  const total = fit.total > 0 ? Math.max(fit.total, matched.length + missing.length) : all.length;
  const comparable = skills.size > 0;
  if (!comparable) { missing = all; matched = []; }
  const titled = new Set(extractRequirements(title));
  missing = [...missing.filter(skill => titled.has(skill)), ...missing.filter(skill => !titled.has(skill))];
  const naming = (skill: string) => phrasing.get(skill) ?? skill;
  return {
    comparable, total,
    requirements: all.map(naming),
    matched,
    missing,
    tips: comparable ? missing.map(skill => gapTip(skill, skills)) : [],
    keywords: unique(matched.map(naming)),
  };
}
