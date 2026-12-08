# Bastion portal

One page, `/portal/`, for every account. Sign in through **Client Login** on the website. The sidebar shows only what the account can open. The server checks every action again.

## Who sees what

| Account | Sidebar |
| --- | --- |
| Member | Profile, Courses, Responsibilities, Deliverables, Calendar, Committees, Slack |
| Committee PM | Member pages. Deliverables also lets them manage their committee's work. Applications for their school. In Committees, they can change standing (APM or Member) on their own committee. |
| President or VP | Member pages, plus Students, Applications and Partner Inquiries for their chapter. They can edit the calendar and manage deliverables. In Committees, they can move their chapter's students. |
| Chapter login (Brown, Yale…) | Courses, Deliverables, Calendar, Committees, Students, Applications, Partner Inquiries for that chapter |
| Society administrator | The same pages, for every chapter |

Admin rights come from the chapter role. There are no checkboxes for them.

## Storage

- The API is `api/portal.mjs`. It re-exports `portal/service/api/portal.js`.
- State is kept in private Vercel Blob (`BLOB_READ_WRITE_TOKEN`).
- Photos are cropped to 500 × 500 in the browser. They are stored privately under `student-portal/photos/` and served from `/api/portal?photo=<id>`.

## Publish to website

On the Students page, **Publish to website** commits `data/people.json` through the GitHub API (`GITHUB_TOKEN`). A workflow then rebuilds the team pages.

If GitHub refuses the commit, the message shows GitHub's status and reason. The token must come from an account that can push to the repository. It also needs **Contents: read and write**.

## Local demo

`node tools/demo-server.mjs` runs the site with seeded accounts. The demo passwords are listed in the console. Nothing reaches production.
