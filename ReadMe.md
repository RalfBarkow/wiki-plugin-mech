# Federated Wiki - Mech Plugin

The Mech plugin can be configured to perform many useful workflows on a single page.
See the Mech Handbook were we describe the building blocks and how they work together.

http://mech.fed.wiki/

## When CODE runs

`CODE` runs the text of the Code items on its page, with all the rights of the page. It needs a click on the ▶ of
`CLICK` or `TICK` above it. Each click gives one permission, for the code as it was at the click.

- It ends with the last of what the click started: the last `TICK`, the one that `UNTIL` stops, or one that fails.
  Below `FILE` it waits for a file to be chosen and ends once that file has been worked on.
- It ends as soon as a Code item is changed, moved, added or removed, the Mech item is changed or drawn again, or the
  page is closed. Opening an item to edit it is enough, and undoing a change doesn't bring the permission back.
- `CODE` checks it right before it loads the code, and again before it calls the exported function.

Mech notices a change by what is shown on the page. This is no protection for revisions in general: a change to the
page's data alone, which nobody sees there, does not end the permission. `CODE` then still runs the text of the click.

Loading runs what the code does outside of its functions. Code that has begun is not stopped, not even when the
permission ends: what it started, such as a timer, goes on.

## Update

    rm package-lock.json
    rm -r node_modules
    npx updtr

## Build

    npm install
    npm run build

## License

MIT
