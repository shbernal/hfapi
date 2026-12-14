export class UsageError extends Error {}

export const HELP = `hfapi: run models on the Higgsfield pay-as-you-go API.

Usage:
  hfapi models [QUERY] [--type video|image|audio]   list model ids
  hfapi doc MODEL                                   a model's inputs, defaults and pricing
  hfapi price MODEL [INPUTS]                        what a request would cost; runs nothing
  hfapi run MODEL [INPUTS] [RUN OPTIONS]            generate, wait and download
  hfapi status ID [--wait] [RUN OPTIONS]            check or resume a request
  hfapi cancel ID                                   cancel a request still in the queue
  hfapi upload FILE                                 upload a local file, print its URL

Inputs:
  -i, --input KEY=VALUE     one field; numbers, booleans and JSON are typed, the rest is text
  -i KEY[]=VALUE            append to an array field (image_urls[]=...)
  -i KEY=@FILE              upload a local file and pass its URL
  -p, --prompt TEXT         the prompt field
  --prompt-file FILE        the prompt field, read from a file
  --body FILE               a JSON request body, under the fields above

Run options:
  --max-usd N               refuse to submit unless the estimate is at most N dollars
  -o, --out PATH            download the outputs: a file for one, a directory or stem for several
  --timeout SECONDS         how long to wait (default 1800)
  --no-wait                 submit and print the request id

  --json                    print the API's JSON
  -h, --help                this help
  -v, --version             the version

Credentials: HIGGSFIELD_API_KEY (or HF_KEY) set to KEY_ID:KEY_SECRET.`
