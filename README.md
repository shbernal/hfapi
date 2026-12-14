<div align="center">

# hfapi

Run Higgsfield models from the terminal on the pay-as-you-go API.

[![Release][release-badge]][release]
[![CI][ci-badge]][ci]
[![License][license-badge]][license]

[Install](#install) • [Quickstart](#quickstart) • [Why](#why-hfapi)

---

</div>

<!-- Demo placeholder: a VHS recording of `hfapi price` then `hfapi run ... -o take.mp4`. -->

`hfapi` prices, runs, waits for and downloads generations on the [Higgsfield API](https://docs.higgsfield.ai/docs), billed from your API balance.

- Lists the API's model ids and prints each model's inputs, defaults and pricing.
- Prices a request before it runs, and refuses one over `--max-usd`.
- Uploads local files given as `@path` and passes their URLs.
- Waits for the result and downloads it, or resumes a request that is still running.

## Why hfapi?

Higgsfield's own `higgsfield` CLI signs in through the browser and spends the web app's subscription credits.
The API is billed separately, from a prepaid balance, with a `KEY_ID:KEY_SECRET` key.
Its official SDKs are libraries, not commands.

|                     | `higgsfield` CLI | Python / JS SDK | `hfapi`         |
| ------------------- | ---------------- | --------------- | --------------- |
| Bills               | web subscription | API balance     | API balance     |
| Sign-in             | browser          | API key         | API key         |
| Cost before running | yes              | no              | yes, with a cap |
| Local file upload   | yes              | yes             | yes             |
| Download to a file  | no               | no              | yes             |

## Install

With [mise](https://mise.jdx.dev):

```sh
mise use -g github:shbernal/hfapi
```

Or download the binary for your platform from the [latest release][release].

## Quickstart

1. Create a key on [console.higgsfield.ai](https://console.higgsfield.ai) and export it:

   ```sh
   export HIGGSFIELD_API_KEY="KEY_ID:KEY_SECRET"
   ```

2. Find a model and read its inputs and defaults:

   ```sh
   hfapi models wan
   ```

   ```sh
   hfapi doc alibaba/wan-3.0/image-to-video
   ```

3. Price the request, then run it:

   ```sh
   hfapi price alibaba/wan-3.0/image-to-video -p "she turns to the window" -i image_url=@still.png -i resolution=480p -i duration=5
   ```

   ```sh
   hfapi run alibaba/wan-3.0/image-to-video -p "she turns to the window" -i image_url=@still.png -i resolution=480p -i duration=5 -o take.mp4
   ```

Many video models return a rate card instead of an exact price, since the cost depends on the output length.
`--max-usd` only accepts an exact estimate.

`hfapi --help` lists every command and option.

[release]: https://github.com/shbernal/hfapi/releases/latest
[release-badge]: https://img.shields.io/github/v/release/shbernal/hfapi?style=for-the-badge&color=7aa2f7&labelColor=1a1b26
[ci]: https://github.com/shbernal/hfapi/actions/workflows/ci.yml
[ci-badge]: https://img.shields.io/github/actions/workflow/status/shbernal/hfapi/ci.yml?branch=main&style=for-the-badge&color=9ece6a&labelColor=1a1b26
[license]: LICENSE
[license-badge]: https://img.shields.io/github/license/shbernal/hfapi?style=for-the-badge&color=e0af68&labelColor=1a1b26
