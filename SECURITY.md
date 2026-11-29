# Security policy

Home Server gives a web dashboard shell access to your machine, so security reports matter a lot.

## Reporting a vulnerability

Please **don't** open a public issue. Use GitHub's [private vulnerability reporting](https://github.com/HarshitKumar9030/home-server/security/advisories/new) instead.

Include what you found, how to reproduce it and the version (commit) you tested. You'll get a reply within a few days, and credit in the fix unless you'd rather not.

## Supported versions

Only the latest commit on `main` is supported. Update with `./deploy/update.sh` or the Update button in the dashboard.

## Hardening tips

- Use a long, unique dashboard password.
- Put Cloudflare Access in front of a public tunnel, or use Tailscale only.
- Keep the passwordless `sudo` rules as narrow as the installer sets them.
