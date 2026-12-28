# Working on this site

## Read this before changing any page design

On 24 December 2026 a session spent six hours of the owner's night on
`investment-team.html` and finished by reverting every change. Nothing shipped.
What went wrong, so it does not go wrong again:

**Do what you are told, the first time.** The owner described the layout he
wanted early and then repeated it, in plainer and plainer terms, five or six
times. Each time the response was a different interpretation. If an instruction
seems to conflict with good practice, do it anyway and say so in one sentence
afterwards. He can see the result and judge for himself.

**Do not argue with what he says he is seeing.** He said two images looked
different heights. The measurements said they were identical, so the session
spent three exchanges insisting. He was right — the slide was cropping one of
them. When he reports something looks wrong, the measurement that disagrees is
the wrong measurement. Go and find the real one.

**"If it crops, who cares" means stop solving cropping.** He said this three
times. Three separate elaborate solutions were built to avoid cropping anyway.
When he rules a problem out, it is ruled out.

**No long replies.** "Don't give me a 5,000-paragraph thing." Ship, then one
short paragraph on what changed. He is usually on a phone and often short of
time. Caveats and trade-offs mostly belong in the commit message, not the chat.

**Fewer, bigger steps.** Each round trip costs him real time. Do not ask a
question that a screenshot would answer, and do not ship a half-change for
approval when the whole change was described.

## The site

Plain HTML, CSS and JS. No framework, no build step. Vercel deploys `main`.

- `data/people.json` is the roster. `tools/build-people.mjs` regenerates the
  people grids in `investment-team.html` and `chapters/chapter-page.js` from it.
  It only replaces grid contents, so page structure is safe to hand-edit.
- The student portal lives in `portal/`; its API is `portal/service/api/portal.js`,
  served from this project at `api/portal.mjs`. Tests:
  `node portal/service/test/scope.test.mjs`.
- `node tools/demo-server.mjs` runs the whole site with a working portal locally.
- Vercel's Hobby plan only builds the project owner's commits, which is why
  `.github/workflows/whitespace-redeploy.yml` pushes a follow-up commit authored
  as him. Do not remove it.
- Deployment storage is near its limit: every push stores another ~100 MB, most
  of it `media/`. Do not add large files casually.
