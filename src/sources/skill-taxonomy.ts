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
  "search engine optimization":"SEO", "search engine marketing":"SEM", "human resources":"Human resources", "hr":"Human resources",
  "identity and access management":"Identity access management", "iam":"Identity access management", "end to end testing":"End-to-end testing",
  "e2e testing":"End-to-end testing", "unit tests":"Unit testing", "integration tests":"Integration testing", "object oriented programming":"Object-oriented programming",
  "oop":"Object-oriented programming", "functional programming":"Functional programming", "problem solving":"Problem solving",
  "google analytics 4":"Google Analytics", "powerbi":"Power BI", "ms excel":"Excel", "spreadsheet modeling":"Excel",
};

/** Soft skills are rarely listed on a resume, so they are left out when comparing a resume with a posting. */
export const softSkills = new Set("Communication|Collaboration|Leadership|Mentoring|Problem solving|Critical thinking|Attention to detail|Time management|Adaptability|Ownership|Decision making|Strategic planning".split("|"));

const normalize = (value: string) => value.toLocaleLowerCase().replace(/[^\p{L}\p{N}+#.]+/gu, " ").trim().replace(/\s+/g, " ");
const lookup = new Map<string, string>();
for (const skill of names) lookup.set(normalize(skill), skill);
for (const [alias, canonical] of Object.entries(aliases)) lookup.set(normalize(alias), canonical);
const terms = [...new Set([...names, ...Object.keys(aliases)])].sort((a, b) => normalize(b).length - normalize(a).length || normalize(a).localeCompare(normalize(b)));

function containsPhrase(normalizedText: string, phrase: string): boolean {
  const needle = normalize(phrase);
  return needle.length > 1 && ` ${normalizedText} `.includes(` ${needle} `);
}

export function canonicalSkill(value: string): string {
  const normalized = normalize(value);
  return lookup.get(normalized) ?? normalized.split(" ").map(word => word ? word[0]?.toUpperCase() + word.slice(1) : "").join(" ");
}

export function canonicalizeSkills(values: readonly string[]): string[] {
  return [...new Set(values.map(canonicalSkill).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function extractRequirements(text: string): string[] {
  const normalizedText = normalize(text).replace(/\.(?=\s|$)/g, " ");
  const found = new Set<string>();
  for (const phrase of terms) {
    if (!containsPhrase(normalizedText, phrase)) continue;
    const canonical = lookup.get(normalize(phrase));
    if (canonical) found.add(canonical);
  }
  return [...found].sort((a, b) => a.localeCompare(b)).slice(0, 100);
}
