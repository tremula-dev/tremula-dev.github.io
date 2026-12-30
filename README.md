# Tremula Documentation Website

Static documentation site for [Tremula](https://tremula.dev), built with [Astro](https://astro.build) and [Starlight](https://starlight.astro.build) (with Expressive Code / Shiki multi-language syntax highlighting and Pagefind static search).

## Local Development

```bash
pnpm install
pnpm dev
```

## Production Build

```bash
pnpm build
pnpm preview
```

## GitHub Pages Deployment

`.github/workflows/deploy.yml` automatically builds and deploys the `dist/` directory to GitHub Pages on pushes to `main`. `SITE_URL` and `BASE_PATH` are injected automatically by `actions/configure-pages` (supporting both `https://<user>.github.io/<repo>/` and custom domains).
