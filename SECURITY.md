# Security policy

## Reporting a vulnerability

Please do **not** report a security problem in a public issue, pull request or
forum post.

Report it privately through GitHub instead: open the **Security** tab of this
repository, then **Report a vulnerability**.

No such button? Private reporting is not enabled yet: open an issue that only
asks the maintainers for a private contact, without any detail of the problem,
and send the report there.

Include, when you can:

- the version of the integration and of Gladys;
- what an attacker can do, and the steps to reproduce it;
- the log lines that help (remove tokens, passwords and addresses first).

The fix ships as a new version of the integration, and the advisory is
published once users can update.

## Supported versions

Only the latest release receives security fixes: update the integration from
Gladys before reporting a problem.

## Scope

In scope: the code of this repository and the Docker image it publishes.

What the integration handles:

- `/data/nettigo.json`, in the container's only writable volume: the sensors
  seen so far (IP address, MAC address, firmware version, the measurements
  they report). Nothing secret.
- The user name and password of the sensors' web interface, when set: stored
  by Gladys in the integration configuration, sent only to the sensors as an
  HTTP Basic `Authorization` header, never written to `/data` nor logged.
  HTTP Basic over plain HTTP is what the NAM firmware offers: anyone on the
  local network can read it on the wire.
- Network: plain HTTP GET requests (`/data.json`, `/config`) to the sensors on
  the local network, nothing else; no cloud, no write to the sensors. The mDNS
  discovery goes through the Gladys core.

Out of scope: Gladys Assistant itself (see its
[security policy](https://github.com/GladysAssistant/Gladys/security/policy)),
the Nettigo Air Monitor firmware, and the third-party services and devices the
integration talks to.
