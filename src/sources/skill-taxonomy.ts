// Fixed, ordered vocabulary keeps requirement extraction reproducible across syncs.
const names = `
JavaScript|TypeScript|Python|Java|C|C++|C#|Go|Rust|Ruby|PHP|Swift|Kotlin|Scala|R|Julia|Dart|Elixir|Erlang|Haskell|Lua|Perl|Bash|PowerShell|SQL|HTML|CSS|Sass|Less|Markdown|YAML|JSON|XML|GraphQL|Solidity
React|Next.js|Vue|Angular|Svelte|SolidJS|Astro|Remix|Nuxt|jQuery|Redux|Zustand|MobX|TanStack|React Native|Expo|Flutter|Android|iOS|SwiftUI|UIKit|Jetpack Compose
Node.js|Express|NestJS|Fastify|Koa|Deno|Bun|Django|Flask|FastAPI|Pyramid|Tornado|Spring|Spring Boot|Quarkus|Micronaut|ASP.NET|.NET Core|Rails|Sinatra|Laravel|Symfony|CakePHP|Phoenix|Gin|Echo|Fiber|Actix|Axum|Rocket|Ktor|Play Framework
PostgreSQL|MySQL|SQLite|MariaDB|SQL Server|Oracle Database|MongoDB|DynamoDB|Redis|Elasticsearch|OpenSearch|Cassandra|Couchbase|Neo4j|InfluxDB|TimescaleDB|Snowflake|BigQuery|Redshift|Databricks|ClickHouse|DuckDB|Firebase|Firestore|Supabase|PlanetScale
AWS|Azure|Google Cloud|Cloudflare|Vercel|Netlify|Heroku|DigitalOcean|Fly.io|Kubernetes|Docker|Podman|Terraform|Pulumi|Ansible|Chef|Puppet|Helm|ArgoCD|Flux|Jenkins|GitHub Actions|GitLab CI|CircleCI|Buildkite|TeamCity
Linux|Unix|Windows|macOS|Nginx|Apache|Caddy|Envoy|Istio|Linkerd|Consul|Vault|Prometheus|Grafana|Datadog|New Relic|OpenTelemetry|Sentry|PagerDuty|Splunk|ELK|Kafka|RabbitMQ|NATS|MQTT|gRPC|REST|WebSockets|Serverless|Microservices|Event-driven architecture
Git|GitHub|GitLab|Bitbucket|SVN|Jira|Linear|Confluence|Figma|Storybook|Chromatic|Postman|Insomnia|OpenAPI|Swagger
PyTorch|TensorFlow|Keras|JAX|scikit-learn|XGBoost|LightGBM|CatBoost|Hugging Face|Transformers|LangChain|LlamaIndex|spaCy|NLTK|OpenCV|Pandas|NumPy|SciPy|Polars|Matplotlib|Seaborn|Plotly|Dask|Ray|Airflow|Dagster|Prefect|dbt|Spark|PySpark|Flink|Hadoop|Hive
Artificial intelligence|Machine learning|Deep learning|Natural language processing|Computer vision|Generative AI|Large language models|Retrieval augmented generation|Prompt engineering|MLOps|Feature engineering|Model evaluation|Statistics|Bayesian statistics|A/B testing|Experiment design|Causal inference|Forecasting|Recommendation systems|Time series|Anomaly detection|Data analysis|Data engineering|Data modeling|Data visualization
Selenium|Playwright|Cypress|Puppeteer|Jest|Vitest|Mocha|Chai|Testing Library|Pytest|Unittest|JUnit|TestNG|NUnit|xUnit|RSpec|Cucumber|WebdriverIO|k6|JMeter|Locust|Pact|TDD|BDD|CI/CD|Unit testing|Integration testing|End-to-end testing
Agile|Scrum|Kanban|Lean|Product management|Product strategy|User research|UX design|UI design|Interaction design|Accessibility|WCAG|Design systems|Wireframing|Prototyping|Usability testing
Accounting|Financial modeling|Financial analysis|Financial reporting|Budgeting|Forecasting|Valuation|DCF|Equity research|Portfolio management|Risk management|Compliance|Auditing|Tax preparation|Payroll|Bookkeeping|Spreadsheet modeling
Salesforce|HubSpot|Workday|SAP|Oracle ERP|ServiceNow|Zendesk|Intercom|Marketo|Tableau|Power BI|Looker|Qlik|Excel|Google Sheets|Google Analytics|Mixpanel|Amplitude|Segment
Sales strategy|Account management|Customer success|Customer support|Business development|Lead generation|Negotiation|Public speaking|Technical writing|Copywriting|Content strategy|SEO|SEM|Paid advertising|Social media|Email marketing|Brand management|Market research
Project management|Program management|Operations|Supply chain|Logistics|Procurement|Inventory management|Process improvement|Change management|Stakeholder management|Vendor management
Recruiting|Talent acquisition|Human resources|People operations|Employee relations|Compensation and benefits|Learning and development|Instructional design
Clinical research|Healthcare|Epidemiology|Biostatistics|Medical writing|Patient care|Nursing|Pharmacy|Public health|HIPAA|HL7|FHIR|Bioinformatics|Genomics|Molecular biology|Cell biology|Genetics|Immunology|Neuroscience|Chemistry|Physics|Mechanical engineering|Electrical engineering|Civil engineering|Industrial engineering|CAD|AutoCAD|SolidWorks|MATLAB|Simulink|Robotics|Embedded systems|FPGA|PCB design|Circuit design|Signal processing|Control systems
Cybersecurity|Information security|Application security|Cloud security|Penetration testing|Threat modeling|Incident response|Digital forensics|Identity access management|Zero trust|Network security|Cryptography|OWASP|SOC 2|ISO 27001
Communication|Collaboration|Leadership|Mentoring|Problem solving|Critical thinking|Attention to detail|Time management|Adaptability|Ownership|Decision making|Strategic planning
Verilog|SystemVerilog|VHDL|UVM|RTL design|ASIC design|VLSI|Analog design|Digital design|Computer architecture|Semiconductors|Signal integrity|Power electronics|SPICE|LTspice|Cadence|Synopsys|Vivado|Quartus|Altium|KiCad|Oscilloscopes|Soldering|LabVIEW
Firmware|Embedded C|Embedded Linux|RTOS|FreeRTOS|Zephyr|Microcontrollers|Arduino|Raspberry Pi|ARM|STM32|ESP32|RISC-V|I2C|SPI|UART|CAN bus|PCIe|Device drivers|Linux kernel|ROS
Data structures|Algorithms|Object-oriented programming|Functional programming|Concurrent programming|Distributed systems|System design|API design|Performance optimization|Code review|Technical leadership
`.trim().split(/[|\r\n]+/).map(value => value.trim()).filter(Boolean);

