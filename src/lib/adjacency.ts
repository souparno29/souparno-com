/**
 * Adjacency map derived from the candidate's verified resume evidence library.
 *
 * Purpose: prevent a role being treated as a poor match only because it names an
 * adjacent tool, platform or title (e.g. GCP/GKE vs AWS, Jenkins vs GitHub
 * Actions, QA Architect vs Test Lead). It is used in two non-rejecting places:
 *  1. The JD-extraction prompt, for recognising synonyms/adjacent terminology.
 *  2. Deterministic resume matching, to expand query terms across adjacent groups.
 *
 * The fit-check acceptance decision itself only considers role type, work mode
 * and pay — technical stack never auto-rejects a role.
 */

export interface AdjacencyGroup {
  id: string;
  label: string;
  terms: string[];
}

export const ADJACENCY_GROUPS: AdjacencyGroup[] = [
  {
    id: 'cloud',
    label: 'Cloud platforms',
    terms: [
      'aws', 'amazon web services', 'ecs', 's3', 'sns sqs', 'cloudwatch',
      'gcp', 'google cloud', 'gke', 'cloud monitoring', 'stackdriver', 'secret manager', 'pub sub',
      'openshift', 'hybrid cloud', 'on premises',
    ],
  },
  {
    id: 'iac',
    label: 'Infrastructure as code',
    terms: ['terraform', 'aws cdk', 'infrastructure as code', 'iac', 'cloudformation'],
  },
  {
    id: 'containers',
    label: 'Containers & orchestration',
    terms: ['kubernetes', 'k8s', 'gke', 'openshift', 'docker', 'helm', 'skaffold', 'container orchestration', 'containers'],
  },
  {
    id: 'cicd',
    label: 'CI/CD & build systems',
    terms: ['jenkins', 'github actions', 'jfrog', 'ci cd', 'continuous integration', 'release automation', 'release engineering', 'build systems', 'jenkins pipelines'],
  },
  {
    id: 'observability',
    label: 'Observability & reliability',
    terms: ['dynatrace', 'pagerduty', 'splunk', 'newrelic', 'cloudwatch', 'cloud monitoring', 'stackdriver', 'observability', 'monitoring', 'sre', 'incident management', 'slas', 'dora'],
  },
  {
    id: 'messaging',
    label: 'Event-driven & messaging',
    terms: ['kafka', 'rabbitmq', 'sns sqs', 'pub sub', 'event driven', 'messaging', 'webhooks'],
  },
  {
    id: 'testing',
    label: 'Test automation & quality tooling',
    terms: [
      'selenium', 'cypress', 'playwright', 'robot framework', 'pytest', 'jest', 'appium',
      'test automation', 'test automation frameworks', 'automation framework', 'qa automation',
      'test strategy', 'test plans', 'test cases', 'test architecture', 'quality engineering', 'sdet',
    ],
  },
  {
    id: 'performance',
    label: 'Performance & load testing',
    terms: ['k6', 'jmeter', 'loadrunner', 'artillery', 'performance testing', 'load testing', 'performance test'],
  },
  {
    id: 'api',
    label: 'APIs & integration testing',
    terms: ['rest', 'rest api', 'graphql', 'soap', 'json rpc', 'postman', 'contract testing', 'integration testing', 'api testing', 'kong', 'api gateway'],
  },
  {
    id: 'data',
    label: 'Databases & data',
    terms: ['postgresql', 'postgres', 'mysql', 'sqlite', 'sql', 'mongodb', 'couchbase', 'apache spark', 'spark etl', 'etl', 'looker studio'],
  },
  {
    id: 'ai',
    label: 'AI & agentic tooling',
    terms: ['langchain', 'lcel', 'rag', 'mcp', 'model context protocol', 'agentic workflows', 'ai agents', 'llm', 'prompt engineering', 'github copilot', 'ai assisted development', 'llm root cause analysis'],
  },
  {
    id: 'embedded',
    label: 'Embedded Linux & firmware release',
    terms: ['embedded linux', 'yocto', 'bitbake', 'linux kernel', 'bootloader', 'can bus', 'aosp', 'ivi', 'firmware', 'firmware release', 'release train'],
  },
  {
    id: 'title-delivery',
    label: 'Programme & delivery titles',
    terms: [
      'technical program manager', 'technical programme manager', 'program manager', 'programme manager',
      'delivery lead', 'delivery manager', 'technical delivery manager', 'engineering operations manager',
      'operations manager', 'programme delivery', 'release manager', 'delivery',
    ],
  },
  {
    id: 'title-devops',
    label: 'DevOps, release & platform titles',
    terms: [
      'devops manager', 'devops lead', 'release engineering manager', 'release manager',
      'platform engineering manager', 'release engineer', 'platform engineer', 'senior devops engineer',
      'staff devops engineer', 'devops specialist', 'site reliability engineer', 'sre', 'build engineer',
      'platform devops', 'release train engineer',
    ],
  },
  {
    id: 'title-quality',
    label: 'Quality & test titles',
    terms: [
      'qa architect', 'quality architect', 'quality engineering lead', 'quality engineering manager',
      'qa manager', 'quality manager', 'test architect', 'test lead', 'qa lead', 'senior sdet',
      'staff sdet', 'sdet lead', 'test automation lead', 'automation architect', 'software developer in test', 'sdet',
    ],
  },
];

/** Compact prompt block for the JD-extraction model. */
export function adjacencyPromptSummary(): string {
  return ADJACENCY_GROUPS.map((group) => `${group.label}: ${group.terms.slice(0, 14).join(', ')}`).join(' | ');
}
