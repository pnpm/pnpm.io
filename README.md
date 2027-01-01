# pnpm.io

[![](https://developer.stackblitz.com/img/open_in_codeflow.svg)](https://stackblitz.com/~/github.com/pnpm/pnpm.io)

The blog (`blog/`), website application, translations, and deployment live here.
The v11, v12, and v13 documentation is edited in pnpm/pnpm, on the branch of
each release line, and registry documentation in [pnpr/docs](https://github.com/pnpm/pnpm/tree/main/pnpr/docs).
`scripts/docs-sources.mjs` maps each line to its source directory.
The `docs/`, `versioned_docs/version-11.x/`, `versioned_docs/version-13.x/`, and `pnpr-docs/` trees, their
sidebars, and their `static/docs-assets/` files here are generated publication copies. Do not edit
those copies directly. V10, archived versions, and the blog are still
edited here. "Edit this page" points to the repository that owns each page.

The site is made of the components in the [pnpm.website](https://bit.cloud/pnpm/website)
scope on Bit Cloud, installed as npm packages and built with Vite:
`@pnpm/website.pnpm-website` is the app, and the Vite plugin of
`@pnpm/website.docs.docs-builder` turns the Markdown into the pages of every
version and locale (see [vite.config.mjs](vite.config.mjs)).

## Testing locally

```
pnpm install
pnpm dev
```

`pnpm build` writes the static site to `build/` and bundles the API into
`api/index.mjs`. Run `pnpm preview` to serve both locally.
`pnpm check-urls` checks that the build still serves every URL that the site
served when it was built with Docusaurus (see `scripts/docusaurus-urls.txt`).

Without translations, every locale shows the English pages. To see them
translated, download the translations from Crowdin first:

```
CROWDIN_PERSONAL_TOKEN=<token> pnpm download-translations
```

## Documentation API

Open `/developers` for the interactive sandbox and `/openapi.json` for the REST
contract. Both `pnpm dev` and `pnpm preview` serve the read-only API without keys.

- `GET /api/v1/docs` lists the current English pages. Add `?q=frozen-lockfile` to search.
- `GET /api/v1/doc?id=cli/install` returns the page, including its Markdown.
- The base URL `/api/v1` returns the index. Existing clients can keep using
  `/api`, `/api/docs` and `/api/doc`.
- `/developers/mcp` explains how to connect to `/mcp` over Streamable HTTP.
  WebMCP registers the same two tools in supported browsers.
- `/.well-known/agent-card.json` describes the A2A 1.0 JSON-RPC endpoint at
  `/api/a2a`. Send a single text message such as `pnpm install` to search or
  `read cli/install` to retrieve a page. Each lookup returns a single JSON
  data part and keeps no conversation or task state between requests.
- `/llms.txt` links to the developer resources. `/.well-known/api-catalog` links
  to the API and its specification. `/auth.md` explains anonymous access.

Production deploys from `main` check the version in `static/.well-known/mcp.json`
against the official MCP Registry. For a new version, the deploy job generates
a temporary key pair, serves the public key at `/.well-known/mcp-registry-auth`
and proves domain ownership to publish the manifest. Bump the manifest version
when the registry entry changes. A subsequent production deploy retries any
unpublished version.

The development server reads `docs/` on the first API request. Restart it after
editing the docs. The production build takes a fresh snapshot and bundles it
with the MCP SDK. Keep `api/package.json` free of dependencies so Vercel can
package the function without installing the website in the deploy job.

## Documentation sources and versions

The source repository's release sync imports only the released product/version,
builds this site, and pushes the generated changes here. `docs-sync.json` records
the last release and source commits imported for each product. Keep it with the
generated content when reviewing or reverting a sync.

For local previews, run `node scripts/sync-docs.mjs /path/to/pnpm --preview`,
then `pnpm build`. Preview imports replace only the v11, v12, v13, and pnpr documentation copies without
changing release state. List lines after `--preview`, such as `--preview 12.x pnpr`,
to import only those. The other lines keep the copies committed here, so a
checkout of one pnpm branch can preview the lines it holds. The source repository also provides an explicit manual
publication from `main`; it publishes the current docs without advancing release
state and may include documentation for unreleased changes.

See the [source repository's documentation guide](https://github.com/pnpm/pnpm/blob/main/DOCUMENTATION.md)
for release retries, corrections that do not require a package release, and
manual publication. Keep existing Crowdin paths when changing the site layout.
The builder patch supports a separate edit URL per documentation version.
`scripts/docs-sources.mjs` maps each documentation line to its source directory
beside the corresponding implementation.

## Adding a major documentation version

Changing `versions.json` alone is not a supported rollover. The importer,
website build, and Crowdin copy check `currentDocsVersion` in
`scripts/docs-sources.mjs` and stop if the latest version changes unexpectedly.
Before changing that value:

1. Freeze the outgoing `docs/` and `sidebars.json` as tracked files under
   `versioned_docs/version-<line>/` and
   `versioned_sidebars/version-<line>-sidebars.json`. Keep its existing scoped
   assets and release state.
2. Update `.gitignore` to track the frozen directory and ignore only the new
   latest version's disposable Crowdin copy. Update Crowdin source configuration
   for the new version. `pnpm copy-docs` refuses to overwrite tracked docs.
3. Coordinate the managed source mappings, previews, and publication artifact
   paths with pnpm/pnpm's sync workflow. Keep frozen versions out of development
   previews unless they have a separate maintained source.
4. Update `versions.json` and `currentDocsVersion` together, then test release
   imports, previews, Crowdin copying, and the website build before merging.

Release imports compare all source files and their Git blob hashes with
`docsCommit`, including assets and sidebars, before copying them. Uncommitted,
untracked, or ignored files in that product's source tree are rejected. Use
`--preview` for working-tree edits. Imports stage their replacements before
changing the published files; handled replacement errors restore the previous
files. The release workflow only pushes after a successful build and URL check.

## How to publish

Push to the default branch, the website will be deployed automatically by the
[Deploy workflow](.github/workflows/deploy.yml).

The workflow downloads the translations from Crowdin, builds the site with all
of its locales, and ships the result to Vercel with `vercel deploy --prebuilt`.
The download is reused for an hour, because Crowdin rate limits how often it
will export a project and the default branch is deployed more often than that.

Because of that, Vercel's own git integration is turned off (see
`git.deploymentEnabled` in [vercel.json](vercel.json)) and the workflow needs
these secrets in the `deploy` environment: `VERCEL_TOKEN`, `VERCEL_ORG_ID`,
`VERCEL_PROJECT_ID`, and `CROWDIN_PERSONAL_TOKEN`.

Pull requests get a build test without the translations rather than a preview
deployment: deploying from a pull request would mean handing the credentials
of the live site to the code being reviewed. To see a change served, start the
Deploy workflow by hand with the "Publish on pnpm.io" box unticked, which
returns a preview URL instead of publishing.

The locales are listed in [locales.json](locales.json), together with the name
Crowdin uses for each of them.

## Translations

Crowdin reads the sources listed in [crowdin.yaml](crowdin.yaml).
`pnpm crowdin-upload` uploads them, including a copy of `docs/` as the latest
version, which is where the build looks for the translations of the latest
docs first. The [Crowdin upload workflow](.github/workflows/crowdin-upload.yml)
runs it whenever the sources change on the default branch.

`pnpm write-translations` (part of `pnpm crowdin-upload`) writes the English
strings of the navbar, footer, homepage, blog, search and docs sidebar
categories to `i18n/en/`, with the keys and file layout Docusaurus'
`write-translations` used. The pnpr docs, the blog posts and the release pages
(`blog/releases/`) are not translated.

## Algolia Search

The search box uses the Algolia DocSearch index of pnpm.io. If changes should be
done to the search index, submit the changes here to the
[docsearch-configs repository](https://github.com/algolia/docsearch-configs/blob/master/configs/pnpm.json).