// Normalize selected common alternate names to their taxonomy term.
const aliases: Record<string, string> = {
  "js":"JavaScript", "javascript es6":"JavaScript", "ts":"TypeScript", "golang":"Go", "c sharp":"C#", "c plus plus":"C++",
  "dotnet":".NET Core", "asp net":"ASP.NET", "node":"Node.js", "nodejs":"Node.js", "node js":"Node.js", "reactjs":"React", "react js":"React", "vuejs":"Vue", "vue js":"Vue", "angularjs":"Angular",
  "postgres":"PostgreSQL", "postgresql":"PostgreSQL", "mssql":"SQL Server", "amazon web services":"AWS", "google cloud platform":"Google Cloud",
  "gcp":"Google Cloud", "k8s":"Kubernetes", "kubernetes orchestration":"Kubernetes", "machine learning ops":"MLOps", "natural language processing":"Natural language processing",
  "nlp":"Natural language processing", "llm":"Large language models", "llms":"Large language models", "gen ai":"Generative AI",
  "retrieval augmented generation":"Retrieval augmented generation", "rag":"Retrieval augmented generation",
  "a b testing":"A/B testing", "ab testing":"A/B testing", "user experience design":"UX design", "user interface design":"UI design",
  "search engine optimization":"SEO", "search engine marketing":"SEM", "human resources":"Human resources", "hr":"Human resources", "rest api":"REST", "rest apis":"REST", "restful":"REST",
  "identity and access management":"Identity access management", "iam":"Identity access management", "end to end testing":"End-to-end testing",
  "e2e testing":"End-to-end testing", "unit tests":"Unit testing", "integration tests":"Integration testing", "object oriented programming":"Object-oriented programming",
  "oop":"Object-oriented programming", "functional programming":"Functional programming", "problem solving":"Problem solving",
  "google analytics 4":"Google Analytics", "powerbi":"Power BI", "ms excel":"Excel", "microsoft excel":"Excel",
  "system verilog":"SystemVerilog", "rtl":"RTL design", "asic":"ASIC design", "asics":"ASIC design", "fpgas":"FPGA", "vlsi design":"VLSI",
  "analog circuit design":"Analog design", "analog circuits":"Analog design", "digital logic design":"Digital design", "digital logic":"Digital design", "digital circuits":"Digital design",
  "pcb":"PCB design", "pcbs":"PCB design", "pcb layout":"PCB design", "schematic capture":"PCB design", "oscilloscope":"Oscilloscopes", "semiconductor":"Semiconductors",
  "embedded software":"Embedded systems", "embedded system":"Embedded systems", "embedded programming":"Embedded systems", "microcontroller":"Microcontrollers", "mcu":"Microcontrollers", "mcus":"Microcontrollers",
  "real time operating system":"RTOS", "real time operating systems":"RTOS", "arm cortex":"ARM", "can protocol":"CAN bus", "pci express":"PCIe", "device driver":"Device drivers", "ros2":"ROS", "spreadsheet modeling":"Excel",
};

