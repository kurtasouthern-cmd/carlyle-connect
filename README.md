# Carlyle Connect

The private neighbor board for Carlyle residents: common room events, outings, recommendations, free stuff and lending, help requests, ideas and neighbor profiles. It is run by residents and is not affiliated with the Carlyle HOA.

Live at https://carlyle-connect.web.app (Firebase Hosting, published automatically from this repo on every push to main). It's also served from GitHub Pages. Sign-in and data are handled by Firebase (free Spark plan).

## How verification works

1. A resident signs in with Google or email and fills in their name, unit and a note for the admin.
2. The admin opens **Neighbors** and clicks **Verify** or **Decline**.
3. The database rules in `firestore.rules` block unverified accounts from reading any posts, comments or profiles, so verification is enforced on the server, not just hidden in the page.

The admin is the email set in both `config.js` and `firestore.rules`.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The page and its styles |
| `app.js` | Everything the site does |
| `config.js` | Firebase project settings and the admin email |
| `firestore.rules` | Database security rules; paste into Firebase console > Firestore Database > Rules |

## Changing the admin

Edit the email in `config.js` and in `firestore.rules`, push, then paste the new rules into the Firebase console and click **Publish**.
