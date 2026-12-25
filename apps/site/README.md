# @splay/site

[The website and docs](https://neohaggard.github.io/splay/), in Astro. One screen of the sample app runs on the page, edited by Splay's real engine.

```sh
bun run dev
bun run build && bun run test
```

`SITE_URL` and `SITE_BASE` say where it will live. GitHub publishes it from `main`.

The pictures and the running screen are made from the real thing, and committed. After changing the product or the sample, build Splay and make them again with `bun run sample`, `bun run studio` and `bun run card`. Why it works this way: [docs/decisions/site.md](../../docs/decisions/site.md).