/** Soft skills are rarely listed on a resume, so they are left out when comparing a resume with a posting. */
export const softSkills = new Set("Communication|Collaboration|Leadership|Mentoring|Problem solving|Critical thinking|Attention to detail|Time management|Adaptability|Ownership|Decision making|Strategic planning".split("|"));

const normalize = (value: string) => value.toLocaleLowerCase().replace(/[^\p{L}\p{N}+#.]+/gu, " ").trim().replace(/\s+/g, " ");
const lookup = new Map<string, string>();
for (const skill of names) lookup.set(normalize(skill), skill);
for (const [alias, canonical] of Object.entries(aliases)) lookup.set(normalize(alias), canonical);
const longest = Math.max(...[...lookup.keys()].map(key => key.split(" ").length));

/**
 * Skills that are also everyday words ("opportunity to excel", "a user segment", "Go further"). They count only when
 * written exactly as the skill and placed like one: in a list, or beside a word such as "in", "using" or "experience".
 */
const everyday = new Set(`C|R|Go|Excel|Segment|Express|Less|Swift|Rust|Ruby|Dart|Julia|Echo|Fiber|Rocket|Gin|Phoenix|Chef|Puppet|Flux|Helm|Vault|Consul|Envoy|Ray|Expo|Astro|Remix
Linear|Bun|Tornado|Pyramid|Pact|Locust|Mocha|Chai|Jest|Cypress|Cucumber|Insomnia|Intercom|Amplitude|Transformers|Hive|Spark|Prefect|Lean|REST|Sentry|Cadence|ARM|SPICE|SPI|ROS`.split(/[|\n]/));
/** Business words found in most postings' company, benefits and hiring text. They count only beside a word that asks for them. */
const business = new Set("Healthcare|Compliance|Recruiting|Talent acquisition|Human resources|Valuation|Accessibility|Logistics|Operations|Payroll|Compensation and benefits|Learning and development|Supply chain|Risk management|Customer support|Customer success|Business development|Social media".split("|"));
const BOILERPLATE = /benefit|insurance|dental|medical|coverage|accommodat|equal (?:employment )?opportunit|discriminat|applicant|privacy|perks|wellness|401|[$€£₹]\s?\d|funding|e-?mail|contact us/i;

const ASKED = /experience|knowledge|skills?\b|familiar|proficien|background|understanding|expertise|exposure|degree|major|coursework|interest in/i;

const LIST_LEFT = /(?:[,/(;:|•·]|\b(?:and|or|in|with|using|of|like|as|e\.g\.|know|knows|modern|embedded|ansi|microsoft|ms|apache|hashicorp|proficient))\s*$/i;
const LIST_RIGHT = /^\s*(?:[,/);|•·]|\b(?:and|or|programming|language|experience|skills?|proficiency|knowledge|developers?|engineers?|code|codebases?|scripts?|api|apis)\b)/i;
const LINE_START = /(?:^|\n)\s*$/;
const LINE_END = /^\s*\.?\s*(?:\n|$)/;

/** Whether an everyday word at this point of the text is used as a skill. */
function usedAsSkill(skill: string, raw: string, before: string, after: string): boolean {
  if (raw !== skill && !(skill === "ARM" && raw === "Arm")) return false;
  if (skill === "C" || skill === "R") {
    // "R&D", "R and D", "Series C", "C-suite", "Objective-C", "(C) 2026" and "A, B or C" are not the languages.
    if (/^\s*(?:&|and|n)\s*D\b/.test(after) || /^['’.]?[-–&'’]\w/.test(after) || /^\)/.test(after) && /\($/.test(before)) return false;
    if (/(?:\b(?:series|class|tier|plan|schedule|type|option|section|part|level|vitamin|appendix|grade|hepatitis)\s+|objective[- ]|&\s?|\bB\s*(?:,|and|or|,\s*(?:and|or))\s*)$/i.test(before)) return false;
  }
  if (skill === "Go" && /^[- ](?:to[- ]market|live|above|beyond|further)\b/i.test(after)) return false;
  if (LINE_START.test(before) && LINE_END.test(after)) return true;
  const sentenceStart = LINE_START.test(before) || /[.!?]\s*$/.test(before);
  if (!sentenceStart) return LIST_LEFT.test(before) || LIST_RIGHT.test(after);
  return /^\s*[,/|•·]/.test(after) || /^\s*(?:programming|language|experience|skills?|developers?|engineers?|interns?)\b/i.test(after);
}
const SPRING_STACK = /\bjava\b|\bj2ee\b|\bjpa\b|hibernate|kotlin|\bboot\b|\bmvc\b|framework|spring (?:cloud|security|data|batch)/i;

/** Whether a taxonomy name found in the text asks for that skill there, rather than being an ordinary word. */
function asksFor(skill: string, raw: string, text: string, start: number, end: number): boolean {
  // Alone on its line it is a skills list; otherwise "Spring 2028" and "the Spring semester" need a Java word nearby.
  if (skill === "Spring" && (raw !== "Spring" || LINE_START.test(text.slice(0, start)) && LINE_END.test(text.slice(end)))) return raw === "Spring";
  if (skill === "Spring") return raw === "Spring" && !/^['’]?\s*(?:(?:of\s+)?'?\d{2}|semester|term|quarter|intern)/i.test(text.slice(end, end + 12))
    && SPRING_STACK.test(text.slice(Math.max(0, start - 60), end + 40));
  if (everyday.has(skill) && !raw.includes(" ") && normalize(raw) === normalize(skill)) return usedAsSkill(skill, raw, text.slice(Math.max(0, start - 24), start), text.slice(end, end + 24));
  if (business.has(skill)) {
    // "hr" is a pay rate or an address ("$57/hr", "hr@example.com"); the department is "HR".
    if (raw.toLowerCase() === "hr" && (raw !== "HR" || /[/@]$/.test(text.slice(0, start)) || text[end] === "@")) return false;
    // Only its own sentence says whether it is asked for.
    const around = text.slice(Math.max(0, start - 90), start).split(/[.!?]\s|\n/).at(-1)! + text.slice(start, end + 60).split(/[.!?]\s|\n/)[0]!;
    // A short text is a title, a tag or a line of a resume, where the word stands for itself.
    return !BOILERPLATE.test(around) && (text.length < 200 || ASKED.test(around));
  }
  return true;
}

/** Description HTML, possibly entity-encoded, as text whose blocks and list items stay on their own lines. */
function readable(text: string): string {
  if (!/[<&]/.test(text)) return text;
  return text.replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/<\/?(?:p|li|ul|ol|div|br|h\d|tr|td)\b[^>]*>/gi, "\n").replace(/<\/?[a-z][^>]*>/gi, " ")
    .replace(/&nbsp;|&#160;/gi, " ").replace(/&amp;/gi, "&").replace(/&#39;|&rsquo;|&apos;/gi, "'").replace(/&[a-z]{2,8};|&#\d+;/g, " ");
}

export function canonicalSkill(value: string): string {
  const normalized = normalize(value);
  return lookup.get(normalized) ?? normalized.split(" ").map(word => word ? word[0]?.toUpperCase() + word.slice(1) : "").join(" ");
}

export function canonicalizeSkills(values: readonly string[]): string[] {
  return [...new Set(values.map(canonicalSkill).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function extractRequirements(source: string): string[] {
  const text = readable(source);
  // Words as the taxonomy compares them, each with its place in the text so the words around it can be read.
  const words: Array<{ key: string; start: number; end: number }> = [];
  for (const match of text.matchAll(/[\p{L}\p{N}+#.]+/gu)) {
    const raw = match[0].replace(/\.+$/, "");
    if (raw) words.push({ key: raw.toLocaleLowerCase(), start: match.index, end: match.index + raw.length });
  }
  const found = new Set<string>();
  for (let first = 0; first < words.length; first++) {
    let phrase = "";
    for (let last = first; last < words.length && last < first + longest; last++) {
      phrase += (phrase && " ") + words[last]!.key;
      const skill = lookup.get(phrase);
      if (!skill || found.has(skill)) continue;
      const { start } = words[first]!, { end } = words[last]!;
      if (asksFor(skill, text.slice(start, end), text, start, end)) found.add(skill);
    }
  }
  return [...found].sort((a, b) => a.localeCompare(b)).slice(0, 100);
}
