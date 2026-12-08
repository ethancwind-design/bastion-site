# Bastion portal

One page, `/portal/`, for every account. Sign in through **Client Login** on the website. The sidebar shows only what the account can open. The server checks every action again.

## Signing in

- **Client Login** on the website has one option: Student Login. Members, officers and chapter logins (Brown, Yale…) all sign in there.
- **Master administration** has no button. Hold Shift, P and Q and double-click the bird in the footer. Then press Shift, P, Q in that order within ten seconds. The Admin Login opens. It accepts only master administrators: the `ewind` login by default (set `PORTAL_MASTER_ADMINS` to change the list) and any account marked `isAdmin`. There is no shared admin/admin sign-in any more.

## Who sees what

| Account | Sidebar |
| --- | --- |
| Member | Home (goals and plan, details, chapter contacts, committee), Courses, Responsibilities |
| President or VP | The member pages, plus Students and Applications for their chapter |
| Committee PM | The member pages, plus Applications for their school |
| Chapter login | Courses, Responsibilities, Students and Applications for that chapter |
| Master administration | Students for every chapter, with school tabs; Applications; Courses; Responsibilities |

## Storage

- The API is `api/portal.mjs`. It re-exports `portal/service/api/portal.js`.
- State is kept in private Vercel Blob (`BLOB_READ_WRITE_TOKEN`).
- Photos are cropped to 500 × 500 in the browser. They are stored privately under `student-portal/photos/` and served from `/api/portal?photo=<id>`.

## Publish to website

On the Students page, **Publish to website** first lists who would be added, updated and removed. After you confirm, it commits `data/people.json` through the GitHub API (`GITHUB_TOKEN`). A workflow then rebuilds the team pages.

If GitHub refuses the commit, the message shows GitHub's status and reason. The token must come from an account that can push to the repository. It also needs **Contents: read and write**.

## Local demo

`node tools/demo-server.mjs` runs the site with seeded accounts. The demo passwords are listed in the console. Nothing reaches production.
