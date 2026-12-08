# Resetting a second sign-in check

What to do when an administrator has lost both their authenticator app and their backup codes: a reset by another administrator, or, when nobody else can, the reset command.

## First, a backup code

When the second sign-in check (multi-factor authentication) is set up, the person is shown ten backup codes once. Any one of them works in place of a code from the app, once. Someone who has lost their phone but still has a backup code can sign in with it and needs no reset.

## Before resetting

After a reset, the person's next sign-in asks them to set up an authenticator app afresh, with only the emailed sign-in link before it. Anyone who can read that person's email could do the same. So confirm the request comes from the person, by a way other than their email, before resetting.

## Another administrator resets it

1. Open the person's page under People.
2. Press **Reset MFA**, and confirm.

This needs an administrator who can manage people, and it is recorded in the audit log. The next time the person opens a page of the site, or signs in, they set up their app again: scan a QR code (or type the key), type a code from the app, and keep ten new backup codes.

## Nobody else can: the reset command

For a site whose only administrator is locked out, whoever runs the hosting resets the check from a computer that has the site's code (the release the site runs, with its dependencies installed by `npm ci`) and can reach its database. The command is also inside the container image.

1. Set `DATABASE_URL` to the site's database connection string, in the terminal rather than in a file in the repository. For a site made with `npm run install:site`, it is the value kept as `SITE_DATABASE_URL` in `.env.site`, in the folder the site was installed from; otherwise, take it from the database provider.
2. Run, with the administrator's email address:

   ```
   npm run check:reset -- name@example.org
   ```

3. It answers with one of:
   - the person's multi-factor authentication is reset, and they set up their app again when they next sign in;
   - the person has not set up multi-factor authentication, so nothing changed;
   - nobody signs in with that address.

A reset from the command line is recorded in the audit log as done by the site itself, with details saying it came from the command line. If `DATABASE_URL_UNPOOLED` is set as well, the command uses that address instead.

## Afterwards

The person signs in with a new emailed link, sets up their app and keeps the new backup codes somewhere safe, such as a password manager.

A reset does not sign the person out. If someone else may have had their phone or their email, also press **Sign out everywhere** on their page: it ends every session and every Claude connection they have, and their next sign-in needs a new emailed link.
