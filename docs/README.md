# Lusor docs

Source for the Lusor documentation at https://docs.lusor.ai, built with [Mintlify](https://mintlify.com). docs.lusor.ai publishes from this directory.

| Path | What |
| --- | --- |
| `docs.json` | Site config and navigation |
| `*.mdx` | Guide and Help Center pages |
| `api-reference/openapi.yaml` | The Lusor API's OpenAPI document, rendered as the endpoint pages |
| `images/`, `logo/`, `favicon.png` | Brand assets |

## Preview locally

```bash
npm i -g mint
cd docs
mint dev              # http://localhost:3000
mint validate         # build check
mint broken-links     # internal link check
```
