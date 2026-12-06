# Student portal

The portal uses the existing applications admin login and a separate Vercel function with private Vercel Blob storage. The function is deployed in the `horangic/bastion-student-portal-api` Vercel project. The frontend connects to it using `portal/config.json`. Student account and profile data stay in the private store.

Admins sign in through **Client Login**, select **Administrator sign in**, and use **Manage student portal** in the applications admin. They can create student accounts, set passwords and committee details, assign deliverables, and approve or return submissions. A student account can also be granted portal administrator access. Portal administrators can manage accounts and deliverables. Access to application and inquiry data still uses the existing administrator login.

Admins assign a portal type to each account. Chapter members and chapter leadership share the same portal features. Chapter presidents can view their chapter’s profiles, move members between member and leadership access, manage chapter events, and message their chapter or national leadership. Members and national leaders can reply to their chapter presidents. Events and profile access are limited to the president’s chapter. Existing accounts without a portal type default to Chapter Member, or Admin when they already had administrator access.

Students set their industry and three target firms once. An administrator can reset this setup if a correction is needed. Students can update their display name and photo. The first account created for a committee adds three labeled example deliverables. The planned meetings show illustrative dates, and curriculum materials will be added later.

The function source and lockfile are in `portal/service/`. Its Vercel project is connected to a private Blob store using `BLOB_READ_WRITE_TOKEN`. Deploy from that directory to the existing backend project when changing the function. Vercel's Hobby limits apply to storage operations. The website remains a separate deployment.

Chapter presidents also get a Chapter Members list and a Chapter Calendar in their portal. Events they add appear under Planned Meetings for everyone in their chapter. Messaging: members can message their chapter president, presidents can message their chapter and national leadership (Society-wide portal administrators), and national leadership can message presidents. Chapter roles themselves are set in the portal manager.
