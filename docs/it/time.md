# Keeping time

Every time the site stores carries its time zone, so a time means the same moment wherever it is read (ASVS 7.3.4; test LG26). The site writes and checks times in UTC and shows them in UK time.

Two clocks set those times: the database's, for the times it fills in itself, and the server's, for every other time the site writes and every expiry it checks (sign-in links, sessions, exam time limits). Each is kept to the right time by the hosting, not by the site:

- A server or database of the organisation's own should take its time from a time service. On Amazon Web Services that is the Amazon Time Sync Service, which every EC2 instance can reach at 169.254.169.123 ([Amazon's guide](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/configure-ec2-ntp.html)). Elsewhere, the operating system's own time service (chrony or systemd-timesyncd on Linux) pointed at a public pool does the same.
- On Cloudflare and Neon the provider keeps the clocks. Neither documents how, so the site checks for itself.

## The check

The health check (`/health`) compares the database's clock with the server's each time it is asked (`checkClock` in `app/server/clock.server.ts`). When they are more than 30 seconds apart it answers `"clock": "off"`, with `"status": "degraded"` and status 503, and writes a `clock.drift` warning to the site's log with how far apart they are. Whatever watches the health check (the hosting's own monitoring, or an uptime service) then reports it.

On Cloudflare, a Worker's clock moves on only when it waits for something, such as the database ([Cloudflare's note on timers](https://developers.cloudflare.com/workers/runtime-apis/performance/)). The check reads the server's clock just before and just after asking the database's, and compares with the middle, so this does not count as drift.

If the clocks are reported apart: on a server of the organisation's own, check its time service (`chronyc tracking` on Linux shows how far off it is). On Cloudflare or Neon, ask the provider's support, quoting the drift from the log.
