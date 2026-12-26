# Security

The page runs in the visitor's browser, with no account and no session. My one
server, `wvwrelink.com/api` (`worker/`), and its database never see anything a
visitor types: they take in signed game data from this project's own scripts and
hand small parts of it back to the page. So the reports worth making are about the
page being turned against the person using it, and about getting something into
that database that the scripts did not send.

## Reporting

**Please do not open a public issue for a security problem.** Use
[private vulnerability reporting](../../security/advisories/new), a thread only you
and I can see. I am one person doing this in my spare time: expect an answer in
days rather than hours.

## What I want to hear about

- **Anything that gets script running on the page.** Guild names arrive from
  the API and from a community spreadsheet and go in as text, never as markup. A
  way around that is the report I most want.
- **A way to make the page state something untrue about time**, such as a crafted
  link that shows a relink or a lockout that is not real.
- **A way to make the page send what somebody typed anywhere** other than the
  hosts named in the Content Security Policy, which is the response header
  in `site/_headers`.
- **A way to get something into what the site serves** that did not come from
  this repository.
- **A way to get the Worker to write anything** without the secret a script
  signs with — a replay it accepts, a check it skips, a value it stores that
  it should have refused.

## What is not a security report

- Wrong team names, or community spreadsheet data being out of date. That is a
  bug or a stale source — open an issue.
- The Guild Wars 2 API being slow, down, or answering late.
- Scanner output with no described effect on somebody using the site. A missing
  header is not by itself a finding.
- The `/api` routes answering "refused" or 404 to requests without a
  signature. That is what they are for.

## Scope

This repository and the site it serves at `wvwrelink.com`, including
`wvwrelink.com/api` and its database, and the two spreadsheets this project fills:
the kills history behind the crossed swords, and the one cell that decides whether
the page announces that new teams are out. Both are published read-only on purpose:
if either turns out to be writable by anyone with the link, that is a serious
finding.

ArenaNet's API, the community guild sheet, Google as a platform, and Cloudflare
are other people's services — report those to them.
