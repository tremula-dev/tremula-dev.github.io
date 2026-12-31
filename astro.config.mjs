import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';

const site = process.env.SITE_URL || 'https://tremula.dev';
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  site,
  base,
  integrations: [
    starlight({
      title: 'Tremula',
      description:
        'In-memory, tree-structured distributed cache and key/value store with surgical path updates, cascading expiry, rich data structures, and object-store durability.',
      logo: {
        src: './src/assets/logo.svg',
        replacesTitle: false,
      },
      favicon: '/favicon.svg',
      customCss: [
        '@fontsource-variable/inter',
        '@fontsource-variable/jetbrains-mono',
        './src/styles/custom.css',
      ],
      expressiveCode: true,
      social: [
        {
          icon: 'github',
          label: 'GitHub',
          href: 'https://github.com/tremula-dev',
        },
      ],
      sidebar: [
        {
          label: 'Start Here',
          items: [
            { label: 'What is Tremula?', slug: 'getting-started/introduction' },
            { label: 'Quickstart', slug: 'getting-started/quickstart' },
            { label: 'Build Your First App', slug: 'getting-started/first-app' },
          ],
        },
        {
          label: 'Core Concepts',
          items: [
            { label: 'The Tree & Data Types', slug: 'guides/data-model' },
            { label: 'Designing Your Tree', slug: 'guides/designing-your-tree' },
            { label: 'Expiration & Eviction', slug: 'guides/expiration-and-eviction' },
            { label: 'Consistency & Durability', slug: 'guides/consistency-and-durability' },
          ],
        },
        {
          label: 'Working with Data',
          items: [
            { label: 'Choosing a Data Type', slug: 'guides/choosing-a-data-type' },
            { label: 'Paths & Queries', slug: 'guides/queries' },
            { label: 'Lists, Sets, Sorted Sets & Analytics', slug: 'guides/specialized-structures' },
            { label: 'Streams & Consumer Groups', slug: 'guides/streams' },
            { label: 'Batches & Optimistic Concurrency', slug: 'guides/transactions-and-versioning' },
            { label: 'Distributed Leases', slug: 'guides/leases' },
            { label: 'Live Subscriptions', slug: 'guides/subscriptions' },
            { label: 'Secondary Indexes', slug: 'guides/indexes' },
          ],
        },
        {
          label: 'Plugins',
          items: [
            { label: 'Gates: Validation & Access', slug: 'guides/gates' },
            { label: 'Objects with Methods', slug: 'guides/objects' },
          ],
        },
        {
          label: 'Clients & Configuration',
          items: [
            { label: 'Clients, Shell & Prepared Paths', slug: 'guides/clients' },
            { label: 'Server Configuration & Security', slug: 'guides/configuration' },
          ],
        },
        {
          label: 'Running Tremula',
          items: [
            { label: 'Running a Cluster', slug: 'guides/clustering' },
            { label: 'Operations Runbook', slug: 'guides/operations' },
          ],
        },
        {
          label: 'Reference',
          items: [
            { label: 'Command Reference', slug: 'reference/commands' },
            { label: 'Wire Protocol Specification', slug: 'reference/protocol' },
          ],
        },
        {
          label: 'Internals',
          items: [
            { label: 'Storage & Cluster Internals', slug: 'internals/architecture' },
          ],
        },
      ],
    }),
  ],
});
